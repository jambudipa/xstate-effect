---
type: epic
title: Actor execution and child ownership
parent: initiative-effect-v4-alignment
covers: ["R1", "R2", "R3", "R4", "R5", "R6", "R9", "R14", "R32", "R47", "R48"]
sources: [_bmad-output/initiative-effect-v4-alignment/initiative-effect-v4-alignment.md]
companions: [_bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md, _bmad-output/initiative-effect-v4-alignment/requirements.md]
after: ["epic-delivery-observation"]
refined: true
risk: high
status: done
---

# Actor execution and child ownership

## Description

Spawn, invoke, restoration and actor work retain their scoped ownership and ordered execution after the lifecycle and delivery fixes.

## Outcome

The package behavior and its checks meet the owned initiative requirements without changing documented compatibility.

## Requirements

- R1 (parent R1): Allocate spawn references synchronously and build children in request order. Verify: Check spawn ID, input, registry and same-macrostep ordering.
- R2 (parent R2): Keep spawnChild startup deferred until the parent update. Verify: Check later actions can address or stop the child in the same macrostep.
- R3 (parent R3): Bind each invocation to state entry, exit and re-entry without adding unnecessary state scopes. Verify: Check invocation re-entry and resource cleanup.
- R4 (parent R4): Preserve the distinct ownership, service, registry, validation and start rules of direct parent creation, restore and explicit spawn. Verify: Test each path, including restore order and the closed-parent fallback.
- R5 (parent R5): Keep mailbox, actor work and subscriber ownership separate while independent child work overlaps. Verify: Use two invoked children and latches; check state exit releases both and subscriber-scope closure ends observation while the actor stays alive.
- R6 (parent R6): Use caller-owned child forks only for bounded work that ends with the calling fiber. Verify: Inspect fork ownership and test caller interruption.
- R9 (parent R9): Allow bounded concurrency for independent work, with a shared permit limit for a constrained service used by multiple actors, while retaining macrostep and publication order. Verify: Check child overlap, shared limits and upstream parallel-region ordering.
- R14 (parent R14): Keep statechart cleanup sequential and bracket adapter and abort resources; allow parallel finalizers only for independent unordered resources. Verify: Check cleanup order and callback, Observable and abort-listener release.
- R32 (parent R32): Protect ownership and commit handoffs without silently changing partial macrostep semantics. Verify: Test blocked action and invoked-effect interruption; record proposed contract changes first.
- R47 (parent R47): Use forkIn for explicit owners and forkScoped for the current owner; preserve immediate execution prefixes where ordering depends on them. Verify: Inspect scoped fork ownership and test interruption and delivery order.
- R48 (parent R48): Reserve detached fibers for application owners with an explicit shutdown policy. Verify: Inspect actor, timer and adapter work for detached fibers.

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
| R1 | Retained | Spawn identity, input, registry and order passed A9, COV-1 and upstream spawn. [Verification](tickets/story-verify-child-lifetimes-and-start-order-plan.md#auto-run-result) |
| R2 | Retained | A9, A10 and COV-1 preserved deferred starts and same-macrostep address and stop. [Verification](tickets/story-verify-child-lifetimes-and-start-order-plan.md#auto-run-result) |
| R3 | Retained | C3, C4, C2 and upstream invoke preserved entry, re-entry and resource release. [Verification](tickets/story-verify-child-lifetimes-and-start-order-plan.md#auto-run-result) |
| R4 | Applied | The child guard skips a revoked write and compensates a late legacy write before snapshot initialization. Checked both peers and two-child restore order. [Verification](tickets/story-verify-child-lifetimes-and-start-order-plan.md#auto-run-result) |
| R5 | Retained | Both children work concurrently and release on state exit. C17 verifies independent subscriber scope. [Verification](tickets/story-verify-child-lifetimes-and-start-order-plan.md#auto-run-result) |
| R6 | Applied | Matching copies release a stopping caller without changing ownership of the target startup. Direct and joined re-entry remain valid. [Verification](tickets/story-verify-fork-and-macrostep-ownership-plan.md#auto-run-result) |
| R9 | Retained | Shared permits constrain both children and release after cancellation. Parallel conformance passed. [Verification](tickets/story-verify-child-lifetimes-and-start-order-plan.md#auto-run-result) |
| R14 | Retained | C2 verifies the exit, child cleanup and observer order. C7, C8 and P9 cover remaining adapter and listener release. [Verification](tickets/story-verify-child-lifetimes-and-start-order-plan.md#auto-run-result) |
| R32 | Retained | A held parent action commits. Stop waits for the invoked Effect to finish cleanup. [Verification](tickets/story-verify-fork-and-macrostep-ownership-plan.md#auto-run-result) |
| R47 | Retained | Mailbox, startup, adapter and observer workers keep their explicit scopes. The application coordinator and supervised request wait independently. [Verification](tickets/story-verify-fork-and-macrostep-ownership-plan.md#auto-run-result) |
| R48 | Retained | The inspection traced every runtime fork to its actor, system, subscriber or bounded operation. [Verification](tickets/story-verify-fork-and-macrostep-ownership-plan.md#auto-run-result) |

## Closure

The closure review traced all 11 outcomes to two completed stories. The package passed 4,078 tests in 160 files, with 98.42% lines and 95.41% branches. Both supported Effect peers passed the compiled checks.

A legacy registry controls visibility inside its own write. The updated child removes its entry before snapshot initialization. A mixed-version startup wait can still last until the target startup releases. The updated stop notification applies when both copies support it.

## Notes

- Decision: 2026-11-17 — Verify child lifetimes and start order is the tracer; fork and macrostep ownership follow because both use actor scopes and execution paths.
- Story 5.1 verified the child-side guard against a legacy parent. The old registry still controls visibility during its own write. The guard removes the child before snapshot initialization. [Probe](child-lifetime-verification.md#compiled-probe)
- Story 5.2 verified direct and joined re-entry, inherited raw forks, and independent coordinator and supervisor completion. Matching updated copies release a held startup wait when the caller stops. [Compiled comparison](fork-and-macrostep-verification.md#compiled-probes)
