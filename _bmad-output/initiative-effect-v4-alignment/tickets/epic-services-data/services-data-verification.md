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

## Persistence

Set `probe=persisted-data`. The schema checks cover each event, context, input and output boundary. JSON restoration reconnects the child and schedules the remaining delay.

<!-- probe: persisted-data -->

```js
import assert from 'node:assert/strict'
import { Effect, Option, Schema } from 'effect'
import { Errors, assign, createActor, createMachine, fromTransition, raise, setupWithSchema, SimulatedClock } from './dist/index.js'

const result = await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const counter = setupWithSchema({
    context: Schema.Struct({ count: Schema.Number.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0))) }),
    events: Schema.Union([Schema.Struct({type:Schema.Literal('ADD'),by:Schema.Number}),Schema.Struct({type:Schema.Literal('FINISH')})]),
    input: Schema.Struct({start:Schema.Number}),
    output: Schema.Struct({total:Schema.Number.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(10)))}),
  })
  const machine = counter.createMachine({
    // Keep context valid when testing independent input and event boundaries.
    context: ({ input }) => ({ count: typeof input.start === 'number' ? input.start : 0 }),
    initial: 'counting',
    states:{counting:{on:{ADD:{actions:assign(({ context, event }) => ({ count: context.count + (typeof event.by === 'number' ? event.by : 0) }))},FINISH:'done'}},done:{type:'final'}},
    output:({context})=>({total:context.count}),
  })
  const good = yield* createActor(machine,{input:{start:1}});yield* good.start;yield* good.send({type:'ADD',by:2})
  const stored = JSON.parse(JSON.stringify(yield* good.getPersistedSnapshot))
  const restored = yield* createActor(machine,{input:{start:1},snapshot:stored})
  const restoredCount = (yield* restored.getSnapshot).context.count
  const checkError = (snapshot) => snapshot.status==='error' && Option.exists(snapshot.error,Schema.isSchemaError)
  const badInput = yield* createActor(machine,{input:{start:'bad'}})
  const inputError = checkError(yield* badInput.getSnapshot)
  const badEvent = yield* createActor(machine,{input:{start:1}});yield* badEvent.start;yield* badEvent.send({type:'ADD',by:'bad'})
  const eventError = checkError(yield* badEvent.getSnapshot)
  const badContext = yield* createActor(machine,{input:{start:1}});yield* badContext.start;yield* badContext.send({type:'ADD',by:-2})
  const contextError = checkError(yield* badContext.getSnapshot)
  const badOutput = yield* createActor(machine,{input:{start:1}});yield* badOutput.start;yield* badOutput.send({type:'FINISH'})
  const outputError = checkError(yield* badOutput.getSnapshot)
  const invalidRestore = yield* createActor(machine,{input:{start:1},snapshot:{...stored,context:{count:-1}}})
  const restoreSnapshot = yield* invalidRestore.getSnapshot
  const restoreError = restoreSnapshot.status==='error' && Option.exists(restoreSnapshot.error,(error)=>error instanceof Errors.RestoreError && Schema.isSchemaError(error.cause))

  const childLogic = fromTransition((value)=>value,0)
  const parentLogic = createMachine({id:'codec-parent',context:{},entry:assign({ref:({spawn})=>spawn('counter',{id:'kid'})})},{actors:{counter:childLogic}})
  const parent = yield* createActor(parentLogic);yield* parent.start
  const parentStored = JSON.parse(JSON.stringify(yield* parent.getPersistedSnapshot));yield* parent.stop
  const parentRestored = yield* createActor(parentLogic,{snapshot:parentStored})
  const parentSnapshot = yield* parentRestored.getSnapshot
  const childMarker = parentStored.context.ref
  assert(parentSnapshot.children.kid, "the restored parent owns the child")
  const childRevived = parentSnapshot.context.ref === parentSnapshot.children.kid

  const ticker = createMachine({id:'codec-ticker',context:{ticks:0},on:{ARM:{actions:raise({type:'TICK'},{delay:100,id:'tick'})},TICK:{actions:assign({ticks:({context})=>context.ticks+1})}}})
  const clock = new SimulatedClock();yield* clock.set(25)
  const first = yield* createActor(ticker,{clock});yield* first.start;yield* first.send({type:'ARM'});yield* clock.increment(40)
  const timerStored = JSON.parse(JSON.stringify(yield* first.getPersistedSnapshot));yield* first.stop
  const timerRestored = yield* createActor(ticker,{clock,snapshot:timerStored});yield* timerRestored.start
  yield* clock.increment(59);const before = (yield* timerRestored.getSnapshot).context.ticks
  yield* clock.increment(1);const after = (yield* timerRestored.getSnapshot).context.ticks
  return {restoredCount,inputError,eventError,contextError,outputError,restoreError,childMarker,childRevived,scheduled:timerStored.scheduledEvents,before,after}
})))
assert.equal(result.restoredCount,3)
for (const key of ['inputError','eventError','contextError','outputError','restoreError','childRevived']) assert.equal(result[key],true,key)
assert.deepEqual(result.childMarker,{xstate$$type:1,id:'kid'})
assert.deepEqual(result.scheduled,[{id:'tick',event:{type:'TICK'},delay:100,startedAt:25,target:{kind:'self'}}])
assert.equal(result.before,0);assert.equal(result.after,1)
console.log(JSON.stringify(result))
```
