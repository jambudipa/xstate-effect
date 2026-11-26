<!-- bmad:context -->
<!-- Verified 2026-11-26 against 0c0cd45e. Managed by bmad-project-context; edits inside this block are replaced on refresh. Keep anything you want preserved outside the markers. -->

## @jambudipa/xstate-effect

An Effect v4 port of XState 5.33.2, published to npm. TypeScript 6, pnpm 10, Vitest. Design decisions live in `docs/decisions.md`, upstream deviations in `test/upstream/CONFORMANCE.md`, and reader docs under `docs/`.

## Policy

- Never run `pnpm clean`, `clean:verbose` or `clean:analyze` unless the owner asks: it starts an agent that edits any file without a prompt.
- Never hand-edit `test/settlement/certificate.ts`: run `pnpm build`, then `node dist/scripts/certify.js scripts/settlement.config.mjs`.
- Never hand-edit `test/upstream/upstream-manifest.json`: rebuild it with `node --experimental-strip-types scripts/upstream/freeze-upstream.ts`.
- Never edit `eslint-rules/effect-rules.mjs` or `eslint-rules/effect-eslint-config.mjs`: they are byte copies of the canonical Effect lint bundle; change the canonical bundle instead.

## Where things are

- Module layout: `src/README.md`; each source folder has its own `README.md`.
- Test placement and the COV spec for each source folder: `../docs/testing.md`.

## Running and verifying

- Run every pnpm command in `packages/core`; the root `package.json` forwards only test, build, lint, typecheck and clean.
- Iterate with `pnpm test <file>` (about 5 s); the full `pnpm test:coverage` run takes about 90 s.
- Run `pnpm check-docs` after you change a public API or the `effect` version; CI does not run it.
- Run `pnpm check:settlement` only after `pnpm build`, or through `pnpm check`: it runs the built `dist/scripts` bins.

## Known pitfalls

- Regenerate the settlement certificate last on any branch that changes `src/` or a dependency; `pnpm check:settlement` fails until it matches (2ecf761d, 200d0d16).
- Check each behaviour claim in docs or JSDoc against `src/` and upstream before you write it; stated-but-false behaviour was fixed repeatedly (5757ea0e, 6819b3da, 0e08d1ce, 7e8a9e74).

<!-- /bmad:context -->

@README.md
