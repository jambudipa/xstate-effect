# Optional actor diagnostics verification

## Compiled peer smoke

Compile `packages/core` with Effect 4.1.4. For the minimum peer, copy `src`, `package.json` and both source TypeScript configs into a disposable package with Effect 4.0.0 installed. Run `./node_modules/.bin/tsc -p tsconfig.build.json` in that package.

Run this extraction from either compiled package directory. Set `artifact` to the absolute path of this file when the package is outside the repository.

```sh
set -o pipefail
awk -v marker="<!-- probe: ${probe:-diagnostics} -->" '
  $0 == marker { armed=1; next }
  armed && /^```js$/ { script=1; next }
  script && /^```$/ { exit }
  script { print; lines++ }
  END { if (!lines) exit 1 }
' "${artifact:-../../_bmad-output/initiative-effect-v4-alignment/tickets/epic-diagnostics-verification/diagnostics-verification.md}" |
  node --input-type=module
```

Both Effect versions printed `Optional diagnostics peer probe passed`. The trace and terminal snapshot matched. The original cleanup Cause reached the existing logger. The optional log contained bounded fields without inherited annotations or log spans. The metrics kept only the fixed attributes.

<!-- probe: diagnostics -->

```js
import assert from "node:assert/strict"
import { Cause, Context, Effect, Logger, Metric, References, Stream } from "effect"
import { SimulatedClock, createActor, createMachine, fromEffect } from "@jambudipa/xstate-effect"

const run = (diagnostics) => {
  const traces = []
  const summaries = []
  const defects = []
  const cleanupDefect = new Error("private cleanup content")
  const logger = Logger.layer([Logger.make((entry) => {
    for (const item of entry.message) {
      if (item?.type === "xstate.diagnostics.cleanup") {
        summaries.push({
          fields: item,
          annotations: Context.get(entry.fiber.context, References.CurrentLogAnnotations),
          spans: Context.get(entry.fiber.context, References.CurrentLogSpans),
        })
      }
    }
    for (const reason of entry.cause.reasons) {
      if (Cause.isDieReason(reason)) defects.push(reason.defect)
    }
  })])
  return Effect.scoped(Effect.gen(function* () {
    const clock = new SimulatedClock()
    const actor = yield* createActor(createMachine({
      context: { private: "private context content" },
      initial: "active",
      states: {
        active: {
          invoke: {
            id: "worker",
            src: fromEffect(() => Effect.andThen(
              Effect.addFinalizer(() => Effect.die(cleanupDefect)),
              Effect.never
            ))
          },
          after: { 25: "done" },
          on: { PING: { actions: () => Effect.sync(() => { traces.push("ping") }) } }
        },
        done: { type: "final" },
      }
    }), { id: "probe-root", clock, diagnostics })
    yield* actor.start
    yield* actor.send({ type: "PING", event: "private event content", agent: "private agent content" })
    yield* clock.increment(24)
    assert.equal((yield* actor.getSnapshot).status, "active")
    yield* clock.increment(1)
    assert.deepEqual((yield* Stream.runCollect(actor.changes)).map(({ status }) => status), ["done"])
    assert.deepEqual(defects, [cleanupDefect])
    return { metrics: yield* Metric.snapshot, summaries, traces }
  })).pipe(
    Effect.provide(logger),
    Effect.annotateLogs({ label: "private log annotation" }),
    Effect.withLogSpan("private log span"),
    Effect.provideService(Metric.CurrentMetricAttributes, { label: "private metric attribute" }),
    Effect.provideService(References.MinimumLogLevel, "Debug"),
    Effect.provideService(Metric.MetricRegistry, new Map())
  )
}

const disabled = await Effect.runPromise(run(false))
const enabled = await Effect.runPromise(run(true))
assert.deepEqual(disabled, { metrics: [], summaries: [], traces: ["ping"] })
assert.deepEqual(enabled.traces, disabled.traces)
assert.deepEqual(enabled.metrics.map(({ id, attributes, state }) => [id, attributes, state.count]).sort(), [
  ["xstate.actor.cleanup_failures", undefined, 1],
  ["xstate.actor.lifecycle", { phase: "created" }, 2],
  ["xstate.actor.lifecycle", { phase: "terminated" }, 2],
  ["xstate.actor.macrostep_duration", { time_unit: "milliseconds" }, 2],
  ["xstate.actor.mailbox_depth", undefined, 2],
  ["xstate.system.pending_timers", undefined, 3],
].sort())
const timerCount = enabled.metrics.find(({ id }) => id === "xstate.system.pending_timers")
assert.equal(timerCount?.state.min, 0)
assert.equal(timerCount?.state.max, 1)
assert.equal(enabled.summaries.length, 1)
const [{ fields: summary, annotations, spans }] = enabled.summaries
assert.deepEqual(annotations, {})
assert.deepEqual(spans, [])
assert.deepEqual(Object.keys(summary).sort(), ["actorId", "reasons", "sessionId", "type"])
assert.equal(summary.actorId, "worker")
assert.equal(summary.reasons, 1)
assert.equal(typeof summary.sessionId, "string")
assert(!JSON.stringify(enabled).includes("private"))
console.log("Optional diagnostics peer probe passed")
```

## Matched burst benchmark

The [pressure workload](../epic-delivery-observation/actor-pressure-benchmark.md) ran five repetitions per mode on Effect 4.1.4. Baseline used `d11884467d0e886cc9eabc2853c1d14b4af0fd81`. Both candidate modes used the TypeScript source in `aef75080673d4a3d3376ab8aba49d98803036ec3` (source tree `afcf50d860bb94928f65a7578bdffd0e8323bb75`). All three modes ran consecutively on the same host. Earlier rounds gave different timings. The final comparison uses this matched run. The [raw samples](./diagnostics-benchmark.jsonl) include the environment and all 60 cases.

Run the command from each compiled package directory. Set `benchmark` to the absolute path of the pressure workload. Set `mode` to `baseline`, `disabled` or `enabled`. Set `revision` to the measured commit or source tree. Leave `diagnostics` at 0 for baseline and disabled. Set it to 1 for enabled.

```sh
set -o pipefail
awk '/^```js$/{script=1;next} script && /^```$/{exit} script{print}' "$benchmark" |
  ALIGNMENT_BENCH_WAITERS=1 ALIGNMENT_BENCH_REPETITIONS=5 \
  ALIGNMENT_BENCH_VARIANT="$mode" ALIGNMENT_BENCH_DIAGNOSTICS="$diagnostics" \
  ALIGNMENT_BENCH_RUNTIME_REVISION="$revision" ALIGNMENT_BENCH_EFFECT_VERSION=4.1.4 \
  node --expose-gc --input-type=module
```

All runs processed the expected FIFO order and released all waiters. The held stop discarded the queued events after the active event released its latch. The largest burst had 4,000 waiting senders in every mode.

| Mode | 4,000 issue ms | 4,000 drain ms | Send p95 ms | Retained MB | Held stop after release ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Baseline | 80.32 (77.60–115.62) | 209.50 (190.41–240.48) | 237.42 (215.40–265.50) | 19.91 (19.86–20.00) | 23.46 (23.15–31.27) |
| Disabled | 84.52 (75.68–110.11) | 215.74 (184.62–219.05) | 250.56 (205.72–255.11) | 19.92 (19.85–20.00) | 25.46 (23.24–28.86) |
| Enabled | 81.46 (77.20–125.24) | 268.56 (252.42–320.12) | 289.38 (272.51–344.61) | 19.92 (19.86–20.00) | 25.32 (23.60–26.38) |

Values give the median and observed range. The disabled drain median differed from baseline by 6.24 ms. The reducer-to-inspection interval ends before metric updates. The median 4,000-event p95 was 33.63 µs (30.87–51.54) at baseline, 33.79 µs (26.75–36.29) disabled and 42.79 µs (30.58–50.83) enabled. Enablement raised the 4,000-event drain median by about 24% from the disabled run. The measurements support explicit opt-in and describe this workload on the recorded host.

## Additional peer checks

The final compiled source also passed termination, emissions, both clocks, registration cancellation, timer handle timing, failed callbacks, root service ownership and reviewed persistence on both peers. These checks used the corresponding earlier story probes. The optional path tests also passed the repository's focused coverage and conformance runs.


## Reviewed peer regressions

Set `probe=diagnostics-review`. Both Effect peers recorded creation and termination in the original registry when the caller changed registries. Owner closure failed in both reporting lifetimes when the child defect propagated. The optional summaries identified the two failed closes. The owner retained its full failure. A rescheduling handler recorded the transition through zero pending timers. The overdue restore delivered once and sampled zero pending timers.

<!-- probe: diagnostics-review -->

```js
import assert from "node:assert/strict"
import { Effect, Metric, Scope, Exit, Logger, References } from "effect"
import { createActor, createMachine, fromEffect, SimulatedClock, raise } from "@jambudipa/xstate-effect"

const registryA = new Map()
const registryB = new Map()
const lifecycle = (metrics) => metrics.filter(({ id }) => id === "xstate.actor.lifecycle")
  .map(({ attributes, state }) => [attributes.phase, state.count])
const read = (registry) => Effect.provideService(Metric.snapshot, Metric.MetricRegistry, registry)

const split = Effect.scoped(Effect.gen(function* () {
  const actor = yield* Effect.provideService(createActor(createMachine({}), { diagnostics: true }), Metric.MetricRegistry, registryA)
  yield* Effect.provideService(actor.stop, Metric.MetricRegistry, registryB)
  return { left: lifecycle(yield* read(registryA)), right: lifecycle(yield* read(registryB)) }
}))
const registry = await Effect.runPromise(split)
assert.deepEqual(registry.left, [["created", 1], ["terminated", 1]])
assert.deepEqual(registry.right, [])

const summaries = []
const cleanup = Effect.scoped(Effect.gen(function* () {
  const owner = yield* Scope.fork(yield* Effect.scope)
  const parent = yield* Scope.provide(createActor(createMachine({
    invoke: { id: "worker", src: fromEffect(() => Effect.andThen(
      Effect.addFinalizer(() => Effect.die(new Error("single child defect"))), Effect.never
    )) }
  }), { id: "parent", diagnostics: true }), owner)
  yield* parent.start
  const closed = yield* Effect.exit(Scope.close(owner, Exit.void))
  const records = (yield* Metric.snapshot).filter(({ id }) => id === "xstate.actor.cleanup_failures")
  return { closed: closed._tag, count: records[0]?.state.count, summaries: summaries.sort() }
})).pipe(
  Effect.provideService(Metric.MetricRegistry, new Map()),
  Effect.provideService(References.MinimumLogLevel, "Debug"),
  Effect.provide(Logger.layer([Logger.make(({ message }) => {
    for (const item of message) {
      if (item?.type === "xstate.diagnostics.cleanup") summaries.push(item.actorId)
    }
  })]))
)
const cleanupResult = await Effect.runPromise(cleanup)
assert.deepEqual(cleanupResult, { closed: "Failure", count: 2, summaries: ["parent", "worker"] })

const timers = Effect.scoped(Effect.gen(function* () {
  const clock = new SimulatedClock()
  const actor = yield* createActor(createMachine({
    entry: raise({ type: "TICK" }, { delay: 25, id: "first" }),
    on: { TICK: { actions: raise({ type: "NEXT" }, { delay: 50, id: "second" }) } }
  }), { clock, diagnostics: true })
  yield* actor.start
  yield* clock.increment(25)
  const sample = (yield* Metric.snapshot).find(({ id }) => id === "xstate.system.pending_timers")
  return { count: sample?.state.count, min: sample?.state.min, sum: sample?.state.sum }
})).pipe(Effect.provideService(Metric.MetricRegistry, new Map()))
const timerResult = await Effect.runPromise(timers)
assert.deepEqual(timerResult, { count: 3, min: 0, sum: 2 })

const overdue = Effect.scoped(Effect.gen(function* () {
  const clock = new SimulatedClock()
  let deliveries = 0
  const machine = createMachine({
    entry: raise({ type: "TICK" }, { delay: 25, id: "first" }),
    on: { TICK: { actions: () => Effect.sync(() => { deliveries++ }) } }
  })
  const initial = yield* createActor(machine, { clock })
  yield* initial.start
  const snapshot = yield* initial.getPersistedSnapshot
  yield* initial.stop
  yield* clock.increment(26)
  const restored = yield* createActor(machine, { clock, snapshot, diagnostics: true })
  yield* restored.start
  const pending = (yield* Metric.snapshot).find(({ id }) => id === "xstate.system.pending_timers")
  return { deliveries, count: pending?.state.count, min: pending?.state.min }
})).pipe(Effect.provideService(Metric.MetricRegistry, new Map()))
const overdueResult = await Effect.runPromise(overdue)
assert.deepEqual(overdueResult, { deliveries: 1, count: 1, min: 0 })
console.log(JSON.stringify({ registry, cleanup: cleanupResult, timers: timerResult, overdue: overdueResult }))
```

Set `probe=diagnostics-shared-cleanup`. The parent and its statechart-invoked child register the same failure Effect. Both peers recorded two failed closes and preserved both occurrences of the same reason in the owner's Cause.

<!-- probe: diagnostics-shared-cleanup -->

```js
import assert from "node:assert/strict"
import { Effect, Metric, Scope, Exit, Logger } from "effect"
import { createActor, createMachine, fromEffect } from "@jambudipa/xstate-effect"

const verify = Effect.scoped(Effect.gen(function* () {
  const owner = yield* Scope.fork(yield* Effect.scope)
  const shared = Effect.die(new Error("one reason reused"))
  const install = Effect.addFinalizer(() => shared)
  const parent = yield* Scope.provide(createActor(createMachine({
    entry: () => install,
    invoke: { id: "worker", src: fromEffect(() => Effect.andThen(install, Effect.never)) }
  }), { diagnostics: true }), owner)
  yield* parent.start
  const closed = yield* Effect.exit(Scope.close(owner, Exit.void))
  const sample = (yield* Metric.snapshot).find(({ id }) => id === "xstate.actor.cleanup_failures")
  return { count: sample?.state.count, closed: closed._tag,
    reasons: Exit.isFailure(closed) ? closed.cause.reasons.length : undefined,
    sameReason: Exit.isFailure(closed) && closed.cause.reasons[0] === closed.cause.reasons[1] }
})).pipe(Effect.provideService(Metric.MetricRegistry, new Map()), Effect.provide(Logger.layer([])))
const actual = await Effect.runPromise(verify)
assert.deepEqual(actual, { count: 2, closed: "Failure", reasons: 2, sameReason: true })
console.log(JSON.stringify(actual))
```
