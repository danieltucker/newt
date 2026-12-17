// A directory sweep: prove a feed before it goes into lib/suggestedFeeds.ts.
//
//   node scripts/sweep-feeds.mjs candidates.json
//
// candidates.json is an array of { name, url }. The script mirrors what the
// server's fetcher sees - same User-Agent, bounded body, ten seconds per feed -
// and prints, per candidate: status, item count, how old the newest item is,
// and the latency. Adopt only what answers 200 with parseable items and a
// recent post; whatever fails goes into the do-not-re-add ledger at the top of
// suggestedFeeds.ts with the reason, which is the half that saves the next
// person the round trip.
const UA = 'Mozilla/5.0 (compatible; Newt/1.0; +RSS)';

import { readFile } from 'node:fs/promises';

const file = process.argv[2];
if (!file) {
  console.error('usage: node scripts/sweep-feeds.mjs <candidates.json>');
  process.exit(1);
}
const groups = JSON.parse(await readFile(file, 'utf8'));

function newest(text) {
  const dates = [...text.matchAll(/<(?:pubDate|updated|dc:date|lastBuildDate)[^>]*>\s*([^<]+?)\s*</g)]
    .map(m => Date.parse(m[1])).filter(n => !Number.isNaN(n));
  return dates.length ? Math.max(...dates) : 0;
}

async function check({ name, url }) {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' },
      redirect: 'follow',
      signal: AbortSignal.timeout(10000),
    });
    const buf = Buffer.from(await res.arrayBuffer());
    const text = buf.subarray(0, 3_000_000).toString('utf8');
    const items = (text.match(/<item[\s>]/g) || []).length + (text.match(/<entry[\s>]/g) || []).length;
    const ts = newest(text);
    const ageDays = ts ? Math.round((Date.now() - ts) / 86400000) : null;
    console.log(
      `${String(res.status).padEnd(3)} ${String(items).padStart(3)} items` +
      `${ageDays != null ? `  newest ${ageDays}d ago` : '  newest ???        '}  ` +
      `${String(Date.now() - started).padStart(5)}ms  ${name}  ${url}`,
    );
  } catch (err) {
    console.log(`ERR ${String(err.name).padEnd(9)} ${String(Date.now() - started).padStart(5)}ms  ${name}  ${url}  ${err.message}`);
  }
}

for (const c of groups) await check(c);