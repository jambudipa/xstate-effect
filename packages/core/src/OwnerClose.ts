/**
 * An owned, acknowledged request to close an actor's owner scope.
 *
 * @since 0.4.2
 * @module OwnerClose
 */
import { Deferred, Effect, Exit, Fiber, Scheduler, Scope } from "effect"
import * as Errors from "./Errors.js"

/**
 * The result of this request worker's own close attempt.
 *
 * @since 0.4.2
 * @category Actors
 */
export interface OwnerCloseCompletion {
  /** Whether this worker changed the owner from open to closed. */
  readonly claimed: boolean
  /** The exit of this worker, including any defect from the finalizers it ran. */
  readonly exit: Exit.Exit<void>
}

/**
 * A request and the result of the worker that handles it.
 *
 * @since 0.4.2
 * @category Actors
 */
export interface OwnerCloseRequest {
  /** Acknowledges acceptance, or reports that the worker ended before acceptance. */
  readonly request: Effect.Effect<"accepted" | "unavailable">
  /** Observes this worker's exit, not the result of a competing owner close. */
  readonly completion: Effect.Effect<OwnerCloseCompletion>
}

/**
 * Creates a close worker owned by the current scope.
 *
 * The request acknowledges the worker without waiting for owner cleanup. The
 * completion describes only this worker's attempt. If another close claimed
 * the owner first, `claimed` is false and its cleanup may still be running.
 * A supervisor inside the owner cannot use parallel closure along that path.
 *
 * @since 0.4.2
 * @category Actors
 */
export const makeOwnerCloseRequest = (
  owner: Scope.Closeable,
  closeExit: Exit.Exit<unknown, unknown> = Exit.void
): Effect.Effect<OwnerCloseRequest, Errors.OwnerCloseSupervisorError, Scope.Scope> =>
  Effect.uninterruptible(Effect.gen(function* () {
    const supervisor = yield* Effect.scope
    let ancestor: Scope.Scope | undefined = supervisor
    let parallel = false
    while (ancestor !== undefined) {
      parallel = parallel || ancestor.strategy === "parallel"
      if (ancestor === owner) {
        if (parallel) {
          return yield* Effect.fail(new Errors.OwnerCloseSupervisorError({
            message: "A parallel owner close cannot supervise its own close worker",
          }))
        }
        break
      }
      ancestor = ancestor.parent
    }
    const mode = (yield* Scheduler.Scheduler).executionMode
    const requested = yield* Deferred.make<void>()
    const acknowledged = yield* Deferred.make<"accepted" | "unavailable">()
    const completed = yield* Deferred.make<OwnerCloseCompletion>()
    let claimed = false

    const worker = Effect.uninterruptibleMask((restore) => Effect.onExit(
      Effect.gen(function* () {
        yield* restore(Deferred.await(requested))
        yield* Deferred.succeed(acknowledged, "accepted")
        const finalizers = yield* Effect.sync(() => {
          if (owner.state._tag === "Closed") return undefined
          claimed = true
          return Scope.closeUnsafe(owner, closeExit)
        })
        if (finalizers !== undefined) yield* finalizers
      }),
      () => Effect.asVoid(Deferred.succeed(acknowledged, "unavailable"))
    ))

    const fiber = yield* Effect.provideService(
      Effect.forkIn(worker, supervisor, { startImmediately: true, uninterruptible: false }),
      Scheduler.Scheduler,
      new Scheduler.MixedScheduler(mode)
    )
    // A closed supervisor can interrupt the fiber before its exit handler runs.
    yield* Effect.sync(() => fiber.addObserver((exit) => {
      Deferred.doneUnsafe(acknowledged, Exit.succeed("unavailable"))
      Deferred.doneUnsafe(completed, Exit.succeed({ claimed, exit }))
    }))
    // Effect 4.0 can miss a supervisor close during fiber installation.
    if (supervisor.state._tag === "Closed") yield* Fiber.interrupt(fiber)

    return {
      request: Effect.andThen(Deferred.done(requested, Exit.void), Deferred.await(acknowledged)),
      completion: Deferred.await(completed),
    }
  }))
