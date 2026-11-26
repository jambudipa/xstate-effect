---
id: 1
type: story
title: "Provide measured optional diagnostics"
parent: epic-diagnostics-verification
covers: [R41, R42]
after: [epic-services-data]
refined: true
hitl: false
risk: high
---

# Provide measured optional diagnostics

## Description

An application can enable Effect diagnostics on a root to observe the runtime's lifecycle and pressure. An opted-in root sets the policy for its own system.

## Requirements

1. **Activate within one root system** (R41)
   **Given** two roots that share an application context
   **When** one root enables diagnostics
   **Then** the system records observations for that root and its children
   **And** the default system emits no optional signals and keeps the same actor behavior. The opting application needs no additional Effect service.

2. **Observe lifecycle and pressure** (R41)
   **Given** an opted-in system with queued events, scheduled work and a defective child cleanup
   **When** the events finish, the timers are scheduled or removed, and the actors terminate
   **Then** Effect records lifecycle counts, cleanup failure counts, completed macrostep durations, remaining mailbox depth and pending timer counts
   **And** the pressure observations show a nonempty mailbox and a pending timer. After drain and cancellation the counts reach zero. A telemetry sink defect leaves delivery and terminal publication intact.

3. **Keep signal fields bounded** (R42)
   **Given** actors with different identities and events, context and agent data with distinct sample values
   **When** the optional instrumentation emits observations
   **Then** metrics carry only fixed attributes, and optional cleanup summaries carry actor and session identifiers and a reason count
   **And** the optional signals exclude event, context, agent and cleanup payloads.

Verify: From `packages/core`, run `pnpm exec vitest run --maxWorkers=2 test/verify/verify-xstate-5-33-2-port-{COV-1,COV-4,P4}.spec.ts`. Expect matching delivery and terminal state with and without diagnostics, bounded metric fields and no new required service. Verify the metrics and logs on both Effect versions.

Use the [actor pressure benchmark](../../epic-delivery-observation/actor-pressure-benchmark.md) with `ALIGNMENT_BENCH_WAITERS=1` and five repetitions. Add a harness option to enable diagnostics on the burst root. Expect all queued events to drain in order, and stop to release waiting sends after the hold. Compare baseline, disabled and enabled issue, drain, macrostep and stop times and retained heap.

## Boundaries

- Preserve actor ordering, observer completion, public entry points, persistence formats and the Effect peer range.
- Preserve XState inspection and existing actor error reporting, including full cleanup causes.

## References

- parent — _bmad-output/initiative-effect-v4-alignment/tickets/epic-diagnostics-verification/epic-diagnostics-verification.md, Requirements
- architecture — _bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md, Invariants & Rules

## Notes

- Decision: 2026-11-20 — The audit authorizes an additive root opt-in. Select `diagnostics: true` for its explicit per-system scope.
- Risk: high. A change in the actor or timer hot path can change order or stop latency. Check the held burst and failure paths on exact compiled builds in addition to the regular package tests.
