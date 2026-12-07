-- v2: a FeedSubscription is a "site". Purely additive; bookmarks are untouched
-- here and converted by server/scripts/migrateBookmarksToSites.ts after deploy.

ALTER TABLE "FeedSubscription"
  ADD COLUMN "favorite"    BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "favoritedAt" TIMESTAMP(3),
  ADD COLUMN "color"       TEXT,
  ADD COLUMN "siteDomain"  TEXT;

CREATE INDEX "FeedSubscription_userId_favorite_idx" ON "FeedSubscription"("userId", "favorite");

ALTER TABLE "Notification" ADD COLUMN "body" TEXT;
