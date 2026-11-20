/**
 * @since 0.4.2
 * @module internal/diagnostics
 */
import { Cause, Clock, Context, Duration, Effect, Exit, Metric, Predicate, References } from "effect"

/** Marks an opted-in actor system so matching copies of the library share its setting. */
const DiagnosticsEnabled = Symbol.for("@jambudipa/xstate-effect/diagnostics")

/** Enables diagnostics for the system and all actors that join it. */
export const enable = (system: object): void => {
  Object.defineProperty(system, DiagnosticsEnabled, { value: true })
}

/** Reads the immutable opt-in on the actor's system. */
export const enabled = (system: object): boolean =>
  Predicate.hasProperty(system, DiagnosticsEnabled) && system[DiagnosticsEnabled] === true

/** Buckets the count samples and distinguishes an empty mailbox or scheduler. */
const countBoundaries = [0, 1, 4, 16, 64, 256, 1024, 4096]

/** Counts actors as construction completes. */
const createdCounter = Metric.counter("xstate.actor.lifecycle", { attributes: { phase: "created" } })
/** Counts terminal publications. */
const terminatedCounter = Metric.counter("xstate.actor.lifecycle", { attributes: { phase: "terminated" } })
/** Counts failed actor cleanups. */
const cleanupCounter = Metric.counter("xstate.actor.cleanup_failures")
/** Records elapsed milliseconds for completed event macrosteps. */
const macrostepDuration = Metric.timer("xstate.actor.macrostep_duration")
/** Records the remaining mailbox depth when an event leaves the queue. */
const mailboxDepth = Metric.histogram("xstate.actor.mailbox_depth", { boundaries: countBoundaries })
/** Records the logical pending timer count as the scheduler operates. */
const timerCount = Metric.histogram("xstate.system.pending_timers", { boundaries: countBoundaries })

/** Removes application log annotations and spans from the cleanup summary. */
const summaryContext = Context.make(References.CurrentLogAnnotations, {}).pipe(
  Context.add(References.CurrentLogSpans, [])
)

/** Keeps a failing telemetry sink from affecting delivery or cleanup. */
const observe = (work: Effect.Effect<void>): Effect.Effect<void> =>
  Effect.catchCause(work, () => Effect.void)

/** Uses the current registry and only the attributes defined by the metric. */
const update = <Input, State>(metric: Metric.Metric<Input, State>, input: Input): Effect.Effect<void> =>
  observe(Effect.provideService(Metric.update(metric, input), Metric.CurrentMetricAttributes, {}))

/** Records one constructed actor. */
export const created = update(createdCounter, 1)
/** Records one actor termination. */
export const terminated = update(terminatedCounter, 1)
/** Records a count from the scheduler's logical timer registry. */
export const timers = (count: number): Effect.Effect<void> => update(timerCount, count)

/** Reports one failed cleanup without passing the cause to the optional sinks. */
export const cleanup = (actorId: string, sessionId: string, cause: Cause.Cause<unknown>): Effect.Effect<void> =>
  Effect.andThen(
    update(cleanupCounter, 1),
    observe(Effect.provide(Effect.logDebug({
      type: "xstate.diagnostics.cleanup",
      actorId,
      sessionId,
      reasons: cause.reasons.length,
    }), summaryContext))
  )

/** Reads the monotonic clock synchronously and keeps clock defects in the measurement. */
const timestamp = Effect.exit(Effect.map(Clock.Clock, (clock) => clock.monotonicTimeNanosUnsafe()))

/** Measures one completed macrostep and preserves the operation's result and cause. */
export const macrostep = Effect.fnUntraced(function* <A, E, R>(
  depth: number,
  work: Effect.Effect<A, E, R>
): Effect.fn.Return<A, E, R> {
  const start = yield* timestamp
  const result = yield* work
  const end = yield* timestamp
  yield* update(mailboxDepth, depth)
  if (Exit.isSuccess(start) && Exit.isSuccess(end)) {
    yield* update(macrostepDuration, Duration.nanos(end.value - start.value))
  }
  return result
})
