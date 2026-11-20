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
| R1 | Pending | Pending |
| R2 | Pending | Pending |
| R3 | Pending | Pending |
| R4 | Pending | Pending |
| R5 | Pending | Pending |
| R6 | Pending | Pending |
| R9 | Pending | Pending |
| R14 | Pending | Pending |
| R32 | Pending | Pending |
| R47 | Pending | Pending |
| R48 | Pending | Pending |

## Notes

- Decision: 2026-11-17 — Verify child lifetimes and start order is the tracer; fork and macrostep ownership follow because both use actor scopes and execution paths.
- Follow-up for story 5.2: A start forked into another owner from an actor finalizer inherits the finalizer context and can return before cleanup. The baseline and startup repair both have this behavior. Review the independent-owner contract under R6 and R47 without introducing a finalizer re-entry deadlock. The [startup plan](../epic-lifecycle-handoffs/tickets/story-make-startup-independent-of-its-caller-plan.md) records the probes and the compatibility boundary.
- Follow-up for story 5.2: An independently owned fork of `parent.stop` can inherit the child marker and return while a queued stop still waits for child cleanup. The startup baseline and termination repair both show this behavior. Compare direct re-entry, a joined fork, and an independent fork. The [termination plan](../epic-lifecycle-handoffs/tickets/story-complete-termination-after-cleanup-defects-plan.md) records the paired probe.
- Follow-up for story 5.1: An updated child can register after its owner closes when its parent system comes from the baseline package copy. The baseline parent and child also have the leak. Review the direct-parent registry contract under R4. The [startup plan](../epic-lifecycle-handoffs/tickets/story-make-startup-independent-of-its-caller-plan.md) records the mixed-copy probe and matching-copy repair.
