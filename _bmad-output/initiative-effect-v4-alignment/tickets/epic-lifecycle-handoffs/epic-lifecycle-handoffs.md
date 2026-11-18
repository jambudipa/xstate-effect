---
type: epic
title: Actor startup and termination
parent: initiative-effect-v4-alignment
covers: ["R10", "R11", "R12", "R13"]
sources: [_bmad-output/initiative-effect-v4-alignment/initiative-effect-v4-alignment.md]
companions: [_bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md, _bmad-output/initiative-effect-v4-alignment/requirements.md]
after: []
refined: true
risk: high
---

# Actor startup and termination

## Description

Actor startup and termination signals remain safe when callers interrupt or cleanup defects.

## Outcome

The package behavior and its checks meet the owned initiative requirements without changing documented compatibility.

## Requirements

- R10 (parent R10): Provide one actor-owned startup operation and shared outcome with interruptible custom work and waits. Verify: Use latches around claim, custom startup and mailbox handoff; interrupt each caller.
- R11 (parent R11): Preserve initial updates, deferred starts, pre-start messages, startup barriers and non-waiting actor-processing calls. Verify: Race a second start, send, stop and owner close; check one start, unregister and child cleanup.
- R12 (parent R12): Complete terminal publication and release waiters after cleanup defects while preserving the actor error and reporting the full cleanup cause. Verify: Test root stop, exit, done, error, scope closure, defective children, readers and pending sends; check each finalizer runs once.
- R13 (parent R13): Preserve cleanup-before-notification and external stop waiting for cleanup. Verify: Control cleanup with a latch and a defect; check order and original failure.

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
| R10 | Pending | Pending |
| R11 | Pending | Pending |
| R12 | Pending | Pending |
| R13 | Pending | Pending |

## Notes

- Decision: 2026-11-17 — Make startup independent of its caller is the tracer; termination follows because both change actor lifetime handoffs.
- Evidence: See the initiative Notes for the callback listener that leaves owner closure pending. Include that path in the termination story.
