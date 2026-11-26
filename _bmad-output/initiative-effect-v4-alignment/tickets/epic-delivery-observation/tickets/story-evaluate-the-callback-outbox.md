---
id: 5
type: story
title: "Evaluate the callback outbox"
parent: epic-delivery-observation
covers: [R38]
after: [1, 3, 4]
refined: true
hitl: false
risk: high
---

# Evaluate the callback outbox

## Description

Use the delivery benchmark and the scoped runner comparison to select the outbox queue. Preserve callback timing and scope ownership.

## Requirements

- See R38 in the parent epic.

## Acceptance criteria

1. **Synchronous prefix and FIFO** (R38)
   **Given** a foreign caller posts to an idle outbox
   **When** the first delivery suspends and the caller posts a burst
   **Then** the first delivery starts before its post returns
   **And** the held burst drains in post order when the first delivery resumes.
2. **Nested delivery and failure isolation** (R38)
   **Given** the active delivery posts another callback to the same outbox
   **When** the nested callback defects after its synchronous prefix
   **Then** that prefix runs before the nested post returns
   **And** the next queued delivery still runs.
3. **Independent close** (R38)
   **Given** active and nested deliveries are suspended with queued work
   **When** an independent owner closes the scope
   **Then** both interruptions complete before close returns
   **And** queued and later posts run no delivery.
4. **Owner-close comparison** (R38)
   **Given** raw close before and after runner registration and from an actor listener
   **When** the current runner and a direct repair run those three cases
   **Then** their traces show which closes finish, which continuations survive, and which finalizers wait
   **And** the supervised request accepts inside the listener and completes independently after actor cleanup, while the interrupted listener releases its resources.
5. **Queue decision** (R38)
   **Given** the same controlled burst, peer, hardware and five repetitions for both queues
   **When** both queues run the burst benchmark and pass criteria 1–3
   **Then** adopt the candidate if the 4,000-post issue time is lower across the observed ranges and drain, heap and cleanup stay comparable
   **And** otherwise retain the existing queue and record the observed trade-off.

## Boundaries

- Preserve public actor, adapter and owner-close APIs.
- Preserve native synchronous prefixes, depth-first re-entry, external FIFO and error isolation.
- Keep the proven scope owner and cleanup order unless the comparison verifies an equivalent replacement.

- Keep `ManagedRuntime` at the application host.

## References

- parent — _bmad-output/initiative-effect-v4-alignment/tickets/epic-delivery-observation/epic-delivery-observation.md, Requirements
- companion — _bmad-output/initiative-effect-v4-alignment/tickets/epic-delivery-observation/scoped-fiber-evaluation.md, Replay
- companion — packages/core/docs/reference/actors/custom-logic.md, makeOwnerCloseRequest

- verification — _bmad-output/initiative-effect-v4-alignment/tickets/epic-delivery-observation/actor-pressure-benchmark.md, controlled burst
- verification — packages/core/scripts/repro-outbox-close.mjs, three raw close cases

## Notes

- A callback can ask to close the actor that owns its delivery. The risk is a cleanup cycle or an unowned fiber. Also replay startup and stop on the minimum Effect peer before closing this story.
- Decision (2026-11-20): Preserve the existing supervised owner-close opt-in per the handover. Use a controlled stop case to prove the callback path.
