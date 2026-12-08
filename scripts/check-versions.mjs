#!/usr/bin/env node
// Every place a version number lives must say the same version.
//
// ── Why this exists ──
// CLAUDE.md lists four files that carry the release version: the two workspace
// package.json files, the two workspace entries in package-lock.json, and the
// "Current release" line in README.md. /release updates all of them, but a
// hand-merged hotfix, a Dependabot bump, or a /release interrupted halfway
// leaves one behind - and the symptom is user-visible: the app shows one
// version while the tag, the images and the changelog say another.
//
// This is the same class of failure as the env-var gotcha: a rule that only
// memory enforces. It runs in CI (the `policy` job) and is step 3 of /check.
//
//   node scripts/check-versions.mjs
//
// It also checks the tag, twice over. Whether a git tag for the version
// exists is reported without failing - an untagged release is normal
// mid-development and only /release knows whether the tag is due. But when the
// tag does exist, its own tree is read and its package files must say the same
// version: a tag can be cut on the wrong commit, and every check above waves
// that through, because they read the working tree. v2.0.0 was tagged on a
// commit that predates the release it names, and its tree still said 1.28.1 -
// the app said one version while the tag said another, and nothing caught it.

import { readFileSync } from 'fs';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const sources = [];

function readVersion(label, file, pick) {
  try {
    const v = pick(JSON.parse(readFileSync(join(root, file), 'utf8')));
    sources.push({ label, file, version: v });
  } catch (e) {
    sources.push({ label, file, version: null, error: String(e.message || e) });
  }
}

readVersion('client package.json', 'client/package.json', d => d.version);
readVersion('server package.json', 'server/package.json', d => d.version);
readVersion('package-lock.json (client)', 'package-lock.json', d => d.packages?.['client']?.version);
readVersion('package-lock.json (server)', 'package-lock.json', d => d.packages?.['server']?.version);

// README: "Current release: **v2.0.0**."
try {
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  const m = readme.match(/Current release:\s*\*\*v?([0-9][^*]*)\*\*/);
  sources.push({ label: 'README.md', file: 'README.md', version: m ? m[1] : null, error: m ? undefined : 'no "Current release: **vX.Y.Z**" line found' });
} catch (e) {
  sources.push({ label: 'README.md', file: 'README.md', version: null, error: String(e.message || e) });
}

let failed = false;
for (const s of sources) {
  if (s.error || !s.version) {
    console.log(`✗ ${s.label}: ${s.error || 'no version found'}`);
    failed = true;
  } else {
    console.log(`  ${s.label}: v${s.version}`);
  }
}

const versions = new Set(sources.map(s => s.version).filter(Boolean));
if (versions.size > 1) {
  console.log(`✗ versions disagree: ${[...sources].map(s => `${s.file}=${s.version}`).join(' ')}`);
  failed = true;
}

// Tag existence is informational: mid-development the bump commit exists
// before the tag does, and that is /release's job to close. But a tag that
// does exist is checked, not just found - see the header for why (v2.0.0's
// tag named a tree that said 1.28.1, and "the tag exists" waved it through).
const current = sources.find(s => s.version)?.version;
if (current && !failed) {
  let tagExists = true;
  try {
    execFileSync('git', ['rev-parse', '--verify', `v${current}`], { cwd: root, stdio: 'ignore' });
  } catch {
    tagExists = false;
  }

  if (!tagExists) {
    console.log(`✓ all ${sources.length} sources agree on v${current} (tag v${current} not created yet - normal before /release)`);
  } else {
    try {
      // The tag's own tree, not the working tree's: what a checkout of the
      // release would say when it is deployed from it.
      const tagged = ['client/package.json', 'server/package.json'].map(file => {
        const out = execFileSync('git', ['show', `v${current}:${file}`], { cwd: root, encoding: 'utf8' });
        return JSON.parse(out).version;
      });
      const wrong = tagged.find(v => v !== current);
      if (wrong) {
        console.log(`✗ tag v${current} exists but its tree says v${wrong} - it was cut on the wrong commit; re-cut it from the release commit`);
        failed = true;
      } else {
        console.log(`✓ all ${sources.length} sources agree on v${current}, and tag v${current} exists and agrees`);
      }
    } catch (err) {
      console.log(`✗ tag v${current} exists but its tree could not be read: ${err.message}`);
      failed = true;
    }
  }
} else if (!failed) {
  console.log('✓ versions consistent');
}

if (failed) {
  console.log('check-versions: FAILED - update the straggler(s), or run npm install --package-lock-only after editing the package files');
  process.exit(1);
}
