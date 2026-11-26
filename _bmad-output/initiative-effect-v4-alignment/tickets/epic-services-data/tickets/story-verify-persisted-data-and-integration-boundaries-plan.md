---
title: "Verify persisted data and integration boundaries"
type: chore
ticket: 3
created: '2026-11-20'
status: done
baseline_revision: 1948b0403eaf4c50f74bb5759d4312f7f1646c6f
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

**Problem:** Restoration must preserve the current wire format while rebuilding actor resources and rescheduling timer intent. Application integrations need a separate ownership boundary.

**Approach:** Check schema validation and JSON round trips through the public entry points. Inspect the dependency and export boundary. Preserve the wire format and the local runtime contract.

</intent-contract>

## Implementation Notes

The compiled persistence probe checks event, context, input and output schema failures, typed restore failure, child-reference markers and a delayed event across a JSON snapshot. It stops the original actor before starting the restored actor. The restored timer fires exactly at the remainder of its original delay. COV-1, COV-3, P2, P3, P4, CONF-6 and TD-1 cover existing persistence forms, children and snapshot projection.

The package depends on the supported Effect peer and its development tools. Local scope ownership and in-memory delivery remain the core responsibilities. Cache, request resolvers, storage, transports and durable actors belong to application integrations. A durable adapter would need explicit ordering, delivery and persistence rules.

## Plan Change Log

## Review Triage Log

Quick review found two probe gaps. The probe now requires a child to exist before it checks reference identity. Invalid input and event data now leave valid context if their boundary checks fail to run. The revised probe passed on both exact peers.

## Verification

Reuse the successful `pnpm test:coverage --maxWorkers=2` from `packages/core`. It passed 4,078 tests in 160 files on the current source.

Run the compiled [persistence probe](../services-data-verification.md#persistence) on Effect 4.1.4 and 4.0.0. Expect one error for each schema boundary, a correctly reconnected child reference in the restored snapshot, and exactly one timer delivery at the remaining deadline.

Verify the package manifest, exports and runtime imports. Reuse the passing persistence and XState restoration checks from the full current package gate. The stored format remains unchanged, so the existing golden data applies.

Both peers rejected all four invalid schema inputs and preserved the typed restore cause. The valid JSON round trip reconnected the child marker and preserved the self timer. The restored actor delivered the event once at its remaining deadline. The manifest declares only Effect as a runtime peer. Serena found no direct package imports from the distributed, durable, transport or provider boundaries.

## Auto Run Result

R39 and R40 retain the existing boundaries. Both peers passed the reviewed probe. It distinguishes event and input errors from a context error. It verifies restored child identity, the timer deadline and one delivery. The package retains the existing format. The manifest and source review confirm that the actor core has only the Effect runtime peer.
