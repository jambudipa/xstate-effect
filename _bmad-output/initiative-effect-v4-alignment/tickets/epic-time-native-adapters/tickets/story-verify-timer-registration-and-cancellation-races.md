---
id: 1
type: story
title: "Verify timer registration and cancellation races"
parent: epic-time-native-adapters
covers: [R27, R28, R29]
after: [epic-emissions]
refined: true
hitl: false
risk: high
---

# Verify timer registration and cancellation races

## Description

Timer dispatch preserves the order and cancellation behavior of both supported clocks. A fired or canceled event leaves no stale logical record.

## Requirements

1. **Register before dispatch** (R28)
   **Given** an Effect timer or foreign clock can dispatch while registration is still in progress
   **When** the clock fires the event
   **Then** the actor receives it once and the scheduler does not retain a record for it.

2. **Cancel during registration** (R28, R29)
   **Given** the source cancels a logical ID while a foreign clock is still returning its handle
   **When** the clock finishes registration
   **Then** the canceled record stays absent.
   **And** if the clock later invokes the callback, the target receives the event once.

3. **Keep logical timer order** (R27, R29)
   **Given** two timers share a deadline or a logical ID
   **When** the clock advances
   **Then** timers at the same deadline arrive in registration order.
   **And** two timers with one ID both arrive unless cancellation removes the current handle before either fires.
   **And** canceling that ID before either fires leaves only the earlier delivery.
   **And** once the earlier callback removes the shared record, a later cancel on that ID leaves the later delivery eligible.

4. **Stop and restore** (R27, R28)
   **Given** a source has one pending timer with a known handle
   **When** the source stops before dispatch
   **Then** the live target receives no event from that timer.
   **And** the scheduler has no pending record for the stopped source.
   **And** in the restore case, the persisted time and destination resume the event once after the remaining delay, then the record is absent.

5. **Keep callbacks owned** (R27, R28)
   **Given** an actor's owner stays open after the creator's scheduler stops accepting tasks
   **When** a foreign clock fires a registered timer and the delivery yields
   **Then** the target receives the event and owner closure returns while the creator's scheduler stays closed.
   **And** the clock callback retains the service value captured when the actor was created.
   **And** a callback with no suspension still reports the delivery to inspection before it returns.

Verify: Use TestClock and SimulatedClock. Run COV-1, A4, P4, P11 and P11c, and the upstream `after`, `clock`, `order`, `rehydration` and `system` tests. Record the exact commands and results in the plan. Build and run the controlled probes on Effect 4.0.0 and 4.1.4.

## Boundaries

- Preserve the public timer API, persisted event fields, duplicate-ID delivery, latest-ID cancellation and the simulated delivery barrier.
- Preserve the behavior of the generic callback outbox. The timer bridge must remain owned by the root system.
- Keep the development dependency pin and the peer range.

## References

- parent — _bmad-output/initiative-effect-v4-alignment/tickets/epic-time-native-adapters/epic-time-native-adapters.md, Requirements and Notes.
- architecture — _bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md, AD-6.

## Notes

- Risk: High. A stale record can replay a fired event after restore. A lost timer callback can keep an actor from reaching its next state.
- Extra check: If a native clock throws during registration, the scheduler retains only the records that existed before that failed attempt, subject to any intervening delivery or cancellation.
- Decision: 2026-11-20 — Preserve the pinned XState order for a foreign clock that calls cancel inside `setTimeout`. The logical record goes away immediately. A later callback can still execute when that cancellation does not have a physical handle. Preserve shared logical-key deletion when either duplicate timer fires.
