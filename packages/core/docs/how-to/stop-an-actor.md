---
title: How to stop an actor and wait for cleanup
doc-type: how-to
sources: [packages/core/src/Actor.ts, packages/core/src/ActorLogic.ts, packages/core/src/OwnerClose.ts]
---

# How to stop an actor and wait for cleanup

> **TL;DR:** Run `yield* actor.stop` from outside a root actor to wait for it to stop and clean
> up. Close the owning Effect scope to release every actor it owns. If a finalizer must request a
> stop whose cleanup depends on that finalizer, use a supervised stop request.

## When you need this

Use this when an actor owns work or resources that must end before your program continues. Create
the actor in an Effect `Scope`. The parent owns an invoked or spawned actor. To stop one of these,
[stop it through the parent](spawn-and-stop-children.md).

## Stop a root actor

1. Create and start the actor in a scope.
2. Run `yield* actor.stop` from an independent caller. The current macrostep completes before the
   actor processes the stop. The call then waits for the actor's cleanup, including its children.
3. Continue after `stop` returns. To wait for natural completion and read the output, use
   [`toEffect`](wait-for-a-state.md#wait-for-the-output).

```ts
import { createActor, fromCallback } from "@jambudipa/xstate-effect"
import { Console, Effect } from "effect"

const connection = fromCallback(() => {
  console.log("opened")
  return () => console.log("closed")
})

const program = Effect.gen(function* () {
  const actor = yield* createActor(connection)
  yield* actor.start
  yield* actor.stop
  yield* Console.log("cleanup complete")
})

void Effect.runPromise(Effect.scoped(program))
// opened, closed, cleanup complete
```

## Let the scope stop its actors

Use `Effect.scoped` around the work that owns the actors. When the scope closes, it closes the
actor lifetimes and runs their finalizers. Use an explicit `stop` when the logic must process
`xstate.stop`. Drain `actor.changes` in another scope if a fiber must wait for termination while
the owning scope closes.

## Request a stop from cleanup

1. Create `makeStopRequest(actor)` in an independent supervisor scope before the finalizer runs.
   Keep that scope open until the worker completes.
2. Run `request` in the finalizer. Check for `"accepted"` and return so cleanup can continue.
3. Read `completion` from outside the cleanup cycle. It gives the worker's Effect `Exit`.

Use [`makeOwnerCloseRequest`](../reference/actors/custom-logic.md#makeownercloserequest) if your
startup logic must request closure of its owning scope. When stopping custom logic whose startup
interruption cleanup waits for a resource finalizer, check whether it can use
[`startupCleanupOrder: "resource-first"`](../reference/actors/custom-logic.md#startup-cleanup-order).

## Related

- [Actor stop reference](../reference/create-actor.md#stop)
- [Supervised stop requests](../reference/actors/custom-logic.md#makestoprequest)
- [Actor lifetimes and scopes](../explanation/actor-lifetimes-and-scopes.md)
- [How to handle actor errors](handle-actor-errors.md)
