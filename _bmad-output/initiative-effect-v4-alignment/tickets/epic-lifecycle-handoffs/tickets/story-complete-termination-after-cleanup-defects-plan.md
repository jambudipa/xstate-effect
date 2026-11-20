---
title: "Complete termination after cleanup defects"
type: bugfix
ticket: 2
created: '2026-11-18'
status: in-progress
baseline_revision: a9e2c5616f8eb4ae50ebce160c4edff7adca97da
route: full
route_source: auto
risk: high
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
followup_review_recommended: false
context:
  - _bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** Actor cleanup defects can strand readers and sends. Some terminal notifications and overlapping stops can precede cleanup. A child can request its parent's stop while the parent waits for the child.

**Approach:** Keep one termination claim and one cleanup barrier. Publish terminal outcomes after cleanup on both successful and defective exits. Give readers the initial done snapshot immediately, as the owner selected.

## Boundaries & Constraints

**Always:** Preserve startup handoff, scope ownership, macrostep and child queue order, pre-start snapshots, the actor's original error, and the existing cleanup-order policies.

**Never:** Infer arbitrary wait dependencies from an inherited fiber marker. Avoid detached work, timeouts, changes to the emissions mechanism, and changes to the peer range.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Initially done | Before start, during cleanup, and after cleanup | One immediately visible snapshot per reader. Natural completion waits for cleanup. | Report defective cleanup without changing the snapshot. |
| Runtime done or error | Macrostep or startup reaches a terminal state | Publish the terminal stream and subscriber outcomes and notify the parent after cleanup. Release sends. | Preserve the original actor error and report the full cleanup cause. |
| Stop and owner close | Either claimant holds cleanup at a latch | Independent stops and owner closure wait. Release waiters and publish once. Preserve existing emissions behavior. | Release on a defective close and isolate reporter defects. |
| Re-entry | A closing finalizer stops its actor, or a child asks to stop the parent waiting for it | Break the known dependency and preserve queued event order. | Retain independently supervised stop and close requests. |
| Cleanup waits for a stream | An actor or descendant finalizer needs the actor's state or emissions | Read the snapshot directly, or collect events outside the cleanup dependency. Full external reads still wait for cleanup. | Cancellation and bounded reads control the consumer, independent of actor termination. |

</intent-contract>

## Code Map

- `packages/core/src/Actor.ts` — reuse `finish`, `closeLifetime`, `ended` and the existing lifetime handoff. Only the fiber that executes the claimed finalizers can see the full cleanup cause. The recursive stop finalizer must hand publication back to the closer instead of joining itself.
- `packages/core/src/Actor.ts` — separate terminal claims in `enterDone` and `enterError` from delivery. Audit `update`, `failWith`, `processStop`, terminal startup and the parent relay. Keep the held snapshot separate from the observation signal. End `changes` from its existing last item.
- `packages/core/src/Actor.ts` — audit `stopActor` and `stopAfterQueued` together. Reuse startup and closing ownership checks where they identify a real dependency. Check both orders of owner closure and stop.
- `packages/core/test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts` — add latch-controlled actor regressions. Keep the existing owner-close and explicit-stop emissions assertions. Add COV-4 checks if an internal source file changes.
- `packages/core/docs/reference/create-actor.md` and `packages/core/scripts/probe-termination-peer-floor.mjs` — state the stream contract and provide the isolated check that the story requires.

## Tasks & Acceptance

**Execution:**

- [ ] `packages/core/test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts` — add red Vitest regressions for story criteria 1–10.
- [ ] `packages/core/src/Actor.ts` — repair terminal publication and stop re-entry. Verify the startup and XState paths that the change affects.
- [ ] `packages/core/docs/reference/create-actor.md` — document the stream timing and the finalizer policy.
- [ ] `packages/core/scripts/probe-termination-peer-floor.mjs` — verify terminal paths on both Effect versions.
- [ ] `packages/core/test/settlement/certificate.ts` — regenerate after source changes. Run the package checks and coverage.

**Acceptance Criteria:**

- Given held cleanup and early and late readers, when cleanup finishes or defects, then reader completion follows cleanup and the original actor outcome survives.
- Given a defective cleanup or reporter, when a child or root actor terminates, then all independent callers return and the parent receives the correct event once.
- Given re-entry through a finalizer or a queued child event, when it requests stop, then the actor tree finishes without a cycle and ordinary callers still wait.
- Given an initially done actor without startup or cleanup, when a reader uses the unbounded stream, then the snapshot arrives and the reader remains pending until cancellation or cleanup.

## Implementation Notes

The ATDD preflight targets app stacks. The package uses Vitest and the existing COV specs. Use these specs for red-phase coverage.

Planning checks from the startup baseline:

- `StreamItem.last` already ends `changes` and suppresses a repeated final snapshot by identity. Preserve ordinary updates from custom logic that returns a `stopped` snapshot while the actor continues to process.
- A never-started actor may hold a restored error. Release its error readers without adding a parent event for an unstarted child.
- Retain the COV-1 child startup assertions for interrupted error inspection and exactly-once parent delivery. Commit the pending outcome before inspection and keep the parent mailbox delivery after cleanup. The inspection announces the relay and can run earlier.
- Preserve the COV-1 emissions distinction between owner-first close and explicit stop. The noncyclic held-child probe shows that ending emissions early on every owner overlap would change the explicit-stop contract.
- The existing `child-stop-waits-parent.mjs` probe passed on the development baseline. Turn it into a permanent order assertion and change that path only if a regression or another interleaving needs a repair.

## Plan Change Log

2026-11-20 — The owner resolved the initial-done timing. The BMad CLI cleared the block. The story and architecture record the explicit policy for cyclic stream consumers.

## Review Triage Log

## Verification

Run the focused Vitest and upstream commands in the story. Run both Effect builds and the committed peer probe. Regenerate the certificate and run `pnpm check` and `pnpm test:coverage --maxWorkers=2`.

## Prior Blocked Run

The prior run blocked on the initial-done `changes` contract. The owner resolved that decision in the handover.

The current build emits the initial done snapshot and completes `changes` before startup. A controlled actor with a scope finalizer completed the stream while its cleanup count was zero. The documented current-snapshot contract and the requested cleanup-before-terminal-notification rule lead to different observable results in that case.

The remaining cleanup work is independently reproduced: defective cleanup leaves stop and early and late readers pending; concurrent stops do not share the cleanup barrier; a child can deadlock against a parent waiting for its stop; done and error notifications can precede cleanup. No implementation was changed in this run.

The startup review also reproduced a pre-existing self-interruption cycle. A startup interruption handler can wait for an actor-scope finalizer without initiating scope closure. Putting the dependent resource in a closeable child scope and closing that child inside the handler resolves the probe and preserves its interruption-only exit. Review the broader termination policy with the evidence in the [startup plan](story-make-startup-independent-of-its-caller-plan.md).

The startup-first default can deadlock stop when interruption cleanup waits for an actor resource. The resource-first logic option handles that dependency when callers opt in. A defective actor-scope finalizer can also leave a pending send blocked on the startup-first path, as it did on the baseline. Review both outcomes with the same startup evidence.
