---
title: "Evaluate scoped fiber collections"
type: chore
ticket: 4
created: '2026-11-20'
status: done
baseline_revision: 20deaba8c2bd445c6be5c218b23703dd116994c7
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

**Problem:** Scoped fiber collections may replace manual ownership, but the mailbox and callback runners have ordered handoffs and re-entry obligations.

**Approach:** Compile isolated FiberHandle and FiberSet alternatives. Compare the owner transition, synchronous entry, nested callbacks and work under pressure. Adopt a replacement only if it preserves the existing contracts.

</intent-contract>

## Implementation Notes

Use the completed queue-pressure and stream comparisons as the baseline. Keep actors and persistence metadata in the actor registry. A fiber collection represents only running work.

Both candidate source builds passed on Effect 4.1.4 and 4.0.0. The checked probe produced six records for each of the three builds on both peers. The FiberHandle candidate kept the startup latch and scheduler gate. It made the verified synchronous actor workflow return AsyncFiberError. A controlled child start and stop on both supported peers also left the start and send waiting after the child reached stopped. Keep the mailbox's explicit handle and scoped fork.

The FiberSet candidate preserved the inline nested listener and passed the 4,001-value held burst. It interrupted a delivery that closed its owner before the runner could register the fiber. The existing runner allowed that delivery to continue. Both versions waited on a cycle if the delivery yielded before closing its owner. Closing the set still waits for the worker in that case. Keep the existing runner for this story. Carry the two close interleavings forward to 4.5.

The ActorSystem registry remains the source of actor references and persistence metadata. Existing registry assertions passed in COV-1, CONF-6 and full coverage at the preceding runtime revision.

## Plan Change Log

## Review Triage Log

### 2026-11-20 — Review pass

- Verdicts: three findings, all medium.
- `[medium] [patch]` The child race was outside the stable artifact. Added the controlled scheduler and assertions for both waiters and the child status.
- `[medium] [patch]` The artifact did not run nested cleanup. Added inline nested order, independent close, interruption of both deliveries and rejection of queued and late posts.
- `[medium] [patch]` A pre-yield mark could not prove a close attempt. Added the post-yield signal, closed-scope state and delivery exit assertion.

The three modes passed all six checks on Effect 4.1.4 and 4.0.0. The older peer needed a different controlled yield interval.

## Verification

Run the [scoped fiber evaluation](../scoped-fiber-evaluation.md) in a built core package and apply each alternate diff in its own temporary package. Replay the assertions on development Effect 4.1.4 and the exact floor 4.0.0. Expect the synchronous workflow to succeed on the current runtime. Expect the existing callback to deliver its nested value before the foreign call returns. Compare both owner-close interleavings before selecting a runner.

## Auto Run Result

Keep the explicit mailbox handoff and foreign runner. The immediate FiberHandle substitution altered synchronous stop and stranded two callers in the child startup race. The FiberSet substitution changed interruption before runner registration and kept the raw self-close cycle after registration. Preserve the ActorSystem registry and pass the outbox close cases to 4.5.

The two independent source builds and the baseline produced 36 checked records across both peers. Story 4.3 also verified the native nested callback timing. This story changes no package source.
