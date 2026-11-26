---
title: "Verify retries and deadlines"
type: chore
ticket: 2
created: '2026-11-20'
status: done
baseline_revision: 99d9cdcdc32f94ee57537fccf5367cd4c0885a92
route: oneshot
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context: []
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** Changes to actor lifecycles can alter the visible retry, wait, and deadline behavior.

**Approach:** Use the existing deterministic tests and peer probes to verify R30 and R31. Retain the current implementations if the required checks pass.

</intent-contract>

## Implementation Notes

- `fromEffectRetry` delegates to `Effect.retry` inside the scoped adapter. C24 observes the child as active before and during retries, then sees exactly one parent outcome. It checks the last error payload and cancellation while the retry sleeps. C10b checks that a retry schedule can read a captured service.
- `waitFor` checks the abort signal and held snapshot first. It races the stream with an Effect-clock timeout and releases the signal listener. P9 covers fast match, early and late abort, cancellation, stop, completion, exact error and timeout text.
- The agent claims a delivery and starts its worker without interruption. COV-2 verifies that a tool call at the deadline cannot move the machine and that an accepted delivery finishes when it crosses the deadline. The tie case runs 50 seeds. The standalone CONC-3 verifies re-entry and stop.

## Plan Change Log

## Review Triage Log

### 2026-11-20 — Quick review

- verdicts: 3 findings — high 0, medium 2, low 1, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` The first proof covered the retry adapter without a statechart-owned delay. C24 now checks the visible retry state, timer ID and cancellation on exit.
  - `[medium]` `[patch]` The first proof tested match and finite timeout separately. P9 now suspends the timeout at the deadline and exercises each winner.
  - `[low]` `[patch]` The deadline cases live in COV-2. The standalone CONC-3 covers re-entry and stop. The implementation notes cite each role.

## Verification

- From `packages/core`, `pnpm test:coverage --maxWorkers=2` passed all 4,062 tests before the two added regressions. C24 passed 9, C10b passed 5, P9 passed 14, COV-2 passed 109, and CONC-3 passed 4.
- `CI=true pnpm exec vitest run test/verify/verify-xstate-5-33-2-port-C24.spec.ts` passed 10 cases. The new case uses SimulatedClock and observes the `retry` ID and the absence of a third attempt after exit.
- `CI=true pnpm exec vitest run test/verify/verify-xstate-5-33-2-port-P9.spec.ts` passed 15 cases. At the alarm boundary the result was the matching snapshot or the exact timeout. The timeout branch released the predicate before the later snapshot.
- `pnpm exec tsc -p tsconfig.test.green.json --noEmit` and targeted ESLint passed on the added tests.
- On each compiled package, `node --input-type=module < /tmp/effect-alignment-review-probes/retry-peer-smoke.mjs` passed. It observed three attempts and output `42` on success, the last original failure on exhaustion, no later attempt after stop, and one interruption of running work.
- On each compiled package, `node --input-type=module < /tmp/effect-alignment-review-probes/waitfor-peer-smoke.mjs` passed. It found the current match once, retained abort reasons, removed listeners once, and returned `Timeout of 100 ms exceeded` at the expected time.
- The compiled probes ran on Effect 4.1.4 and the isolated Effect 4.0.0 build at `/tmp/effect-timer-peer-floor.GQ6W6Z`. The `fromEffect.ts`, `waitFor.ts`, and `fromAgent.ts` blobs were `2de883f528b430a2bfe754596180f5fba8d75a68`, `8c41a1497653ca54ac932ea9ef670ad66e784172`, and `578fbdde3265f02e17f7f4265fc0dd91a1bac4ee`.

## Auto Run Result

Retain the scoped retry, actor wait, and agent delivery claim. C24 checks the visible distinction between the custom retry policy and the statechart timer. P9 checks both wait outcomes at the deadline. The existing agent tests cover the exact-time refusal and an accepted delivery that crosses the deadline. The updated checks resolve the three review items.
