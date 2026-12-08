-- The AI queue shows what each job returned, not just what it decided. A
-- screening whose reply could not be parsed used to lose the text entirely -
-- "the model did not return a readable verdict" with no way to see what the
-- model said instead - and review/hide verdicts kept only a one-line summary.
-- This column keeps a bounded excerpt of the raw reply for both cases. Purely
-- additive; existing rows read as "".

ALTER TABLE "AiJob" ADD COLUMN "rawResponse" TEXT NOT NULL DEFAULT '';
