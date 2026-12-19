-- Pond cleanup needs to tell "saved a month ago and never opened" from
-- "saved a month ago, read days after". Nothing recorded opens before this
-- column, so every pre-existing row counts as never-opened until it is opened
-- again - over-inclusion the confirmation dialog absorbs, shrinking with use.
ALTER TABLE "ReadingListItem" ADD COLUMN "openedAt" TIMESTAMP;
