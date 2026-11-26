---
title: "Run peer floor and final package gates"
type: chore
ticket: 3
created: '2026-11-20'
status: done
baseline_revision: 150d6d5c238dd926381e57f6969b022cedb7defa
route: oneshot
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context: []
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** The locked CI dependencies verify the development Effect pin. This leaves the declared minimum peer outside CI's source compile and runtime smoke.

**Approach:** Add one isolated floor job. Reuse verified source and package gates wherever their inputs match. Trace each recommendation and check the final package exports and proof.

</intent-contract>

## Implementation Notes

The workflow adds an independent Ubuntu job on Node 24. It copies the package into a disposable directory and builds it with the exact 4.0.0 peer. The package-owned probe tests default termination and one opted-in cleanup. The job keeps the existing checks in the development matrix.

The checked shell block ran locally. It performed the npm install, source build and both probe cases. The final source then compiled and passed in that same isolated package. The development build passed the same smoke and all reviewed diagnostics probes. Both compiled peers returned the same root, guards, actions, dev, graph and actors export names as the baseline. The dry-run package contains the compiled diagnostics helper and its declarations.

The installed source exposes the used Effect APIs at the floor. Effect 4.1.4 marks the public exports stable. The Effect 4.0.0 source lacks explicit stability tags for the verified APIs. The check covered PubSub.end, the adopted MutableHashMap and MutableList operations, Scope.closeUnsafe, Queue.sizeUnsafe, Clock and its monotonic read, Duration.nanos, the Metric operations and references, and the Context and log metadata references.

The initiative Closure check also inspected Cause.combine, Cause.fromReasons, Cause.isInterruptReason, Context.isContext, Context.omit, Deferred.doneUnsafe, Deferred.isDoneUnsafe, Effect.fiberId, Effect.fnUntraced, Effect.forkChild, Effect.updateContext, Effect.withFiber, Queue.offerUnsafe, Ref.makeUnsafe, Scheduler.MixedScheduler, Scheduler.Scheduler, Scheduler.SchedulerDispatcher, Scope.addFinalizerExit and Stream.fromPubSub. The installed 4.0.0 sources expose those exports with since annotations. Their 4.1.4 declarations mark them stable. A branch-base comparison found 66 newly used direct Effect namespace members in the changed runtime files. All resolve in both exact peers. Their 4.1.4 declarations or aliases carry the stable annotation.

The development workflow's frozen lockfile keeps Effect 4.1.4. Add a Node 24 job that installs exactly Effect 4.0.0, TypeScript and Node types in a disposable package. Compile the source and run the existing package probe through the public entry. Extend the probe with one opted-in termination case and a bounded metric check. This checks the minimum peer without changing the workspace's dependency pin or lockfile.

Reuse the package run that corresponds to the final runtime. Verify any later test-only or workflow changes with their affected gates. Validate the published entries and review the exact installed APIs on each peer. Keep the existing settlement and conformance enforcement.

## Plan Change Log

## Review Triage Log

### 2026-11-20 — Review pass

- verdicts: 1 finding — high 0, medium 0, low 1, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` Explicit false left the omitted-option default unchecked. Reuse an isolated registry across the default cases and assert it stays empty. Enable only the last case. Both exact builds passed the amended smoke.

## Verification

Run the new floor job's shell step from `packages/core` in a fresh runner directory. Expect a successful source compile and both peer smoke messages. Reuse the current isolated Effect 4.1.4 build, targeted coverage and upstream tests. Check exact API declarations and stable annotations in both installed versions. Check `npm pack --dry-run --ignore-scripts --json` for the preserved exports and inclusion of the compiled helper.

Reuse the successful final runtime's `pnpm check` and `pnpm test:coverage --maxWorkers=2` from `packages/core`. Confirm the package coverage thresholds and settlement proof. Run the Closure checks for this epic and for the initiative. Verify all 48 ledger entries resolve to their owners and evidence.

Both final peer builds and the termination and diagnostics probes passed. The exact shipping build and regenerated settlement file passed. Package-wide verification passed on the final source, the named seeded schedules and the committed CI job and probe.

## Auto Run Result

The floor job installs Effect 4.0.0 in its own directory and builds the package before running the package-owned probe. Its parsed shell step ran locally on Node 24. Both final peers passed the omitted-option and opt-in cases. The final public JS entry names matched the baseline on both peers. The amended probe passed 77 CONF-8 cases.

The final `pnpm check` passed. Strict Effect diagnostics checked 350 files with zero warnings or errors. Both TypeScript programs, the build, the settlement proof and all 14 bin tests passed. `pnpm test:coverage --maxWorkers=2` passed 4,184 tests in 160 files, with 98.38% line coverage and 95.45% branch coverage. The four affected upstream files passed 272 tests. Focused COV-1 and COV-4 passed 283 tests. The corrected COV-2 passed 209 tests. The documentation audit found zero gaps across 414 files and 19 folders.
