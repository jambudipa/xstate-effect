---
title: "End emissions through PubSub"
type: refactor
ticket: 1
created: '2026-11-20'
status: in-progress
baseline_revision: 835374d06016ae4c831a6fa8143ca2da415a7b13
route: oneshot
route_source: auto
risk: medium
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
followup_review_recommended: false
context: []
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** The actor tracks emissions termination with a shared flag and a separately published sentinel. The bus already provides an atomic end operation.

**Approach:** End the bus with `PubSub.end` and an `Option.none()` marker. Keep the marker check and the termination call sites. A current reader drains buffered values before it ends. A late reader ends without values. The bus rejects later publishes. This applies to stop, completion, actor error and owner closure.

</intent-contract>

## Implementation Notes

The source change is local to `packages/core/src/Actor.ts`. The COV-1 emission test already exercises stop and done. Extend it to hold the first item while a second item buffers, and exercise the error outcome. The source and regression edits fit the oneshot route.

## Plan Change Log

## Review Triage Log

## Verification

- Run COV-1 and CONC-2 from `packages/core`. Run the `emit`, `actor`, `invoke` and `errors` upstream rewrites.
- Build the source on Effect 4.1.4 and 4.0.0. Run the compiled actor termination probe and a focused emissions drain probe on both versions. Confirm the primitive rejects a publish after end.
- Regenerate the settlement certificate and run the package checks. Run full coverage on the resulting source.
