---
title: "Verify retries and deadlines"
type: chore
ticket: 2
created: '2026-11-20'
status: in-progress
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
- The agent claims a delivery and starts its worker without interruption. COV-2 and CONC-3 verify that a tool call at the deadline cannot move the machine and that an accepted delivery finishes when it crosses the deadline. The tie case runs 50 seeds.

## Plan Change Log

## Review Triage Log

## Verification

- From `packages/core`, `pnpm test:coverage --maxWorkers=2` ran the cases above on the repaired timer baseline. C24 passed 9, C10b passed 5, P9 passed 14, COV-2 passed 109 and CONC-3 passed 4. The run passed all 4,058 tests. The next timer patch changes handle registration and cancellation. These scoped retry and deadline checks use the existing Effect sleep and direct delivery rules.
- On each compiled package, `node --input-type=module < /tmp/effect-alignment-review-probes/retry-peer-smoke.mjs` passed. It observed three attempts and output `42` on success, the last original failure on exhaustion, no later attempt after stop, and one interruption of running work.
- On each compiled package, `node --input-type=module < /tmp/effect-alignment-review-probes/waitfor-peer-smoke.mjs` passed. It found the current match once, retained abort reasons, removed listeners once, and returned `Timeout of 100 ms exceeded` at the expected time.
- The compiled probes ran on Effect 4.1.4 and the isolated Effect 4.0.0 build at `/tmp/effect-timer-peer-floor.GQ6W6Z`. The `fromEffect.ts`, `waitFor.ts`, and `fromAgent.ts` blobs were `2de883f528b430a2bfe754596180f5fba8d75a68`, `8c41a1497653ca54ac932ea9ef670ad66e784172`, and `578fbdde3265f02e17f7f4265fc0dd91a1bac4ee`.
