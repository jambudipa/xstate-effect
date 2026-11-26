# Callback stream prototype

Run the probe from a core package directory with compiled `dist/` and either supported Effect peer installed.

```sh
set -o pipefail
awk '/^```js$/{script=1;found=1;next} script && /^```$/{exit} script{print;lines++} END{if(!found || !lines)exit 1}' ../../_bmad-output/initiative-effect-v4-alignment/tickets/epic-delivery-observation/native-stream-prototype.md | node --input-type=module
```

For the isolated peer run, extract the JavaScript in the checkout. Pass that file to `node --input-type=module` on standard input from the isolated package directory.

The Observable comparison evaluates a synchronous registration burst, a raw error, completion and active stop. The Callback comparison isolates the emission path, including re-entry. The final probe holds a native Stream consumer and tests both producer offer methods.

```js
import assert from "node:assert/strict"
import { Cause, Deferred, Effect, Exit, Fiber, Option, Queue, Stream } from "effect"
import { active, ActorScope, createActor, fromCallback, fromObservable, fromStream, makeActorLogic } from "./dist/index.js"

const observable = (useStream, terminal) => Effect.scoped(Effect.gen(function* () {
  const error = { code: "raw source failure" }
  const count = 250
  let input
  let ended = false
  let releases = 0
  const source = (observer) => {
    input = observer
    if (terminal !== "stop") {
      for (let i = 0; i < count; i++) observer.next(i)
      if (terminal === "complete") observer.complete()
      else observer.error(error)
    }
    return { unsubscribe: () => { releases += 1 } }
  }
  const logic = useStream
    ? fromStream(() => Stream.callback((queue) => Effect.acquireRelease(
      Effect.sync(() => source({
        next: (value) => Queue.offerUnsafe(queue, value),
        complete: () => {
          ended = true
          Queue.endUnsafe(queue)
        },
        error: (cause) => {
          ended = true
          Queue.failCauseUnsafe(queue, Cause.fail(cause))
        },
      })),
      (handle) => Effect.sync(() => { if (!ended) handle.unsubscribe() })
    )))
    : fromObservable(() => ({ subscribe: source }))
  const actor = yield* createActor(logic)
  const values = []
  const collect = Stream.runForEach(actor.changes, (snapshot) => Effect.sync(() => {
    if (snapshot.status === "active" && Option.isSome(snapshot.context)) values.push(snapshot.context.value)
  }))
  const observer = yield* Effect.forkChild(Effect.exit(collect), { startImmediately: true })
  yield* actor.start
  if (terminal === "stop") yield* actor.stop
  const result = yield* Fiber.join(observer)
  if (terminal === "error") {
    assert(Exit.isFailure(result))
    assert.equal(Cause.squash(result.cause), error)
  } else assert(Exit.isSuccess(result))
  assert.deepEqual(values, terminal === "stop" ? [] : Array.from({ length: count }, (_, i) => i))
  assert.equal(releases, terminal === "stop" ? 1 : 0)
  const terminalSnapshot = yield* actor.getSnapshot
  const late = input.next(count)
  if (useStream) assert.equal(late, false)
  yield* Effect.yieldNow
  assert.equal(yield* actor.getSnapshot, terminalSnapshot)
  assert.equal(terminalSnapshot.status, terminal === "complete" ? "done" : terminal === "stop" ? "stopped" : "error")
  assert.deepEqual(terminalSnapshot.context, terminal === "stop" ? Option.none() : Option.some(count - 1))
  return { candidate: useStream, terminal, values: values.length, releases }
}))

const callback = (useStream) => Effect.scoped(Effect.gen(function* () {
  let push
  let released = 0
  const delivered = yield* Deferred.make()
  const register = (emit) => {
    push = (n) => emit({ type: "data", n })
    return () => { released += 1 }
  }
  const logic = useStream
    ? makeActorLogic({
      getInitialSnapshot: () => Effect.succeed(active()),
      getPersistedSnapshot: Effect.succeed,
      transition: Effect.succeed,
      start: () => Effect.gen(function* () {
        const scope = yield* ActorScope
        const queue = Stream.callback((sink) => Effect.acquireRelease(
          Effect.sync(() => register((event) => Queue.offerUnsafe(sink, event))),
          (dispose) => Effect.sync(dispose)
        ))
        yield* Effect.forkScoped(Stream.runForEach(queue, scope.emit), { startImmediately: true })
      }),
    })
    : fromCallback(({ emit }) => register(emit))
  const actor = yield* createActor(logic)
  const trace = []
  yield* actor.on("data", ({ n }) => Effect.gen(function* () {
    trace.push("listener " + n)
    if (n === 1) {
      push(2)
      trace.push("nested return")
    } else {
      yield* Deferred.succeed(delivered, undefined)
    }
  }))
  yield* actor.start
  yield* Effect.sync(() => {
    push(1)
    trace.push("foreign return")
  })
  yield* Deferred.await(delivered)
  yield* actor.stop
  const late = push(3)
  if (useStream) assert.equal(late, false)
  yield* Effect.yieldNow
  assert.equal(released, 1)
  assert.deepEqual(trace, useStream
    ? ["foreign return", "listener 1", "nested return", "listener 2"]
    : ["listener 1", "listener 2", "nested return", "foreign return"])
  return { candidate: useStream, trace, released }
}))

const pressure = Effect.gen(function* () {
  const ready = yield* Deferred.make()
  const release = yield* Deferred.make()
  const values = []
  let out
  const stream = Stream.callback((queue) => Effect.sync(() => {
    out = queue
    assert(Queue.offerUnsafe(queue, 0))
  }), { bufferSize: 2, strategy: "suspend" })
  const reader = yield* Effect.forkChild(Stream.runForEach(stream, (value) => Effect.gen(function* () {
    values.push(value)
    if (value === 0) {
      yield* Deferred.succeed(ready, undefined)
      yield* Deferred.await(release)
    }
  })), { startImmediately: true })
  yield* Deferred.await(ready)
  assert(Queue.offerUnsafe(out, 1))
  assert(Queue.offerUnsafe(out, 2))
  assert.equal(Queue.offerUnsafe(out, 3), false)
  const pending = yield* Effect.forkChild(Queue.offer(out, 3), { startImmediately: true })
  assert.equal(pending.pollUnsafe(), undefined)
  yield* Deferred.succeed(release, undefined)
  assert.equal(yield* Fiber.join(pending), true)
  Queue.endUnsafe(out)
  yield* Fiber.join(reader)
  assert.deepEqual(values, [0, 1, 2, 3])
  return { boundedCapacity: 2, values }
})

const actorPressure = Effect.scoped(Effect.gen(function* () {
  const entered = yield* Deferred.make()
  const release = yield* Deferred.make()
  const sourceDrained = yield* Deferred.make()
  const values = []
  let input
  const source = Stream.callback((queue) => Effect.sync(() => { input = queue }), {
    bufferSize: 3,
    strategy: "suspend",
  }).pipe(Stream.concat(Stream.drain(Stream.fromEffect(Deferred.succeed(sourceDrained, undefined)))))
  const actor = yield* createActor(fromStream(() => source))
  yield* actor.subscribe((snapshot) => Effect.gen(function* () {
    if (snapshot.status !== "active" || Option.isNone(snapshot.context)) return
    const value = snapshot.context.value
    values.push(value)
    if (value === 0) {
      yield* Deferred.succeed(entered, undefined)
      yield* Deferred.await(release)
    }
  }))
  const observation = yield* Effect.forkChild(Stream.runDrain(actor.changes), { startImmediately: true })
  yield* actor.start
  assert(Queue.offerUnsafe(input, 0))
  yield* Deferred.await(entered)
  for (const value of [1, 2, 3]) assert(Queue.offerUnsafe(input, value))
  Queue.endUnsafe(input)
  yield* Deferred.await(sourceDrained)
  const deliveredWhileHeld = [...values]
  yield* Deferred.succeed(release, undefined)
  yield* Fiber.join(observation)
  assert.deepEqual(deliveredWhileHeld, [0])
  assert.deepEqual(values, [0, 1, 2, 3])
  assert.equal((yield* actor.getSnapshot).status, "done")
  return { actorAsyncBoundary: true, deliveredWhileHeld, values }
}))

for (const useStream of [false, true]) {
  for (const terminal of ["complete", "error", "stop"]) {
    console.log(JSON.stringify(await Effect.runPromise(observable(useStream, terminal))))
  }
  console.log(JSON.stringify(await Effect.runPromise(callback(useStream))))
}
console.log(JSON.stringify(await Effect.runPromise(pressure)))
console.log(JSON.stringify(await Effect.runPromise(actorPressure)))
```
