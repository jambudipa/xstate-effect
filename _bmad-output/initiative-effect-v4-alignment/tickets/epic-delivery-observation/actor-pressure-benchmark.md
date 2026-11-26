# Actor delivery pressure benchmark

Run `pnpm build` from `packages/core` at the revision under measurement.
The command writes one hardware record and one JSON record per case and repetition.
Set `ALIGNMENT_BENCH_REPETITIONS` to change the number of repetitions.
Set `ALIGNMENT_BENCH_STOP_CONTROL=1` to measure only the two stop cases without queued sends.
Set `ALIGNMENT_BENCH_EMISSIONS=1` to measure the three slow emission reader cases.
Set `ALIGNMENT_BENCH_CALLBACKS=1` to measure only the callback outbox.
Set `ALIGNMENT_BENCH_WAITERS=1` to measure only the three sender bursts and the held burst stop.
Set `ALIGNMENT_BENCH_DIAGNOSTICS=1` to enable optional Effect diagnostics on the burst root.
Set `ALIGNMENT_BENCH_RUNTIME_REVISION` and `ALIGNMENT_BENCH_EFFECT_VERSION` to label the measured build.

```sh
awk '/^```js$/{script=1;next} script && /^```$/{exit} script{print}' ../../_bmad-output/initiative-effect-v4-alignment/tickets/epic-delivery-observation/actor-pressure-benchmark.md | node --expose-gc --input-type=module
```

The hold latches isolate the queue peaks. Retained bytes are differences in the managed heap
measured after full collections. The burst case includes each sender's waiting fiber and
acknowledgement. Its `sendP95Ms` includes the deliberate hold. Macrostep time runs from the
reducer's first instruction to snapshot inspection. The stop case measures from latch release
to the stop Effect's return. The wide-tree case uses actual invoked actor scopes.

## Callback outbox queue comparison

The [raw samples](./outbox-queue-comparison.jsonl) record five runs per queue on Effect 4.1.4.
At size 4,000, issue time fell from 22.47–33.74 ms with the array to 1.10–3.30 ms with
`MutableList`. Drain ranges overlapped and retained heap stayed near 1.3 MB. The outbox tests
verify that both implementations preserve FIFO delivery, callback re-entry and scoped cleanup.

The original timing script selected `slowCallback` in the emission-only branch. The callback
selector below runs the same workload. Each sample records the queue variant. Each hardware
record identifies the source revision and the SHA-256 hash of `outbox.ts`.

The array measurements used revision `ac8752413f1b8f0965c90d4680d1ad49242231e0`. The list
measurements used an isolated candidate built from that revision. Commit
`bfa0d296702364b6a321dce60ca0fe56e08bf9e3` adopted the exact candidate source.

To replay, build those revisions and run this command from each revision's `packages/core`.
Set `ALIGNMENT_BENCH_VARIANT` to `array` for the base or `mutable-list` for the adopted source.
Set `ALIGNMENT_BENCHMARK_DOC` to the absolute path of this file when you replay an older checkout.
Set `ALIGNMENT_BENCH_EFFECT_VERSION` to the Effect version installed in the measured build.

```sh
awk '/^```js$/{script=1;next} script && /^```$/{exit} script{print}' "${ALIGNMENT_BENCHMARK_DOC:-../../_bmad-output/initiative-effect-v4-alignment/tickets/epic-delivery-observation/actor-pressure-benchmark.md}" |
  ALIGNMENT_BENCH_CALLBACKS=1 ALIGNMENT_BENCH_REPETITIONS=5 \
  ALIGNMENT_BENCH_VARIANT="${ALIGNMENT_BENCH_VARIANT:?Set the queue variant}" \
  ALIGNMENT_BENCH_EFFECT_VERSION="${ALIGNMENT_BENCH_EFFECT_VERSION:-4.1.4}" ALIGNMENT_BENCH_RUNTIME_REVISION="$(git rev-parse HEAD)" \
  node --expose-gc --input-type=module
```

```js
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { cpus } from "node:os"
import { Deferred, Effect, Fiber, Stream } from "effect"
import { active, ActorScope, createActor, createMachine, fromCallback, fromEffect, makeActorLogic } from "./dist/index.js"

const repetitions = Number(process.env.ALIGNMENT_BENCH_REPETITIONS ?? "3")
const stopControl = process.env.ALIGNMENT_BENCH_STOP_CONTROL === "1"
const emissionsOnly = process.env.ALIGNMENT_BENCH_EMISSIONS === "1"
const callbacksOnly = process.env.ALIGNMENT_BENCH_CALLBACKS === "1"
const waitersOnly = process.env.ALIGNMENT_BENCH_WAITERS === "1"
const variant = process.env.ALIGNMENT_BENCH_VARIANT
const diagnostics = process.env.ALIGNMENT_BENCH_DIAGNOSTICS === "1"
const outboxSourceSha256 = callbacksOnly
  ? createHash("sha256").update(readFileSync("src/internal/outbox.ts")).digest("hex")
  : undefined
assert(Number.isInteger(repetitions) && repetitions > 0)
assert.equal(typeof globalThis.gc, "function")
const sizes = [250, 1000, 4000]
const treeSizes = [16, 64, 256]

const readHeap = () => {
  globalThis.gc()
  return process.memoryUsage().heapUsed
}

const percentile = (values, fraction) => {
  const sorted = [...values].sort((left, right) => left - right)
  return sorted[Math.ceil(sorted.length * fraction) - 1]
}

const machineLogic = (transition) => makeActorLogic({
  getInitialSnapshot: () => Effect.succeed({ ...active(), count: 0 }),
  transition,
})

const burst = (size, stop) => Effect.scoped(Effect.gen(function* () {
  const entered = yield* Deferred.make()
  const release = yield* Deferred.make()
  const sent = yield* Deferred.make()
  const latencies = []
  const macrosteps = []
  let macrostepStarted = 0
  let issued = 0
  let processed = 0
  const actor = yield* createActor(machineLogic((snapshot, event) => Effect.gen(function* () {
    if (event.type === "HOLD") {
      yield* Deferred.succeed(entered, undefined)
      yield* Deferred.await(release)
    } else if (event.type === "ITEM") {
      assert.equal(event.index, processed)
      macrostepStarted = performance.now()
      processed += 1
      return { ...snapshot, count: snapshot.count + 1 }
    }
    return snapshot
  })), {
    diagnostics,
    inspect: (inspection) => Effect.gen(function* () {
      if (inspection.type === "@xstate.event" && inspection.event.type === "ITEM") {
        issued += 1
        if (issued === size) yield* Deferred.succeed(sent, undefined)
      } else if (inspection.type === "@xstate.snapshot" && inspection.event.type === "ITEM") {
        macrosteps.push(performance.now() - macrostepStarted)
      }
    }),
  })
  yield* actor.start
  const held = yield* Effect.forkChild(actor.send({ type: "HOLD" }), { startImmediately: true })
  yield* Deferred.await(entered)
  const idleHeap = readHeap()
  const issueStarted = performance.now()
  const senders = yield* Effect.forEach(
    Array.from({ length: size }, (_, index) => index),
    (index) => Effect.forkChild(Effect.gen(function* () {
      const started = performance.now()
      yield* actor.send({ type: "ITEM", index })
      latencies.push(performance.now() - started)
    }), { startImmediately: true })
  )
  if (size > 0) yield* Deferred.await(sent)
  const issueMs = performance.now() - issueStarted
  assert.equal(processed, 0)
  assert.equal(senders.filter((sender) => sender.pollUnsafe() === undefined).length, size)
  const retainedBytes = readHeap() - idleHeap

  let stoppedAt = 0
  const stopping = stop
    ? yield* Effect.forkChild(Effect.andThen(actor.stop, Effect.sync(() => { stoppedAt = performance.now() })), { startImmediately: true })
    : undefined
  if (stopping !== undefined) assert.equal(stopping.pollUnsafe(), undefined)
  const released = performance.now()
  yield* Deferred.succeed(release, undefined)
  yield* Fiber.join(held)
  yield* Effect.forEach(senders, Fiber.join, { discard: true })
  const drainMs = performance.now() - released
  if (stopping !== undefined) yield* Fiber.join(stopping)
  const stopMsAfterRelease = stopping === undefined ? null : stoppedAt - released
  assert.equal(processed, stop ? 0 : size)
  assert.equal(macrosteps.length, processed)
  return { scenario: stop ? "stop-held-burst" : "burst", size, peakWaiting: issued, issueMs, drainMs,
    retainedBytes, sendP50Ms: percentile(latencies, 0.50) ?? null, sendP95Ms: percentile(latencies, 0.95) ?? null,
    macrostepP50Ms: percentile(macrosteps, 0.50) ?? null, macrostepP95Ms: percentile(macrosteps, 0.95) ?? null,
    stopMsAfterRelease }
}))

const slowReader = (size, emitted = false) => Effect.scoped(Effect.gen(function* () {
  const entered = yield* Deferred.make()
  const release = yield* Deferred.make()
  const fullyRead = yield* Deferred.make()
  let received = 0
  const countItem = (snapshot, event) =>
    Effect.succeed(event.type === "ITEM" ? { ...snapshot, count: snapshot.count + 1 } : snapshot)
  const emitItem = (snapshot, event) => Effect.gen(function* () {
    if (event.type !== "ITEM") return snapshot
    const scope = yield* ActorScope
    yield* scope.emit(event)
    return { ...snapshot, count: snapshot.count + 1 }
  })
  const actor = yield* createActor(machineLogic(emitted ? emitItem : countItem))
  yield* actor.start
  const stream = emitted ? actor.emissions : actor.changes
  const reader = yield* Effect.forkChild(Stream.runForEach(stream, () => Effect.gen(function* () {
    received += 1
    if (received === 1) {
      yield* Deferred.succeed(entered, undefined)
      yield* Deferred.await(release)
    }
    if (received === size + 1) yield* Deferred.succeed(fullyRead, undefined)
  })), { startImmediately: true })
  if (emitted) yield* actor.send({ type: "ITEM" })
  yield* Deferred.await(entered)
  const idleHeap = readHeap()
  const started = performance.now()
  for (let index = 0; index < size; index++) yield* actor.send({ type: "ITEM" })
  const produceMs = performance.now() - started
  const buffered = size + 1 - received
  const retainedBytes = readHeap() - idleHeap
  assert.equal(buffered, size)
  const released = performance.now()
  yield* Deferred.succeed(release, undefined)
  yield* Deferred.await(fullyRead)
  const drainMs = performance.now() - released
  yield* actor.stop
  yield* Fiber.join(reader)
  assert.equal(received, size + 1)
  return { scenario: emitted ? "slow-emission-reader" : "slow-snapshot-reader", size, buffered, produceMs, drainMs, retainedBytes }
}))

const slowCallback = (size) => Effect.scoped(Effect.gen(function* () {
  const entered = yield* Deferred.make()
  const release = yield* Deferred.make()
  const finished = yield* Deferred.make()
  let send
  let received = 0
  const actor = yield* createActor(fromCallback(({ emit }) => { send = emit }))
  yield* actor.on("ITEM", (event) => Effect.gen(function* () {
    assert.equal(event.index, received)
    received += 1
    if (received === 1) {
      yield* Deferred.succeed(entered, undefined)
      yield* Deferred.await(release)
    }
    if (received === size) yield* Deferred.succeed(finished, undefined)
  }))
  yield* actor.start
  assert.equal(typeof send, "function")
  yield* Effect.sync(() => {
    send({ type: "ITEM", index: 0 })
    assert.equal(received, 1)
  })
  yield* Deferred.await(entered)
  const idleHeap = readHeap()
  const started = performance.now()
  yield* Effect.sync(() => {
    for (let index = 1; index < size; index++) send({ type: "ITEM", index })
  })
  const issueMs = performance.now() - started
  const buffered = size - received
  const retainedBytes = readHeap() - idleHeap
  assert.equal(buffered, size - 1)
  const released = performance.now()
  yield* Deferred.succeed(release, undefined)
  yield* Deferred.await(finished)
  const drainMs = performance.now() - released
  yield* actor.stop
  return { scenario: "callback-outbox", size, buffered, issueMs, drainMs, retainedBytes }
}))

const wideTree = (size) => Effect.scoped(Effect.gen(function* () {
  let ended = 0
  const child = machineLogic((snapshot) => Effect.succeed(snapshot))
  const logic = makeActorLogic({
    ...child,
    start: () => Effect.addFinalizer(() => Effect.sync(() => { ended += 1 })),
  })
  const idleHeap = readHeap()
  const startTime = performance.now()
  const actor = yield* createActor(createMachine({
    invoke: Array.from({ length: size }, (_, index) => ({ id: "child-" + index, src: logic })),
  }))
  yield* actor.start
  const startMs = performance.now() - startTime
  assert.equal(Object.keys((yield* actor.getSnapshot).children).length, size)
  const retainedBytes = readHeap() - idleHeap
  const stopTime = performance.now()
  yield* actor.stop
  const stopMs = performance.now() - stopTime
  assert.equal(ended, size)
  return { scenario: "wide-actor-tree", size, startMs, stopMs, retainedBytes, ended }
}))

const stopMachine = (busy) => createMachine({
  initial: "idle",
  states: {
    idle: { on: { HOLD: "busy" } },
    busy,
  },
})

const statechartActionStop = Effect.scoped(Effect.gen(function* () {
  const entered = yield* Deferred.make()
  const release = yield* Deferred.make()
  const actor = yield* createActor(stopMachine({
    entry: () => Effect.andThen(Deferred.succeed(entered, undefined), Deferred.await(release)),
  }))
  yield* actor.start
  const send = yield* Effect.forkChild(actor.send({ type: "HOLD" }), { startImmediately: true })
  yield* Deferred.await(entered)
  const requested = performance.now()
  let stopped = 0
  const stop = yield* Effect.forkChild(Effect.andThen(actor.stop, Effect.sync(() => {
    stopped = performance.now()
  })), { startImmediately: true })
  for (let turn = 0; turn < 128; turn++) yield* Effect.yieldNow
  assert.equal(stop.pollUnsafe(), undefined)
  const released = performance.now()
  yield* Deferred.succeed(release, undefined)
  yield* Fiber.join(stop)
  yield* Fiber.join(send)
  return { scenario: "held-statechart-action-stop", size: 0,
    heldMs: released - requested, stopMsAfterRelease: stopped - released, totalStopMs: stopped - requested }
}))

const invokedCancellation = Effect.scoped(Effect.gen(function* () {
  const entered = yield* Deferred.make()
  let interrupted = 0
  const work = fromEffect(() => Effect.onInterrupt(
    Effect.andThen(Deferred.succeed(entered, undefined), Effect.never),
    () => Effect.sync(() => { interrupted += 1 })
  ))
  const actor = yield* createActor(stopControl
    ? stopMachine({ invoke: { id: "job", src: work } })
    : createMachine({ invoke: { id: "job", src: work } }))
  yield* actor.start
  if (stopControl) yield* actor.send({ type: "HOLD" })
  yield* Deferred.await(entered)
  const stopping = performance.now()
  yield* actor.stop
  const stopMs = performance.now() - stopping
  assert.equal(interrupted, 1)
  return { scenario: "invoked-work-cancel", size: 1, stopMs, interrupted }
}))

console.log(JSON.stringify({ node: process.versions.node, platform: process.platform, arch: process.arch,
  cpu: cpus()[0]?.model, repetitions, sizes, treeSizes, stopControl, emissionsOnly, callbacksOnly, waitersOnly,
  variant, diagnostics, outboxSourceSha256,
  runtimeRevision: process.env.ALIGNMENT_BENCH_RUNTIME_REVISION,
  effect: process.env.ALIGNMENT_BENCH_EFFECT_VERSION }))
for (let run = 0; run < repetitions; run++) {
  if (waitersOnly) {
    for (const size of sizes) console.log(JSON.stringify({ run, ...await Effect.runPromise(burst(size, false)) }))
    console.log(JSON.stringify({ run, ...await Effect.runPromise(burst(sizes.at(-1), true)) }))
    continue
  }
  if (stopControl) {
    console.log(JSON.stringify({ run, ...await Effect.runPromise(statechartActionStop) }))
    console.log(JSON.stringify({ run, ...await Effect.runPromise(invokedCancellation) }))
    continue
  }
  if (emissionsOnly) {
    for (const size of sizes) console.log(JSON.stringify({ run, ...await Effect.runPromise(slowReader(size, true)) }))
    continue
  }
  if (callbacksOnly) {
    for (const size of sizes) console.log(JSON.stringify({ variant, run, ...await Effect.runPromise(slowCallback(size)) }))
    continue
  }
  for (const size of sizes) {
    for (const bench of [burst(size, false), slowReader(size), slowCallback(size)]) {
      console.log(JSON.stringify({ run, ...await Effect.runPromise(bench) }))
    }
  }
  console.log(JSON.stringify({ run, ...await Effect.runPromise(burst(sizes.at(-1), true)) }))
  for (const size of treeSizes) console.log(JSON.stringify({ run, ...await Effect.runPromise(wideTree(size)) }))
  console.log(JSON.stringify({ run, ...await Effect.runPromise(invokedCancellation) }))
}
```
