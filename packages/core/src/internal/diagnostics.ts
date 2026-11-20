/**
 * @since 0.4.2
 * @module internal/diagnostics
 */
import { Cause, Clock, Context, Duration, Effect, Exit, Metric, Option, Predicate, References } from "effect"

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

/** The reasons already reported by cleanups nested within one actor's close. */
interface CleanupClosure {
  /** The owning system's captured metric context. */
  readonly metrics: Context.Context<never>
  /** Occurrence counts for propagated reasons from closures of the same system. */
  readonly reasons: WeakMap<Cause.Reason<unknown>, number>
}

/** Carries the active closures so each system can filter its own propagated reasons. */
const CleanupClosures = Context.Reference<ReadonlyArray<CleanupClosure>>(
  "@jambudipa/xstate-effect/diagnostics/CleanupClosures",
  { defaultValue: () => [] }
)

/** Tracks descendant failures for this invocation of a lifetime's finalizers. */
export const withCleanup = <A, E, R>(
  metrics: Context.Context<never>,
  work: Effect.Effect<A, E, R>
): Effect.Effect<A, E, R> =>
  Effect.updateService(work, CleanupClosures, (ancestors) => [
    ...ancestors,
    { metrics, reasons: new WeakMap<Cause.Reason<unknown>, number>() },
  ])

/** Records a failed cleanup's own reasons and leaves the original cause with its caller. */
export const cleanup = (
  metrics: Context.Context<never>,
  actorId: string,
  sessionId: string,
  cause: Cause.Cause<unknown>
): Effect.Effect<void> =>
  Effect.flatMap(CleanupClosures, (closures) => {
    const descendants = closures.at(-1)?.reasons
    const own = cause.reasons.filter((reason) => {
      if (descendants === undefined) return true
      const occurrences = descendants.get(reason)
      if (occurrences === undefined) return true
      if (occurrences === 1) descendants.delete(reason)
      else descendants.set(reason, occurrences - 1)
      return false
    })
    for (const ancestor of closures.slice(0, -1)) {
      if (ancestor.metrics === metrics) {
        const reasons = ancestor.reasons
        for (const reason of own) reasons.set(reason, (reasons.get(reason) ?? 0) + 1)
      }
    }
    if (own.every(Cause.isInterruptReason)) return Effect.void
    return Effect.andThen(
      update(metrics, cleanupCounter, 1),
      observe(Effect.provide(Effect.logDebug({
        type: "xstate.diagnostics.cleanup",
        actorId,
        sessionId,
        reasons: own.length,
      }), summaryContext))
    )
  })

/** Reads the monotonic clock synchronously and keeps clock defects in the measurement. */
const timestamp = Effect.exit(Effect.map(Clock.Clock, (clock) => clock.monotonicTimeNanosUnsafe()))

/** Measures one completed macrostep and preserves the operation's result and cause. */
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
