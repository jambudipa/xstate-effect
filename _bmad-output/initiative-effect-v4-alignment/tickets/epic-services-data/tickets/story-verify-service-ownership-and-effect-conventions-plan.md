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

COV-1 checks captured application services, startup, inherited child services and setup-machine transition requirements. C10b checks the adapter requirement unions and the union of machine requirements with Scope at createActor. COV-2 checks the AgentTurn requirement. Actor.build captures the application Context and the actor's own Scope. ActorLogic.ActorScope supplies that owned scope to invoked work.

The event handlers enqueue and queueAndWait retain Effect.gen at the ordered operation boundary. Enqueue validates and interrupts safely before it registers a waiter or publishes an envelope. QueueAndWait crosses the publication boundary before it waits and installs interruption cleanup. Their changes operate within those existing ordered boundaries. The edited registry and wait operations inside them use synchronous ref operations or simple combinators. The changed calls do not add named tracing. Strict Effect diagnostics checked these choices and the type boundaries.

## Plan Change Log

## Review Triage Log

Corrected the attribution of the C10b and COV-2 type assertions. Recorded the ordered generator decision for enqueue and queueAndWait, and identified the exact reused coverage command.

## Verification

Run the compiled [service ownership probe](../services-data-verification.md#service-ownership) on Effect 4.1.4 and Effect 4.0.0. Expect one layer acquisition, one application release, two ordered child cleanups and distinct root registries.

Reuse `pnpm test:coverage --maxWorkers=2` from `packages/core`. The run includes COV-1, COV-2 and C10b. Reuse `pnpm check` from the same package. The package check runs the strict Effect diagnostics and both TypeScript programs. Expect no diagnostics or type errors. No runtime source changes in this story.

Both peers reported `acquired: 1`, `released: 1`, cleanup order `left, right`, and separate root registries. The artifact contains the same executed block. The current package passed strict Effect diagnostics over 349 files with zero findings. Both TypeScript programs passed. COV-1 passed 257 runtime and inference checks in the full 4,078-test run.

## Auto Run Result

R19, R33 and R34 retain the current behavior. Both Effect peers gave the roots the same scoped resource and isolated their registries. Each root released its own child. The application released the resource once. Coverage and type checks verified the service requirements, and strict Effect diagnostics found zero warnings or errors.
