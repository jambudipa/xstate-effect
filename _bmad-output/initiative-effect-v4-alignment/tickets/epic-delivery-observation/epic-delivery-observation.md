---
type: epic
title: Delivery and observation
parent: initiative-effect-v4-alignment
covers: ["R7", "R8", "R15", "R16", "R17", "R18", "R20", "R21", "R22", "R24", "R25", "R26", "R38"]
sources: [_bmad-output/initiative-effect-v4-alignment/initiative-effect-v4-alignment.md]
companions: [_bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md, _bmad-output/initiative-effect-v4-alignment/requirements.md]
after: ["epic-time-native-adapters"]
refined: true
risk: high
status: done
---

# Delivery and observation

## Description

Measured mailbox and observation choices retain their delivery guarantees after timer and callback race checks.

## Outcome

The package behavior and its checks meet the owned initiative requirements without changing documented compatibility.

## Requirements

- R7 (parent R7): Evaluate a FiberHandle for the mailbox after the startup fix. Verify: Compare interruption, owner closure and ordering against the complete protocol.
- R8 (parent R8): Evaluate a FiberSet for foreign callback fibers and retain actor metadata in the registry. Verify: Compare burst, re-entry, stop and registry behavior before deciding.
- R15 (parent R15): Measure stop latency for blocked macrosteps before changing run-to-completion semantics. Verify: Measure a latch-blocked action and record the invoked-actor alternative.
- R16 (parent R16): Use atomic registry and claim updates and avoid effectful locks across re-entrant user work. Verify: Inspect update paths and test callback and action re-entry.
- R17 (parent R17): Keep Deferred acknowledgements and use fiber await or join according to the required outcome. Verify: Check acknowledgements, interruption and worker failure paths.
- R18 (parent R18): Retain single-cell registry and mailbox updates unless a multi-cell transaction is required. Verify: Review shared-state updates and keep observable work outside retrying transactions.
- R20 (parent R20): Keep an unbounded FIFO mailbox and one consumer without dropping required events while the actor is running. Verify: Test FIFO, recursive sends, actor cycles, lifecycle delivery and termination drops.
- R21 (parent R21): Running external sends wait for their macrostep or release when termination drops their event; pre-start sends enqueue and return, and internal sends do not wait. Verify: Latch a macrostep and check acknowledgement, stop races and actor-cycle progress.
- R22 (parent R22): Keep held snapshots separate from published items and preserve each observation contract. Verify: Check deferred work, initial replay and subscription timing.
- R24 (parent R24): Keep the native stream adapter and prototype Stream.callback before changing callback compatibility. Verify: Compare synchronous bursts, terminal order, errors, re-entry and cleanup.
- R25 (parent R25): Keep stream inputs ordered and place custom flow control at appropriate boundaries. Verify: Check stream order and back pressure and inspect adapter boundaries.
- R26 (parent R26): Measure mailbox, waiter, callback and subscriber pressure plus send and macrostep latency before selecting performance changes. Verify: Record reproducible burst, slow-reader and wide-tree results for latency, entries and memory.

- R38 (parent R38): Compare a scoped runner or queue with the callback outbox and reserve ManagedRuntime for application hosts. Verify: Compare nested enqueue, synchronous prefix, ordering and cleanup.

## Constraints

- Preserve the initiative's public API, persistence, XState and Effect peer-range constraints.
- Follow the adopted architecture decisions and the existing test policy.
- Check any new Effect API at the peer floor and development pin before closing its story.

## Done when

- Each owned requirement has an applied, retained or evaluated outcome with its source, evidence and verification result below.
- The package build includes the verified changes and the relevant coverage and XState conformance checks pass.
- The epic closure review traces each requirement to current implementation or experiment evidence.

## Boundaries

- Own the requirements listed above; neighboring epics own their distinct requirements.
- Preserve the scope, ordering, failure and compatibility rules in the shared architecture.

## References

- parent — _bmad-output/initiative-effect-v4-alignment/initiative-effect-v4-alignment.md, Requirements and Constraints.
- architecture — _bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md, Invariants & Rules.
- requirement ledger — _bmad-output/initiative-effect-v4-alignment/requirements.md.

## Requirement outcomes

| Requirement | Outcome | Evidence and verification |
| --- | --- | --- |
| R7 | Evaluated | The FiberHandle prototype changed runSync stop and stranded child startup and send callers. [Results](tickets/story-evaluate-scoped-fiber-collections-plan.md#auto-run-result) |
| R8 | Evaluated | FiberSet preserved burst and nested order, changed pre-registration interruption and retained the self-close cycle. [Results](tickets/story-evaluate-scoped-fiber-collections-plan.md#auto-run-result) |
| R15 | Evaluated | Retain run-to-completion. A statechart entry action held stop. A scoped invoked Effect interrupted on stop. [Results](tickets/story-measure-queue-pressure-and-stop-latency-plan.md#results) |
| R16 | Retained | Atomic claims and recursive callbacks passed CONC-3 and the COV-1 registration cases. [Verification](tickets/story-verify-mailbox-and-snapshot-contracts-plan.md#auto-run-result) |
| R17 | Retained | Deferred acknowledgements passed held, interrupted, dropped and worker-failure cases in COV-1 and CONC-2. [Verification](tickets/story-verify-mailbox-and-snapshot-contracts-plan.md#auto-run-result) |
| R18 | Retained | Single-cell registry and mailbox updates preserve their boundary. The optimized waiter map remains actor-local. [Verification](tickets/story-verify-mailbox-and-snapshot-contracts-plan.md#auto-run-result) |
| R20 | Retained | FIFO, recursive actor sends, stop drops and lifecycle delivery passed COV-1, CONC-2, CONC-3, A3 and C13b. [Verification](tickets/story-verify-mailbox-and-snapshot-contracts-plan.md#auto-run-result) |
| R21 | Retained | A second held macrostep proved individual acknowledgement. Pre-start and internal delivery passed COV-1 and CONC-2. [Verification](tickets/story-verify-mailbox-and-snapshot-contracts-plan.md#auto-run-result) |
| R22 | Retained | A held deferred effect verified current state, `changes` replay and `subscribe` timing. [Verification](tickets/story-verify-mailbox-and-snapshot-contracts-plan.md#auto-run-result) |
| R24 | Evaluated | The callback stream prototype preserved bursts and terminal outcomes. The existing bridge preserves inline nested delivery. [Results](tickets/story-verify-native-stream-boundaries-plan.md#auto-run-result) |
| R25 | Retained | The bounded source queue and independently draining actor mailbox passed separate flow control probes. [Results](tickets/story-verify-native-stream-boundaries-plan.md#auto-run-result) |
| R26 | Evaluated | Measured waiting sends, slow snapshot and emission readers, callback delivery and a wide actor tree. [Results](tickets/story-measure-queue-pressure-and-stop-latency-plan.md#results) |
| R38 | Evaluated | Adopted the measured FIFO. Kept the runner and verified the independent owner request. [Results](tickets/story-evaluate-the-callback-outbox-plan.md#auto-run-result) |

## Closure

The closure review checked six completed stories, 13 requirement outcomes, 43 local links and all three benchmark datasets. The current package passed 4,068 tests, with 98.42% lines and 95.44% branches. The compiled checks passed on Effect 4.0.0 and 4.1.4. The actor execution epic owns the older-parent and independent-fork cases.

## Notes

- Decision: 2026-11-17 — Measure queue pressure and stop latency is the tracer; the stream prototype precedes fiber collection changes, and both follow measurement.
- Decision: 2026-11-17 — Compare outbox replacements after pressure measurement; prototype Stream.callback before refactoring compatibility adapters.
- Evidence: See the initiative Notes for the re-entrant outbox close probes. Include the direct sequence in the R38 comparison.
- Story 4.5 compared the tracked raw close cases and two direct repairs on both Effect peers. The supported supervised request completes after the disposer and listener interruption. [Recorded comparison](tickets/story-evaluate-the-callback-outbox-plan.md#direct-closure-comparison)
