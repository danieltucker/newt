-- PersonaRun: one recorded generation run per persona, whether it worked or not.
--
-- A separate migration, and deliberately so: the personas migration
-- (20261217120000_personas) shipped in f5e736c, and an instance that applied it
-- has its checksum on record. Editing that file after the fact is the one thing
-- this repo's own history forbids — an early migration was edited after it ran
-- once, and the reset it offered is exactly the outcome nobody wants — and
-- `prisma migrate deploy` neither repairs nor complains about a modified
-- applied file, so the new table would never arrive on its own. Instances that
-- never applied the personas migration get both, in order; instances that did
-- get this one, and nothing else changes.
--
-- What a run records: what was asked for (due per kind), what landed, the
-- engine's notes for anything that did not, manual-vs-scheduled origin, and the
-- failure that never reached a model — the half of "is the persona working?"
-- the usage table cannot see, because no call was ever made. See the model
-- comment in schema.prisma.
--
-- Every statement is guarded, for one window: for a short while the personas
-- migration carried this table inside it, so an instance that deployed and
-- migrated during that window already has PersonaRun with the constraint names
-- below. A plain CREATE TABLE would fail the deploy there for a table that is
-- already correct; IF NOT EXISTS and the exception guard make this a no-op on
-- those instances and the real thing on every other one.
CREATE TABLE IF NOT EXISTS "PersonaRun" (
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

CREATE INDEX IF NOT EXISTS "PersonaRun_personaId_createdAt_idx" ON "PersonaRun"("personaId", "createdAt");
CREATE INDEX IF NOT EXISTS "PersonaRun_createdAt_idx" ON "PersonaRun"("createdAt");

-- SET NULL, like every other log row: deleting a persona must not erase the
-- record of what its runs did. Postgres has no ADD CONSTRAINT IF NOT EXISTS,
-- so the duplicate is caught instead — same window as the table above.
DO $$
BEGIN
  ALTER TABLE "PersonaRun" ADD CONSTRAINT "PersonaRun_personaId_fkey"
    FOREIGN KEY ("personaId") REFERENCES "Persona"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
