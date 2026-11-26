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
   **And** a non-suspending listener observes a synchronous factory emission inside that factory call.
   **And** a synchronous factory defect leaves the input and original error in the actor snapshot.
   **And** an ordinary Promise rejection clears the input and keeps the original error.
   **And** an invoked rejection reaches its parent with the same error object.

2. **Preserve Promise cancellation** (R36)
   **Given** a Promise actor has started
   **When** it stops
   **Then** a pending factory receives one abort and a settled factory receives none.

3. **Preserve foreign adapter order** (R37)
   **Given** a native actor starts a callback or Observable
   **When** the source delivers during registration or while a parent callback re-enters
   **Then** the target sees events in source order.
   **And** a thrown callback reaches the parent with the original error.
   **And** an Observable supplies its values before its completion or original error.
   **And** stopping an active actor invokes the callback disposer or Observable unsubscribe once.
   **And** the Observable that terminates itself needs no unsubscribe afterward.

4. **Preserve reducer and guard boundaries** (R37)
   **Given** a synchronous reducer calls a scope member that starts Effect work
   **When** an event starts a macrostep
   **Then** the work starts inside the call and joins before the macrostep acknowledges the send.
   **And** a callback that re-enters the reducer's actor keeps the event order.
   **And** ordinary stop waits for the active macrostep. Direct interruption of a transition interrupts its unfinished work.

5. **Keep guard checks synchronous** (R37)
   **Given** an enqueued action uses `check` on a guard
   **When** the action calls `check`
   **Then** the action receives the boolean in that call and follows the matching branch.

Verify: Run COV-2, CONC-3, C9, A7 and the actions, actor, invoke, emit, errors, guards and transition rewrites. Include CONF-6 for reducer scope members. Run the Promise timing, emission, parent notification and abort probes from each compiled package root on Effect 4.0.0 and 4.1.4. Record the exact commands and expected results in the plan.

## Boundaries

- Preserve the callback, Observable, Promise and reducer APIs and their captured services.
- Story 4.3 owns the `Stream.callback` experiment. Story 4.5 owns the generic outbox, including direct self-closure of a callback's owner.

## References

- parent — _bmad-output/initiative-effect-v4-alignment/tickets/epic-time-native-adapters/epic-time-native-adapters.md, Requirements and Notes.

## Notes

- Risk: High. Moving a foreign call across a scope or scheduling boundary can change its payload, order or cleanup.
- Extra check: Verify that a rejected Promise reaches its parent through the actor error event.
- Decision: 2026-11-20 — Retain the current Promise factory boundary unless a candidate passes all four Promise outcomes. The existing direct `tryPromise` signal candidate clears the input after a synchronous throw. Both peer versions reproduce the difference.
