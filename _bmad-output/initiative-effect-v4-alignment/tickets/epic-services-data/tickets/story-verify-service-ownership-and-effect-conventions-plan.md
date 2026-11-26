---
title: "Verify service ownership and Effect conventions"
type: chore
ticket: 1
created: '2026-11-20'
status: done
baseline_revision: aec981018755b60fdbbd91f1e35820e578dec635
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

**Problem:** Two actor roots can share an application resource. Their registries and child scopes still need separate ownership. The audit also needs proof of typed requirements across actor startup.

**Approach:** Check two roots under one application layer and inspect typed inference, actor context capture and the updated Effect handlers. Preserve the existing service boundaries.

</intent-contract>

## Implementation Notes

The compiled probe holds two invoked actors under one scoped Layer. Both receive the application resource. They use the same system ID in separate registries. Closing the first root releases only its child. Ending the application effect releases the shared resource once.

COV-1 checks captured application services, startup, inherited child services and setup-machine transition requirements. C10b checks the adapter requirement unions and the union of machine requirements with Scope at createActor. COV-2 checks the AgentTurn requirement. Actor.build captures the application Context and the actor's own Scope. ActorLogic.ActorScope supplies that owned scope to invoked work. Each actor processing fork replaces the captured processing marker with its own identity. The [fork probes](../../epic-actor-execution/fork-and-macrostep-verification.md#startup-from-a-finalizer) distinguish inherited re-entry from independent coordination on both Effect peers.

The event handlers enqueue and queueAndWait retain Effect.gen at the ordered operation boundary. Enqueue checks processing status, offers an envelope without a waiter and handles the stopped warning. QueueAndWait registers its waiter before it offers an envelope. It removes the waiter if the queue rejects the envelope and otherwise waits for acknowledgement. The caller supplies interruption cleanup. Their changes operate within those existing ordered boundaries. The edited registry and wait operations inside them use synchronous ref operations or simple combinators. The timer's effectClockTimers.start generator orders synchronous registration, scope-owned fork installation, handle publication and a cancellation check under one mask. A timer can cancel before the handle arrives, so that local sequence stays together. Actor startup and stop keep ordered generators for scope ownership, terminal claims and barrier publication. The reusable interruptStartupAndFinish handler uses Effect.fnUntraced. The changed calls do not add named tracing. Strict Effect diagnostics checked these choices and the type boundaries.

## Plan Change Log

## Review Triage Log

Corrected the attribution of the C10b and COV-2 type assertions. Recorded the ordered generator decision for enqueue and queueAndWait, and identified the exact reused coverage command. Closure review added explicit timer, startup and stop convention decisions and the two-peer processing-context trace.

## Verification

Run the compiled [service ownership probe](../services-data-verification.md#service-ownership) on Effect 4.1.4 and Effect 4.0.0. Expect one layer acquisition, one application release, two ordered child cleanups and distinct root registries.

Reuse `pnpm test:coverage --maxWorkers=2` from `packages/core`. The run includes COV-1, COV-2 and C10b. Reuse `pnpm check` from the same package. The package check runs the strict Effect diagnostics and both TypeScript programs. Expect no diagnostics or type errors. No runtime source changes in this story.

Both peers reported `acquired: 1`, `released: 1`, cleanup order `left, right`, and separate root registries. The artifact contains the same executed block. The current package passed strict Effect diagnostics over 349 files with zero findings. Both TypeScript programs passed. COV-1 passed 257 runtime and inference checks in the full 4,078-test run.

## Auto Run Result

R19, R33 and R34 retain the current behavior. Both Effect peers gave the roots the same scoped resource and isolated their registries. Each root released its own child. The application released the resource once. Coverage and type checks verified the service requirements, and strict Effect diagnostics found zero warnings or errors.
