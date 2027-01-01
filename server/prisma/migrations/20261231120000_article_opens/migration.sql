-- What the reading-activity graph counts: articles somebody opened. It used to
-- count ReadFeedItem, which is also written for every card scrolled past and by
-- "Mark all read", so a day of skimming read as thousands of articles.
CREATE TABLE "ArticleOpen" (
    "userId" TEXT NOT NULL,
    "articleKey" TEXT NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readTime" INTEGER,

    CONSTRAINT "ArticleOpen_pkey" PRIMARY KEY ("userId","articleKey")
);

CREATE INDEX "ArticleOpen_userId_openedAt_idx" ON "ArticleOpen"("userId", "openedAt");

ALTER TABLE "ArticleOpen" ADD CONSTRAINT "ArticleOpen_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The history that can honestly be rebuilt. ReadFeedItem cannot say which of its
-- rows were opened, so nothing is taken from it. Two things can: the click
-- events analytics keeps for 90 days, for signed-in readers who don't send Do
-- Not Track, and the opened stamp on the reading list. The earliest of the two
-- wins, because the graph files an article under the day it was first opened.
INSERT INTO "ArticleOpen" ("userId", "articleKey", "openedAt", "readTime")
SELECT "userId", "articleKey", MIN("openedAt"), MAX("readTime")
FROM (
    SELECT e."userId", i."linkKey" AS "articleKey", e."createdAt" AS "openedAt", i."readTime"
    FROM "AnalyticsEvent" e
    JOIN "FeedItem" i ON i."id" = e."feedItemId"
    WHERE e."type" = 'article_click' AND e."userId" IS NOT NULL
    UNION ALL
    SELECT r."userId", r."articleKey", r."openedAt",
           substring(r."readTime" FROM '^\s*(\d{1,4})')::INTEGER
    FROM "ReadingListItem" r
    WHERE r."openedAt" IS NOT NULL AND r."articleKey" IS NOT NULL
) opened
GROUP BY "userId", "articleKey";
