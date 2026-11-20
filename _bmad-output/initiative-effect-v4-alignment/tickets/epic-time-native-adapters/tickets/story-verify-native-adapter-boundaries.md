---
id: 3
type: story
title: "Verify native adapter boundaries"
parent: epic-time-native-adapters
covers: [R36, R37]
after: [2]
refined: true
hitl: false
risk: high
---

# Verify native adapter boundaries

## Description

Promise and callback boundary tests and comparisons preserve synchronous behavior; callback compatibility refactors wait for the Stream.callback prototype.

## Requirements

1. **Preserve Promise factory timing** (R36)
   **Given** an active Promise actor with an input
   **When** it starts
   **Then** the factory runs before start returns.
   **And** a synchronous factory defect leaves the input and original error in the actor snapshot.
   **And** an ordinary Promise rejection clears the input and keeps the original error.

2. **Preserve Promise cancellation** (R36)
   **Given** a Promise actor has started
   **When** it stops
   **Then** a pending factory receives one abort and a settled factory receives none.

3. **Preserve foreign adapter order** (R37)
   **Given** a callback or Observable delivers events during registration or re-enters a parent callback
   **When** the actor starts and the source delivers a burst
   **Then** the target sees events in source order and a terminal error keeps its original value.
   **And** termination releases the subscription or callback disposer once.

4. **Preserve reducer and guard boundaries** (R37)
   **Given** a reducer performs Effect work or the machine evaluates guards that return synchronously
   **When** the event is sent
   **Then** the reducer result commits before the external send returns, and stopping interrupts unfinished scoped work.
   **And** the machine takes the transition that the guard result selects.

Verify: Run COV-2, CONC-3 and the actor, invoke, emit, errors, guards and transition rewrites. Run the Promise timing and abort comparison on Effect 4.0.0 and 4.1.4. Record the exact commands and expected results in the plan.

## Boundaries

- Preserve the callback, Observable, Promise and reducer APIs and their captured services.
- Story 4.3 owns the `Stream.callback` experiment. Story 4.5 owns the generic outbox, including direct self-closure of a callback's owner.

## References

- parent — _bmad-output/initiative-effect-v4-alignment/tickets/epic-time-native-adapters/epic-time-native-adapters.md, Requirements and Notes.

## Notes

- Risk: High. Moving a foreign call across a scope or scheduling boundary can change its payload, order or cleanup.
- Extra check: Verify that a rejected Promise reaches its parent through the actor error event.
- Decision: 2026-11-20 — Retain the current Promise factory boundary unless a candidate passes all four Promise outcomes. The existing direct `tryPromise` signal candidate clears the input after a synchronous throw. Both peer versions reproduce the difference.
