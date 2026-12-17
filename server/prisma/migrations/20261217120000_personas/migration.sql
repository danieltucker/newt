-- Personas, again (2026-12-17).
--
-- v1.22.0 introduced a Persona table and v1.28.0 dropped it, for two recorded
-- reasons: no remaining feature needed "a speaker", and the disclosure machinery
-- existed because personas looked like people. The operator has brought the idea
-- back for a different job — giving new visitors a live view of how the site
-- works, by populating discussions, asks and posts from accounts the instance
-- runs — and has decided, with the removal rationale in front of them, that
-- these accounts carry no public badge (see the Persona model comment in
-- schema.prisma for what that decision means and where it is recorded).
--
-- The two structural decisions from v1.22.0 are kept, because they were right:
--
--   1. A persona is a User, not a new kind of author. Comments, posts, threads,
--      profiles, subscriptions and the whole comment system keep working with no
--      new code paths. What it gets extra is a "Persona" row holding its
--      configuration, and FeedSubscription rows for the sites it "follows".
--
--   2. "User"."isPersona" duplicates the existence of that row on purpose. It is
--      what lets login refuse these accounts, what lets the admin's user list
--      tell them apart from real ones, and what a badge would render from if the
--      operator ever asks for one. Same trade "isAdmin" makes.
--
-- The two are written together in one transaction by routes/adminPersonas.ts.

ALTER TABLE "User" ADD COLUMN "isPersona" BOOLEAN NOT NULL DEFAULT false;

-- Stated rather than left to the default: nothing which already exists becomes
-- a persona, which is the claim that actually matters on an instance with real
-- accounts on it.
UPDATE "User" SET "isPersona" = false;

CREATE TABLE "Persona" (
    "id"          TEXT NOT NULL,
    "userId"      TEXT NOT NULL,
    -- The personality, as the prompt it is. v1.22.0 shaped this with three tone
    -- dials plus a guidance escape hatch; the escape hatch was the feature and
    -- the dials were the indirection (see lib/ai/tasks.ts, which says so), so
    -- this is the text the admin writes and nothing else. Appended after by the
    -- generator's own floor, exactly as Persona.guidance and AiTask.prompt were.
    "personality" TEXT NOT NULL DEFAULT '',
    -- The pace, as content per week per type. The nightly pass spreads each
    -- target across the week (see lib/personas.ts); a manual generate ignores
    -- the pace and makes one of each.
    "commentsPerWeek" INTEGER NOT NULL DEFAULT 3,
    "asksPerWeek"     INTEGER NOT NULL DEFAULT 1,
    "postsPerWeek"    INTEGER NOT NULL DEFAULT 0,
    -- Which endpoint writes for this persona. NULL means the instance default —
    -- the same accommodation resolveSiteModel makes for AiTask, for the same
    -- reason: nearly every persona should just follow the instance.
    "siteModelId" TEXT,
    -- Off without being deleted, matching SiteModel.enabled and AiTask.enabled:
    -- pausing a persona should keep its configuration and its history.
    "enabled"     BOOLEAN NOT NULL DEFAULT true,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Persona_pkey" PRIMARY KEY ("id")
);

-- One persona per account: the persona *is* the account, so two configurations
-- pointing at one identity has no meaning.
CREATE UNIQUE INDEX "Persona_userId_key" ON "Persona"("userId");
CREATE INDEX "Persona_enabled_idx" ON "Persona"("enabled");

-- Deleting the account takes its configuration with it, and with it everything
-- the account wrote — that is what "delete" means for a persona.
ALTER TABLE "Persona" ADD CONSTRAINT "Persona_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- SET NULL, not CASCADE: removing an endpoint must not delete the personas
-- configured on it, any more than it deletes the tasks. They fall back to the
-- instance default, which is a real state and not a broken one.
ALTER TABLE "Persona" ADD CONSTRAINT "Persona_siteModelId_fkey"
    FOREIGN KEY ("siteModelId") REFERENCES "SiteModel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- One generation run: what a persona was asked to write, what landed, and why
-- anything didn't. The persona counterpart to "AiJob" — and deliberately not
-- rows in that table, whose taskId is a required key to an AiTask. See the
-- model comment in schema.prisma for what this records that the usage table
-- cannot see (the failures that never reached a model at all).
CREATE TABLE "PersonaRun" (
    "id"          TEXT NOT NULL,
    "personaId"   TEXT,
    -- Denormalised so the row stays readable once the persona is gone — the
    -- record of what happened outlives the account it happened to.
    "label"       TEXT NOT NULL DEFAULT '',
    "dueComments" INTEGER NOT NULL DEFAULT 0,
    "dueAsks"     INTEGER NOT NULL DEFAULT 0,
    "duePosts"    INTEGER NOT NULL DEFAULT 0,
    "comments"    INTEGER NOT NULL DEFAULT 0,
    "asks"        INTEGER NOT NULL DEFAULT 0,
    "posts"       INTEGER NOT NULL DEFAULT 0,
    "notes"       TEXT NOT NULL DEFAULT '',
    -- 'manual' (the button) or 'scheduled' (the daily pass).
    "origin"      TEXT NOT NULL DEFAULT 'scheduled',
    "failed"      BOOLEAN NOT NULL DEFAULT false,
    "error"       TEXT NOT NULL DEFAULT '',
    "durationMs"  INTEGER NOT NULL DEFAULT 0,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PersonaRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PersonaRun_personaId_createdAt_idx" ON "PersonaRun"("personaId", "createdAt");
CREATE INDEX "PersonaRun_createdAt_idx" ON "PersonaRun"("createdAt");

-- SET NULL, like every other log row: deleting a persona must not erase the
-- record of what its runs did.
ALTER TABLE "PersonaRun" ADD CONSTRAINT "PersonaRun_personaId_fkey"
    FOREIGN KEY ("personaId") REFERENCES "Persona"("id") ON DELETE SET NULL ON UPDATE CASCADE;