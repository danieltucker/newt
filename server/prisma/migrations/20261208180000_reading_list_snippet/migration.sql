-- v2.1: the reading list's magazine view shows the article's lead like the
-- feed's does. Purely additive; existing rows read as "" until
-- backfillReadingListSnippets() fills them from the article archive at boot
-- (server/src/lib/archiveBackfill.ts), which is why this is a default and not
-- a backfill in SQL - the archive match is keyed on articleKey, and rows
-- whose key is still null are the articleKey backfill's problem, not this one.

ALTER TABLE "ReadingListItem" ADD COLUMN "snippet" TEXT NOT NULL DEFAULT '';
