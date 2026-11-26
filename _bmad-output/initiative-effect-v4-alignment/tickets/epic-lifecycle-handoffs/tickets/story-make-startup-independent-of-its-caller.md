---
id: 1
type: story
title: "Make startup independent of its caller"
parent: epic-lifecycle-handoffs
covers: [R10, R11]
after: []
refined: true
hitl: false
risk: high
---

# Make startup independent of its caller

## Description

The actor owns one startup operation even when a caller is interrupted.

## Requirements

1. **Caller interruption** (R10, R11)
   **Given** an actor with an open owner scope, a queued send and custom startup paused at a latch
   **When** the caller that started it is interrupted and the latch is released
   **Then** actor-owned startup finishes once and the mailbox processes a queued send
   **And** the interrupted caller does not cancel the actor's startup.

2. **Concurrent starts and queued messages** (R10, R11)
   **Given** startup is paused and a second external caller starts the same actor
   **When** startup is released
   **Then** the startup logic runs at most once and each non-interrupted external caller waits for the initial startup barrier
   **And** messages queued before startup are delivered in their existing order.

3. **Explicit stop during startup** (R10, R11)
   **Given** startup and an external send are pending
   **When** the actor is explicitly stopped before startup completes
   **Then** startup is cancelled, pending starts and sends return, and the actor reaches its existing terminal state
   **And** no later startup step registers, updates or installs a mailbox for the terminated actor.

4. **Owner closure during startup** (R10, R11)
   **Given** an actor and any child resources are owned by a scope and startup is pending
   **When** the owner scope closes
   **Then** the startup operation ends, its waiters return and child resources are released once
   **And** the terminal actor is unregistered.

5. **Re-entry and ordering** (R11)
   **Given** actor processing starts or addresses a child during a macrostep
   **When** startup is already in progress or deferred
   **Then** the parent macrostep completes without waiting on itself
   **And** initial updates and deferred child starts retain their documented order.

6. **Startup failure** (R10, R11)
   **Given** user startup fails with an error or interrupts itself
   **When** the startup operation exits
   **Then** a failure publishes an error snapshot with the original error
   **And** self-interruption returns an interruption-only exit to the starting caller
   **And** no caller or send remains stranded without a mailbox or terminal signal.

7. **Handoff races** (R10, R11)
   **Given** startup has claimed the actor or is about to install its mailbox
   **When** the calling fiber is interrupted at either handoff
   **Then** actor-owned startup reaches a working mailbox or owner termination releases every waiter.

Verify: Run `CI=true pnpm exec vitest run test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts` from `packages/core`. Add deterministic latch tests for each race. Run the relevant actor, spawn and invocation conformance checks. Check each new Effect API on the peer floor and development version.

## Boundaries

- Preserve the public API, scoped actor tree, mailbox order and XState compatibility decisions.
- Keep caller waits and custom startup interruptible. Protect only the ownership handoff and cleanup registration.
- Leave cleanup-defect handling and emissions simplification to the following stories.

## References

- parent — _bmad-output/initiative-effect-v4-alignment/tickets/epic-lifecycle-handoffs/epic-lifecycle-handoffs.md, Requirements

## Notes

- Risk: High, because a startup race can strand every later send to the actor.
- Extra check: Race owner-scope closure with worker installation and verify that a never-started worker still releases all waiters.
