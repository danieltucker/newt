---
name: release
description: Cut a Newt release - bump the version everywhere it lives, write the CHANGELOG entry in the project's voice, refresh the README, run the checks, and prepare the tag. Use when asked to release, bump the version, or prepare vX.Y.Z.
argument-hint: <version, e.g. 2.0.0>
---

# Release $ARGUMENTS

Releases are user-visible and the tag triggers `publish.yml`, which pushes
images to GHCR that production pulls. So confirm with the user before tagging
or pushing.

## 1. Preconditions

- You're on the release branch with a clean tree. `/check full` passes, and
  `/security-audit diff` (the release branch against `master`, since tags
  haven't been kept consistently) has no open Critical or High findings.
- For a major release, every checkbox in the plan (`docs/v2-plan.md`) is ticked
  or explicitly deferred in its decision log.

## 2. Version bump

The version lives in exactly these places. Update all of them, then grep for the
old version to catch strays:

- `client/package.json` → `"version"`
- `server/package.json` → `"version"`
- `package-lock.json`: the `packages["client"].version` and
  `packages["server"].version` entries. Run `npm install --package-lock-only`
  after editing the package files rather than hand-editing.
- `README.md` → `Current release: **vX.Y.Z**`

```bash
grep -rn "<old version>" --include=*.json --include=*.md --include=*.ts --include=*.tsx . | grep -v node_modules
```

Then verify with the same check CI runs: `node scripts/check-versions.mjs`
must report all five sources agreeing. It fails the `policy` job otherwise.

Code comments that mention an old version ("removed in v1.28.0") are history.
Leave them alone.

## 3. CHANGELOG

Read the last two entries first and match their voice exactly. Write the new
entry at the top:

```
## vX.Y.Z - <one sentence on what changed for the reader>

**YYYY-MM-DD**

**<What changed, as a bold sentence.>** <Why: the problem it answers, what it
was like before, any trade-off made.>
```

- Write from the reader's side ("the reading list re-reads itself when
  opened"), not the code's side ("added useEffect").
- Sources:
  - `git log <last tag>..HEAD`
  - the plan's ticked items and **Decision log**
- **Major releases** need an **Upgrading a self-hosted instance** section:
  - migrations to run (`npm run db:deploy --workspace=server`)
  - one-off scripts, with `--dry-run` first
  - new or changed env vars
  - anything removed, and how to get data out before it goes

## 4. README

- Check every section against what shipped: features, env var table, commands,
  project structure, security notes.
- Update the *current work* paragraph at the top of `CLAUDE.md` if this release
  changed what the trunk is (it drifts otherwise - it said "Current work: v2.0"
  for weeks after v2.0 merged).
- If UI changed, regenerate screenshots:
  1. `npm run seed-showcase --workspace=server`
  2. `npm run shots` and `npm run shots -- --light`
  3. `npm run marketing:check`

## 5. Commit, then stop

1. Commit as `vX.Y.Z: <summary>` with the attribution line. Commits are
   SSH-signed; if signing fails, ask the user to unlock the key, and never
   bypass it.
2. Show the user the summary and the CHANGELOG entry.
3. **Ask before** merging to `master`, tagging, and pushing. Pushing the tag
   publishes the images.
   - The tag must be lowercase `vX.Y.Z`. `publish.yml` matches `v*`, and the
     repo's only earlier tag (`V1.13.0`) is uppercase, which never triggered it.
   - Use `git tag -a vX.Y.Z -m "vX.Y.Z"`. Annotated tags are signed under the
     same git config as commits.
4. After deploy, remind the user about any post-deploy scripts from the
   upgrade section.
