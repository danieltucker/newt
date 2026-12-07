-- v2 phase 4: which suggested-directory feeds the signed-out front page shows.
-- Purely additive. No rows means the front page uses the whole directory.

CREATE TABLE "FrontPageFeed" (
    "feedKey"           TEXT NOT NULL,
    "createdById"       TEXT,
    "createdByUsername" TEXT NOT NULL DEFAULT '',
    "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FrontPageFeed_pkey" PRIMARY KEY ("feedKey")
);
