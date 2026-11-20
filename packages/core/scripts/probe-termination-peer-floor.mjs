/**
 * Verifies termination and optional diagnostics against a compiled package and the installed Effect peer.
 * Run from its package directory: node --input-type=module < scripts/probe-termination-peer-floor.mjs
 */
import assert from "node:assert/strict"
import { Cause, Deferred, Effect, Exit, Fiber, Logger, Metric, Option, Scope, Stream } from "effect"
import { active, createActor, makeActorLogic } from "@jambudipa/xstate-effect"

/** Gives ready fibers a bounded opportunity to reach the expected state. */
const until = (condition) => Effect.gen(function* () {
  for (let turn = 0; turn < 1_000; turn++) {
    if (condition()) return true
    yield* Effect.yieldNow
  }
  return condition()
})

/** Checks the early and late observers of a runtime done or error outcome. */
const probeRuntime = (status, diagnostics = false) => Effect.gen(function* () {
  const owner = yield* Scope.make()
  const callers = yield* Scope.make()
  const entered = yield* Deferred.make()
  const release = yield* Deferred.make()
  const original = new Error("original actor error")
  const defects = [new Error("first cleanup defect"), new Error("second cleanup defect")]
  const reports = []
  const notifications = []
  const parent = yield* Scope.provide(createActor(makeActorLogic({
    getInitialSnapshot: () => Effect.succeed(active()),
    transition: (snapshot, event) => Effect.sync(() => {
      notifications.push(event)
      return snapshot
    }),
  }), diagnostics ? { diagnostics: true } : undefined), owner)
  yield* parent.start
  const logger = Logger.layer([Logger.make((entry) => {
    const reported = entry.cause.reasons.flatMap((reason) => Cause.isDieReason(reason) ? [reason.defect] : [])
    if (reported.includes(defects[0])) {
      reports.push(reported)
      throw new Error("cleanup reporter failed")
    }
  })])
  const child = yield* Effect.provide(Scope.provide(createActor(makeActorLogic({
    getInitialSnapshot: () => Effect.succeed(active()),
    start: () => Effect.gen(function* () {
      yield* Effect.addFinalizer(() => Effect.die(defects[1]))
      yield* Effect.addFinalizer(() => Effect.gen(function* () {
        yield* Deferred.succeed(entered, undefined)
        yield* Deferred.await(release)
        return yield* Effect.die(defects[0])
      }))
    }),
    transition: (snapshot) => status === "error"
      ? Effect.die(original)
      : Effect.succeed({ ...snapshot, status: "done" }),
  }), { parent, id: "child" }), owner), logger)
  yield* child.start
  const early = yield* Effect.forkIn(Stream.runCollect(child.changes), callers, { startImmediately: true })
  const sending = yield* Effect.forkIn(child.send({ type: "FINISH" }), callers, { startImmediately: true })
  assert(yield* until(() => Deferred.isDoneUnsafe(entered)), "child cleanup starts")
  const during = yield* Effect.forkIn(Stream.runCollect(child.changes), callers, { startImmediately: true })
  assert.equal((yield* child.getSnapshot).status, status)
  assert.equal(early.pollUnsafe(), undefined)
  assert.equal(during.pollUnsafe(), undefined)
  assert.equal(sending.pollUnsafe(), undefined)
  assert.equal(notifications.length, 0)
  yield* Deferred.succeed(release, undefined)
  assert(yield* until(() => [early, during, sending].every((fiber) => fiber.pollUnsafe() !== undefined)),
    "defective cleanup releases all callers")
  yield* parent.send({ type: "BARRIER" })
  const late = yield* Effect.exit(Stream.runCollect(child.changes))
  const outcomes = [yield* Fiber.await(early), yield* Fiber.await(during), late]
  if (status === "error") {
    assert(outcomes.every((exit) => Exit.isFailure(exit) && Cause.squash(exit.cause) === original))
    assert.equal(Option.getOrUndefined((yield* child.getSnapshot).error), original)
    assert.equal(notifications[0]?.type, "xstate.error.actor.child")
    assert.equal(notifications[0]?.error, original)
  } else {
    assert(outcomes.every(Exit.isSuccess))
    assert.deepEqual(late.value.map((snapshot) => snapshot.status), ["done"])
    assert.equal(notifications[0]?.type, "xstate.done.actor.child")
  }
  assert.deepEqual(notifications.map((event) => event.type).slice(1), ["BARRIER"])
  assert.deepEqual(reports, [defects])
  assert.deepEqual(yield* Stream.runCollect(child.emissions), [])
  yield* Scope.close(owner, Exit.void)
  yield* Scope.close(callers, Exit.void)
  const metrics = yield* Metric.snapshot
  if (diagnostics) {
    const cleanup = metrics.find(({ id }) => id === "xstate.actor.cleanup_failures")
    assert.equal(cleanup?.state.count, 1)
    assert.deepEqual(cleanup?.attributes ?? {}, {})
    const lifecycle = metrics.filter(({ id }) => id === "xstate.actor.lifecycle")
    assert.deepEqual(lifecycle.map(({ attributes, state }) => [attributes, state.count]), [
      [{ phase: "created" }, 2],
      [{ phase: "terminated" }, 2],
    ])
  } else {
    assert.deepEqual(metrics, [])
  }
})

/** Checks that initial visibility and terminal completion have separate timing. */
const probeInitialDone = Effect.gen(function* () {
  const owner = yield* Scope.make()
  const callers = yield* Scope.make()
  const entered = yield* Deferred.make()
  const release = yield* Deferred.make()
  const actor = yield* Scope.provide(createActor(makeActorLogic({
    getInitialSnapshot: () => Effect.gen(function* () {
      yield* Effect.addFinalizer(() => Effect.andThen(Deferred.succeed(entered, undefined), Deferred.await(release)))
      return { ...active(), status: "done" }
    }),
    transition: (snapshot) => Effect.succeed(snapshot),
  })), owner)
  const snapshots = []
  const reader = yield* Effect.forkIn(
    Stream.runForEach(actor.changes, (snapshot) => Effect.sync(() => { snapshots.push(snapshot) })),
    callers,
    { startImmediately: true }
  )
  assert(yield* until(() => snapshots.length === 1), "the initial done snapshot is immediately visible")
  assert.equal(reader.pollUnsafe(), undefined)
  const starting = yield* Effect.forkIn(actor.start, callers, { startImmediately: true })
  assert(yield* until(() => Deferred.isDoneUnsafe(entered)), "initial done cleanup starts")
  const stopping = yield* Effect.forkIn(actor.stop, callers, { startImmediately: true })
  const closing = yield* Effect.forkIn(Scope.close(owner, Exit.void), callers, { startImmediately: true })
  assert.equal(reader.pollUnsafe(), undefined)
  assert.equal(stopping.pollUnsafe(), undefined)
  assert.equal(closing.pollUnsafe(), undefined)
  yield* Deferred.succeed(release, undefined)
  assert(yield* until(() => [reader, starting, stopping, closing].every((fiber) => fiber.pollUnsafe() !== undefined)),
    "initial done cleanup releases starts, stops, owner closure and readers")
  assert.deepEqual(snapshots, [yield* actor.getSnapshot])
  assert.deepEqual(yield* Stream.runCollect(actor.changes), snapshots)
  yield* Scope.close(callers, Exit.void)
})

await Effect.runPromise(Effect.gen(function* () {
  yield* probeRuntime("done")
  yield* probeRuntime("error")
  yield* probeInitialDone
  yield* probeRuntime("done", true)
}).pipe(Effect.provideService(Metric.MetricRegistry, new Map())))
console.log("Termination peer probe passed")
console.log("Diagnostics peer sample passed")
