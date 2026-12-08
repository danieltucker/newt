-- The admin-managed private-host allowlist for the site model. Purely additive.
--
-- Merged with OPERATOR_LLM_PRIVATE_HOSTS when the SSRF gate consults it, so
-- the environment stays the baseline and a row here widens it without a
-- restart. Exact host match only; every add and remove is an audited admin
-- action. See lib/llm/privateHosts.ts and the Decision log in docs/v2-plan.md
-- for the decision this records.

CREATE TABLE "LlmPrivateHost" (
    "host"      TEXT NOT NULL,
    "note"      TEXT NOT NULL DEFAULT '',
    "addedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "addedById" TEXT,

    CONSTRAINT "LlmPrivateHost_pkey" PRIMARY KEY ("host")
);

ALTER TABLE "LlmPrivateHost" ADD CONSTRAINT "LlmPrivateHost_addedById_fkey"
    FOREIGN KEY ("addedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "LlmPrivateHost_addedById_idx" ON "LlmPrivateHost"("addedById");
