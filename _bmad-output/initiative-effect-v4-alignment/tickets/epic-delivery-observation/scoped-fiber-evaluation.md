# Scoped fiber collection evaluation

These two prototypes use isolated copies of the core package. Apply one diff per copy from `packages/core` with `patch -p1`. Build through `tsc -p tsconfig.build.json` with either supported Effect peer installed. Keep the unpatched build for comparison.

The first candidate replaces mailbox fiber storage and ownership. It retains the startup barrier and the dispatcher gate. The second candidate replaces foreign delivery fiber ownership. It retains the existing queue and nested delivery entry point.

## FiberHandle candidate

```diff
--- a/src/Actor.ts
+++ b/src/Actor.ts
@@ -13,0 +14 @@
+  FiberHandle,
@@ -1497 +1498 @@
-    const processingFiber = yield* Ref.make<Option.Option<Fiber.Fiber<void>>>(Option.none())
+    const processingFiber = yield* Scope.provide(FiberHandle.make<void, never>(), lifetime)
@@ -2134 +2135 @@
-          Ref.get(processingFiber),
+          FiberHandle.get(processingFiber),
@@ -2241 +2242 @@
-      Option.exists(Ref.getUnsafe(processingFiber), (worker) => worker.id === id)
+      Option.exists(FiberHandle.getUnsafe(processingFiber), (worker) => worker.id === id)
@@ -2628,2 +2629,3 @@
-                  const fiber = yield* Effect.provideService(
-                    Effect.forkIn(
+                  yield* Effect.provideService(
+                    FiberHandle.run(
+                      processingFiber,
@@ -2639 +2640,0 @@
-                      lifetime,
@@ -2645 +2645,0 @@
-                  yield* Ref.set(processingFiber, Option.some(fiber))
@@ -2865 +2865 @@
-              Option.isNone(Ref.getUnsafe(processingFiber)) && Queue.sizeUnsafe(mailbox) === 0)
+              Option.isNone(FiberHandle.getUnsafe(processingFiber)) && Queue.sizeUnsafe(mailbox) === 0)
@@ -2892 +2892 @@
-          const installed = Option.isSome(yield* Ref.get(processingFiber))
+          const installed = Option.isSome(yield* FiberHandle.get(processingFiber))
```

## FiberSet candidate

```diff
--- a/src/internal/outbox.ts
+++ b/src/internal/outbox.ts
@@ -18 +18 @@
-import { Array as Arr, Context, Effect, Fiber, MutableRef, Option } from "effect"
+import { Array as Arr, Context, Effect, Fiber, FiberSet, MutableRef, Option } from "effect"
@@ -72 +72 @@
-  const runFork = Effect.runForkWith(yield* Effect.context())
+  const runFork = yield* FiberSet.makeRuntime<never, void, never>()
@@ -76,2 +75,0 @@
-  // The fibers of the nested deliveries that still run (they wait)
-  const nested = MutableRef.make<ReadonlyArray<Fiber.Fiber<void>>>([])
@@ -81,3 +78,0 @@
-      const fiber = MutableRef.get(state).fiber
-      const nestedFibers = MutableRef.get(nested)
-      // Closed first, so that the interrupted delivery runs nothing after it
@@ -85,5 +80 @@
-      MutableRef.set(nested, [])
-      return Effect.andThen(
-        Option.match(fiber, { onNone: () => Effect.void, onSome: Fiber.interrupt }),
-        Fiber.interruptAll(nestedFibers)
-      )
+      return Effect.void
@@ -105,6 +96 @@
-    const fiber = runFork(delivery(deliver))
-    // A delivery that does not wait has ended already; one that waits is kept until it ends
-    if (fiber.pollUnsafe() === undefined) {
-      MutableRef.update(nested, (fibers) => [...fibers, fiber])
-      fiber.addObserver(() => MutableRef.update(nested, (fibers) => fibers.filter((other) => other !== fiber)))
-    }
+    runFork(delivery(deliver))
```

## Replay

Build the baseline and one copy per candidate. From the initiative checkout, extract the probe.

```sh
awk '/^```js$/{script=1;found=1;next} script && /^```$/{exit} script{print;lines++} END{if(!found || !lines)exit 1}' _bmad-output/initiative-effect-v4-alignment/tickets/epic-delivery-observation/scoped-fiber-evaluation.md > /tmp/effect-scoped-fiber-evaluation.mjs
```

Run from each built package directory. Use the option that matches the compiled source.
Set `ALIGNMENT_FIBER_FLOOR=1` with Effect 4.0.0. The controlled scheduler needs a different yield interval on that peer.

```sh
ALIGNMENT_FIBER_CANDIDATE=baseline node --input-type=module < /tmp/effect-scoped-fiber-evaluation.mjs
ALIGNMENT_FIBER_CANDIDATE=handle node --input-type=module < /tmp/effect-scoped-fiber-evaluation.mjs
ALIGNMENT_FIBER_CANDIDATE=set node --input-type=module < /tmp/effect-scoped-fiber-evaluation.mjs
```

Each command must produce six records. The probes check child startup waiters, raw self-close, nested delivery, independent owner close and a held burst of 4,001 values.

```js
import assert from "node:assert/strict"
import { Deferred, Effect, Exit, Option, Scheduler, Scope } from "effect"
import { active, ActorScope, createActor, makeActorLogic } from "./dist/index.js"
import { allocateChild, buildChild } from "./dist/Actor.js"
import * as Outbox from "./dist/internal/outbox.js"

const mode = process.env.ALIGNMENT_FIBER_CANDIDATE ?? "baseline"
const floor = process.env.ALIGNMENT_FIBER_FLOOR === "1"
assert(["baseline", "handle", "set"].includes(mode))

const syncActor = () => Effect.runSync(Effect.scoped(Effect.gen(function* () {
  const logic = makeActorLogic({
    getInitialSnapshot: () => Effect.succeed({ ...active(), count: 0 }),
    getPersistedSnapshot: Effect.succeed,
    transition: (snapshot, event) => Effect.succeed({
      ...snapshot,
      count: snapshot.count + Number(event.type === "PING"),
    }),
  })
  const actor = yield* createActor(logic)
  yield* actor.start
  yield* actor.send({ type: "PING" })
  const snapshot = yield* actor.getSnapshot
  yield* actor.stop
  return snapshot.count
})))
if (mode === "handle") assert.throws(syncActor, { name: "AsyncFiberError" })
else assert.equal(syncActor(), 1)
console.log(JSON.stringify({ mode, syncMailbox: mode !== "handle" }))

const childStopDuringStart = Effect.gen(function* () {
  const owner = yield* Scope.make()
  const entered = yield* Deferred.make()
  const release = yield* Deferred.make()
  const tasks = []
  const workers = []
  const order = []
  const childRef = allocateChild()
  let lastId
  let yields = 0
  const scheduler = {
    executionMode: "async",
    shouldYield(fiber) {
      lastId = fiber.id
      if (!workers.includes(lastId)) workers.push(lastId)
      return workers.indexOf(lastId) < 2 && (!floor || ++yields % 3 === 0)
    },
    makeDispatcher: () => ({
      scheduleTask: (run) => tasks.push({ id: lastId, run }),
      flush: () => {
        for (let turn = 0; turn < 1000 && tasks.length > 0; turn++) tasks.shift().run()
      },
    }),
  }
  const base = {
    getInitialSnapshot: () => Effect.succeed(active()),
    getPersistedSnapshot: Effect.succeed,
  }
  const childLogic = makeActorLogic({
    ...base,
    transition: (snapshot, event) => Effect.gen(function* () {
      if (event.type === "GO") {
        order.push("enter")
        yield* Deferred.succeed(entered, undefined)
        yield* Deferred.await(release)
        order.push("exit")
      } else if (event.type === "xstate.stop") {
        order.push("stop")
        return { ...snapshot, status: "stopped" }
      }
      return snapshot
    }),
  })
  const parentLogic = makeActorLogic({
    ...base,
    transition: (snapshot, event) => Effect.gen(function* () {
      if (event.type === "HALT") {
        const scope = yield* ActorScope
        yield* scope.stopChild(childRef)
      }
      return snapshot
    }),
  })
  const parent = yield* Scope.provide(createActor(parentLogic), owner)
  yield* parent.start
  const child = yield* Scope.provide(buildChild(childRef, {
    logic: childLogic, src: childLogic, id: Option.some("child"),
    systemId: Option.none(), input: undefined, syncSnapshot: false,
  }, parent), owner)
  yield* child.send({ type: "GO" })
  const starting = yield* Effect.forkIn(
    Effect.provideService(child.start, Scheduler.Scheduler, scheduler),
    owner,
    { startImmediately: true }
  )
  for (let turn = 0; turn < 3000 && !(yield* Deferred.isDone(entered)); turn++) {
    const next = workers.length > 1
      ? tasks.splice(tasks.findIndex((task) => task.id !== workers[0]), 1)[0]
      : tasks.shift()
    next?.run()
    yield* Effect.yieldNow
  }
  assert(yield* Deferred.isDone(entered))
  const sending = yield* Effect.forkIn(parent.send({ type: "HALT" }), owner, { startImmediately: true })
  for (let turn = 0; turn < 128; turn++) yield* Effect.yieldNow
  assert.deepEqual(order, ["enter"])
  assert.equal(sending.pollUnsafe(), undefined)
  yield* Deferred.succeed(release, undefined)
  for (let turn = 0; turn < 3000 && (!sending.pollUnsafe() || !starting.pollUnsafe()); turn++) {
    tasks.shift()?.run()
    yield* Effect.yieldNow
  }
  const startReturned = starting.pollUnsafe() !== undefined
  const sendReturned = sending.pollUnsafe() !== undefined
  assert.deepEqual(order, ["enter", "exit", "stop"])
  assert.equal((yield* child.getSnapshot).status, "stopped")
  assert.equal(startReturned, mode !== "handle")
  assert.equal(sendReturned, mode !== "handle")
  return { mode, startReturned, sendReturned, order }
})

const preInstallClose = Effect.gen(function* () {
  const owner = yield* Scope.make()
  const release = yield* Deferred.make()
  const exited = yield* Deferred.make()
  let continued = false
  const outbox = yield* Scope.provide(Outbox.make, owner)
  outbox.post(Effect.onExit(Effect.gen(function* () {
    yield* Scope.close(owner, Exit.void)
    yield* Deferred.await(release)
    continued = true
  }), (exit) => Deferred.succeed(exited, exit)))
  yield* Deferred.succeed(release, undefined)
  const result = yield* Deferred.await(exited)
  assert.equal(continued, mode !== "set")
  assert.equal(Exit.isSuccess(result), mode !== "set")
  return { mode, closeBeforeRegistrationContinues: continued }
})

const registeredClose = Effect.gen(function* () {
  const owner = yield* Scope.make()
  const attempting = yield* Deferred.make()
  let closed = false
  let finalized = false
  let exited = false
  yield* Scope.addFinalizer(owner, Effect.sync(() => { finalized = true }))
  const outbox = yield* Scope.provide(Outbox.make, owner)
  outbox.post(Effect.ensuring(Effect.gen(function* () {
    yield* Effect.yieldNow
    yield* Deferred.succeed(attempting, undefined)
    yield* Scope.close(owner, Exit.void)
    closed = true
  }), Effect.sync(() => { exited = true })))
  yield* Deferred.await(attempting)
  for (let turn = 0; turn < 128; turn++) yield* Effect.yieldNow
  assert.equal(owner.state._tag, "Closed")
  assert.equal(closed, false)
  assert.equal(finalized, false)
  assert.equal(exited, false)
  return { mode, closeAfterRegistrationWaits: !closed, finalized }
})

const nestedAndExternalClose = Effect.gen(function* () {
  const owner = yield* Scope.make()
  const outbox = yield* Scope.provide(Outbox.make, owner)
  const trace = []
  const interrupt = (label) => Effect.onInterrupt(Effect.never, () =>
    Effect.sync(() => { trace.push(label) }))
  outbox.post(Effect.gen(function* () {
    trace.push("outer")
    outbox.post(Effect.andThen(Effect.sync(() => { trace.push("nested") }), interrupt("nested released")))
    trace.push("nested returned")
    yield* interrupt("outer released")
  }))
  trace.push("foreign returned")
  const synchronousTrace = [...trace]
  outbox.post(Effect.sync(() => { trace.push("queued") }))
  yield* Scope.close(owner, Exit.void)
  outbox.post(Effect.sync(() => { trace.push("late") }))
  assert.deepEqual(synchronousTrace, ["outer", "nested", "nested returned", "foreign returned"])
  assert.deepEqual(trace.slice(synchronousTrace.length).sort(), ["nested released", "outer released"])
  return { mode, synchronousTrace, released: 2 }
})

const burst = Effect.scoped(Effect.gen(function* () {
  const release = yield* Deferred.make()
  const consumed = yield* Deferred.make()
  const outbox = yield* Outbox.make
  const values = []
  const count = 4000
  outbox.post(Effect.andThen(Deferred.await(release), Effect.sync(() => { values.push(0) })))
  for (let i = 1; i <= count; i++) {
    outbox.post(Effect.gen(function* () {
      values.push(i)
      if (i === count) yield* Deferred.succeed(consumed, undefined)
    }))
  }
  assert.deepEqual(values, [])
  yield* Deferred.succeed(release, undefined)
  yield* Deferred.await(consumed)
  assert.deepEqual(values, Array.from({ length: count + 1 }, (_, i) => i))
  return { mode, burstDrained: values.length }
}))

for (const check of [childStopDuringStart, preInstallClose, registeredClose, nestedAndExternalClose, burst]) {
  console.log(JSON.stringify(await Effect.runPromise(check)))
}
```
