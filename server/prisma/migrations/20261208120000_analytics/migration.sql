-- v2 phase 5: first-party analytics. Purely additive.

CREATE TABLE "AnalyticsEvent" (
    "id"           TEXT NOT NULL,
    "type"         TEXT NOT NULL,
    "path"         TEXT NOT NULL,
    "referrerHost" TEXT,
    "surface"      TEXT,
    "layout"       TEXT,
    "domain"       TEXT,
    "feedItemId"   TEXT,
    "tab"          TEXT,
    "count"        INTEGER,
    "userId"       TEXT,
    "visitor"      TEXT NOT NULL,
    "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnalyticsEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AnalyticsEvent_createdAt_idx" ON "AnalyticsEvent"("createdAt");
CREATE INDEX "AnalyticsEvent_userId_idx" ON "AnalyticsEvent"("userId");

ALTER TABLE "AnalyticsEvent" ADD CONSTRAINT "AnalyticsEvent_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "AnalyticsSalt" (
    "day"  TEXT NOT NULL,
    "salt" TEXT NOT NULL,

    CONSTRAINT "AnalyticsSalt_pkey" PRIMARY KEY ("day")
);

CREATE TABLE "AnalyticsDaily" (
    "day"      TEXT NOT NULL,
    "metric"   TEXT NOT NULL,
    "key"      TEXT NOT NULL,
    "events"   INTEGER NOT NULL,
    "visitors" INTEGER NOT NULL,

    CONSTRAINT "AnalyticsDaily_pkey" PRIMARY KEY ("day","metric","key")
);
