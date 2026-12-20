import prisma from './prisma';
import logger from './logger';
import { resolveCredential } from './llm/credentials';
import { aiPrefs, gatherFeedContext } from './llm/feedPlanner';
import { renderFeedContext, renderReadingListContext } from './llm/feedContext';
import { researchSystemPrompt, splitSuggestions } from './llm/prompts';
import { researchDepth, isDepth } from './llm/depth';
import { completeChat, type ChatTurn } from './llm/chat';

/**
 * The scheduled-ask scheduler: the morning brief, and any question asked to
 * recur with /schedule.
 *
 * A scheduled ask is a fresh thread with a single question, so it needs no turn
 * replay — the context block goes in front of the question and the answer is
 * saved the way a typed turn's is, which means a brief that ran at 7am is
 * indistinguishable, in the history, from one the reader asked for themselves.
 * completeChat rather than streamChat: there is no reader watching a stream at
 * seven in the morning, only the thread it lands in.
 *
 * The tick walks due rows on its own clock so a 7:00 brief lands near 7:00
 * rather than on the next feed sweep, and nextRunAt lives on the row so a
 * server that was down overnight catches up instead of stampeding on boot.
 */

const TICK_INTERVAL_MS = 60 * 1000;
const TIME_RE = /^\d{2}:\d{2}$/;
const DEFAULT_TIME = '07:00';

export function isValidTime(t: unknown): t is string {
  return typeof t === 'string' && TIME_RE.test(t);
}

/** The next UTC instant strictly after `from` that lands on timeUtc. */
export function nextRunFrom(timeUtc: string, from: Date): Date {
  const m = TIME_RE.test(timeUtc) ? timeUtc : DEFAULT_TIME;
  const [hh, mm] = m.split(':').map(Number);
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), hh, mm, 0, 0));
  if (d <= from) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

function isTodayUtc(iso: string | null): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return false;
  const now = new Date();
  return d.getUTCFullYear() === now.getUTCFullYear()
    && d.getUTCMonth() === now.getUTCMonth()
    && d.getUTCDate() === now.getUTCDate();
}

interface RunRow {
  id: string;
  userId: string;
  question: string;
  scope: string;
  depth: string;
  timeUtc: string;
}

/**
 * Run one schedule: create the thread, ask, save the answer. Returns the new
 * thread's id, or null when it could not run — no model connected, or the model
 * failed — in which case the tick still advances nextRunAt so a broken schedule
 * degrades to "no brief today" rather than retrying every minute.
 */
export async function runScheduledAsk(row: RunRow): Promise<string | null> {
  let cred;
  try {
    cred = await resolveCredential(row.userId, null);
  } catch {
    return null;
  }

  const prefs = await aiPrefs(row.userId);
  const depthChoice = isDepth(row.depth) ? row.depth : prefs.depth;
  const depth = researchDepth(depthChoice);

  // The scope the schedule was made under, applied the way the composer's
  // applies it: Reading list makes the saved slate the material, Today narrows
  // the feed search to what arrived today.
  const scope = row.scope === 'saved' || row.scope === 'today' ? row.scope : 'feeds';
  let sources: { title: string; url: string; source: string; pubDate: string | null; snippet?: string | null }[] = [];
  const blocks: string[] = [];
  try {
    const { feedHits, savedHits } = await gatherFeedContext(row.userId, cred, row.question, prefs, () => {});
    const feedHitsScoped = scope === 'saved' ? [] : scope === 'today' ? feedHits.filter(h => isTodayUtc(h.pubDate)) : feedHits;
    sources = (scope === 'saved' ? savedHits : feedHitsScoped).map(h => ({
      title: h.title, url: h.url, source: h.source,
      pubDate: 'pubDate' in h ? h.pubDate : h.savedAt,
      snippet: h.snippet,
    }));
    if (feedHitsScoped.length > 0) blocks.push(renderFeedContext(feedHitsScoped));
    if (savedHits.length > 0) blocks.push(renderReadingListContext(savedHits, scope === 'saved'));
  } catch {
    // The context is a bonus, not a precondition: an answer without it is still
    // worth having in the morning paper.
  }

  const turns: ChatTurn[] = [{
    role: 'user',
    content: blocks.length > 0 ? `${blocks.join('\n\n')}\n\n${row.question}` : row.question,
  }];

  let full = '';
  try {
    full = await completeChat({
      provider: cred.provider,
      apiKey: cred.apiKey,
      baseUrl: cred.baseUrl,
      model: cred.model,
      system: researchSystemPrompt() + depth.instruction,
      turns,
      maxTokens: depth.maxTokens,
      effort: depth.effort,
      cache: true,
      onUsage: () => {},
    });
  } catch (err) {
    logger.warn({ err, schedule: row.id }, 'Scheduled ask failed');
    return null;
  }

  const { body, suggestions } = splitSuggestions(full);
  if (!body.trim()) return null;

  // The thread and its question are written only now, once there is an answer
  // worth keeping: a run that fails mid-flight leaves no orphan behind, which
  // is what a half-written thread in someone's history would be.
  const thread = await prisma.researchThread.create({
    data: {
      userId: row.userId,
      origin: 'user',
      title: row.question.slice(0, 120),
      // A brief nobody has seen yet is the owner's private morning paper.
      visibility: 'private',
    },
  });
  await prisma.researchMessage.create({
    data: { threadId: thread.id, role: 'user', body: row.question },
  });

  await prisma.researchMessage.create({
    data: {
      threadId: thread.id,
      role: 'assistant',
      body,
      suggestions,
      sources: sources as unknown as object,
    },
  });
  await prisma.researchThread.update({
    where: { id: thread.id },
    data: { updatedAt: new Date(), credentialId: cred.id },
  });
  return thread.id;
}

let timer: ReturnType<typeof setInterval> | null = null;

async function tick(): Promise<void> {
  const now = new Date();
  try {
    const due = await prisma.scheduledAsk.findMany({
      where: { enabled: true, nextRunAt: { lte: now } },
      orderBy: { nextRunAt: 'asc' },
      take: 20,
    });
    for (const row of due) {
      const threadId = await runScheduledAsk(row).catch(() => null);
      await prisma.scheduledAsk.update({
        where: { id: row.id },
        data: {
          lastRunAt: now,
          nextRunAt: nextRunFrom(row.timeUtc, now),
          lastThreadId: threadId ?? row.lastThreadId,
        },
      });
      if (threadId) logger.info({ schedule: row.id }, 'Scheduled ask ran');
    }
  } catch (err) {
    logger.warn({ err }, 'Scheduled-ask tick failed');
  }
}

export function startScheduledAskScheduler(): void {
  if (timer) return;
  setTimeout(() => { tick().catch(() => {}); }, 15_000).unref?.();
  timer = setInterval(() => { tick().catch(() => {}); }, TICK_INTERVAL_MS);
  timer.unref?.();
  logger.info('Scheduled-ask scheduler started');
}

export function stopScheduledAskScheduler(): void {
  if (timer) { clearInterval(timer); timer = null; }
}