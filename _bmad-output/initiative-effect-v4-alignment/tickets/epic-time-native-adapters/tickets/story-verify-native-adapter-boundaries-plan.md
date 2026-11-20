---
title: "Verify native adapter boundaries"
type: chore
ticket: 3
created: '2026-11-20'
status: done
baseline_revision: 4b4c39a287d09aaae198817b13ec2c7b27f2dd08
route: oneshot
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - _bmad-output/initiative-effect-v4-alignment/tickets/epic-time-native-adapters/tickets/story-verify-native-adapter-boundaries.md
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** A native adapter refactor can change when a foreign call runs, what error reaches its observer, or how the actor releases resources.

**Approach:** Verify the current Promise, callback, Observable, reducer and guard boundaries. Compare the existing direct signal candidate against those contracts and retain the current implementation if the candidate changes the observed result.

</intent-contract>

## Implementation Notes

- The Promise adapter runs its factory synchronously and forks the work that waits for settlement. A synchronous factory throw preserves the input. A rejection follows the normal settlement transition and clears the input.
- The earlier direct `Effect.tryPromise(signal => ...)` comparison retained the error but cleared the input on a synchronous throw, unlike the current adapter. Retain the controller and current factory boundary. The current peer comparison also sees one abort for a pending Promise, no abort for a settled Promise, an inline emission and the original parent error.
- The upstream actor, invoke and emit cases cover synchronous registration, callback re-entry, stop filtering, terminal error and release. COV-2 covers callback and Observable stop paths. Keep the generic outbox self-close case with story 4.5.
- C9, A7 and CONF-6 verify direct reducer emission and scope member behavior. COV-2 now checks the work prefix, joined external send, re-entry order and stop waiting for the active macrostep. Its existing direct interruption case verifies cancellation of unfinished work.
- A11 and `test/actions.test.ts` verify both synchronous boolean results from `enqueueActions.check`. The upstream actions rewrite checks guard invocation. The guards rewrite verifies selection and guard errors.
- C8 checks exactly one unsubscribe when stopping an active Observable. It checks no unsubscribe after completion or error. C7 checks callback disposer counts and the raw callback error.

## Plan Change Log

## Review Triage Log

### 2026-11-20 — Quick review

- verdicts: 3 findings — high 0, medium 0, low 3, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` The upstream actions tests verify invocation. Cite A11 and the package action tests for the boolean return.
  - `[low]` `[patch]` Source-driven termination releases the Observable without an unsubscribe call. Define cleanup for an active stop and cite C8.
  - `[low]` `[patch]` The timing probe reports results without asserting them. Record its exact fields below for both peer runs.

## Verification

- From `packages/core`, `CI=true pnpm exec vitest run test/verify/verify-xstate-5-33-2-port-COV-2.spec.ts` passed 110 cases, including the two integrated reducer paths.
- `CI=true pnpm exec vitest run --config vitest.upstream.config.ts test/upstream/{actor,invoke,emit,errors,guards,transition}.test.ts` passed 234 cases. The same command for `test/upstream/actions.test.ts` passed 134.
- `pnpm test:coverage --maxWorkers=2` passed 4,062 tests on the same runtime before the new test. Included results were CONC-3 (4), C7 (13), C8 (12), C9 (10), A7 (10), A11 (15), CONF-6 (496) and `test/actions.test.ts` (30).
- `pnpm exec tsc -p tsconfig.test.green.json --noEmit`, targeted ESLint and strict language diagnostics passed on the new reducer regression.
- Build with `pnpm build` for Effect 4.1.4. Copy `src`, `package.json`, `tsconfig.json` and `tsconfig.build.json` into an isolated package with Effect 4.0.0 and TypeScript 6.0.3. Run `./node_modules/.bin/tsc -p tsconfig.build.json`. Reuse the verified isolated build at `/tmp/effect-timer-peer-floor.GQ6W6Z` for the unchanged adapter paths.
- From each compiled package root, `node --input-type=module < /tmp/effect-alignment-review-probes/promise-signal-evaluation.mjs` passed the current boundary cases described above. `node --input-type=module < /tmp/effect-stop-review.DCLhZq/promise-native-boundary.mjs` passed on both peers and returned `{"order":["before-start","factory-enter","listener","factory-return","after-start"],"rawParentError":true}`. Its SHA-256 is `fb16c449caa7a8e9038a09dc4a1b6adca6a1dd786d00d777907a5d2003709d84`.
- The first probe, SHA-256 `17e4629d0b6949b2030086c9ed9a5cd3c41c3c7e70771e7070559a5f82b4e8cb`, produced identical fields on each peer. Its synchronous throw reached `status: error`, `errorSame: true`, and `inputKept: true`. Its rejection reached `status: error`, `errorSame: true`, and `inputCleared: true`. Its pending factory ran between start markers and recorded one abort. The settled actor returned `output: 11` and `aborted: false`.

## Auto Run Result

The earlier direct signal candidate changes the input on synchronous factory failure. Keep the current Promise controller and factory boundary. Both peers preserved inline emission and the raw parent error. The adapter and guard checks passed, including the added reducer join and re-entry test. The three review items clarified evidence and kept the existing Observable terminal policy.
