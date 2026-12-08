/**
 * Fill in ReadingListItem.snippet for rows saved before the column existed,
 * from the article archive.
 *
 *   npx tsx scripts/backfillReadingListSnippets.ts          # do it
 *   npx tsx scripts/backfillReadingListSnippets.ts --dry    # say what it would do
 *
 * THIS NORMALLY RUNS ITSELF. The server calls the same function at boot
 * (src/index.ts -> lib/archiveBackfill), so a deploy needs nothing done by
 * hand. This script is for running it against a database whose server is not
 * booting, and for a --dry look before committing to anything.
 *
 * Rows whose article is no longer in the archive keep an empty snippet: the
 * magazine view falls back to the title for them, which is what it showed
 * before the column existed anyway.
 */
import 'dotenv/config';
import prisma from '../src/lib/prisma';
import { backfillReadingListSnippets } from '../src/lib/archiveBackfill';

const dry = process.argv.includes('--dry');

async function main(): Promise<void> {
  const { scanned, written, unmatched } = await backfillReadingListSnippets({ dry });
  console.log(
    `${dry ? '[dry run] ' : ''}scanned ${scanned}, ` +
    `${dry ? 'would write' : 'wrote'} ${written}, no archive match ${unmatched}`,
  );
}

main()
  .catch(err => { console.error(err); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
