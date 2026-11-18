/**
 * Reproduces the outbox's two re-entrant owner-close failures.
 * Run from packages/core with `npx tsx scripts/repro-outbox-close.mjs`.
 */

import { Deferred, Effect, Exit, Scope } from "effect"
import { createActor, fromCallback } from "../src/index.js"
import * as Outbox from "../src/internal/outbox.js"

/** Gives scheduled fibers a bounded opportunity to reach the observed state. */
const waitFor = (condition) => Effect.gen(function* () {
  for (let step = 0; step < 1_000 && !condition(); step++) {
    yield* Effect.yieldNow
  }
})

/** Closes the owner before the outbox receives the delivery fiber's handle. */
const closeBeforeHandle = Effect.gen(function* () {
  const owner = yield* Scope.make()
  const release = yield* Deferred.make()
  let ownerFinalizer = false
  let closed = false
  let continued = false
  yield* Scope.addFinalizer(owner, Effect.sync(() => { ownerFinalizer = true }))
  const outbox = yield* Scope.provide(Outbox.make, owner)
  yield* Effect.sync(() => outbox.post(Effect.gen(function* () {
    yield* Scope.close(owner, Exit.void)
    closed = true
    yield* Deferred.await(release)
    continued = true
  })))
  yield* waitFor(() => closed)
  yield* Deferred.succeed(release, undefined)
  yield* waitFor(() => continued)
  return { closed, ownerFinalizer, continued }
})

/** Closes the owner after the outbox records the delivery fiber. */
const closeAfterHandle = Effect.gen(function* () {
  const owner = yield* Scope.make()
  let closing = false
  let closed = false
  let ownerFinalizer = false
  let deliveryExit = "pending"
  yield* Scope.addFinalizer(owner, Effect.sync(() => { ownerFinalizer = true }))
  const outbox = yield* Scope.provide(Outbox.make, owner)
  const delivery = Effect.onExit(Effect.gen(function* () {
    yield* Effect.yieldNow
    closing = true
    yield* Scope.close(owner, Exit.void)
    closed = true
  }), (exit) => Effect.sync(() => { deliveryExit = exit._tag }))
  yield* Effect.sync(() => outbox.post(delivery))
  yield* waitFor(() => closed)
  return { closing, closed, ownerFinalizer, deliveryExit }
})

/** Closes an actor owner from an emitted-event listener. */
const closeFromCallback = Effect.gen(function* () {
  const owner = yield* Scope.make()
  const observers = yield* Scope.make()
  const release = yield* Deferred.make()
  let emit
  let closing = false
  let closed = false
  let disposed = false
  let ownerFinalizer = false
  let listenerExit = "pending"
  yield* Scope.addFinalizer(owner, Effect.sync(() => { ownerFinalizer = true }))
  const actor = yield* Scope.provide(createActor(fromCallback(({ emit: emitEvent }) => {
    emit = emitEvent
    return () => { disposed = true }
  })), owner)
  yield* Scope.provide(actor.on("notice", () => Effect.onExit(Effect.gen(function* () {
    closing = true
    yield* Scope.close(owner, Exit.void)
    closed = true
    yield* Deferred.await(release)
  }), (exit) => Effect.sync(() => { listenerExit = exit._tag }))), observers)
  yield* actor.start
  yield* Effect.sync(() => emit({ type: "notice" }))
  yield* waitFor(() => closed)
  yield* Deferred.succeed(release, undefined)
  yield* waitFor(() => closed)
  const result = { closing, closed, disposed, ownerFinalizer, listenerExit }
  yield* Scope.close(observers, Exit.void)
  return result
})

/** Results from each controlled owner-closure case. */
const results = await Effect.runPromise(Effect.gen(function* () {
  return {
    closeBeforeHandle: yield* closeBeforeHandle,
    closeAfterHandle: yield* closeAfterHandle,
    closeFromCallback: yield* closeFromCallback,
  }
}))
/** Whether the observations reproduce the documented closure behavior. */
const reproduced = results.closeBeforeHandle.closed && results.closeBeforeHandle.ownerFinalizer &&
  results.closeBeforeHandle.continued && results.closeAfterHandle.closing && !results.closeAfterHandle.closed &&
  !results.closeAfterHandle.ownerFinalizer && results.closeAfterHandle.deliveryExit === "pending" &&
  results.closeFromCallback.closing && !results.closeFromCallback.closed && results.closeFromCallback.disposed &&
  !results.closeFromCallback.ownerFinalizer && results.closeFromCallback.listenerExit === "pending"
console.log(JSON.stringify({ reproduced, results }))
if (!reproduced) process.exitCode = 1
