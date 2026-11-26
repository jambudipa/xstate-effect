/**
 * The opt-in Effect metrics and cleanup summaries of an actor system (`diagnostics: true`).
 * A telemetry failure never reaches actor delivery or cleanup.
 *
 * @since 0.5.0
 * @module internal/diagnostics
 */
import { Clock, Context, Duration, Effect, Exit, Metric, Option, Predicate, References } from "effect"

/** Marks an opted-in actor system so matching copies of the library share its setting. */
const DiagnosticsEnabled = Symbol.for("@jambudipa/xstate-effect/diagnostics")

/** Captures the root registry and fixes the attributes for all system measurements. */
export const capture = Effect.map(Metric.MetricRegistry, (registry) =>
  Context.make(Metric.MetricRegistry, registry).pipe(Context.add(Metric.CurrentMetricAttributes, {}))
)

/** Enables diagnostics with the system's captured metric context. */
export const enable = (system: object, metrics: Context.Context<never>): void => {
  Object.defineProperty(system, DiagnosticsEnabled, { value: metrics })
}

/** Reads the immutable metric context recorded on the actor's system. */
export const forSystem = (system: object): Option.Option<Context.Context<never>> =>
  Predicate.hasProperty(system, DiagnosticsEnabled) && Context.isContext(system[DiagnosticsEnabled])
    ? Option.some(system[DiagnosticsEnabled])
    : Option.none()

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
const update = <Input, State>(
  metrics: Context.Context<never>,
  metric: Metric.Metric<Input, State>,
  input: Input
): Effect.Effect<void> => observe(Effect.provide(Metric.update(metric, input), metrics))

/** Records one constructed actor. */
export const created = (metrics: Context.Context<never>): Effect.Effect<void> => update(metrics, createdCounter, 1)
/** Records one actor termination. */
export const terminated = (metrics: Context.Context<never>): Effect.Effect<void> => update(metrics, terminatedCounter, 1)
/** Records a count from the scheduler's logical timer registry. */
export const timers = (metrics: Context.Context<never>, count: number): Effect.Effect<void> =>
  update(metrics, timerCount, count)

/** Counts a failed lifetime close and summarizes the existing cleanup report. */
export const cleanup = (
  metrics: Context.Context<never>,
  actorId: string,
  sessionId: string,
  reasons: number
): Effect.Effect<void> =>
  Effect.andThen(
    update(metrics, cleanupCounter, 1),
    observe(Effect.provide(Effect.logDebug({
      type: "xstate.diagnostics.cleanup",
      actorId,
      sessionId,
      reasons,
    }), summaryContext))
  )

/** Reads the monotonic clock as an Exit, so a failing clock skips the sample, not the work. */
const timestamp = Effect.exit(Effect.map(Clock.Clock, (clock) => clock.monotonicTimeNanosUnsafe()))

/**
 * Measures one macrostep and preserves the operation's result and cause. `depth` is sampled
 * by the caller when the event leaves the queue; a failed macrostep records neither sample.
 */
export const macrostep = Effect.fnUntraced(function* <A, E, R>(
  metrics: Context.Context<never>,
  depth: number,
  work: Effect.Effect<A, E, R>
): Effect.fn.Return<A, E, R> {
  const start = yield* timestamp
  const result = yield* work
  const end = yield* timestamp
  yield* update(metrics, mailboxDepth, depth)
  if (Exit.isSuccess(start) && Exit.isSuccess(end)) {
    yield* update(metrics, macrostepDuration, Duration.nanos(end.value - start.value))
  }
  return result
})
