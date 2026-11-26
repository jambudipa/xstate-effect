/**
 * The actor lifetime and closure context shared by independent package copies.
 * These markers have no upstream counterpart.
 *
 * @since 0.5.0
 * @module actorOwnership
 */
import { Context, Option } from "effect"
import type { Scope } from "effect"
import type { ActorRefBase } from "../ActorRef.js"

/** Shares an actor's lifetime with owner-close workers in another copy. */
export const ActorLifetimeKey: unique symbol = Symbol.for("@jambudipa/xstate-effect/Actor/lifetime")

/** Identifies the close worker and its supervisor without trusting inherited context alone. */
export const OwnerCloseSupervisor = Context.Reference<Option.Option<{ readonly scope: Scope.Scope; readonly fiber: number }>>(
  "@jambudipa/xstate-effect/Actor/OwnerCloseSupervisor", { defaultValue: Option.none }
)

/** Identifies the actors whose scopes the current fiber is closing. */
export const ClosingActors = Context.Reference<ReadonlyArray<ActorRefBase>>(
  "@jambudipa/xstate-effect/Actor/ClosingActors", { defaultValue: () => [] }
)

/** Preserves closing identities captured by a later actor's finalizers. */
export const CapturedClosingActors = Context.Reference<ReadonlyArray<ActorRefBase>>(
  "@jambudipa/xstate-effect/Actor/CapturedClosingActors", { defaultValue: () => [] }
)
