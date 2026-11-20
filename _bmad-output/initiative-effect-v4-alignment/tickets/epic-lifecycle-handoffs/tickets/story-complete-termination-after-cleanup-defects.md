---
id: 2
type: story
title: "Complete termination after cleanup defects"
parent: epic-lifecycle-handoffs
covers: [R12, R13]
after: [1]
refined: true
hitl: false
risk: high
---

# Complete termination after cleanup defects

## Description

Terminal readers, sends and parent stop complete after cleanup, including defects. The actor keeps its original failure and reports cleanup causes.

## Requirements

1. **Terminal publication after defective cleanup** (R12, R13)
   **Given** an actor reaches a terminal path and one or more scope finalizers defect
   **When** all finalizers finish
   **Then** the actor publishes its terminal result and releases pending sends and stop waiters
   **And** each finalizer runs once.

2. **Termination paths and readers** (R12)
   **Given** a root stop, state exit, completion, actor error, or owner-scope closure
   **When** the relevant actor or a child has a defective finalizer
   **Then** current and late `changes` readers complete for stop or done and fail with the original actor error for error
   **And** `emissions` readers drain buffered items and complete, including readers that arrive after termination
   **And** the parent notification matches the child's terminal outcome.

3. **Cleanup order and concurrent stops** (R13)
   **Given** an external stop is waiting for cleanup and another external stop begins
   **When** cleanup remains held at a latch
   **Then** both stops and terminal notifications wait for cleanup
   **And** both stops return after cleanup completes, including when a finalizer defects.

4. **Child and parent stop re-entry** (R13)
   **Given** a parent waits for its child to stop after the child's queued event
   **When** that event requests the parent's stop
   **Then** the parent send and child start return and the child cleanup completes without a wait cycle
   **And** the queued event, child stop and child cleanup retain their required order.

5. **Failure and cause reporting** (R12, R13)
   **Given** an actor is terminating, with or without an original actor error
   **When** cleanup defects
   **Then** the actor snapshot and error readers retain any original error value
   **And** the full cleanup cause is reported through the established Effect reporting boundary, even when optional diagnostics are disabled.

6. **Overlapping termination** (R12, R13)
   **Given** stop, child termination and owner-scope closure overlap
   **When** cleanup completes or defects
   **Then** terminal publication and waiter release complete once
   **And** no caller observes terminal notification before cleanup finishes, with the initial snapshot exception in criterion 9.

7. **Finalizer re-entry** (R13)
   **Given** a finalizer runs during actor termination
   **When** it calls stop from the actor's tracked cleanup fiber
   **Then** the re-entrant call returns without waiting for its own scope closure
   **And** finalizers in parallel application scopes can use `makeStopRequest` and await acceptance
   **And** cleanup, terminal publication and external waiters complete afterward.

8. **Reporter failure** (R12, R13)
   **Given** cleanup has produced a cause and the actor may already have an error
   **When** the cleanup reporter defects while reporting that cause
   **Then** terminal publication and waiter release still complete
   **And** the original actor error remains observable.

9. **Initially done actors** (R13)
   **Given** an actor has a done snapshot at creation
   **When** a reader starts consuming `changes`, including before actor startup
   **Then** it receives the current done snapshot immediately
   **And** the actor completes the stream only after cleanup finishes, including when a finalizer defects
   **And** the actor sends that snapshot once to each reader.

10. **Stream waits during cleanup** (R13)
    **Given** a finalizer needs state or event information from an actor whose stream termination depends on that finalizer
    **When** it reads the current snapshot or uses a collector independent of its cleanup
    **Then** it can finish without waiting for actor-driven stream termination
    **And** ordinary external readers still wait for cleanup to finish.

Verify: From `packages/core`, run `CI=true pnpm exec vitest run test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts test/verify/verify-xstate-5-33-2-port-CONC-2.spec.ts` and `CI=true pnpm exec vitest run --config vitest.upstream.config.ts test/upstream/actor.test.ts test/upstream/invoke.test.ts test/upstream/spawnChild.test.ts test/upstream/errors.test.ts test/upstream/emit.test.ts`. Run `pnpm typecheck`. Use latches for cleanup, concurrent stops and the parent-child cycle. The isolated peer-floor check below builds the current source with Effect 4.0.0 and runs the committed termination probe. It must exit successfully without changing the repository lockfile.

```sh
set -eu
alignment_core_dir="$PWD"
alignment_floor_dir="$(mktemp -d "${TMPDIR:-/tmp}/effect-alignment-floor.XXXXXX")"
mkdir -p "$alignment_floor_dir/deps"
printf '%s\n' '{"private":true,"type":"module"}' > "$alignment_floor_dir/deps/package.json"
pnpm --dir "$alignment_floor_dir/deps" add --ignore-scripts effect@4.0.0 typescript@6.0.3 @types/node@24.19.1
cp -R src "$alignment_floor_dir/src"
cp tsconfig.json package.json "$alignment_floor_dir/"
ln -s deps/node_modules "$alignment_floor_dir/node_modules"
"$alignment_floor_dir/node_modules/.bin/tsc" -p "$alignment_floor_dir/tsconfig.json" --outDir "$alignment_floor_dir/dist"
(cd "$alignment_floor_dir" && node --input-type=module < "$alignment_core_dir/scripts/probe-termination-peer-floor.mjs")
```

## Boundaries

- Preserve the public API, scoped actor tree, mailbox order and documented XState compatibility decisions.
- Preserve the startup handoff and its caller-interruption, re-entry and ordering checks.
- Keep the existing emissions termination mechanism; the next story implements its simplification.
- A finalizer that never returns needs a policy in its owning adapter; this story covers finalizers that complete or defect.

## References

- parent — _bmad-output/initiative-effect-v4-alignment/tickets/epic-lifecycle-handoffs/epic-lifecycle-handoffs.md, Requirements
- failure model — packages/core/docs/explanation/failure-model.md, What nothing handles is logged, not rethrown

## Notes

- Risk: High, because a cleanup defect or stop cycle can strand callers and hide the actor's terminal result.
- Extra check: Preserve the full cleanup cause when multiple finalizers defect and an actor error already exists.
- Decision: 2026-11-20 — The owner selected option 2 in the [handover](../../../handover.md). Consumer cancellation and `Stream.take` can end a read independently. A stream can remain open if cleanup never starts.
- Build and commit `packages/core/scripts/probe-termination-peer-floor.mjs` as part of this story. It exits nonzero if defective cleanup strands a caller or replaces the actor's original error.
- Decision: 2026-11-18 — Include the two pre-existing findings from the startup review: a second external stop returns before cleanup, and a child stop can wait on its parent while the parent waits on the child.
- Startup review deferral: An external stop can wait for a child finalizer while that finalizer waits for the parent's `emissions` to end. Apply the stream-wait policy in criterion 10 to break that application dependency. Verify that a concurrent owner close waits for the same held cleanup, with normal emissions timing.
