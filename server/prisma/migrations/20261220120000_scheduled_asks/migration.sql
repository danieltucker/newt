-- Scheduled asks: the morning brief and any question asked to recur. Nothing
-- existing runs on a schedule, so there is no backfill - every row is new and
-- starts with its own nextRunAt set by the create route.
CREATE TABLE "ScheduledAsk" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "question" TEXT NOT NULL,
  "scope" TEXT NOT NULL DEFAULT 'feeds',
  "depth" TEXT NOT NULL DEFAULT 'balanced',
  "timeUtc" TEXT NOT NULL DEFAULT '07:00',
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "lastRunAt" TIMESTAMP,
  "nextRunAt" TIMESTAMP,
  "lastThreadId" TEXT,
  "createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMP NOT NULL,
  CONSTRAINT "ScheduledAsk_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE
);
CREATE INDEX "ScheduledAsk_userId_idx" ON "ScheduledAsk"("userId");
CREATE INDEX "ScheduledAsk_enabled_nextRunAt_idx" ON "ScheduledAsk"("enabled", "nextRunAt");
