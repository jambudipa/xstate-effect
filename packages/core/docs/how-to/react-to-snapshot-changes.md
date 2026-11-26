---
title: How to react to snapshot changes
doc-type: how-to
sources: [packages/core/src/Actor.ts]
---

# How to react to snapshot changes

> **TL;DR:** Run `actor.changes` as a `Stream` to receive the current snapshot and its updates.
> The stream ends or fails after terminal cleanup. Pass `actor.subscribe` a function that returns an
> Effect to run it for each snapshot published after the call; a callback that does not wait has
> run when the `send` returns. Use `actor.select` to react to one derived value only when it
> changes. On an actor that runs already, fork a stream with `{ startImmediately: true }`.

## When you need this

Use this when other code must follow an actor as it runs: to update a view, write an audit log,
save the actor after each step, or start other work when the actor enters a state. To wait once
for one state, use [How to wait for a state or an output](wait-for-a-state.md) instead.

## Before you start

- You create the actor with `createActor` inside a `Scope`, as usual.
- Pick the form that fits:
  - `actor.changes` starts with the current snapshot. After cleanup, it gives the terminal
    snapshot and ends, or fails with the actor's original error. An initially done snapshot is
    visible before startup, and the stream gives it once. Use the stream when you need Stream
    operators or need to wait for cleanup.
  - `actor.subscribe(callback)` runs the callback for each snapshot published after the call,
    until the caller's scope closes. A callback that does not wait has run when the `send` of
    the event returns. It never receives a snapshot with status `error` or `stopped`.
  - `actor.select(selector, equalityFn?)` derives one value, and gives it as `get`, `subscribe`
    and `changes`, only when the value changes.

## Steps

1. Create the actor.
2. Fork `actor.changes` with `Stream.runForEach` and `Effect.forkScoped({ startImmediately: true })`
   before you start the actor. The fiber lives until the actor ends or the scope closes.
3. Start the actor and send it events. The handler receives each snapshot the actor publishes, one
   for each event the actor processes.
4. Join the fiber when you need to wait for cleanup. The stream ends after the terminal snapshot.

```ts
import { Effect, Fiber, Stream } from "effect"
import { assign, createActor, createMachine } from "@jambudipa/xstate-effect"

const counterMachine = createMachine({
  types: {} as { context: { count: number }; events: { type: "increment" } | { type: "finish" } },
  id: "counter",
  initial: "active",
  context: { count: 0 },
  states: {
    active: {
      on: {
        increment: { actions: assign({ count: ({ context }) => context.count + 1 }) },
        finish: "finished"
      }
    },
    finished: { type: "final" }
  }
})

const program = Effect.gen(function* () {
  // 1. Create the actor
  const actor = yield* createActor(counterMachine)

  // 2. Fork the stream before `start`
  const watcher = yield* actor.changes.pipe(
    Stream.runForEach((snapshot) => Effect.log(snapshot.value, snapshot.context.count, snapshot.status)),
    Effect.forkScoped({ startImmediately: true })
  )

  // 3. Start the actor and send it events
  yield* actor.start
  yield* actor.send({ type: "increment" })
  yield* actor.send({ type: "finish" })

  // 4. The stream ends after the done snapshot
  yield* Fiber.join(watcher)
})

void Effect.runPromise(Effect.scoped(program))
// Logs: active 0 active, then active 1 active, then finished 1 done
```

## Variations

### Run a callback for each snapshot

`actor.subscribe` takes a function that returns an Effect. A callback attached before `start`
receives the snapshot the actor starts from once, at `start`, then one snapshot for each processed
event. A callback attached after `start` receives the snapshots of the events processed after the
call. The subscription ends when the scope that ran `subscribe` closes.

```ts
import { Effect } from "effect"
import { assign, createActor, createMachine } from "@jambudipa/xstate-effect"

const counterMachine = createMachine({
  types: {} as { context: { count: number }; events: { type: "increment" } },
  id: "counter",
  initial: "active",
  context: { count: 0 },
  states: {
    active: {
      on: { increment: { actions: assign({ count: ({ context }) => context.count + 1 }) } }
    }
  }
})

const program = Effect.gen(function* () {
  const actor = yield* createActor(counterMachine)
  yield* actor.subscribe((snapshot) => Effect.log("count", snapshot.context.count))
  yield* actor.start
  yield* actor.send({ type: "increment" })
  yield* actor.send({ type: "increment" })
})

void Effect.runPromise(Effect.scoped(program))
// Logs: count 0, count 1, count 2
```

- Each call starts while the actor publishes the snapshot. A callback that does not wait (no
  `Effect.sleep`, no `Deferred.await`, no Promise) has finished when the `send` of that event
  returns, as in XState.
- A callback that waits goes on in a fiber of its own, and the actor does not wait for it. The
  calls of one callback run one at a time, in order: a call starts when the call before it ends.
- A callback that fails, dies or throws is reported with `Effect.logError`, through the Effect
  logger, and the subscription goes on.
- The callback never sees the actor's error. When the actor errors while a `subscribe` callback is
  attached, the actor reports the error with `Effect.logError`, through the Effect logger. Use
  `changes` to handle the error yourself.

### React to one derived value

`actor.select(selector, equalityFn)` maps each snapshot to a value. Its `subscribe` and `changes`
give the value only when `equalityFn` finds it different from the last one given; the default is
`Object.is`. Pass an equality function when the selector builds a new object each time. `get`
reads the value from the snapshot the actor holds now.

```ts
import { Effect } from "effect"
import { assign, createActor, createMachine } from "@jambudipa/xstate-effect"

const formMachine = createMachine({
  types: {} as {
    context: { name: string; touched: number }
    events: { type: "edit"; name: string } | { type: "blur" }
  },
  id: "form",
  context: { name: "", touched: 0 },
  on: {
    edit: { actions: assign({ name: ({ event }) => event.name }) },
    blur: { actions: assign({ touched: ({ context }) => context.touched + 1 }) }
  }
})

const program = Effect.gen(function* () {
  const actor = yield* createActor(formMachine)
  const name = actor.select((snapshot) => snapshot.context.name)
  yield* name.subscribe((value) => Effect.log("name is now", value))
  yield* actor.start
  yield* actor.send({ type: "edit", name: "Ada" })
  yield* actor.send({ type: "blur" }) // the name does not change: no log
  return yield* name.get // "Ada"
})

void Effect.runPromise(Effect.scoped(program))
```

### Handle the actor's error

Catch the error on the Effect that runs the stream. After cleanup, `changes` fails with the
actor's original error. A running `changes` stream counts as an error listener. A root actor then
skips its unhandled error report unless a `subscribe` callback also watches it. The runtime logs
cleanup defects separately.

```ts
import { Effect, Fiber, Stream } from "effect"
import { createActor, createMachine } from "@jambudipa/xstate-effect"

const jobMachine = createMachine({
  types: {} as { events: { type: "run" } },
  id: "job",
  on: {
    run: {
      actions: () => {
        throw new Error("the job failed")
      }
    }
  }
})

const program = Effect.gen(function* () {
  const actor = yield* createActor(jobMachine)
  const watcher = yield* actor.changes.pipe(
    Stream.runForEach((snapshot) => Effect.log(snapshot.status)),
    Effect.catch((error) => Effect.logError("the actor failed", error)),
    Effect.forkScoped({ startImmediately: true })
  )
  yield* actor.start
  yield* actor.send({ type: "run" })
  yield* Fiber.join(watcher)
})

void Effect.runPromise(Effect.scoped(program))
```

[How to handle actor errors](handle-actor-errors.md) covers the other places an error reaches.

### Read an actor that starts done

Read `actor.getSnapshot` when you need its initial result. A machine whose initial state is final
already gives a `done` snapshot at creation. If you run `changes` before startup, it gives this
snapshot immediately. Start or stop the actor before you join the watcher. Cleanup ends the stream
without repeating the initial snapshot.

### React to some snapshots only

Use Stream operators on `changes`: `Stream.filter` to keep the snapshots you need,
`Stream.map` and then `Stream.changes` to drop a value equal to the one before it, `Stream.take` to
stop after a number of values.

```ts
import { Effect, Stream } from "effect"
import { createActor, createMachine } from "@jambudipa/xstate-effect"

const lightMachine = createMachine({
  types: {} as { events: { type: "next" } },
  id: "light",
  initial: "green",
  states: {
    green: { tags: ["go"], on: { next: "yellow" } },
    yellow: { on: { next: "red" } },
    red: { on: { next: "green" } }
  }
})

const program = Effect.gen(function* () {
  const actor = yield* createActor(lightMachine)
  yield* actor.changes.pipe(
    Stream.map((snapshot) => snapshot.hasTag("go")),
    Stream.changes,
    Stream.runForEach((canGo) => Effect.log(canGo ? "go" : "stop")),
    Effect.forkScoped({ startImmediately: true })
  )
  yield* actor.start
  yield* actor.send({ type: "next" })
  yield* actor.send({ type: "next" })
  yield* actor.send({ type: "next" })
})

void Effect.runPromise(Effect.scoped(program))
// Logs: go, stop, go
```

### Attach to an actor that already runs

`subscribe` and the `subscribe` of `actor.select` work the same after `start`: the callback
receives each snapshot that the actor publishes after the call. A stream is different: it reads
the actor when its fiber starts to run, not when you build it. `Effect.forkScoped` starts the fiber
later, after the sends that follow the fork, so the stream misses their snapshots. Fork it with
`{ startImmediately: true }`: the stream then starts at once, from the snapshot the actor holds.

```ts
import { Effect, Stream } from "effect"
import { createActor, createMachine } from "@jambudipa/xstate-effect"

const toggleMachine = createMachine({
  types: {} as { events: { type: "toggle" } },
  id: "toggle",
  initial: "off",
  states: {
    off: { on: { toggle: "on" } },
    on: { on: { toggle: "off" } }
  }
})

const program = Effect.gen(function* () {
  const actor = yield* createActor(toggleMachine)
  yield* actor.start

  // A callback receives each snapshot published after this call
  yield* actor.subscribe((snapshot) => Effect.log("callback", snapshot.value))

  // A stream starts from the snapshot the actor holds when its fiber runs: start it now
  yield* actor.changes.pipe(
    Stream.runForEach((snapshot) => Effect.log("stream", snapshot.value)),
    Effect.forkScoped({ startImmediately: true })
  )

  yield* actor.send({ type: "toggle" })
  yield* actor.send({ type: "toggle" })
})

void Effect.runPromise(Effect.scoped(program))
// Logs: stream off, stream on, callback on, stream off, callback off
```

### Stop reacting before the actor ends

Interrupt the forked fiber with `Fiber.interrupt`, or bound the stream with `Stream.take` or
`Stream.takeUntil`. For `subscribe`, run it in a shorter scope (`Effect.scoped`) that closes when
you no longer need the callback.

## Related

- [createActor and the actor](../reference/create-actor.md): `changes`, `subscribe` and `select`.
- [Snapshots](../reference/snapshots.md): the fields each snapshot holds.
- [How to wait for a state or an output](wait-for-a-state.md)
- [How to persist and restore an actor](persist-and-restore-an-actor.md)
- [How to emit events and listen to them](emit-and-listen-to-events.md): for events that the
  machine emits, which are not snapshots.
- [Actor lifetimes and scopes](../explanation/actor-lifetimes-and-scopes.md)
