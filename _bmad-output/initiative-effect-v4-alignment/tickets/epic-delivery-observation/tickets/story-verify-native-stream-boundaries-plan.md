---
title: "Verify native stream boundaries"
type: chore
ticket: 3
created: '2026-11-20'
status: done
baseline_revision: 5df2af0bdbb4d56677343abc540ec7b520ad8c5c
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

**Problem:** A callback-to-stream bridge can change observable order, timing and cleanup.

**Approach:** Prototype `Stream.callback` beside the existing Observable and Callback adapters. Check registration bursts, raw failure values, completion, re-entry and stop. Check the native Stream runner and its flow-control boundary.

</intent-contract>

## Implementation Notes

The published actor package already has the required native path through `fromStream`. This story compares its use at a foreign callback boundary. Capture the comparison as a strict executable probe so a future adapter can rerun it against both supported Effect versions.

The comparison delivered 250 registration values in order before the terminal outcome. Completion preserved the terminal state. Failure preserved the raw error object. The native and prototype Observable adapters each released an active subscription once on stop. Both skipped unsubscribe after a source terminal signal.

The callback prototype moved listener work across the return from the foreign call. The existing adapter ran listener 1, nested listener 2, the nested return, and the foreign return in that order. The prototype ran the foreign return, listener 1, the nested return, and listener 2. Both adapters released once and discarded the late emission.

A native Stream ran the blocked consumer one item at a time. Two values filled the bounded buffer. A third synchronous offer returned false. An effectful offer waited for capacity and all values reached the consumer in order. Keep the existing `Stream.runForEach` boundary and keep buffering choices at the source. Holding the actor observer left only value zero visible. The source drained its three later values while the actor waited. After release, the actor processed all four values in order and reached done.

## Plan Change Log

## Review Triage Log

### 2026-11-20 — Review pass

- Verdicts: four findings. Four medium.
- `[medium] [patch]` The source owned the prototype terminal flag. Moved that flag into the prototype handlers and checked both terminal outcomes.
- `[medium] [patch]` The late offers lacked a strong assertion. Checked terminal snapshot identity and context. Required the prototype queues to reject late offers and gave the callbacks a scheduler turn.
- `[medium] [patch]` Only the source queue faced a blocked consumer. Added a real Stream actor case with a held observer and a proof that the source finished before the actor resumed.
- `[medium] [patch]` Empty extraction could pass. Made the extraction fail for an empty block and enabled pipeline error propagation.

Both peers passed the four repairs. The unchanged conformance files passed 177 tests.

## Verification

Run the [prototype](../native-stream-prototype.md) against the built package on Effect 4.1.4. Extract its JavaScript and execute it from an isolated package with Effect 4.0.0 and the same runtime source. Expect ten records and no failed assertions on either peer.

Run from `packages/core`.

```sh
pnpm exec vitest run --maxWorkers=2 test/actors.test.ts test/verify/verify-xstate-5-33-2-port-{C7,C8,C9,COV-2}.spec.ts
```

Expect the callback, Observable and Stream conformance and release tests to pass.

## Auto Run Result

Keep the foreign Observable and Callback adapters and the scoped native Stream adapter. The prototype preserved order, raw errors and release. It moved the callback's synchronous and nested listener work across the caller's return. The existing adapter preserves that order. The bounded source queue controls its own capacity. The actor mailbox consumes events independently.

Added a reproducible prototype and retained the existing conformance suite. No package source changed in this story. Both supported peers produced ten passing assertion-backed records. The five focused files passed 177 tests.
