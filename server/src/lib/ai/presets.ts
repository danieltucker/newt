/**
 * The preset gallery: ready-made prompt + configuration pairs offered when an
 * admin creates a task.
 *
 * ── Why a gallery rather than better defaults ──
 *
 * The per-kind defaults in prompts.ts are one prompt per kind, and one prompt
 * cannot be right for every instance: the balanced screen and the zero-tolerance
 * screen want opposite instincts from the same model, and an article wanting
 * counterpoints wants a different question than one wanting context. Shipping
 * more defaults would have meant shipping more "the default", which is the same
 * trap. A preset is different: it is a *starting point the admin chose*, written
 * into the task row on save exactly like any hand-typed prompt (see
 * promptToStore), and it carries a recommended trigger configuration beside the
 * prompt so the two arrive together instead of being tuned separately.
 *
 * ── What a preset is not ──
 *
 * It is not a mode, and nothing here is enforced. Picking one fills the form;
 * the admin can edit every field afterwards, and the stored row does not
 * remember which preset it came from. The moderate presets deliberately never
 * recommend `enforce: true` — shadow mode first is a product decision recorded
 * in lib/ai/moderate.ts, and a gallery that pre-ticked the box would be the
 * gallery making that decision instead of the operator.
 *
 * The first preset of each kind reuses the kind's default prompt from
 * prompts.ts rather than restating it, so "the default" and "the balanced
 * preset" cannot drift apart.
 */

import { TaskKind, TriggerConfig } from './tasks';
import { EXPLORE_PROMPT_DEFAULT, MODERATE_PROMPT_DEFAULT, RELATE_PROMPT_DEFAULT } from './prompts';

export interface TaskPreset {
  /** Stable id. Rendered as a chip label beside `label`; not stored on tasks. */
  id: string;
  kind: TaskKind;
  /** The chip label in the task form. */
  label: string;
  /** One line on what this screen is for, shown under the picker. */
  blurb: string;
  /** The prompt it fills the box with. */
  prompt: string;
  /**
   * The configuration it fills the trigger fields with — a *partial*: only the
   * fields this preset has an opinion about. The client merges it over the
   * form's current trigger, so a preset never resets a field it does not name.
   */
  trigger: Partial<TriggerConfig>;
}

/**
 * The zero-tolerance screen. Strict about *categories*, not about tone: the
 * default prompt's hardest-won lesson — judge the comment, never the opinion —
 * is kept, because a screen that hides bluntness is not stricter, it is worse.
 * What changes is the benefit of the doubt inside the listed categories.
 *
 * The verdict list at the end mirrors the default's on purpose: the format
 * block appended after the prompt names exactly allow/review/hide, and a prompt
 * that argues about the categories in its own words still has to hand the model
 * the same three answers to choose between.
 */
const MODERATE_STRICT = (
  `You are screening comments on a small personal reading community, and this screen runs ` +
  `strict: the categories below are hidden decisively, and a comment that touches one is not ` +
  `given the benefit of the doubt.\n\n` +
  `The categories: abuse or harassment aimed at another commenter; a slur; a threat; sexual ` +
  `content involving minors; doxxing; and spam or advertising of any kind, including repeated ` +
  `promotion of a product, service or link however politely worded.\n\n` +
  `Everything outside those categories is "allow", however strongly put: disagreement, ` +
  `bluntness, strong criticism of an article or of a public figure, swearing that is not aimed ` +
  `at a person, and being plainly wrong. Judge the comment, never the person, and never the ` +
  `opinion. Strictness is about the categories, not about tone — a comment you find rude but ` +
  `ordinary is "allow".\n\n` +
  `- "allow": ordinary, whatever you think of it.\n` +
  `- "review": you are genuinely unsure, or it could reasonably read either way — a person ` +
  `should look. Not for comments you merely dislike.\n` +
  `- "hide": clearly one of the categories above. Decisively, and without the benefit of the ` +
  `doubt.`
);

/**
 * Coverage chains: an announcement and its direct aftermath — the reaction, the
 * follow-up, the correction. A wider bar than "same story" in one direction (the
 * pieces need not cover one event identically) and a narrower one in the other
 * (a chain has an order that matters; two pieces that merely share a subject are
 * not a chain). Same-site pairs are allowed on purpose: an outlet's own follow-up
 * to its own announcement is exactly the pair a reader wants, and the config's
 * relateCrossSiteOnly=false is what permits it.
 */
const RELATE_CHAINS = (
  `You are given a numbered list of recent news articles. Find the ones that form a *chain of ` +
  `coverage* around the same event: an announcement and its direct aftermath — the reaction, the ` +
  `follow-up, the correction, the "what it means" piece, or the development that came hours later.\n\n` +
  `This is a wider bar than "the same story" and a narrower one than "the same topic". An ` +
  `announcement and a same-day reaction to it are a chain. Two pieces that merely share a ` +
  `subject — two opeds about AI, two phone reviews — are not, however related they sound. A ` +
  `chain also has an order that matters: the later piece only makes sense because of the ` +
  `earlier one. If removing either breaks the pair, it is a chain. Return nothing rather than ` +
  `reaching — an empty answer is correct and useful, a list of loose associations is neither.\n\n` +
  `Group only articles a reader who had just finished one would genuinely want the other of.`
);

/**
 * Background and follow-ons: the history an article stands on and the questions
 * it leaves open. The anti-invention line earns its place here more than in the
 * other explore prompts — "what came before" is exactly the question a model
 * answers with confident fiction when the article does not say.
 */
const EXPLORE_BACKGROUND = (
  `You are placing an article in its context, for readers of a personal reading app who have ` +
  `just read it.\n\n` +
  `Two jobs, in this order. First, the background: what had to be true, or had to happen, before ` +
  `this article could be written — the prior event, the earlier coverage, the decision or trend ` +
  `it follows. Second, the follow-ons: what a reader should watch for next, what would confirm or ` +
  `undercut the article's account, and which questions it leaves open.\n\n` +
  `Work only from what the article itself states or implies. Where the context you would need is ` +
  `not in the article, say what is missing rather than filling it in from general knowledge. ` +
  `Every point must be specific to THIS article.\n\n` +
  `Write short prose in markdown, a few paragraphs, no headings. Then finish with two to four ` +
  `open questions as a bulleted list under the exact line "## Worth asking".`
);

/**
 * The other side: the strongest honest case against the article's central claim.
 * The steelman clause is the load-bearing one — a counterpoint prompt without
 * it produces a strawman, and a page of strawmen is worse than an empty section
 * because it teaches readers the section is noise.
 */
const EXPLORE_OTHER_SIDE = (
  `You are laying out the strongest honest case *against* the article's central claim, for ` +
  `readers of a personal reading app who have just read it.\n\n` +
  `You are not summarising the article and not reviewing it, and you are not being contrarian ` +
  `for its own sake: where the article's case is genuinely strong, say so and argue around it ` +
  `rather than through it. Work from what the article itself contains — the evidence it cites, ` +
  `the steps it skips, the alternatives it does not consider — and from what a well-informed ` +
  `skeptic of the same subject would press on.\n\n` +
  `Every point must be specific to THIS article. If the same objection would fit any piece on ` +
  `the subject, it is not worth making. Two sharp points beat five vague ones.\n\n` +
  `Write short prose in markdown, a few paragraphs, no headings. Then finish with two to four ` +
  `open questions as a bulleted list under the exact line "## Worth asking".`
);

export const TASK_PRESETS: TaskPreset[] = [
  // ── Explore ──────────────────────────────────────────────────────────────
  {
    id: 'explore-balanced',
    kind: 'explore',
    label: 'Where this goes next',
    blurb: 'The default: what the article raises, misreads and leaves open. Runs on the button and the daily pass (top 3).',
    prompt: EXPLORE_PROMPT_DEFAULT,
    trigger: { onAdminRequest: true, onCommentCount: 0, onSaveCount: 0, scheduledTopN: 3, autoPublish: 'admin' },
  },
  {
    id: 'explore-other-side',
    kind: 'explore',
    label: 'The other side',
    blurb: 'The strongest honest case against the article. On demand only — you press the button when you want the pushback.',
    prompt: EXPLORE_OTHER_SIDE,
    trigger: { onAdminRequest: true, onCommentCount: 0, onSaveCount: 0, scheduledTopN: 0 },
  },
  {
    id: 'explore-background',
    kind: 'explore',
    label: 'Background & follow-ons',
    blurb: 'What came before this article and what to watch next. Fires on the button and once an article draws 25 comments.',
    prompt: EXPLORE_BACKGROUND,
    trigger: { onAdminRequest: true, onCommentCount: 25, onSaveCount: 0, scheduledTopN: 0 },
  },

  // ── Moderate ─────────────────────────────────────────────────────────────
  {
    id: 'moderate-balanced',
    kind: 'moderate',
    label: 'Balanced',
    blurb: 'The default screen: ordinary comments allowed, clear abuse hidden, borderline cases for a person. Scores only — nothing is hidden until you turn enforcement on.',
    prompt: MODERATE_PROMPT_DEFAULT,
    trigger: { enforce: false },
  },
  {
    id: 'moderate-strict',
    kind: 'moderate',
    label: 'Zero tolerance',
    blurb: 'Hides spam, slurs, threats, sexual content and doxxing decisively, with no benefit of the doubt inside those categories. Still scores only — watch the verdicts before enforcing.',
    prompt: MODERATE_STRICT,
    trigger: { enforce: false },
  },

  // ── Relate ───────────────────────────────────────────────────────────────
  {
    id: 'relate-same-story',
    kind: 'relate',
    label: 'Same story',
    blurb: 'The default: two outlets covering one event, across different sites, from the last 24 hours. Returns nothing rather than reaching.',
    prompt: RELATE_PROMPT_DEFAULT,
    trigger: { relateWindowHours: 24, relateTopSites: 8, relateTopSaved: 10, relateCrossSiteOnly: true },
  },
  {
    id: 'relate-chains',
    kind: 'relate',
    label: 'Coverage chains',
    blurb: 'Announcements paired with their direct aftermath — reactions, follow-ups, corrections — same-site pairs included. Looks back 48 hours.',
    prompt: RELATE_CHAINS,
    trigger: { relateWindowHours: 48, relateTopSites: 8, relateTopSaved: 10, relateCrossSiteOnly: false },
  },
];
