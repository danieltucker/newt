import { defineConfig } from 'vitest/config';

// A coverage pass scoped to the files the security model is made of.
//
// ── Why a separate config ──
// The main suite (`npm test`) runs without coverage because instrumenting
// every file roughly doubles its runtime for numbers nobody reads. But the
// security libs are different: safeFetch, the SSRF gate, visibility, rate
// limiting, trust, escaping and the auth middleware are where a deleted branch
// silently weakens the app, and their tests are the only thing standing
// between a refactor and a hole. This config runs the same tests with v8
// coverage over just those files and fails when the floor drops below it.
//
// The thresholds below are calibrated to the suite as of v2.0.0 with a small
// margin: they are meant to catch "the tests for this file went away", not to
// police every uncovered line. When a threshold bites, the right response is
// usually to write the missing test, not to lower the number - and if a number
// must move, move it in this file with a reason in the PR, so CI history shows
// the moment the floor changed.
//
//   npm run test:sec-coverage --workspace=server

export default defineConfig({
  test: {
    // Same tests as the default run (vitest's default include is the same
    // glob); stated here so the coverage pass can't drift from `npm test`.
    include: ['src/**/*.test.ts'],
    coverage: {
      enabled: true,
      provider: 'v8',
      reporter: ['text-summary', 'text'],
      // The security model's mechanical core (CLAUDE.md, Security model).
      include: [
        'src/lib/safeFetch.ts',        // the one permitted outbound fetch
        'src/lib/isSafeUrl.ts',        // SSRF gate: redirects, private ranges, pinning
        'src/lib/blocks.ts',           // mutual blocks
        'src/lib/commentVisibility.ts',// comment visibility tiers
        'src/lib/rateLimit.ts',        // per-user and per-IP limiters
        'src/lib/trust.ts',            // throughput scales with trust level
        'src/lib/htmlEscape.ts',       // server-rendered escaping
        'src/middleware/auth.ts',      // requireAuth / optionalAuth / requireAdmin
      ],
      thresholds: {
        // Calibrated 2026-12-07 against the v2.0.0 suite, which measured
        // 88.3% statements / 85.1% branches / 97.7% functions / 93.2% lines
        // across these files. The floors sit a few points under that: ordinary
        // churn doesn't trip them, but deleting any single file's tests does
        // (checked: removing one file's coverage drops the aggregate below at
        // least one floor). Note the table hides fully-covered files
        // (vitest's skipFull default) - htmlEscape.ts and commentVisibility.ts
        // are at 100% and simply don't print.
        //
        // When a floor bites, the right response is usually to write the
        // missing test, not to lower the number - and if a number must move,
        // move it here with a reason in the PR, so CI history shows the moment
        // the floor changed.
        statements: 84,
        branches: 80,
        functions: 90,
        lines: 88,
      },
    },
  },
});
