# Services and data verification

Use a compiled core package with the selected Effect peer installed. Run the reader from `packages/core`. Set `probe` to one of the names in the sections below.

```sh
set -o pipefail
artifact=../../_bmad-output/initiative-effect-v4-alignment/tickets/epic-services-data/services-data-verification.md
awk -v marker="<!-- probe: $probe -->" '
  $0 == marker { armed=1; next }
  armed && /^```js$/ { script=1; next }
  script && /^```$/ { exit }
  script { print; lines++ }
  END { if (!lines) exit 1 }
' "$artifact" | node --input-type=module
```

For a peer-floor package outside the checkout, extract the block to a file first. Give the file to `node --input-type=module` on standard input from the isolated package directory.

## Service ownership

Set `probe=scope-and-services`. One application Layer owns the shared resource. Both roots resolve their child under the same system ID in separate registries. Each root closes just its own child. The Layer releases once after the application scope ends.

<!-- probe: scope-and-services -->

```js
import assert from "node:assert/strict"
import { Context, Deferred, Effect, Exit, Layer, Option, Scope } from "effect"
import { createActor, createMachine, fromEffect } from "./dist/index.js"

const Resource = Context.Service("alignment/example/resource")
const value = { kind: "application resource" }
let acquired = 0
let released = 0
const layer = Layer.effect(Resource, Effect.acquireRelease(
  Effect.sync(() => { acquired += 1; return value }),
  () => Effect.sync(() => { released += 1 }),
))
const checked = Effect.scoped(Effect.gen(function* () {
  const appScope = yield* Effect.scope
  const leftScope = yield* Scope.fork(appScope)
  const rightScope = yield* Scope.fork(appScope)
  const leftEntry = yield* Deferred.make()
  const rightEntry = yield* Deferred.make()
  const childCleanups = []
  const logic = (label, entered) => createMachine({
    invoke: { id: "worker", systemId: "worker-key", src: fromEffect(() => Effect.gen(function* () {
      const service = yield* Resource
      yield* Effect.addFinalizer(() => Effect.sync(() => { childCleanups.push(label) }))
      yield* Deferred.succeed(entered, service)
      return yield* Effect.never
    })) },
  })
  const left = yield* Scope.provide(createActor(logic("left", leftEntry)), leftScope)
  const right = yield* Scope.provide(createActor(logic("right", rightEntry)), rightScope)
  yield* left.start
  yield* right.start
  assert.equal(yield* Deferred.await(leftEntry), value)
  assert.equal(yield* Deferred.await(rightEntry), value)
  assert.notEqual(left.system, right.system)
  const leftChild = Option.getOrThrow(yield* left.system.get("worker-key"))
  const rightChild = Option.getOrThrow(yield* right.system.get("worker-key"))
  assert.notEqual(leftChild, rightChild)
  yield* Scope.close(leftScope, Exit.void)
  assert.deepEqual(childCleanups, ["left"])
  assert(Option.isNone(yield* left.system.get("worker-key")))
  assert.equal(Option.getOrThrow(yield* right.system.get("worker-key")), rightChild)
  assert.equal(released, 0)
  assert.equal((yield* right.getSnapshot).status, "active")
  yield* Scope.close(rightScope, Exit.void)
  assert.deepEqual(childCleanups, ["left", "right"])
  assert.equal(released, 0)
  return childCleanups
}))
const childCleanups = await Effect.runPromise(Effect.provide(checked, layer))
assert.equal(acquired, 1)
assert.equal(released, 1)
console.log(JSON.stringify({ acquired, released, childCleanups, rootRegistriesIsolated: true }))
```

## Failure boundaries

Set `probe=actor-cleanup`. The actor preserves the original error in its snapshot and stream. Logger receives both finalizer defects in cleanup order.

<!-- probe: actor-cleanup -->

```js
import assert from "node:assert/strict"
import { Cause, Effect, Exit, Fiber, Logger, Option, Stream } from "effect"
import { active, createActor, makeActorLogic } from "./dist/index.js"

const failure = { code: "original actor failure" }
const first = new Error("first cleanup")
const second = new Error("second cleanup")
const causes = []
const logger = Logger.make(({ cause }) => { if (cause.reasons.length > 0) causes.push(cause) })
const recorded = Effect.scoped(Effect.gen(function* () {
  const actor = yield* createActor(makeActorLogic({
    getInitialSnapshot: () => Effect.succeed(active()),
    getPersistedSnapshot: Effect.succeed,
    start: () => Effect.gen(function* () {
      yield* Effect.addFinalizer(() => Effect.die(first))
      yield* Effect.addFinalizer(() => Effect.die(second))
    }),
    transition: (snapshot, event) => event.type === "FAIL" ? Effect.die(failure) : Effect.succeed(snapshot),
  }))
  yield* actor.start
  const reader = yield* Effect.forkChild(Effect.exit(Stream.runDrain(actor.changes)), { startImmediately: true })
  yield* actor.send({ type: "FAIL" })
  const observation = yield* Fiber.join(reader)
  assert(Exit.isFailure(observation))
  assert.equal(Cause.squash(observation.cause), failure)
  const snapshot = yield* actor.getSnapshot
  assert.equal(snapshot.status, "error")
  assert.equal(Option.getOrUndefined(snapshot.error), failure)
}))
await Effect.runPromise(Effect.provide(recorded, Logger.layer([logger])))
assert.equal(causes.length, 1)
assert.equal(causes[0].reasons.length, 2)
assert.equal(causes[0].reasons[0].defect, second)
assert.equal(causes[0].reasons[1].defect, first)
console.log(JSON.stringify({ rawSnapshotAndStreamError: true, cleanupCauses: causes[0].reasons.map(({ defect }) => defect.message) }))
```

Set `probe=effect-error-reporter`. Logger receives the aggregate Cause with three reasons. ErrorReporter forwards the two distinct non-interruption errors. It copies the Error objects for reporting and suppresses the duplicate report.

<!-- probe: effect-error-reporter -->

```js
import assert from "node:assert/strict"
import { Cause, Effect, ErrorReporter, Logger } from "effect"

const failure = new Error("failure")
const cleanup = new Error("cleanup")
const aggregate = Cause.combine(Cause.combine(Cause.fail(failure), Cause.die(cleanup)), Cause.interrupt(42))
const log = []
const reported = []
const logger = Logger.make(({ cause }) => { log.push(cause) })
const reporter = ErrorReporter.make(({ error }) => { reported.push(error) })

await Effect.runPromise(Effect.gen(function* () {
  yield* Effect.logError(aggregate)
  yield* ErrorReporter.report(aggregate)
  yield* ErrorReporter.report(aggregate)
  yield* ErrorReporter.report(Cause.interrupt(42))
}).pipe(Effect.provide(Logger.layer([logger])), Effect.provide(ErrorReporter.layer([reporter]))))

assert.equal(log.length, 1)
assert.equal(log[0], aggregate)
assert.deepEqual(reported.map(({ message }) => message), ["failure", "cleanup"])
assert(reported[0] !== failure && reported[1] !== cleanup)
console.log(JSON.stringify({ logKeepsAggregateIdentity: true, reasons: aggregate.reasons.length, reporterErrors: reported.map(({ message }) => message), reporterCopiesErrors: true }))
```
