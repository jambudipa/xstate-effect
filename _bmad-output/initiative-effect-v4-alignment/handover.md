# Effect v4 alignment handover

**Owner decision:** Apply option 2. An actor that is initially done exposes its current done snapshot immediately. Its `changes` stream reaches actor-driven natural completion only after actor cleanup finishes.

## Prompt for a fresh context

```text
Read /Users/marknorgate/Projects/effect-xstate/.claude/worktrees/effect-v4-alignment/_bmad-output/initiative-effect-v4-alignment/handover.md. Apply the owner's option 2 decision to story 1.2, then continue the Effect v4 alignment goal in the existing worktree. Do not ask the owner to select the timing again.
```

## Start in the existing worktree

The original goal is to read `effect-alignment.md` and complete every recommendation in the Effect v4 alignment audit. The canonical worktree is `/Users/marknorgate/Projects/effect-xstate/.claude/worktrees/effect-v4-alignment`, on branch `worktree-effect-v4-alignment`. Its implementation baseline before this handover is `37c97cebe68b4405d6ff49092ce2181c8e0f6c67`. The worktree was clean before this file was created on 20 November 2026 at 18:10 Europe/London.

The primary checkout is `/Users/marknorgate/Projects/effect-xstate`. It was on `main`, six commits ahead of `origin/main`, with untracked `init-testing.md` and `skills/`. Preserve those files and do not mix that checkout into this work.

1. Read the worktree's `AGENTS.md`, `packages/core/AGENTS.md`, `~/.agents/guidance/typescript-effect/AGENTS.md`, `docs/testing.md`, and `effect-alignment.md`.

2. Check `git status --short --branch` and the current BMad ticket state in the worktree. Respect any changes made after this handover.

3. Read the initiative architecture and the existing plans named below. Record the owner's decision in the appropriate existing BMad artifacts before changing behavior.

4. Clear the obsolete decision block for story 1.2 through the applicable BMad workflow and status CLI. Resume planning and implementation from the existing story; do not fabricate gate state.

5. Continue the original alignment goal in dependency order after the termination story, unless a genuinely new blocker prevents it.

## Contract selected by the owner

The owner wrote: “Create a handover to be executed in a fresh context that applies option 2.” In the preceding discussion, option 2 was: emit the initial done snapshot immediately and end `changes` after cleanup. This authorizes that observable timing change. Do not repeat the choice question or substitute the earlier recommendation to keep the old timing.

For the initial-done case, permit the done-valued snapshot before cleanup. Treat that snapshot as an explicit exception to any rule that otherwise defers terminal notifications. Keep the actor's current snapshot readable before startup. Do not silently extend that exception to other terminal paths; derive their rules from story 1.2 and the adopted architecture.

For an uncancelled reader, actor-driven natural stream completion must wait until the actor's cleanup has finished. This includes cleanup whose finalizers defect: release waiters and report the cleanup cause without replacing the actor's original error. Consumer cancellation or a consumer's own `Stream.take` is not an actor-driven completion guarantee. If cleanup never starts, a reader waiting for the whole stream may remain pending.

The owner was told that a finalizer waiting for its own `changes` stream to end can create a wait cycle. Address that case as part of the design; do not claim it is already solved. Preserve cleanup-first completion for ordinary external readers. Recognize that a finalizer cannot wait for an event that itself waits for that finalizer to finish. Use a clearly defined, reviewable policy or an explicit opt-in when necessary, without silently weakening the external contract.

The owner previously directed: “Full fidelity. do whatever is best for the cleanest architecture.” They selected explicit opt-in owner-close and stop-request mechanisms for earlier cycles. Preserve those choices. Their existence does not prove the stream cycle is solved. Do not add a timeout, detach actor work, or claim a cycle is fixed without evidence.

## Current state and authoritative records

The built-in goal tracker and story 1.2 still recorded `blocked` when this handover was written. The owner has since selected option 2, so the recorded timing question is resolved. Record that decision in the existing BMad work, clear the obsolete story block through the appropriate workflow, and proceed. The owner requested that loop policy should not prevent this local handover or its continuation.

Authoritative project files, relative to the worktree:

- `effect-alignment.md` — the full goal and verification requirements.

- `packages/core/docs/reference/effect-v4-feature-alignment.md` — audit scope.

- `_bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md` — shared architecture, including the cleanup rule that now needs the explicit initial-done exception.

- `_bmad-output/initiative-effect-v4-alignment/tickets/epic-lifecycle-handoffs/tickets/story-complete-termination-after-cleanup-defects.md` — story 1.2 requirements and peer-floor procedure.

- `_bmad-output/initiative-effect-v4-alignment/tickets/epic-lifecycle-handoffs/tickets/story-complete-termination-after-cleanup-defects-plan.md` — the old blocked decision record.

Story 1.1, startup independence, is `built` and in review. Its plan is `_bmad-output/initiative-effect-v4-alignment/tickets/epic-lifecycle-handoffs/tickets/story-make-startup-independent-of-its-caller-plan.md`. It contains the accepted startup, scope and registration repairs, review history, opt-in choices, and deferred issues. Story 1.2 is blocked on the timing question answered above. Eighteen later stories are planned. Preserve the ticket tree and use its dependency order.

## Relevant behavior and risks

`packages/core/src/Actor.ts` builds `changes` from the current snapshot and uses `Stream.takeUntil` on a done snapshot. That makes the current initial-done stream end before cleanup. The reference at `packages/core/docs/reference/create-actor.md` says the stream gives the current snapshot and works before `start`. Update the reference and architecture to describe the chosen timing.

Story 1.2 also owns defective cleanup, terminal publication, pending sends, concurrent stops, original error preservation, cleanup-cause reporting, and parent-child stop re-entry. The startup plan records a default startup-first resource dependency and a defective-finalizer send that can remain pending. The resource-first policy and explicit close/stop request APIs are already implemented.

A pre-existing older-parent registration race is assigned to story 5.1. An independent finalizer fork and a cross-copy stop boundary are assigned to story 5.2. Do not report these as already fixed. Preserve the documented limitation for older actor copies that cannot identify the new owner-close worker.

## Existing verification and how to continue

At the implementation baseline, `pnpm check` passed. The last `pnpm test:coverage --maxWorkers=2` run passed 4,041 tests in 160 files, with 98.37% line coverage and 95.30% branch coverage. The four affected upstream files passed 134 tests. The Effect 4.0.0 source build and cross-copy probes passed alongside Effect 4.1.4 checks. These are historical results; reuse them until a relevant input changes.

Add deterministic regressions to the existing COV specs. Cover the immediate initial done snapshot, pending natural completion before cleanup, successful and defective cleanup, early and late readers, actor error preservation, never-started actors, overlapping stops and owner closure, and the finalizer stream-wait cycle. Cover any changed `src/internal/` file in COV-4 and root `src/` files in COV-1. Use latches or controlled schedulers, not real sleeps. Do not add a new `packages/core/test/*.test.ts` file.

Run test commands from `packages/core`. After runtime changes, run the affected COV and upstream suites, the isolated Effect 4.0.0 source check and focused probes, `pnpm check`, and `pnpm test:coverage --maxWorkers=2`. Keep the configured reporters and coverage thresholds. Regenerate the settlement certificate after source changes using `packages/core/test/settlement/README.md`: run `pnpm build`, then `node dist/scripts/certify.js scripts/settlement.config.mjs`.

The repository's `bmad-testarch-automate` preflight could not classify this Vitest-only library. Its workflow did not finish. The existing Vitest tests and package gates supplied the previous verification. Reassess that preflight only if its relevant inputs change; do not report it as passed.

## Working rules

Follow the user's Simplified Technical English and ADHD-friendly communication instructions. Use Serena for code navigation and edits. Keep changes in the existing worktree. Make small atomic commits with the required Why, Source and Notes body. Preserve successful work and rerun only checks invalidated by relevant changes.

Do not read signing keys or fabricate evidence. Do not edit eque2 state folders, verdicts, reporters, hooks, or gate enforcement. Use the sanctioned CLIs for state changes. Follow `effect-alignment.md` for BMad story execution and the final audit trace.

## Outcome required

Finish story 1.2 with option 2 and its cleanup-cycle policy verified. Continue the remaining ready stories until every audit recommendation has an applied, retained, or evaluated outcome with evidence. Complete the final peer, package, coverage, and epic trace checks, and commit the resulting changes. Do not mark the overall goal complete while required work remains.

