/**
 * An owned, acknowledged request to close an actor's owner scope.
 *
 * @since 0.5.0
 * @module OwnerClose
 */
import { Deferred, Effect, Exit, Fiber, Option, Scheduler, Scope } from "effect"
import type { ActorRefBase } from "./ActorRef.js"
import * as Errors from "./Errors.js"
import { ActorLifetimeKey, CapturedClosingActors, ClosingActors, OwnerCloseSupervisor } from "./internal/actorOwnership.js"
import { ProcessingActors } from "./internal/processingActors.js"

/** The lifetime an actor of a current package copy publishes; none for an older copy. */
const actorLifetime = (actor: ActorRefBase): Option.Option<Scope.Scope> => {
  const descriptor = Object.getOwnPropertyDescriptor(actor, ActorLifetimeKey)
  return descriptor !== undefined && "value" in descriptor
    ? Option.fromNullishOr(descriptor.value as Scope.Scope)
    : Option.none()
}

/**
 * The result of this request worker's own close attempt.
 *
 * @since 0.5.0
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
 * @since 0.5.0
 * @category Actors
 */
export interface OwnerCloseRequest {
  /** Acknowledges acceptance, or reports that the worker ended before acceptance. */
  readonly request: Effect.Effect<"accepted" | "unavailable">
  /** Observes this worker's exit, not the result of a competing owner close. */
  readonly completion: Effect.Effect<OwnerCloseCompletion>
}

/**
 * Pairs an actor from an older package copy with its captured lifetime scope.
 *
 * @since 0.5.0
 * @category Actors
 */
export interface OwnerCloseScopeWitness {
  /** The actor identity present in the inherited context. */
  readonly actor: ActorRefBase
  /** The actor's lifetime, captured during startup before providing another scope. */
  readonly scope: Scope.Scope
}

/**
 * Creates a close worker owned by the current scope. Creation closes nothing: the worker
 * closes `owner` with `closeExit` only when `request` runs.
 *
 * The request acknowledges the worker without waiting for owner cleanup. The
 * completion describes only this worker's attempt. If another close claimed
 * the owner first, `claimed` is false and its cleanup may still be running.
 * A supervisor inside the owner cannot use parallel closure along that path.
 * Scope witnesses identify closing actors from older copies. Supply each actor's
 * actual lifetime; a wrong scope can cause an early result or a wait cycle.
 * Creation fails with `OwnerCloseSupervisorError` for a parallel path to the owner, a
 * duplicate or conflicting witness, or an inherited closing actor without a witness.
 *
 * @since 0.5.0
 * @category Actors
 */
export const makeOwnerCloseRequest = (
  owner: Scope.Closeable,
  closeExit: Exit.Exit<unknown, unknown> = Exit.void,
  witnesses: ReadonlyArray<OwnerCloseScopeWitness> = []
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

    for (const witness of witnesses) {
      if (witnesses.filter((entry) => entry.actor === witness.actor).length > 1) {
        return yield* Effect.fail(new Errors.OwnerCloseSupervisorError({
          message: "An actor has more than one owner-close scope witness",
        }))
      }
      if (Option.exists(actorLifetime(witness.actor), (known) => known !== witness.scope)) {
        return yield* Effect.fail(new Errors.OwnerCloseSupervisorError({
          message: "An owner-close scope witness conflicts with the actor's lifetime",
        }))
      }
    }

    const closing = [...yield* ClosingActors, ...yield* CapturedClosingActors]
    const unknownActors = closing.filter((actor, index) =>
      closing.indexOf(actor) === index && Option.isNone(actorLifetime(actor)) &&
      !witnesses.some((witness) => witness.actor === actor)
    )
    if (unknownActors.length > 0) {
      return yield* Effect.fail(new Errors.OwnerCloseSupervisorError({
        message: "An inherited closing actor needs an owner-close scope witness",
        unknownActors,
      }))
    }
    const ownsSupervisor = (actor: ActorRefBase): boolean => {
      const known = actorLifetime(actor)
      const witness = witnesses.find((entry) => entry.actor === actor)
      // A legacy processing-only marker keeps its previous behavior.
      if (Option.isNone(known) && witness === undefined) return true
      let scope: Scope.Scope | undefined = supervisor
      while (scope !== undefined) {
        if (Option.exists(known, (lifetime) => lifetime === scope) || witness?.scope === scope) return true
        scope = scope.parent
      }
      return false
    }

    const mode = (yield* Scheduler.Scheduler).executionMode
    const requested = yield* Deferred.make<void>()
    const acknowledged = yield* Deferred.make<"accepted" | "unavailable">()
    const completed = yield* Deferred.make<OwnerCloseCompletion>()
    let claimed = false

    const worker = Effect.flatMap(Effect.fiberId, (fiber) => Effect.uninterruptibleMask((restore) => Effect.onExit(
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
    )).pipe(
      Effect.provideService(OwnerCloseSupervisor, Option.some({ scope: supervisor, fiber })),
      Effect.updateService(ProcessingActors, (actors) => actors.filter(ownsSupervisor)),
      // Updated actors use the worker's fiber and scope, so forks cannot inherit their exemption.
      // A witnessed older actor still needs its marker because it does not know that identity.
      Effect.updateService(ClosingActors, (actors) =>
        actors.filter((actor) => Option.isNone(actorLifetime(actor)) && ownsSupervisor(actor))),
      Effect.updateService(CapturedClosingActors, (actors) =>
        actors.filter((actor) => Option.isNone(actorLifetime(actor)) && ownsSupervisor(actor)))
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
