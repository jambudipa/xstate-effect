/**
 * @since 0.1.0
 * @module Actor
 *
 * Actor is a running instance of an ActorLogic.
 */
import {
  Cause,
  Context,
  Deferred,
  Effect,
  Exit,
  Fiber,
  MutableHashMap,
  Option,
  Queue,
  Ref,
  Result,
  Scheduler,
  SubscriptionRef,
  Scope,
  HashMap,
  Chunk,
  Stream,
  Layer,
  Pipeable,
  Inspectable,
  Predicate,
  pipe,
  PubSub,
} from "effect"
import * as Diagnostics from "./internal/diagnostics.js"
import type { AnyMachineSnapshot, Snapshot } from "./Snapshot.js"
import * as Snap from "./Snapshot.js"
import type { EventObject } from "./Event.js"
import { DoneActorEvent, ErrorActorEvent, InitEvent, SnapshotEvent, StopEvent } from "./Event.js"
import type { ActorLogic, ActorScopeService, ActorSystemService } from "./ActorLogic.js"
import * as AL from "./ActorLogic.js"
import type { ActorRef, SnapshotStream } from "./ActorRef.js"
import * as AR from "./ActorRef.js"
import { type Clock, makeActorSystem } from "./ActorSystem.js"
import { devToolsAdapter } from "./dev/index.js"
import type { SerializationError } from "./Errors.js"
import * as Errors from "./Errors.js"
import { isolateCallback, reportUnhandledError } from "./internal/reportError.js"
import { eventString } from "./internal/eventString.js"
import { type Drain, DrainKey, RegistrationAllowedKey, type WaitingDelivery, WaitingDeliveryKey } from "./internal/delivery.js"
import { ActorLifetimeKey, CapturedClosingActors, ClosingActors, OwnerCloseSupervisor } from "./internal/actorOwnership.js"
import { ProcessingActors } from "./internal/processingActors.js"
import { hasAgentBrand, type NotAgentLogic, type NotInlineChild } from "./internal/agentBrand.js"
import { capabilityFor, isLogicCapability } from "./internal/logicCapability.js"
import type { InspectionEventInput } from "./inspection.js"
import {
  ACTOR_REF_TYPE,
  decodeScheduledEvents,
  type PersistedActorRef,
  type PersistedScheduledEvent,
  persistScheduledEvents,
  resolveEventTarget,
  type ScheduledEventScope,
  validateRestoredSnapshot,
  withScheduledEvents,
} from "./persistence.js"
import type { AnyStateMachine } from "./StateMachine.js"
import type { ProcessingStatus, ActorOptions, ActorOptionsArgs } from "./Types.js"
import * as Types from "./Types.js"

// ============================================================
// VARIANCE HELPERS
// ============================================================

/**
 * Creates variance markers for ActorRef TypeId.
 * @internal
 */
const makeActorRefVariance = <
  TSnapshot extends Snapshot,
  TEvent extends EventObject,
  TEmitted extends EventObject
>(): Types.Variance.ActorRef<TSnapshot, TEvent, TEmitted> => ({
  _Snapshot: (_: never): TSnapshot => _,
  _Event: (_: TEvent) => _,
  _Emitted: (_: never): TEmitted => _,
})

// ============================================================
// ACTOR TYPE ID
// ============================================================

/**
 * Type ID for Actor.
 *
 * @since 0.1.0
 * @category Type ID
 */
export const ActorTypeId: unique symbol = Symbol.for("@jambudipa/xstate-effect/Actor")

/**
 * Type ID type for Actor.
 *
 * @since 0.1.0
 * @category Type ID
 */
export type ActorTypeId = typeof ActorTypeId

// ============================================================
// ACTOR INTERFACE
// ============================================================

/**
 * A value derived from an actor's snapshot (upstream `Readable`, the result of
 * `actor.select`), in Effect form (D6): `get` and `subscribe` follow upstream, and `changes` is
 * the stream form of the subscription.
 *
 * @example
 * ```ts
 * import { Effect } from "effect"
 * import { assign, createActor, createMachine } from "@jambudipa/xstate-effect"
 *
 * const machine = createMachine({
 *   types: {} as { context: { count: number }; events: { type: "INC" } },
 *   context: { count: 0 },
 *   on: { INC: { actions: assign({ count: ({ context }) => context.count + 1 }) } }
 * })
 *
 * const program = Effect.gen(function* () {
 *   const actor = yield* createActor(machine)
 *   yield* actor.start
 *   const count = actor.select(({ context }) => context.count)
 *   yield* count.subscribe((value) => Effect.log(`count: ${value}`))
 *   yield* actor.send({ type: "INC" })
 *   return yield* count.get
 * })
 * ```
 *
 * @since 0.1.0
 * @category Actor
 */
export interface Readable<out T> {
  /**
   * The selected value of the snapshot the actor holds now (upstream `get()`). It never
   * waits; what the selector throws is a defect.
   *
   * @since 0.1.0
   */
  readonly get: Effect.Effect<T>

  /**
   * Subscribes to the selected value (upstream `subscribe`), as `actor.subscribe` does
   * (SD-24): `observer` receives nothing at subscription time, then, for each snapshot the
   * actor publishes, the selected value when the equality function finds it different from the
   * last value given (at first, the value selected when this subscription runs). What the
   * selector, the equality function or the observer throws, fails or dies with is reported
   * through the logger, and the subscription goes on (SD-21). The subscription ends when the
   * caller's scope closes (upstream `unsubscribe`).
   *
   * @since 0.1.0
   */
  readonly subscribe: (observer: (value: T) => Effect.Effect<void>) => Effect.Effect<void, never, Scope.Scope>

  /**
   * Stream of the selected value (port only, D6): the value of the snapshot the actor holds
   * when the stream runs, then each value that the equality function finds different from the
   * last value given. It ends and fails as the actor's `changes` stream does.
   *
   * @since 0.1.0
   */
  readonly changes: Stream.Stream<T, unknown>
}

/**
 * Actor is a running instance of an ActorLogic. An actor is also its own reference
 * (upstream `this.ref = this`): `actor.ref` is the actor, and `system.get` gives the object
 * that `createActor` returned.
 *
 * @since 0.1.0
 * @category Actor
 */
export interface Actor<
  in out TSnapshot extends Snapshot,
  in out TEvent extends EventObject,
  out TEmitted extends EventObject = EventObject
> extends ActorRef<TSnapshot, TEvent, TEmitted> {
  /** The type-level variance markers; at run time only the key's presence is read (`isActor`). */
  readonly [ActorTypeId]: Types.Variance.Actor<TSnapshot, TEvent, TEmitted>

  /** Unique actor ID */
  readonly id: string

  /** Session ID (unique per actor instance) */
  readonly sessionId: string

  /**
   * The systemId the actor is registered under (the `systemId` option), `undefined` without
   * one (upstream `Actor.systemId`).
   *
   * @since 0.1.0
   */
  readonly systemId: string | undefined

  /**
   * Whether the actor sends each snapshot to its parent (the `syncSnapshot` option; upstream
   * `Actor._syncSnapshot`). A persisted child keeps it (SD-7).
   *
   * @since 0.1.0
   */
  readonly _syncSnapshot: boolean

  /** Actor logic (its input type is not kept: the actor received its input at creation) */
  readonly logic: ActorLogic<TSnapshot, TEvent, never, TEmitted, unknown>

  /**
   * Reactive snapshot access (internal - use snapshotStream for external access). It holds
   * the snapshot from creation on: the initial snapshot until the actor processes events.
   */
  readonly snapshot: SubscriptionRef.SubscriptionRef<TSnapshot>

  /**
   * The snapshot the actor holds now (upstream `getSnapshot`): the initial snapshot before
   * `start`, then the snapshot after the last processed event. It never waits.
   *
   * @since 0.1.0
   */
  readonly getSnapshot: Effect.Effect<TSnapshot>

  /**
   * The persisted form of the snapshot the actor holds now (upstream
   * `getPersistedSnapshot`), through the logic's `getPersistedSnapshot`, with the delayed
   * events the actor scheduled that are pending under `scheduledEvents` (P4; no key when
   * there is none). It never waits.
   *
   * @since 0.1.0
   */
  readonly getPersistedSnapshot: Effect.Effect<unknown, SerializationError>

  /**
   * Covariant snapshot stream for external consumption.
   *
   * Unlike `snapshot` (SubscriptionRef which is invariant), SnapshotStream
   * is covariant in its type parameter, making it suitable for use in
   * collections and when you need `SnapshotStream<SpecificSnapshot>` to be
   * assignable to `SnapshotStream<Snapshot<unknown>>`.
   *
   * `stream` is {@link Actor.changes}: it ends when the actor is done or stopped and fails with
   * the actor's error. `changes` is the same stream without its first value (the current
   * snapshot).
   *
   * @since 0.1.0
   */
  readonly snapshotStream: SnapshotStream<TSnapshot, unknown>

  /**
   * Sends an event to this actor (SD-23). From outside every actor's processing, a send to a
   * running actor completes after the event's macrostep commits, so `getSnapshot` right after
   * it shows the result. A send made from inside an actor's processing or callbacks, or
   * before `start`, only queues the event. A send to a stopped, done or errored actor is
   * dropped with the upstream warning. A send never fails.
   */
  readonly send: (event: TEvent) => Effect.Effect<void>

  /**
   * Starts the actor: runs the logic's `start`, the initial actions queued at creation, then
   * the events sent before `start`, in the actor's own fiber and scope (D12). On an actor that
   * started, stopped, or is done or errored, `start` does nothing. It never fails: an actor
   * whose snapshot already has status `error`, or whose logic's `start` or initial actions
   * fail, ends in status `error` with the original value (SD-4), as upstream's `start` does.
   * An actor whose snapshot already has status `done` runs its initial actions, notifies its
   * observers once and ends at once: no logic `start`, no processing, later sends warn, and
   * its parent receives `xstate.done.actor.<id>` (upstream `start`, case 'done').
   */
  readonly start: Effect.Effect<void>

  /**
   * Stops the actor (D12). The queued events are dropped and later sends warn. The macrostep
   * in progress commits; then the actor's fiber ends and its logic takes the stop event
   * (upstream `xstate.stop`): machine, promise, callback and observable logic give status
   * `stopped` (a machine stops its children and keeps none in `children`), transition logic
   * gives what its reducer returns for the event and stays `active`. Then its scheduled events
   * are cancelled and its scope closes (its finalizers run once). Concurrent external stops
   * await the same termination. A sequential finalizer can call its actor's stop directly.
   * A parallel finalizer can await acceptance from a supervised `makeStopRequest`.
   * A not-started actor keeps its snapshot and never starts (upstream). Closing the scope that
   * owns the actor stops it too, but its logic never takes the stop event (upstream has no such
   * scope): a running, active actor ends with status `stopped`. Only a root actor stops this
   * way: for an actor with a parent (a spawned or invoked child, or one created with the
   * `parent` option) the Effect dies with `A non-root actor cannot be stopped directly.` and
   * the actor goes on (upstream `stop` throws); its parent stops it (`stopChild`, its own stop).
   */
  readonly stop: Effect.Effect<void>

  /**
   * Gives the latest published snapshot when the stream runs, then each published update
   * (SD-24). Before startup it gives the initial snapshot, including an initially done
   * snapshot. Cleanup ends the stream on stop or completion, without repeating a snapshot.
   * An errored actor fails the stream with its original error after cleanup (SD-4).
   * A reader that arrives after cleanup receives the same terminal outcome.
   *
   * A running stream is an observer with an error listener (SD-21). The Effect logger
   * reports defective cleanup separately from the actor's original error.
   *
   * This is the Effect-idiomatic way to observe snapshot changes,
   * allowing use of all Stream combinators.
   *
   * The stream reads the actor when it runs, not when it is built: a stream forked with
   * `Effect.forkScoped` starts later, after the sends that follow the fork. Fork it with
   * `{ startImmediately: true }` to receive the snapshots of those sends.
   *
   * @since 0.1.0
   */
  readonly changes: Stream.Stream<TSnapshot, unknown>

  /**
   * Subscribes to snapshots as XState does (SD-24): `observer` receives each snapshot the
   * actor publishes after this call, one per processed event, and nothing at subscription
   * time. A subscriber added before `start` receives the initial snapshot once. Active
   * snapshots publish at startup, and done snapshots publish after cleanup.
   * Each call starts in the processing that publishes the snapshot: a call that never waits
   * ends before the `send` of the event returns, as upstream's synchronous call does; a call
   * that waits goes on in its own fiber, and the actor does not wait for it. The calls of one
   * subscriber run one at a time, in order.
   * It never receives a snapshot with status `error` or `stopped` (upstream calls no `next`
   * for them). After stop cleanup it receives the active snapshot that a transition logic
   * gives for the stop event. An observer that throws, fails or dies is reported through the
   * logger and keeps its subscription (SD-21). It is an observer without an error listener,
   * so an actor that errors while it is subscribed reports the error through the Effect
   * logger (upstream `_reportError`). The subscription ends when the caller's scope closes.
   */
  readonly subscribe: (
    observer: (snapshot: TSnapshot) => Effect.Effect<void>
  ) => Effect.Effect<void, never, Scope.Scope>

  /**
   * A value derived from the actor's snapshot (upstream `select`): `selector` maps a snapshot
   * to the value, and `equalityFn` (default `Object.is`) decides whether a new value differs
   * from the last one given. It is synchronous; the selector runs only when the result is read
   * or subscribed to.
   *
   * @since 0.1.0
   */
  readonly select: <TSelected>(
    selector: (snapshot: TSnapshot) => TSelected,
    equalityFn?: (a: TSelected, b: TSelected) => boolean
  ) => Readable<TSelected>

  /**
   * Stream of emitted events: each event the actor emits after the stream starts to run,
   * after the macrostep that emits it commits. The stream ends when the actor ends (stop,
   * done or error), after the last event it gives; a stream run after the end ends at once.
   *
   * This is the Effect-idiomatic way to observe emitted events,
   * allowing use of all Stream combinators. The stream subscribes when it runs, not when it is
   * built: a stream forked with `Effect.forkScoped` starts later, after the sends that follow
   * the fork. Fork it with `{ startImmediately: true }` to receive the events of those sends.
   *
   * @example
   * ```ts
   * yield* actor.emissions.pipe(
   *   Stream.filter((e) => e.type === "notification"),
   *   Stream.tap((e) => sendNotification(e)),
   *   Stream.runDrain
   * )
   * ```
   *
   * @since 0.1.0
   */
  readonly emissions: Stream.Stream<TEmitted>

  /**
   * Subscribes to emitted events (upstream `actor.on`): `handler` runs for each emitted event
   * of `type`, or of any type for `"*"`, after the macrostep that emits it commits, while the
   * `Scope` it ran in stays open. The `emissions` property gives the same events as a
   * `Stream.Stream<TEmitted>` for Effect's Stream combinators.
   */
  readonly on: <TType extends TEmitted["type"] | "*">(
    type: TType,
    handler: (event: AR.EmittedOfType<TEmitted, TType>) => Effect.Effect<void>
  ) => Effect.Effect<void, never, Scope.Scope>

  /**
   * The ActorRef for this actor: the actor itself (upstream `this.ref = this`).
   */
  readonly ref: ActorRef<TSnapshot, TEvent, TEmitted>

  /**
   * Reference to the actor system.
   */
  readonly system: ActorSystemService

  /**
   * The actor's clock (upstream `Actor.clock`): its `clock` option, else its system's clock
   * (the root's `clock` option, else a clock on the Effect clock). The system's scheduler
   * starts delayed events on the system's clock.
   *
   * @since 0.1.0
   */
  readonly clock: Clock

  /**
   * Parent actor reference, if any.
   */
  readonly _parent: Option.Option<AR.AnyActorRef>
}

/**
 * Any actor (upstream `AnyActor`, which is `Actor<any>`): every actor that `createActor`
 * returns fits it. `Actor` is invariant in its snapshot and event types, and the port has no
 * `any` (SD-22), so it is a structural supertype, as {@link AR.AnyActorRef} is: the
 * reference members, the actor's own `id`, `sessionId`, `start` and `stop`, and a snapshot
 * with the `value`, `context` and `children` a machine snapshot adds, each optional.
 *
 * @example
 * ```ts
 * let service: AnyActor
 * service = yield* createActor(machine)
 * yield* service.start
 * ```
 *
 * @since 0.1.0
 * @category Actor
 */
export interface AnyActor extends AR.AnyActorRef {
  /** The marker every actor carries; its variance is not checked here. */
  readonly [ActorTypeId]: unknown
  /** Unique actor ID */
  readonly id: string
  /** Session ID (unique per actor instance) */
  readonly sessionId: string
  /** The snapshot the actor holds now, with the fields of a machine's, if it has them */
  readonly getSnapshot: Effect.Effect<AnyActor.Snapshot>
  /** The snapshots the actor takes, as {@link Actor}'s `changes` */
  readonly changes: Stream.Stream<AnyActor.Snapshot, unknown>
  /** Starts the actor, as {@link Actor}'s `start` */
  readonly start: Effect.Effect<void>
  /** Stops the actor, as {@link Actor}'s `stop` */
  readonly stop: Effect.Effect<void>
}

/**
 * @since 0.1.0
 * @category Actor
 */
export declare namespace AnyActor {
  /**
   * The snapshot of any actor: a `Snapshot` with the `value`, `context` and `children` of a
   * machine snapshot as optional fields, which every snapshot fits.
   *
   * @since 0.1.0
   */
  export type Snapshot = import("./Snapshot.js").Snapshot & {
    readonly value?: unknown
    readonly context?: unknown
    readonly children?: Readonly<Record<string, AR.AnyActorRef>>
  }
}

/**
 * Type guard for Actor.
 *
 * @since 0.1.0
 * @category Guards
 */
export const isActor = (u: unknown): u is Actor.Any =>
  Predicate.hasProperty(u, ActorTypeId)

// ============================================================
// ACTOR NAMESPACE
// ============================================================

/**
 * @since 0.1.0
 * @category Actor
 */
export declare namespace Actor {
  /**
   * Extract the Snapshot type from an Actor.
   *
   * @since 0.1.0
   */
  export type SnapshotOf<T> = T extends { readonly snapshot: SubscriptionRef.SubscriptionRef<infer S> } ? S : never

  /**
   * Extract the Event type from an Actor.
   *
   * @since 0.1.0
   */
  export type EventOf<T> = T extends { readonly send: (event: infer E) => Effect.Effect<void> } ? E : never

  /**
   * Extract the Emitted type from an Actor.
   *
   * @since 0.1.0
   */
  export type EmittedOf<T> = T extends { readonly emissions: Stream.Stream<infer Em extends EventObject> } ? Em : never

  /**
   * Any Actor type.
   *
   * @since 0.1.0
   */
  export type Any = Actor<Snapshot, EventObject>
}

// ============================================================
// ACTOR CLASS
// ============================================================

/**
 * The type of the XState `Actor` class (upstream `export class Actor`): every actor that
 * `createActor` and a parent's `spawn` build is an instance, so `actor instanceof Actor`
 * narrows to {@link Actor.Any}. Its construct signature is abstract, so `new Actor(...)`
 * does not compile: an actor exists only inside the `createActor` Effect, in the caller's
 * `Scope` (D6, SD-8). The static members are the functions of this module, so the calls the
 * root `Actor` namespace took (`Actor.make(...)`, `Actor.isActor(...)`) keep working.
 *
 * @since 0.1.0
 * @category Actor
 */
export type ActorConstructor = (abstract new(...args: never) => Actor.Any) & ActorStatics

/**
 * The static members of the `Actor` class: the functions of this module.
 *
 * @since 0.1.0
 * @category Actor
 */
export interface ActorStatics {
  /** {@link ActorTypeId}. */
  readonly ActorTypeId: ActorTypeId
  /** {@link isActor}. */
  readonly isActor: typeof isActor
  /** {@link make}. */
  readonly make: MakeActor
  /** {@link createActor}. */
  readonly createActor: MakeActor
  /** {@link makeStopRequest}. */
  readonly makeStopRequest: typeof makeStopRequest
  /** {@link allocateChild}. */
  readonly allocateChild: typeof allocateChild
  /** {@link buildChild}. */
  readonly buildChild: typeof buildChild
  /** {@link restoreChild}. */
  readonly restoreChild: typeof restoreChild
  /** {@link createSpawnFunction}. */
  readonly createSpawnFunction: typeof createSpawnFunction
}

/**
 * XState `Actor`, the class of every actor: each actor's prototype chain holds this class's
 * prototype. The root `Actor` value is this class.
 *
 * @since 0.1.0
 * @category Actor
 */
export const ActorClass: ActorConstructor = class Actor {
  static get ActorTypeId(): ActorTypeId {
    return ActorTypeId
  }

  static get isActor(): typeof isActor {
    return isActor
  }

  static get make(): MakeActor {
    return make
  }

  static get createActor(): MakeActor {
    return createActor
  }

  static get makeStopRequest(): typeof makeStopRequest {
    return makeStopRequest
  }

  static get allocateChild(): typeof allocateChild {
    return allocateChild
  }

  static get buildChild(): typeof buildChild {
    return buildChild
  }

  static get restoreChild(): typeof restoreChild {
    return restoreChild
  }

  static get createSpawnFunction(): typeof createSpawnFunction {
    return createSpawnFunction
  }
} as unknown as ActorConstructor

// ============================================================
// ACTOR PROTO
// ============================================================

/**
 * The prototype of every actor object, on top of the class's prototype (so an actor is an
 * instance of `ActorClass`): the type ID marker, `pipe`, `toJSON`, `toString` and the
 * inspect hook. `allocateChild` creates objects of it before the build gives them the rest.
 */
const ActorProto = Object.assign(Object.create(ActorClass.prototype) as object, {
  [ActorTypeId]: {
    _Snapshot: {},
    _Event: {},
    _Emitted: {},
  },
  pipe() {
    return Pipeable.pipeArguments(this, arguments)
  },
  // Upstream `toJSON() { return { xstate$$type: $$ACTOR_TYPE, id: this.id } }`: the marker a
  // persisted context holds, so `JSON.stringify` never reads the actor's own state
  toJSON(this: Actor.Any): PersistedActorRef {
    return { xstate$$type: ACTOR_REF_TYPE, id: this.id }
  },
  toString(this: Actor.Any) {
    return `Actor(${this.id})`
  },
  [Inspectable.NodeInspectSymbol](this: Actor.Any) {
    return this.toJSON()
  },
})

// ============================================================
// MAILBOX
// ============================================================

/** A send or start barrier and its identity in the actor's waiter map. */
interface Waiter {
  /** A unique key for this acknowledgement. */
  readonly key: symbol
  /** The acknowledgement observed by the sender or startup caller. */
  readonly done: Deferred.Deferred<void>
}

/** Allocates a fresh identity and acknowledgement on every execution. */
const makeWaiter = Effect.map(Deferred.make<void>(), (done): Waiter => ({ key: Symbol(), done }))

/** One event in an actor's mailbox. */
type Envelope<TEvent extends EventObject> =
  | {
      readonly kind: "event"
      readonly event: TEvent
      /** Completed after the event's macrostep commits, for an external send that waits for it (SD-23). */
      readonly processed: Option.Option<Waiter>
    }
  | {
      /**
       * The stop of a running child that its parent queued behind the events already sent to
       * the child (upstream `_stop` enqueues `xstate.stop`).
       */
      readonly kind: "stop"
    }
  | {
      /**
       * The end of the events queued when an external `start` returns: completed when the
       * processing reaches it, so that `start` returns after those events, as upstream `start`
       * processes its mailbox before it returns (SD-23).
       */
      readonly kind: "barrier"
      readonly processed: Waiter
    }

/** The stop entry of a mailbox. */
const stopEnvelope = { kind: "stop" } as const

/** The event the stop of a running actor hands to its logic (upstream `{ type: XSTATE_STOP }`). */
const stopEvent: EventObject = new StopEvent()

/** The upstream message for a string event given to `send` (`src/createActor.ts:759`). */
const onlyEventObjects = (eventType: string): string =>
  `Only event objects may be sent to actors; use .send({ type: "${eventType}" }) instead`

/**
 * How many observers an actor has now (upstream `observers`), by whether they have an error
 * listener (upstream `observer.error`).
 */
interface ObserverCounts {
  /** The running `changes` streams: they receive the actor's error, so it counts as handled. */
  readonly withErrorListener: number
  /** The `subscribe` callbacks: they never receive the error, so the logger reports it. */
  readonly withoutErrorListener: number
}

/** The kind of observer an attachment counts as. */
type ObserverKind = keyof ObserverCounts

/**
 * What the `changes` streams read (upstream observers' `next` and `complete`): each snapshot
 * the actor commits, then, once the actor has ended, the snapshot it ended with, marked
 * `last`. A stream ends at the last item.
 */
interface StreamItem<TSnapshot> {
  /** A committed snapshot, or the snapshot the actor ended with. */
  readonly snapshot: TSnapshot
  /** True only on the item the actor's end publishes: a stream ends there, without repeating a snapshot it just gave. */
  readonly last: boolean
}

/**
 * An attached upstream observer (an entry of upstream `this.observers`): a `subscribe`
 * callback, a `select` subscription, or the relay of a child that syncs its snapshot. Each
 * attachment is its own object, so an observer attached twice receives each snapshot twice.
 */
interface SnapshotObserver<TSnapshot> {
  /** Receives each active or done snapshot the actor publishes (upstream `observer.next`). */
  readonly next: (snapshot: TSnapshot) => Effect.Effect<void>
  /** The scope of the attachment: the observer's calls run in it, so a detach interrupts them. */
  readonly scope: Scope.Scope
  /** The fiber of the observer's last call, which its next call waits for. */
  readonly lastCall: Ref.Ref<Option.Option<Fiber.Fiber<void>>>
}

/**
 * The attached observers and the snapshot the actor holds, kept together so that an observer
 * that reads the held snapshot as it attaches (a `select` subscription) attaches in the same
 * step: no snapshot is published between the read and the attachment.
 */
interface Observing<TSnapshot> {
  /** The snapshot the actor holds (upstream `this._snapshot`). */
  readonly held: TSnapshot
  /** The attached observers, in the order they attached. */
  readonly observers: ReadonlyArray<SnapshotObserver<TSnapshot>>
}

// ============================================================
// INTERNALS (per parent, D12)
// ============================================================

/**
 * What `make` and a parent read of an actor, apart from its public members: its scope, in
 * which its children's scopes are created, so a child stops with its parent (D12, C13); its
 * processing status (upstream `_processingStatus`); and the two ways its parent stops it.
 */
interface ActorInternals {
  /** The actor's scope: closing it stops the actor and every child created in it. */
  readonly lifetime: Scope.Scope
  /** Identifies the fibers that run startup, mailbox events, and the stop transition. */
  readonly ownsWorker: (id: number) => boolean
  /** The actor's processing status now. */
  readonly processingStatus: Effect.Effect<ProcessingStatus>
  /** Released when stop must unblock this actor's startup wait. */
  readonly stopping: Deferred.Deferred<void>
  /** Prevents delayed registry writes after the actor gives up its IDs. */
  readonly revokeRegistration: Effect.Effect<void>
  /** Stops the actor and waits for its termination, as a root actor's `stop` does, child or not. */
  readonly stop: Effect.Effect<void>
  /**
   * Stops a running actor after the events already in its mailbox (upstream `_stop`, whose
   * `xstate.stop` waits behind them), and completes once it has stopped; stops a not-started
   * actor at once.
   */
  readonly stopAfterQueued: Effect.Effect<void>
}

/**
 * A scoped request to stop an actor and the exit of its worker.
 *
 * @since 0.5.0
 * @category Actors
 */
export interface StopRequest {
  /**
   * Releases the worker and gives `accepted` once it takes the request, or `unavailable` when
   * the worker ended first. It does not wait for the stop.
   */
  readonly request: Effect.Effect<"accepted" | "unavailable">
  /** Observes the worker's own final exit, including defects and interruption. */
  readonly completion: Effect.Effect<Exit.Exit<void>>
}

/**
 * Creates a supervised, one-shot stop request for an actor from this package copy.
 *
 * The current scope owns the worker and must outlive the finalizer that requests the stop.
 * A finalizer in the stop's cleanup cycle can await `request`, but must not await
 * `completion`. The completion is this worker's exit, not a competing stop's outcome.
 * A child request can be accepted, but the worker then defects because `actor.stop`
 * only stops root actors. The child continues running.
 *
 * The constructor rejects a supervisor inside the actor's enclosing scope and actors
 * from another package copy. The application must avoid other scope dependencies.
 *
 * @since 0.5.0
 * @category Actors
 */
export const makeStopRequest = (
  actor: AnyActor
): Effect.Effect<StopRequest, Errors.StopRequestSupervisorError, Scope.Scope> =>
  Effect.uninterruptible(Effect.gen(function* () {
    const supervisor = yield* Effect.scope
    const internals = internalsOf(actor)
    if (Option.isNone(internals)) {
      return yield* Effect.fail(new Errors.StopRequestSupervisorError({
        message: "The actor's scope is not available in this package copy",
      }))
    }
    const enclosing = internals.value.lifetime.parent ?? internals.value.lifetime
    let ancestor: Scope.Scope | undefined = supervisor
    while (ancestor !== undefined) {
      if (ancestor === enclosing) {
        return yield* Effect.fail(new Errors.StopRequestSupervisorError({
          message: "The actor cannot supervise its own stop-request worker",
        }))
      }
      ancestor = ancestor.parent
    }
    const mode = (yield* Scheduler.Scheduler).executionMode
    const requested = yield* Deferred.make<void>()
    const acknowledged = yield* Deferred.make<"accepted" | "unavailable">()
    const completed = yield* Deferred.make<Exit.Exit<void>>()
    const worker = Effect.uninterruptibleMask((restore) => Effect.onExit(
      Effect.gen(function* () {
        yield* restore(Deferred.await(requested))
        yield* Deferred.succeed(acknowledged, "accepted")
        yield* restore(actor.stop)
      }),
      () => Effect.asVoid(Deferred.succeed(acknowledged, "unavailable"))
    )).pipe(
      Effect.provideService(ProcessingActors, []),
      Effect.provideService(ClosingActors, []),
      Effect.provideService(CapturedClosingActors, [])
    )
    const fiber = yield* Effect.provideService(
      Effect.forkIn(worker, supervisor, { startImmediately: true, uninterruptible: false }),
      Scheduler.Scheduler,
      new Scheduler.MixedScheduler(mode)
    )
    // Observe the actual exit after child cleanup, even when the body never starts.
    yield* Effect.sync(() => fiber.addObserver((exit) => {
      Deferred.doneUnsafe(acknowledged, Exit.succeed("unavailable"))
      Deferred.doneUnsafe(completed, Exit.succeed(exit))
    }))
    // Effect 4.0 can miss a supervisor close during fiber installation.
    if (supervisor.state._tag === "Closed") yield* Fiber.interrupt(fiber)

    return {
      request: Effect.andThen(Deferred.done(requested, Exit.void), Deferred.await(acknowledged)),
      completion: Deferred.await(completed),
    }
  }))

/** One actor's active wait for another actor's startup. */
interface StartupWait {
  /** The actor whose processing waits. */
  readonly caller: AR.ActorRefBase
  /** The actor whose startup it waits for. */
  readonly target: AR.ActorRefBase
  /** A unique key for removing this wait after completion or interruption. */
  readonly token: object
}

/**
 * Active startup waits across actor systems. Each wait is removed when its caller leaves, so
 * actors from separate systems can detect a cycle without retaining finished actor work.
 */
const startupWaits = Ref.makeUnsafe<ReadonlyArray<StartupWait>>([])

/** Active lifetime closures, keyed by the actual fiber so captured context cannot replace them. */
const closingScopes = Ref.makeUnsafe(HashMap.empty<number, ReadonlyArray<Scope.Scope>>())

/** The scopes this fiber is actively closing, including enclosing calls on the same fiber. */
const scopesClosingOn = (fiber: number): ReadonlyArray<Scope.Scope> =>
  Option.getOrElse(HashMap.get(Ref.getUnsafe(closingScopes), fiber), () => [])

/** Checks scope ownership through nested actor lifetimes and their enclosing scopes. */
const scopeIsWithin = (scope: Scope.Scope, owner: Scope.Scope): boolean => {
  let ancestor: Scope.Scope | undefined = scope
  while (ancestor !== undefined && ancestor !== owner) ancestor = ancestor.parent
  return ancestor === owner
}

/** Shares wait edges between separate copies without sharing a module-local graph. */
const StartupWaitsKey: unique symbol = Symbol.for("@jambudipa/xstate-effect/Actor/startupWaits")

/** Reads an actor's own wait edges. */
const startupWaitsOf = (ref: AR.ActorRefBase): Option.Option<Ref.Ref<ReadonlyArray<StartupWait>>> =>
  Predicate.hasProperty(ref, StartupWaitsKey)
    ? Option.some(ref[StartupWaitsKey] as Ref.Ref<ReadonlyArray<StartupWait>>)
    : Option.none()

/** Keeps captured ancestry without shadowing a later actor's active close. */
const preserveClosingAncestry = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  Effect.flatMap(ClosingActors, (closing) => Effect.flatMap(CapturedClosingActors, (captured) =>
    effect.pipe(
      Effect.updateContext((context: Context.Context<R>) => Context.omit(ClosingActors)(context)),
      Effect.provideService(CapturedClosingActors, [...captured, ...closing])
    )
  ))

/** Finds whether waiting for target would reach any actor already in the caller's context. */
const startupWouldCycle = (
  waits: ReadonlyArray<StartupWait>,
  callers: ReadonlyArray<AR.ActorRefBase>,
  target: AR.ActorRefBase
): boolean => {
  let remaining: ReadonlyArray<AR.ActorRefBase> = [target]
  let visited: ReadonlyArray<AR.ActorRefBase> = []
  while (remaining.length > 0) {
    const current = remaining[0]
    if (current === undefined) {
      return false
    }
    remaining = remaining.slice(1)
    if (callers.includes(current)) {
      return true
    }
    if (visited.includes(current)) {
      continue
    }
    visited = [...visited, current]
    const edges = Option.match(startupWaitsOf(current), { onNone: () => waits, onSome: Ref.getUnsafe })
    remaining = [...remaining, ...edges.filter((wait) => wait.caller === current).map((wait) => wait.target)]
  }
  return false
}

/** The key of an actor's internals: module-private, so only this module reads them. */
const ActorInternalsKey: unique symbol = Symbol("@jambudipa/xstate-effect/Actor/internals")

/** Lets a startup waiter observe a caller's stop without owning its stop signal. */
const ActorStoppingWaitKey: unique symbol = Symbol.for("@jambudipa/xstate-effect/Actor/stoppingWait")

/** Checks that the caller from a separately loaded copy supplies a stop wait. */
const hasStoppingWait = (caller: AR.ActorRefBase): caller is AR.ActorRefBase & {
  readonly [ActorStoppingWaitKey]: Effect.Effect<void>
} => Predicate.hasProperty(caller, ActorStoppingWaitKey) && Effect.isEffect(caller[ActorStoppingWaitKey])

/** The internals of an actor this module created; none for any other reference. */
const internalsOf = (ref: unknown): Option.Option<ActorInternals> =>
  Predicate.hasProperty(ref, ActorInternalsKey) ? Option.some(ref[ActorInternalsKey] as ActorInternals) : Option.none()

/**
 * Unregisters `ref` and every actor below it from the system, the children first (upstream
 * `unregisterRecursively` in `stopChild`), so their systemIds are free at once. With
 * `revokeRegistration`, each actor of this package copy first refuses later registry writes,
 * so a delayed `register` or `_set` cannot bring it back.
 */
const unregisterRecursively = (
  system: ActorSystemService,
  ref: AR.ActorRefBase,
  revokeRegistration: boolean
): Effect.Effect<void> =>
  Effect.gen(function* () {
    if (revokeRegistration) {
      yield* Option.match(internalsOf(ref), {
        onNone: () => Effect.void,
        onSome: (internals) => internals.revokeRegistration,
      })
    }
    const snapshot = yield* ref.getSnapshotUntyped
    const children: Readonly<Record<string, AR.ActorRefBase>> = Predicate.hasProperty(snapshot, "children")
      ? (snapshot.children as Readonly<Record<string, AR.ActorRefBase>>)
      : {}
    yield* Effect.forEach(Object.values(children), (child) => unregisterRecursively(system, child, revokeRegistration), { discard: true })
    yield* system.unregister(ref)
  })

// ============================================================
// CREATE ACTOR
// ============================================================

/**
 * Creates an actor from any actor logic, a state machine included (upstream `createActor`
 * and the `Actor` constructor). The actor is not started.
 *
 * - The result describes the creation (D6): nothing happens until the Effect runs, and each
 *   run of the same Effect value creates a new actor.
 * - A root actor creates its own system; an actor with a `parent` joins the parent's
 *   system. No `ActorSystem` layer in scope is read, so two root actors never share a
 *   system (SD-25).
 * - The system books the session id (`x:<n>`); `id` defaults to it (SD-9).
 * - With a `systemId`, the system registers the actor under it before the snapshot is
 *   computed, and drops it again when that snapshot is not active (upstream constructor).
 *   A systemId that another actor of the system holds is a defect with the upstream message
 *   `Actor with system ID '<systemId>' already exists.`, as upstream throws.
 * - The snapshot is computed at creation (upstream `_initState`): the logic's initial
 *   snapshot for `input`, or the `snapshot` option (through the logic's `restoreSnapshot`
 *   when it has one). A logic whose input type does not take `undefined` requires the
 *   `input` option (`Types.ActorOptionsArgs`, upstream `RequiredActorOptionsKeys`). A failure or a defect while computing it gives a snapshot with
 *   status `error` and the original value as `error`; it does not fail the creation.
 * - A persisted snapshot's pending delayed events (`scheduledEvents`) resume at `start`,
 *   before the logic starts, after the time left; one whose time has passed fires at once
 *   (P4). With `validateSnapshot`, a persisted machine snapshot with status `done` on a state
 *   that does not complete the machine gives status `error` with an
 *   `InvalidPersistedSnapshotError`, in this actor and in each child its restore rehydrates
 *   (D11).
 * - Custom actions and emits of the initial snapshot wait until `start`, which runs them
 *   in order, then processes the events sent before it.
 * - A root actor lives in a child scope of the caller's scope: closing the caller's scope
 *   stops it. An actor with a `parent` lives in a child scope of the parent's scope, so the
 *   parent's stop, done or error stops it and its own children (D12, C13). A stop by a scope
 *   close gives the logic no stop event (status `stopped`); `stop` and a parent's stop of its
 *   children do (upstream `xstate.stop`). The logic's requirements are read from the caller
 *   (SD-8).
 * - With `syncSnapshot`, a child sends each active snapshot to its parent as
 *   `xstate.snapshot.<id>`, from the snapshot it starts with.
 * - Startup and mailbox event processing use the actor's own Effect scheduler, with the
 *   execution mode present at creation. A custom scheduler supplied to creation or `start`
 *   does not control those fibers. Application services from creation remain available.
 *   Initial snapshot creation uses the creator's context; an explicit stop transition can
 *   run in the stopping context.
 * - After `start` it processes its events in its own fiber in that scope, one macrostep at
 *   a time (D12). `stop`, or a macrostep that ends `done` or `error`, ends that fiber and
 *   closes the scope.
 * - Errors (SD-4, upstream `_error`): what user code throws, fails or dies with while the
 *   actor computes its initial snapshot, starts (`logic.start`, the initial actions), takes a
 *   macrostep or runs a macrostep's deferred effects gives status `error` with the original
 *   value as `error` (a failed macrostep keeps the snapshot from before the event). The actor
 *   stops, its scope closes (its children stop, SD-27), its `changes` streams fail with the
 *   value, and its parent receives `xstate.error.actor.<id>` with the raw value. A root actor
 *   that no observer with an error listener watches, or that a `subscribe` callback watches,
 *   reports the value once through the Effect logger (`Effect.logError`, SD-21).
 * - It takes an `AnyStateMachine` too (upstream `createActor(machine: AnyStateMachine)`, as
 *   the SCXML runner holds one): the actor's snapshots are `AnyMachineSnapshot`s and its
 *   events `EventObject`s; and an `AnyLogicSlot`, which gives the root `AnyActor` (see
 *   {@link MakeActor}).
 *
 * @example
 * ```ts
 * const program = Effect.gen(function* () {
 *   const actor = yield* createActor(toggleMachine)
 *   yield* actor.start
 *   yield* actor.send({ type: "TOGGLE" })
 * })
 *
 * Effect.runPromise(Effect.scoped(program))
 * ```
 *
 * @since 0.1.0
 * @category Constructors
 */
export const make: MakeActor = ((
  logic: AL.AnyLogicSlot,
  options?: ActorOptions<ActorLogic<Snapshot, EventObject, unknown>>
) =>
  // One function serves both signatures: each hands over a logic of some snapshot, event and
  // input types, and the actor is built for those, whatever the caller knows of them. Each
  // run of the Effect allocates its own actor object, so the same Effect value creates a new
  // actor every time it runs (D6). Agent logic whose brand a cast hid is refused before it is
  // built, so its first turn never runs (NEG-4); invocations build through `buildChild`
  Effect.suspend(() =>
    hasAgentBrand(logic)
      ? Effect.die(new Errors.AgentRunError({ message: agentRunMessage }))
      : build(
        allocateChild(),
        logic as unknown as ActorLogic<Snapshot, EventObject, unknown>,
        options
      )
  )) as unknown as MakeActor

/** The message of the {@link Errors.AgentRunError} a cast agent gets from {@link make}. */
const agentRunMessage =
  "Agent logic cannot run as a root actor: it runs only as a machine's invocation, whose onDone settles it."

/**
 * The signatures of {@link make} and `createActor` (upstream `createActor<TLogic extends
 * AnyLogicSlot>`):
 *
 * - An `AnyStateMachine`, a machine whose types the caller does not know, gives an actor of
 *   `AnyMachineSnapshot` and `EventObject`, with any input; it needs no Effect service but
 *   its scope. Upstream reads `any` for those types; the port has no `any`.
 * - An `AnyActorLogic`, a logic whose types the caller does not know (upstream
 *   `createActor<TLogic extends AnyLogicSlot>`, whose actor is `Actor<any>`), gives the
 *   root {@link AnyActor}, with any input; it needs no Effect service but its scope.
 * - Actor logic of known types gives an actor of those types; it requires the `input`
 *   option when the logic's input type does not take `undefined` (`ActorOptionsArgs`).
 * - A logic whose type is a type parameter (`<T extends AnyLogicSlot>(logic: T) =>
 *   createActor(logic)`, upstream `Actor<TLogic>`) gives an actor of `ActorLogic.SnapshotOf`,
 *   `EventOf` and `EmittedOf` that logic, so it is the logic's `ActorRefFromLogic`; the input
 *   rule is the same, decided once the logic is known.
 *
 * A logic of known types (every concrete machine, every other logic) never matches the first
 * two signatures: it fails them on their number of arguments (`AnyStateMachineArgs`,
 * `AnyActorLogicArgs`), which TypeScript does not report. Its own signature comes next, so it
 * decides the call and its errors (a missing input, a wrong option); the last signature
 * checks a known logic the same way, so it accepts no call that the logic's own rejects.
 *
 * Neither of the last two takes agent logic (NEG-4): it runs only as a machine's invocation,
 * whose `onDone` settles it, so a call that passes it fails at that argument with an error that
 * names `[AgentBrand]`. {@link make} refuses a cast agent at run time with `AgentRunError`. Both
 * refuse it the same way, `logic & NotAgentLogic`: TypeScript first tries overloads by the
 * subtype relation, which no logic without the optional brand key passes, so neither can win
 * that first pass over the other and the logic's own signature still decides the call.
 *
 * @example
 * ```ts
 * const run = (machine: AnyStateMachine) =>
 *   Effect.gen(function* () {
 *     const actor = yield* createActor(machine)
 *     yield* actor.start
 *     yield* actor.send({ type: "go" })
 *     const snapshot: AnyMachineSnapshot = yield* actor.getSnapshot
 *     return snapshot.value
 *   })
 * ```
 *
 * @since 0.1.0
 * @category Constructors
 */
export interface MakeActor {
  <TLogic extends AL.AnyLogicSlot>(
    ...args: AnyStateMachineArgs<TLogic>
  ): Effect.Effect<Actor<AnyMachineSnapshot, EventObject>, never, Scope.Scope>
  <TLogic extends AL.AnyLogicSlot>(
    ...args: AnyActorLogicArgs<TLogic>
  ): Effect.Effect<AnyActor, never, Scope.Scope>
  <TSnapshot extends Snapshot, TEvent extends EventObject, TInput, TEmitted extends EventObject, R>(
    logic: ActorLogic<TSnapshot, TEvent, TInput, TEmitted, R> & NotAgentLogic,
    ...[options]: ActorOptionsArgs<ActorLogic<TSnapshot, TEvent, TInput, TEmitted, R>>
  ): Effect.Effect<Actor<TSnapshot, TEvent, TEmitted>, never, Scope.Scope | R>
  <TLogic extends AL.AnyLogicSlot>(
    logic: TLogic & NotAgentLogic,
    ...[options]: GenericLogicOptionsArgs<TLogic>
  ): Effect.Effect<
    Actor<AL.ActorLogic.SnapshotOf<TLogic>, AL.ActorLogic.EventOf<TLogic>, AL.ActorLogic.EmittedOf<TLogic>>,
    never,
    Scope.Scope
  >
}

/**
 * The arguments of the `AnyStateMachine` signature of {@link MakeActor}: the machine and
 * optional options when `TLogic` is an `AnyStateMachine` that is no `ActorLogic` of its own
 * types; otherwise three arguments that no call gives. TypeScript reports a signature that
 * fails on its number of arguments only when every later one does too, so the logic's own
 * signature, the last one, reports the errors of a logic of known types.
 */
type AnyStateMachineArgs<TLogic> = TLogic extends AnyStateMachine
  ? [AL.ActorLogic.SnapshotOf<TLogic>] extends [never]
    ? [machine: TLogic, options?: ActorOptions<ActorLogic<AnyMachineSnapshot, EventObject, unknown>>]
    : NoArguments
  : NoArguments

/**
 * The arguments of the `AnyLogicSlot` signature of {@link MakeActor}: the logic and optional
 * options when `TLogic` is a logic of unknown types (no machine, and no `ActorLogic` of its
 * own types); otherwise three arguments that no call gives, as {@link AnyStateMachineArgs}.
 */
type AnyActorLogicArgs<TLogic> = TLogic extends AnyStateMachine
  ? NoArguments
  : [AL.ActorLogic.SnapshotOf<TLogic>] extends [never]
    ? [logic: TLogic, options?: ActorOptions<ActorLogic<Snapshot, EventObject, unknown>>]
    : NoArguments

/** Arguments no call gives (see {@link AnyStateMachineArgs}). */
type NoArguments = [never, never, never]

/**
 * The options of the last signature of {@link MakeActor}, a logic whose type is a type
 * parameter (upstream `ConditionalRequired<[options?: ...], IsNotNever<RequiredOptions>>`):
 * written with the condition as the check type, so TypeScript compares the arguments with
 * both of its branches while `TLogic` is generic, and a call with no options fits. For a
 * known logic it is `ActorOptionsArgs`.
 */
type GenericLogicOptionsArgs<TLogic extends AL.AnyLogicSlot> = RequiresOptions<TLogic> extends true
  ? Required<[options?: ActorOptions<TLogic> & { readonly [K in Types.RequiredActorOptionsKeys<TLogic>]: unknown }]>
  : [options?: ActorOptions<TLogic>]

/** Whether a logic requires an option key (upstream `IsNotNever<RequiredOptions<TLogic>>`). */
type RequiresOptions<TLogic extends AL.AnyLogicSlot> = [Types.RequiredActorOptionsKeys<TLogic>] extends [never] ? false : true

/**
 * The object an actor is built into. `make` builds into a new one; a parent's synchronous
 * `spawn` hands one out at once and builds the child into it after the user function returns
 * (`ActorScopeService.allocateChild`).
 *
 * @since 0.1.0
 * @category Constructors
 * @internal
 */
export const allocateChild = (): AR.AnyActorRef => Object.create(ActorProto) as AR.AnyActorRef

/**
 * Builds a child of `parent` into `child`, an object `allocateChild` gave, from a spawn
 * request (upstream `createActor(logic, { parent, id, systemId, input, src, syncSnapshot })`
 * in `spawn` and `spawnChild`). The child is not started. A logic's requirements are the
 * parent's: the child reads the services of the fiber that builds it. Agent logic is refused
 * unless the engine starts it as an invocation (see {@link refuseAgentChild}).
 *
 * @since 0.1.0
 * @category Constructors
 * @internal
 */
export const buildChild = (
  child: AR.ActorRefBase,
  request: AL.SpawnRequest,
  parent: AR.AnyActorRef
): Effect.Effect<Actor.Any, never, Scope.Scope> =>
  // The request holds any logic; the child is built as an actor of the base types, and its
  // logic's requirements are the parent's (SD-8)
  Effect.andThen(
    refuseAgentChild(request, parent),
    build(child, request.logic as unknown as ActorLogic<Snapshot, EventObject, unknown>, {
      id: Option.getOrUndefined(request.id),
      systemId: Option.getOrUndefined(request.systemId),
      input: request.input,
      src: request.src,
      syncSnapshot: request.syncSnapshot,
      parent,
    })
  )

/**
 * The one gate every child passes on its way to `build` (NEG-3): agent logic dies with
 * `AgentSpawnError` unless the request holds the runtime's capability, which only the engine
 * sets, for a state's invocation or the restore of a machine's children. The checks in
 * `spawn.ts` stand before it, as they must refuse before a user's input function runs; this one
 * holds the routes they do not see, `createSpawnFunction` and a logic that reads `ActorScope`.
 */
const refuseAgentChild = (
  request: Pick<AL.SpawnRequest, "logic" | "src" | "invocation">,
  parent: AR.AnyActorRef
): Effect.Effect<void> => {
  if (!hasAgentBrand(request.logic) || isLogicCapability(request.invocation)) return Effect.void
  const src = typeof request.src === "string" ? request.src : "inline logic"
  return Effect.die(
    new Errors.AgentSpawnError({
      message: `Agent logic '${src}' cannot be spawned by actor '${parent.id}': agent logic settles only through an invocation's onDone, so invoke it with a settlement handler instead`,
      src,
      machineId: parent.id,
    })
  )
}

/**
 * Builds a child of `parent` from its entry in a persisted snapshot (upstream
 * `createActor(logic, { id, parent, syncSnapshot, snapshot, src, systemId })` in
 * `StateMachine.restoreSnapshot`): its snapshot is the persisted one, through its logic's
 * `restoreSnapshot`, or the logic's initial snapshot when the entry has none. The child is not
 * started. A logic's requirements are the parent's, as for `buildChild`. `validateSnapshot` is
 * the parent's `validateSnapshot` option, so the check of D11 reaches every rehydrated child.
 *
 * @since 0.1.0
 * @category Constructors
 * @internal
 */
export const restoreChild = (
  request: AL.RestoreChildRequest,
  parent: AR.AnyActorRef,
  validateSnapshot = false
): Effect.Effect<Actor.Any, never, Scope.Scope> =>
  Effect.andThen(
    refuseAgentChild(request, parent),
    build(allocateChild(), request.logic as unknown as ActorLogic<Snapshot, EventObject, unknown>, {
      id: request.id,
      systemId: Option.getOrUndefined(request.systemId),
      snapshot: Option.getOrUndefined(request.snapshot),
      src: request.src,
      syncSnapshot: request.syncSnapshot,
      parent,
      validateSnapshot,
    })
  )

/**
 * Builds an actor into `target` (the body of `make`): `target` gets every member of the
 * actor, so a reference handed out before the build becomes the actor itself.
 */
const build = <
  TSnapshot extends Snapshot,
  TEvent extends EventObject,
  TInput,
  TEmitted extends EventObject,
  R
>(
  target: AR.ActorRefBase,
  logic: ActorLogic<TSnapshot, TEvent, TInput, TEmitted, R>,
  options?: ActorOptions<ActorLogic<TSnapshot, TEvent, TInput, TEmitted, R>>
): Effect.Effect<Actor<TSnapshot, TEvent, TEmitted>, never, Scope.Scope | R> =>
  Effect.suspend(() => {
    let constructionCleanup: Effect.Effect<void> = Effect.void
    return Effect.onExit(Effect.gen(function* () {
    // Parent reference
    const parent: Option.Option<AR.AnyActorRef> = Option.fromNullishOr(options?.parent)

    // The actor's lifetime is a child scope of its parent's scope, so the parent's stop,
    // done or error stops it (D12, C13). A root actor's lifetime is a child scope of the
    // caller's scope (SD-8), and so is the lifetime of a child whose parent already ended:
    // upstream still creates it, and no parent scope is left to own it.
    const callerScope = yield* Effect.scope
    // The enclosing scope closes the actor's lifetime in its processing context.
    const enclosing = yield* Scope.fork(
      pipe(
        Option.flatMap(parent, internalsOf),
        Option.filter((internals) => internals.lifetime.state._tag !== "Closed"),
        Option.match({
          onNone: () => callerScope,
          onSome: (internals) => internals.lifetime,
        })
      ),
      "sequential"
    )
    const lifetime = yield* Scope.fork(enclosing, "sequential")
    // Retain the creator's execution mode without depending on its scheduler lifetime.
    const schedulerMode = (yield* Scheduler.Scheduler).executionMode
    const independentScheduler = new Scheduler.MixedScheduler(schedulerMode)
    let synchronousCallers: ReadonlyArray<{ readonly fiber: Fiber.Fiber<unknown, unknown>; readonly count: number }> = []
    let pendingDispatchers: ReadonlyArray<Scheduler.SchedulerDispatcher> = []
    let requestingCallers: ReadonlyArray<Fiber.Fiber<unknown, unknown>> = []
    const ownedDispatchers = new WeakSet<Scheduler.SchedulerDispatcher>()

    // Effect.runSync flushes its caller's dispatcher. A caller may also flush ready actor
    // work, but the actor's own scheduler still runs that work if the caller disappears.
    const requestFlush = (dispatcher: Scheduler.SchedulerDispatcher, caller: Fiber.Fiber<unknown, unknown>) => {
      // Actors may start each other while both have synchronous callers.
      if (requestingCallers.includes(caller)) return
      requestingCallers = [...requestingCallers, caller]
      Result.try(() => {
        const target = caller.currentDispatcher
        if (!ownedDispatchers.has(target)) {
          target.scheduleTask(() => dispatcher.flush(), 0)
        }
      })
      requestingCallers = requestingCallers.slice(0, -1)
      // A closed or defective caller scheduler cannot cancel actor-owned work.
    }
    const actorScheduler: Scheduler.Scheduler = {
      executionMode: schedulerMode,
      shouldYield: (fiber) => independentScheduler.shouldYield(fiber),
      makeDispatcher: () => {
        const dispatcher = independentScheduler.makeDispatcher()
        let pending = 0
        const release = () => {
          pending -= 1
          if (pending === 0) {
            pendingDispatchers = pendingDispatchers.filter((current) => current !== dispatcher)
          }
        }
        const owned: Scheduler.SchedulerDispatcher = {
          scheduleTask: (task, priority) => {
            let counted = true
            pending += 1
            if (!pendingDispatchers.includes(dispatcher)) pendingDispatchers = [...pendingDispatchers, dispatcher]
            const scheduled = Result.try(() => dispatcher.scheduleTask(() => {
              if (counted) {
                counted = false
                release()
              }
              task()
            }, priority))
            if (Result.isFailure(scheduled) && counted) {
              counted = false
              release()
            }
            Result.getOrThrowWith(scheduled, (error) => error)
            for (const caller of [...synchronousCallers]) requestFlush(dispatcher, caller.fiber)
          },
          flush: () => dispatcher.flush(),
        }
        ownedDispatchers.add(owned)
        return owned
      },
    }
    const withSynchronousFlush = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
      Effect.withFiber((caller) => {
        if (caller.getRef(Scheduler.Scheduler).executionMode !== "sync") return effect
        return Effect.acquireUseRelease(
          Effect.sync(() => {
            const existing = synchronousCallers.find((entry) => entry.fiber === caller)
            synchronousCallers = existing === undefined
              ? [...synchronousCallers, { fiber: caller, count: 1 }]
              : synchronousCallers.map((entry) => entry.fiber === caller ? { fiber: caller, count: entry.count + 1 } : entry)
            for (const dispatcher of [...pendingDispatchers]) requestFlush(dispatcher, caller)
          }),
          () => effect,
          () => Effect.sync(() => {
            const count = synchronousCallers.find((entry) => entry.fiber === caller)?.count ?? 0
            synchronousCallers = count <= 1
              ? synchronousCallers.filter((entry) => entry.fiber !== caller)
              : synchronousCallers.map((entry) => entry.fiber === caller ? { fiber: caller, count: entry.count - 1 } : entry)
          })
        )
      })
    const resourceFirst = logic.startupCleanupOrder === "resource-first"
    // The finish claim also records the stop-transition outcome for scope closure.
    const finished = yield* Ref.make<Option.Option<{
      readonly transition: Deferred.Deferred<Exit.Exit<void>>
      readonly ready: Deferred.Deferred<void>
    }>>(Option.none())
    // Done once the lifetime closer has collected every finalizer's exit.
    const closed = yield* Deferred.make<void>()
    // A closed owner cannot await a stop finalizer that creation has not installed yet.
    const stopFinalizerInstalled = yield* Ref.make(false)
    // One result belongs to the actor, not to the fiber that first calls start.
    const startup = yield* Deferred.make<void>()
    // External starts share the initial mailbox barrier; later starts do not enqueue another.
    const startupBarrier = yield* makeWaiter
    // A startup that closes its own scope completes its result after its final cleanup.
    const startupFinishing = yield* Ref.make(false)
    // A failed installation has one outcome, claimed before a competing stop.
    const startupInstallationFailure = yield* Ref.make<Option.Option<Exit.Exit<void>>>(Option.none())
    // A terminal adapter runs after actor cleanup while the enclosing scope still owns it.
    const terminalAdapterPending = yield* Ref.make(false)
    // Its finalizer can re-enter stop even when it replaces its captured context.
    const terminalAdapterFiberId = yield* Ref.make<Option.Option<number>>(Option.none())
    // An earlier self-interruption survives a concurrent stop until scope cleanup ends.
    const startupExitAfterClose = yield* Ref.make<Option.Option<Exit.Exit<void>>>(Option.none())
    // Identity is recorded inside the worker before it can close its owner.
    const startupFiberId = yield* Ref.make<Option.Option<number>>(Option.none())
    // A concurrent stop transition must not await its own lifetime closure.
    const stopTransitionFiberId = yield* Ref.make<Option.Option<number>>(Option.none())
    // The scope-owned startup may need interruption before the mailbox exists.
    const startupFiber = yield* Ref.make<Option.Option<Fiber.Fiber<unknown, unknown>>>(Option.none())
    // The recursive stop finalizer hands publication back to the lifetime closer.
    const terminalAfterClose = yield* Ref.make<Option.Option<Effect.Effect<void>>>(Option.none())
    const publishAfterClose = Effect.suspend(() => {
      const finishing = Ref.getUnsafe(finished)
      if (!Deferred.isDoneUnsafe(closed) ||
        !Option.exists(finishing, (claim) => Deferred.isDoneUnsafe(claim.transition))) {
        return Effect.void
      }
      return Effect.flatMap(Ref.getAndSet(terminalAfterClose, Option.none()), Option.getOrElse(() => Effect.void))
    })
    yield* Scope.addFinalizer(lifetime, Effect.gen(function* () {
      const closingFiber = yield* Effect.fiberId
      if (!scopesClosingOn(closingFiber).includes(lifetime)) {
        // Construction can race owner closure before it installs the actor's closer.
        yield* Deferred.done(closed, Exit.void)
      }
      const closingStartup = Option.exists(yield* Ref.get(startupFiberId), (id) => id === closingFiber)
      const finishing = yield* Ref.get(startupFinishing)
      if (closingStartup && !finishing) {
        // A worker closing its own owner must not continue outside its closed scope.
        yield* Ref.set(startupFinishing, true)
        return yield* Effect.interrupt
      }
      const outcome = Option.orElse(yield* Ref.get(startupExitAfterClose), () => Ref.getUnsafe(startupInstallationFailure))
      if (Option.isSome(outcome)) {
        yield* Deferred.done(startup, outcome.value)
      } else if (!finishing || (enclosing.state._tag === "Closed" && !closingStartup)) {
        // An external owner close cannot leave a claimed finish unpublished.
        // A startup closing itself publishes after Scope.close returns its cleanup outcome.
        yield* Deferred.done(startup, Exit.void)
      }
    }))
    // A stopped actor removes its enclosing scope from the owner's scope as well.
    // A terminal adapter keeps that owner until it has run after the actor's cleanup.
    yield* Scope.addFinalizerExit(lifetime, (exit) => Effect.gen(function* () {
      if (resourceFirst) {
        const finishing = yield* Ref.get(finished)
        if (Option.isSome(finishing)) {
          const closingFiber = yield* Effect.fiberId
          const insideTransition = Option.exists(yield* Ref.get(stopTransitionFiberId), (id) => id === closingFiber)
          if (!insideTransition) {
            const transitionExit = yield* Deferred.await(finishing.value.transition)
            if (Exit.isFailure(transitionExit)) {
              // A transition worker can fail before its body starts.
              yield* Effect.onExit(
                Effect.onExit(system.scheduler.cancelAll(actor), () => system.unregister(actor)),
                () => Effect.gen(function* () {
                  const current = yield* SubscriptionRef.get(snapshotRef)
                  if (current.status === "active") {
                    yield* hold(Snap.withStatus(current, { status: "stopped" }))
                  }
                })
              )
            }
          }
        }
      }
      if (!(yield* Ref.get(terminalAdapterPending))) {
        yield* Scope.close(enclosing, exit)
      }
    }))
    // Resource-first startup owns a child scope registered before user resources.
    const startupLifetime = resourceFirst ? yield* Scope.fork(lifetime, "sequential") : lifetime
    // Capture application services without restoring another actor's processing context.
    const services = Context.omit(ClosingActors, ProcessingActors, Scheduler.Scheduler)(yield* Effect.context<R>())

    // A root actor owns its system, on its clock and with its logger; a child joins its
    // parent's (upstream `createSystem`). A root's `inspect` option is the system's first
    // inspection function, for the system's lifetime, registered before the session id
    // (upstream constructor); a child ignores its own (SD-18)
    const system: ActorSystemService = yield* Option.match(parent, {
      onNone: () =>
        Effect.tap(makeActorSystem({
          clock: options?.clock,
          logger: options?.logger,
          diagnostics: options?.diagnostics,
        }), (created) =>
          Option.match(Option.fromNullishOr(options?.inspect), {
            onNone: () => Effect.void,
            onSome: created.inspect,
          })
        ).pipe(Scope.provide(lifetime)),
      onSome: (parentRef) => Effect.succeed(parentRef._system),
    })
    const diagnostics = Diagnostics.forSystem(system)

    // Session id from the system; the id defaults to it (SD-9)
    const sessionId = yield* system.generateId
    const id = options?.id ?? sessionId

    // The mailbox is unbounded, so a send never waits for room (D12). Stop, done and error
    // shut it down, which drops the queued events and refuses later ones.
    // Effect queues retain their creation dispatcher, so the mailbox must use the actor's.
    const mailbox = yield* Effect.provideService(
      Queue.unbounded<Envelope<TEvent>>(),
      Scheduler.Scheduler,
      actorScheduler
    )

    // The external sends that wait for their macrostep (SD-23). Each one returns at the
    // latest when the actor finishes, so no sender waits for a stopped actor.
    const pendingSends = yield* Ref.make(MutableHashMap.empty<symbol, Deferred.Deferred<void>>())
    // Symbol keys keep identity and insertion order without hashing Deferreds.
    // Each update reads and mutates the current map synchronously.
    const trackWaiter = (waiter: Waiter) => Effect.sync(() => {
      MutableHashMap.set(Ref.getUnsafe(pendingSends), waiter.key, waiter.done)
    })
    const forgetWaiter = (waiter: Waiter) => Effect.sync(() => {
      MutableHashMap.remove(Ref.getUnsafe(pendingSends), waiter.key)
    })

    // The processing fiber, once `start` forked it
    const processingFiber = yield* Ref.make<Option.Option<Fiber.Fiber<void>>>(Option.none())

    // How many events and stops the processing has taken from the mailbox: a drain gives it
    // (SD-28), so a system's settle can tell whether a round of drains processed any
    const processedEntries = yield* Ref.make(0)

    // Set when the scope that owns the actor closes: that stop releases the actor without
    // handing the stop event to its logic (see the finalizer at the end)
    const released = yield* Ref.make(false)

    // Completed when the stop procedure has run, so a parent can wait for its child's stop
    const ended = yield* Deferred.make<void>()

    // Stop releases a startup wait so the current macrostep can commit.
    const stopping = yield* Deferred.make<void>()
    // Keep this actor's wait edges discoverable across copies of the package.
    const ownedStartupWaits = yield* Ref.make<ReadonlyArray<StartupWait>>([])

    // The `on` listeners of each event type ("*" for every type), in the order they were added
    // (upstream: a Set per type). Each registration is its own entry, so a handler added twice
    // runs twice (upstream adds `handler.bind(undefined)`)
    const eventListeners = yield* Ref.make(HashMap.empty<string, ReadonlyArray<EmitListener<TEmitted>>>())

    // The emitted events of the `emissions` streams, each after the macrostep that emits it
    // commits; `Option.none()` follows the last one once the actor has ended
    const emissionsPubSub = yield* PubSub.unbounded<Option.Option<TEmitted>>()

    const endEmissions = Effect.asVoid(PubSub.end(emissionsPubSub, Option.none()))

    // Create deferred effects queue
    const deferredEffects = yield* Ref.make(Chunk.empty<Effect.Effect<void>>())

    // Processing status
    const processingStatus = yield* Ref.make<ProcessingStatus>(Types.ProcessingStatus.NotStarted)
    // The first observed custom-start failure competes with the stop status claim.
    const startupFailure = yield* Ref.make<Option.Option<unknown>>(Option.none())
    // Delayed registry writes check this at the registry's atomic update.
    const registrationAllowed = yield* Ref.make(true)

    // The observers attached now, by whether they have an error listener (upstream
    // `observer.error`): a running `changes` stream has one, a `subscribe` callback has none.
    // Which of them there are decides whether an error is reported (`_reportError`, SD-21).
    const observerCounts = yield* Ref.make<ObserverCounts>({ withErrorListener: 0, withoutErrorListener: 0 })

    // Failed with the actor's error when the actor errors (upstream `_error`): a `changes`
    // stream that reaches the error snapshot fails with it, also one that runs later
    const errored = yield* Deferred.make<never, unknown>()
    // A terminal claim records the observer and parent delivery until cleanup finishes.
    const terminalDelivery = yield* Ref.make<Effect.Effect<void>>(Effect.void)

    // The live snapshot (upstream `getSnapshot`). `snapshotRef` exists only once the initial
    // snapshot is computed, and that computation needs the actor as `self`, so the read waits
    // for `initialised`. A read during that computation dies with the text upstream's
    // development build throws (its production build gives `undefined`), so the actor is
    // created with status `error` unless the code that reads catches it (ledger row DEV-44;
    // D6, D8).
    const initialised = yield* Ref.make(false)
    const getSnapshot: Effect.Effect<TSnapshot> = Effect.flatMap(Ref.get(initialised), (ready) =>
      ready
        ? SubscriptionRef.get(snapshotRef)
        : Effect.die(new Errors.ActorError({ message: "Snapshot can't be read while the actor initializes itself", actorId: id }))
    )

    // The delayed events a restored snapshot held (P4): kept until `start` resumes them, so a
    // persist before `start` still holds them
    const restoredEvents = yield* Ref.make<ReadonlyArray<PersistedScheduledEvent>>([])

    /** What names the targets of this actor's delayed events: itself, its parent, its children. */
    const eventScope = (snapshot: TSnapshot): ScheduledEventScope => ({
      self: actor,
      parent,
      children: Predicate.hasProperty(snapshot, "children") && Predicate.isObject(snapshot.children) ? snapshot.children : {},
      lookup: system._lookup,
    })

    // The logic's persisted snapshot, with the delayed events this actor scheduled that are
    // still pending, or that a restore gave it and `start` has not resumed yet (P4)
    const getPersistedSnapshot: Effect.Effect<unknown, SerializationError> = Effect.gen(function* () {
      const snapshot = yield* getSnapshot
      const persisted = yield* logic.getPersistedSnapshot(snapshot, ...capabilityFor(logic))
      const pending = Object.values(yield* system.scheduler.scheduledEvents)
      const events = yield* persistScheduledEvents(pending, eventScope(snapshot), yield* Ref.get(restoredEvents))
      return withScheduledEvents(persisted, events)
    })

    /**
     * Resumes the delayed events a restored snapshot held, each to the actor its target names
     * now (P4, upstream `system.start` before `logic.start`): one whose time has passed fires
     * at once, the others after the time left. An event whose target names no actor any more
     * is dropped.
     */
    const resumeRestoredEvents = (snapshot: TSnapshot): Effect.Effect<void> =>
      Effect.flatMap(Ref.getAndSet(restoredEvents, []), (events) =>
        Effect.forEach(
          events,
          ({ id, event, delay, startedAt, target }) =>
            Option.match(resolveEventTarget(target, eventScope(snapshot)), {
              onNone: () => Effect.void,
              onSome: (to) => system.scheduler.resume({ source: actor, target: to, event, delay, id, startedAt }),
            }),
          { discard: true }
        )
      )

    /**
     * Runs `effect` at once once the actor has started; before `start` it queues it until
     * `start` (upstream `actionExecutor`), so the work of the initial snapshot waits for
     * `start`. A stop from inside a macrostep lets the rest of that macrostep's actions run in
     * order, as upstream, where the stop waits in the mailbox behind the macrostep.
     */
    const runOrDefer = (effect: Effect.Effect<void>): Effect.Effect<void> =>
      Effect.flatMap(Ref.get(processingStatus), (status) =>
        status === Types.ProcessingStatus.NotStarted ? Ref.update(deferredEffects, Chunk.append(effect)) : effect
      )

    // The systemId option (upstream `Actor.systemId`)
    const systemId: Option.Option<string> = Option.fromNullishOr(options?.systemId)

    /** Upstream's warning for an event sent to a stopped, done or errored actor (`_send`). */
    const warnStopped = (event: EventObject): Effect.Effect<void> =>
      Effect.logWarning(
        `Event "${event.type}" was sent to stopped actor "${id} (${sessionId})". This actor has already reached its final state, and will not transition.\nEvent: ${eventString(event)}`
      )

    /**
     * Queues `event` without waiting for its macrostep. A stopped, done or errored actor
     * drops it with the upstream warning; the sender never waits and never fails. While the
     * actor's lifetime still closes (a child's cleanup sending as it stops with this actor,
     * whether by `stop`, a done or errored snapshot, or the close of the owner's scope), the
     * event is dropped without the warning: upstream keeps the actor running until
     * `_stopProcedure`, so it queues the event, and the procedure clears it with the mailbox.
     */
    const enqueue = (event: TEvent): Effect.Effect<void> =>
      Effect.gen(function* () {
        const accepted = yield* Effect.sync(() =>
          Ref.getUnsafe(processingStatus) !== Types.ProcessingStatus.Stopped &&
          Queue.offerUnsafe(mailbox, { kind: "event", event, processed: Option.none() }))
        if (!accepted && (yield* Deferred.isDone(closed))) {
          yield* warnStopped(event)
        }
      })

    /**
     * Delivers `event` (SD-23, upstream `_send`). From outside every actor's processing, a
     * delivery to a running actor completes after the event's macrostep commits, or after the
     * event is dropped, so `getSnapshot` right after it shows the result. A delivery made from
     * inside an actor's processing or callbacks, or to an actor that has not started, only
     * queues the event.
     */
    const deliver = (event: TEvent): Effect.Effect<void> =>
      Effect.gen(function* () {
        const status = yield* Ref.get(processingStatus)
        const inside = (yield* ProcessingActors).length > 0
        if (status !== Types.ProcessingStatus.Running || inside) {
          return yield* enqueue(event)
        }
        const accepted = yield* queueAndWait((processed) => ({ kind: "event", event, processed: Option.some(processed) }))
        if (!accepted) {
          return yield* warnStopped(event)
        }
      })

    /**
     * Queues the entry that `makeEntry` builds around a new waiter and waits until the
     * processing releases it, or until the actor finishes. Gives `false` when the mailbox
     * refuses the entry, after the termination that refused it has ended.
     */
    const queueAndWait = (
      makeEntry: (processed: Waiter) => Envelope<TEvent>
    ): Effect.Effect<boolean> =>
      Effect.gen(function* () {
        const processed = yield* makeWaiter
        yield* trackWaiter(processed)
        const accepted = yield* Effect.sync(() =>
          Ref.getUnsafe(processingStatus) !== Types.ProcessingStatus.Stopped &&
          Queue.offerUnsafe(mailbox, makeEntry(processed)))
        if (!accepted) {
          // A registered send belongs to the termination that shut down its offer.
          yield* withSynchronousFlush(Deferred.await(ended))
          yield* forgetWaiter(processed)
          return false
        }
        yield* withSynchronousFlush(Deferred.await(processed.done))
        return true
      })

    /** Lets a waiting sender, or a waiting `start`, return. */
    const releaseWaiter = (processed: Waiter): Effect.Effect<void> =>
      Effect.andThen(
        forgetWaiter(processed),
        Deferred.done(processed.done, Exit.void)
      )

    /**
     * Runs the inspection functions for an event about this actor as the actor's callbacks
     * (SD-23): a send they make only queues its event, and a stop of this actor returns at once.
     */
    const inspectAsCallback = (event: InspectionEventInput): Effect.Effect<void> =>
      Effect.updateService(system._sendInspectionEvent(event), ProcessingActors, (actors) => [...actors, actor])

    /**
     * Sends `event` (upstream `send`, which relays it with no source). A string event (the type
     * system rejects it) is a defect with the upstream message, before the event reaches the
     * inspection functions or the actor, whatever its status (SD-3; upstream `send` throws
     * before it relays). Otherwise the inspection functions see it first (`@xstate.event` with
     * no `sourceRef`), then it is delivered (`deliver`), so an event that an inspection
     * function sends then is queued before it, as upstream.
     */
    const send = (event: TEvent): Effect.Effect<void> =>
      Effect.gen(function* () {
        const given: unknown = event
        if (typeof given === "string") {
          return yield* Effect.die(new Errors.ActorError({ message: onlyEventObjects(given), actorId: id }))
        }
        yield* inspectAsCallback({ type: "@xstate.event", sourceRef: Option.none(), actorRef: actor, event })
        yield* deliver(event)
      })

    /** Lets the sender of `envelope` return, when it waits for the macrostep. */
    const release = (envelope: Extract<Envelope<TEvent>, { readonly kind: "event" }>): Effect.Effect<void> =>
      Option.match(envelope.processed, {
        onNone: () => Effect.void,
        onSome: releaseWaiter,
      })

    /**
     * Sets the snapshot the actor holds (upstream `this._snapshot = ...`). The `changes`
     * streams and the observers receive it later, in `update`, after the deferred effects, as
     * upstream's observers do.
     */
    const hold = (snapshot: TSnapshot): Effect.Effect<void> =>
      Effect.andThen(
        SubscriptionRef.set(snapshotRef, snapshot),
        Ref.update(observing, (state) => ({ ...state, held: snapshot }))
      )

    /** Hands `snapshot` to the `changes` streams (upstream `observer.next`). */
    const publishChange = (snapshot: TSnapshot): Effect.Effect<void> =>
      SubscriptionRef.set(streamItems, { snapshot, last: false })

    /**
     * Hands the stop event to the logic of an actor that was running and is still active
     * (upstream `_process` of `xstate.stop`, then `update`): the snapshot the logic gives is
     * held (machine, promise, callback and observable logic give status `stopped`, a machine
     * without its children; transition logic gives what its reducer returns for the event,
     * still `active`), its deferred effects run (the stops of a machine's children), and the
     * inspection functions see `@xstate.snapshot` with the stop event. The `changes` streams
     * and an active snapshot's `subscribe` observers receive it only after cleanup. What
     * the logic throws, fails or dies with is the actor's error, with the snapshot it had
     * (SD-4), and no `@xstate.snapshot`; an error or done snapshot ends the actor as a
     * macrostep's does.
     */
    const processStop = (current: TSnapshot): Effect.Effect<void> =>
      Effect.gen(function* () {
        const transitioned = yield* Effect.exit(
          logic.transition(current, stopEvent as TEvent, ...capabilityFor(logic)).pipe(
            Effect.provideService(ProcessingActors, [actor]),
            Effect.provide(actorScopeLayer),
            Scope.provide(lifetime),
            Effect.provideContext(services)
          )
        )
        if (Exit.isFailure(transitioned)) {
          return yield* failWith(current, Cause.squash(transitioned.cause))
        }
        const stopped = transitioned.value
        yield* hold(stopped)
        yield* update(stopped, stopEvent)
      })

    /** Collects the lifetime exit before terminal publication, including when cleanup defects. */
    const closeLifetime = (exit: Exit.Exit<unknown, unknown>, waitForPublication = true): Effect.Effect<void> =>
      Effect.gen(function* () {
        const fiber = yield* Effect.fiberId
        const closer = yield* OwnerCloseSupervisor
        const workerOwned = Option.exists(closer, (worker) => worker.fiber === fiber && scopeIsWithin(worker.scope, lifetime))
        const reentrant = workerOwned || scopesClosingOn(fiber).includes(lifetime) ||
          Option.exists(yield* Ref.get(startupFiberId), (id) => id === fiber) ||
          Option.exists(yield* Ref.get(stopTransitionFiberId), (id) => id === fiber)
        const stopInstalled = yield* Ref.get(stopFinalizerInstalled)
        const releaseTransition = Effect.asVoid(Effect.flatMap(
          Ref.get(finished),
          Option.match({
            onNone: () => Effect.void,
            onSome: (finishing) => Deferred.done(finishing.ready, Exit.void),
          })
        ))

        // Claim before interrupting startup, so its exit cannot close this scope again.
        const finalizers = Scope.closeUnsafe(lifetime, exit)
        if (finalizers === undefined) {
          if (resourceFirst) {
            yield* releaseTransition
          }
          if (waitForPublication && stopInstalled && !reentrant) {
            yield* withSynchronousFlush(Deferred.await(ended))
            if (resourceFirst) {
              yield* withSynchronousFlush(Effect.exit(Deferred.await(startup)))
            }
          }
          return
        }

        const previousClosures = yield* Ref.modify(closingScopes, (scopes) => {
          const previous = HashMap.get(scopes, fiber)
          const stack = Option.getOrElse(previous, () => [])
          return [previous, HashMap.set(scopes, fiber, [...stack, lifetime])] as const
        })
        const interrupt = Effect.gen(function* () {
          const startupHandle = yield* Ref.get(startupFiber)
          if (Option.isSome(startupHandle) && startupHandle.value.id !== fiber &&
            !(yield* Deferred.isDone(startup))) {
            if (resourceFirst) {
              // Request interruption now; the startup scope waits for the worker later.
              yield* Effect.sync(() => startupHandle.value.interruptUnsafe(fiber))
            } else {
              // Keep actor resources open until startup interruption cleanup ends.
              yield* Fiber.interrupt(startupHandle.value)
            }
          }
        })
        const cleanup = Effect.onExit(interrupt, () =>
          resourceFirst ? Effect.onExit(releaseTransition, () => finalizers) : finalizers)
        yield* Effect.onExit(cleanup, (cleanupExit) => Effect.gen(function* () {
          // Only the fiber that ran the finalizers receives the full scope cause.
          if (Exit.isFailure(cleanupExit) && !Cause.hasInterruptsOnly(cleanupExit.cause)) {
            yield* Effect.catchCause(reportUnhandledError(cleanupExit.cause), () => Effect.void)
            if (Option.isSome(diagnostics)) {
              yield* Diagnostics.cleanup(diagnostics.value, id, sessionId, cleanupExit.cause.reasons.length)
            }
          }
          yield* Deferred.done(closed, Exit.void)
          yield* publishAfterClose
          if (waitForPublication && stopInstalled && !reentrant) {
            yield* withSynchronousFlush(Deferred.await(ended))
          }
        })).pipe(
          Effect.updateService(ClosingActors, (closing) => [...closing, actor]),
          Effect.ensuring(Ref.update(closingScopes, (scopes) =>
            Option.match(previousClosures, {
              onNone: () => HashMap.remove(scopes, fiber),
              onSome: (previous) => HashMap.set(scopes, fiber, previous),
            })
          ))
        )
      }).pipe(Effect.uninterruptible)

    /**
     * Ends a stopped, done or errored actor, once (upstream `_stopProcedure`): an actor that
     * was running and is still active hands the stop event to its logic (`processStop`), or,
     * released by the close of the scope that owns it, gets status `stopped` without it; its
     * scheduled events are cancelled, it leaves the system, and its scope closes (its
     * finalizers run once, its children stop: SD-27). After the close, the terminal delivery
     * runs (final observer call, parent done or error event), the `changes` and `emissions`
     * streams end (upstream `_complete`) and every send that waits for a macrostep returns.
     * With `"resource-first"` and a startup still running, the stop transition runs in its own
     * fiber after the close claim. A failed stop transition or lifetime close makes `finish`
     * end with that cause, both combined when both fail. A done or errored snapshot stays as
     * it is, and so does the snapshot of an actor that never started (upstream).
     */
    const finish = (wasRunning: boolean): Effect.Effect<void> =>
      Effect.gen(function* () {
        const transitionDone = yield* Deferred.make<Exit.Exit<void>>()
        const transitionReady = yield* Deferred.make<void>()
        const claimed = yield* Ref.modify(finished, (previous) => Option.isSome(previous)
          ? [false, previous] as const
          : [true, Option.some({ transition: transitionDone, ready: transitionReady })] as const)
        if (!claimed) return

        const current = wasRunning ? Option.some(yield* SubscriptionRef.get(snapshotRef)) : Option.none<TSnapshot>()
        const active = Option.filter(current, (snapshot) => snapshot.status === "active")
        const releasedByOwner = yield* Ref.get(released)
        const startupHandle = yield* Ref.get(startupFiber)
        const closer = yield* Effect.fiberId
        const overlap = resourceFirst && !releasedByOwner && Option.isSome(active) &&
          Option.exists(startupHandle, (fiber) => fiber.id !== closer && fiber.pollUnsafe() === undefined)
        const unregister = Effect.andThen(system.scheduler.cancelAll(actor), system.unregister(actor))

        if (overlap && Option.isSome(active)) {
          // The worker waits for the lifetime close claim before it runs user transition code.
          const transition = Effect.andThen(
            Deferred.await(transitionReady),
            Effect.andThen(processStop(active.value), unregister)
          )
          const setup = yield* Effect.exit(Effect.gen(function* () {
            const worker = yield* Effect.forkChild(transition, { startImmediately: true, uninterruptible: true })
            yield* Ref.set(stopTransitionFiberId, Option.some(worker.id))
            yield* Effect.sync(() => {
              worker.addObserver((exit) => { Deferred.doneUnsafe(transitionDone, Exit.succeed(exit)) })
            })
          }))
          if (Exit.isFailure(setup)) {
            // A failed fork must release the scope gate and retain its original cause.
            yield* Deferred.succeed(transitionDone, Exit.failCause(setup.cause))
          }
        } else {
          if (Option.isSome(active) && !releasedByOwner) {
            yield* Ref.set(stopTransitionFiberId, Option.some(closer))
          }
          const transition = Effect.gen(function* () {
            if (Option.isSome(active)) {
              yield* releasedByOwner
                ? hold(Snap.withStatus(active.value, { status: "stopped" }))
                : processStop(active.value)
            }
            yield* unregister
          })
          yield* Effect.exit(Effect.onExit(transition, (exit) => Deferred.succeed(transitionDone, exit)))
        }

        const publish = Effect.ensuring(
          Effect.flatMap(Ref.getAndSet(terminalDelivery, Effect.void), (delivery) => delivery),
          Effect.gen(function* () {
            const snapshot = yield* SubscriptionRef.get(snapshotRef)
            if (snapshot.status === "error") {
              // An actor stopped before startup can still hold an initial error.
              yield* Deferred.fail(errored, Option.getOrUndefined(snapshot.error))
            }
            yield* SubscriptionRef.set(streamItems, { snapshot, last: true })
            yield* endEmissions
            if (Option.isSome(diagnostics)) yield* Diagnostics.terminated(diagnostics.value)
            const waiting = yield* Ref.getAndSet(pendingSends, MutableHashMap.empty())
            yield* Effect.forEach(waiting, ([, done]) => Deferred.done(done, Exit.void), { discard: true })
            yield* Deferred.done(ended, Exit.void)
          })
        )
        yield* Ref.set(terminalAfterClose, Option.some(publish))
        const closeExit = yield* Effect.exit(closeLifetime(Exit.void, false))
        if (overlap) {
          // An external owner may have claimed the scope while this finish was starting.
          yield* Deferred.await(transitionDone)
          yield* Deferred.await(closed)
        }
        if (!(yield* Deferred.isDone(closed))) {
          // Keep the existing owner-close timing for emissions during child cleanup.
          yield* endEmissions
        }
        yield* publishAfterClose
        const transitionExit = yield* Deferred.await(transitionDone)
        if (Exit.isFailure(transitionExit)) {
          return yield* Effect.failCause(Exit.isFailure(closeExit)
            ? Cause.combine(transitionExit.cause, closeExit.cause)
            : transitionExit.cause)
        }
        if (Exit.isFailure(closeExit)) {
          return yield* Effect.failCause(closeExit.cause)
        }
      }).pipe(Effect.uninterruptible)

    /** Counts an observer of `kind` as attached until the caller's scope closes. */
    const countObserver = (kind: ObserverKind): Effect.Effect<void, never, Scope.Scope> =>
      Effect.acquireRelease(
        Ref.update(observerCounts, (counts) => ({ ...counts, [kind]: counts[kind] + 1 })),
        () => Ref.update(observerCounts, (counts) => ({ ...counts, [kind]: counts[kind] - 1 }))
      )

    /**
     * Attaches an upstream observer until the caller's scope closes (upstream
     * `observers.add`, and `observers.delete` at `unsubscribe`): the observer that
     * `makeObserver` builds from the snapshot the actor holds receives each snapshot the actor
     * publishes after this call (`notifyObservers`). The read of the held snapshot and the
     * attachment are one step, as upstream's `select` reads `getSnapshot()` and subscribes in
     * one synchronous call. Gives the held snapshot that `makeObserver` received.
     */
    const observeWith = (
      makeObserver: (held: TSnapshot) => (snapshot: TSnapshot) => Effect.Effect<void>,
      kind: ObserverKind
    ): Effect.Effect<TSnapshot, never, Scope.Scope> =>
      Effect.gen(function* () {
        yield* countObserver(kind)
        const scope = yield* Effect.scope
        const lastCall = yield* Ref.make(Option.none<Fiber.Fiber<void>>())
        const [, held] = yield* Effect.acquireRelease(
          Ref.modify(observing, (state) => {
            const observer: SnapshotObserver<TSnapshot> = { next: makeObserver(state.held), scope, lastCall }
            return [[observer, state.held] as const, { ...state, observers: [...state.observers, observer] }]
          }),
          ([observer]) =>
            Ref.update(observing, (state) => ({
              ...state,
              observers: state.observers.filter((other) => other !== observer),
            }))
        )
        return held
      })

    /** {@link observeWith} for an observer that exists already. */
    const observe = (
      observer: (snapshot: TSnapshot) => Effect.Effect<void>,
      kind: ObserverKind
    ): Effect.Effect<void, never, Scope.Scope> => Effect.asVoid(observeWith(() => observer, kind))

    /**
     * Calls `observer` with `snapshot` (upstream `observer.next`) inside the actor's callbacks
     * (its sends never wait, SD-23). The call starts at once, in the processing that publishes
     * the snapshot, and runs until it ends or first waits: a call that never waits ends before
     * the send of the event returns, as upstream's synchronous call does, and a call that waits
     * goes on in its own fiber, in the observer's scope, so the actor never waits for it. An
     * observer's calls run one at a time, in order: a call waits for the observer's call before
     * it. What a call throws, fails or dies with is reported through the logger, and the
     * observer stays attached (SD-21).
     */
    const callObserver = (observer: SnapshotObserver<TSnapshot>, snapshot: TSnapshot): Effect.Effect<void> =>
      Effect.gen(function* () {
        const previous = yield* Ref.get(observer.lastCall)
        const call = Effect.andThen(
          Option.match(previous, { onNone: () => Effect.void, onSome: Fiber.await }),
          isolateCallback(() => observer.next(snapshot))
        ).pipe(Effect.provideService(ProcessingActors, [actor]))
        const fiber = yield* Effect.forkIn(call, observer.scope, { startImmediately: true })
        yield* Ref.set(observer.lastCall, Option.some(fiber))
      })

    /**
     * Hands `snapshot` to the attached observers (upstream the `observer.next` loop of
     * `update`), in the order they attached (`callObserver`). As upstream's loop over its
     * `Set`, an observer that attaches meanwhile receives the snapshot too, and one that
     * detaches before its turn does not.
     */
    const notifyObservers = (snapshot: TSnapshot): Effect.Effect<void> => {
      const notifyFrom = (notified: ReadonlyArray<SnapshotObserver<TSnapshot>>): Effect.Effect<void> =>
        Effect.flatMap(Ref.get(observing), ({ observers }) =>
          Option.match(Option.fromNullishOr(observers.find((observer) => !notified.includes(observer))), {
            onNone: () => Effect.void,
            onSome: (observer) => Effect.andThen(callObserver(observer, snapshot), notifyFrom([...notified, observer])),
          })
        )
      return notifyFrom([])
    }

    /**
     * Hands the actor's error to its observers (upstream `_reportError`): every `changes`
     * stream fails with it, now and later. It is reported through the logger (SD-21) when no
     * observer is attached and the actor has no parent (a parent hears of it through the error
     * event), or when an attached observer has no error listener (a `subscribe` callback).
     */
    const reportError = (error: unknown): Effect.Effect<void> =>
      Effect.gen(function* () {
        // The observers attached when the actor errors: read before the streams fail, since a
        // stream that fails detaches
        const counts = yield* Ref.get(observerCounts)
        yield* Deferred.fail(errored, error)
        const unhandled =
          counts.withErrorListener + counts.withoutErrorListener === 0 ? Option.isNone(parent) : counts.withoutErrorListener > 0
        if (unhandled) {
          yield* Effect.catchCause(reportUnhandledError(error), () => Effect.void)
        }
      })

    /** Announces the relay to inspectors before cleanup makes the parent event deliverable. */
    const inspectParentNotification = (event: EventObject, interruptible: boolean): Effect.Effect<void> =>
      Option.match(parent, {
        onNone: () => Effect.void,
        onSome: (parentRef) => {
          const inspection = system._sendInspectionEvent({
            type: "@xstate.event", sourceRef: Option.some(actor), actorRef: parentRef, event,
          })
          return interruptible ? Effect.interruptible(inspection) : inspection
        },
      })

    /** Stops processing and records the original actor error for publication after cleanup. */
    const enterError = (error: unknown, interruptInspection = false): Effect.Effect<void> =>
      Effect.gen(function* () {
        const event = new ErrorActorEvent({ actorId: id, error })
        const delivery = Option.match(parent, {
          onNone: () => Effect.void,
          onSome: (parentRef) => parentRef.sendUntyped(event),
        })
        // Commit delivery before interruptible startup inspection. Cleanup publishes it once.
        yield* Ref.set(terminalDelivery, Effect.andThen(reportError(error), delivery))
        yield* Ref.set(processingStatus, Types.ProcessingStatus.Stopped)
        yield* Queue.shutdown(mailbox)
        yield* Ref.set(deferredEffects, Chunk.empty())
        yield* system.unregister(actor)
        yield* inspectParentNotification(event, interruptInspection)
      })

    /** Stops processing and records the done snapshot and parent event for publication after cleanup. */
    const enterDone = (snapshot: TSnapshot, interruptInspection: boolean): Effect.Effect<void> =>
      Effect.gen(function* () {
        const event = new DoneActorEvent({ actorId: id, output: snapshot.output })
        const delivery = Option.match(parent, {
          onNone: () => Effect.void,
          onSome: (parentRef) => parentRef.sendUntyped(event),
        })
        yield* Ref.set(terminalDelivery, Effect.ensuring(notifyObservers(snapshot), delivery))
        yield* Ref.set(processingStatus, Types.ProcessingStatus.Stopped)
        yield* Queue.shutdown(mailbox)
        yield* system.unregister(actor)
        yield* inspectParentNotification(event, interruptInspection)
      }).pipe(Effect.uninterruptible)

    /**
     * Sets `snapshot` with status `error` and `error` as its error (an Option, D8), then the
     * actor errors (`enterError`). Upstream stores `{ ...snapshot, status: 'error', error }`.
     */
    const failWith = (snapshot: TSnapshot, error: unknown, interruptInspection = false): Effect.Effect<void> =>
      Effect.andThen(
        hold(Snap.withStatus(snapshot, { status: "error", error: Option.some(error) })),
        enterError(error, interruptInspection)
      ).pipe(
        // A held error snapshot must reach readers even if stop interrupts startup.
        Effect.uninterruptible
      )

    /**
     * What follows the hold of `snapshot` for `event` (upstream `update`): the deferred
     * effects run, in order, and the first one that fails is the actor's error, with
     * `snapshot`, and the ones after it never run; otherwise the `changes` streams receive
     * ordinary updates after the deferred effects. The initial snapshot is already available
     * to streams. Done, error and stop updates publish their final observations after cleanup.
     * Inspection still sees `@xstate.snapshot` at the macrostep boundary. Gives whether the
     * actor goes on: false once it is done or errored.
     */
    const update = (snapshot: TSnapshot, event: EventObject, streamsHoldIt = false): Effect.Effect<boolean> =>
      Effect.gen(function* () {
        const deferredFailure = yield* runDeferredEffects(deferredEffects)
        if (Option.isSome(deferredFailure)) {
          yield* failWith(snapshot, deferredFailure.value, streamsHoldIt)
        } else if (snapshot.status === "done") {
          yield* enterDone(snapshot, streamsHoldIt)
        } else if (snapshot.status === "error") {
          yield* enterError(Option.getOrUndefined(snapshot.error), streamsHoldIt)
        } else {
          if (!streamsHoldIt && event !== stopEvent) {
            yield* publishChange(snapshot)
          }
          if (snapshot.status === "active") {
            const notify = notifyObservers(snapshot)
            if (event === stopEvent) {
              yield* Ref.set(terminalDelivery, notify)
            } else {
              yield* notify
            }
          }
        }
        yield* system._sendInspectionEvent({ type: "@xstate.snapshot", actorRef: actor, event, snapshot })
        return Option.isNone(deferredFailure) && snapshot.status !== "done" && snapshot.status !== "error"
      })

    /** Interrupts startup and finishes, with the requested resource order. */
    const interruptStartupAndFinish = Effect.fnUntraced(function* (stopProcessing: boolean) {
      const startupHandle = yield* Ref.get(startupFiber)
      const interruptProcessing = stopProcessing
        ? Effect.flatMap(
          Ref.get(processingFiber),
          Option.match({ onNone: () => Effect.void, onSome: Fiber.interrupt })
        )
        : Effect.void
      if (resourceFirst && Option.isSome(startupHandle) && !(yield* Deferred.isDone(startup))) {
        const interruptor = yield* Effect.fiberId
        // Send the request before cleanup without scheduling a separate helper.
        yield* Effect.onExit(
          Effect.sync(() => startupHandle.value.interruptUnsafe(interruptor)),
          () => Effect.onExit(
            interruptProcessing,
            () => Effect.ensuring(finish(true), Effect.asVoid(Fiber.await(startupHandle.value)))
          )
        )
      } else {
        // The default order waits for startup cleanup before closing resources.
        yield* Option.match(startupHandle, { onNone: () => Effect.void, onSome: Fiber.interrupt })
        // An in-progress macrostep commits before its processing fiber ends.
        yield* interruptProcessing
        yield* finish(true)
      }
    })

    /**
     * Stops the actor (D12, upstream `_stop`). The queued events are dropped and later sends
     * warn. A running actor's processing fiber ends after the macrostep in progress commits;
     * then the actor finishes. An external caller waits until termination has ended, and a
     * concurrent external stop waits for the same termination. Called from inside the actor's
     * own processing or callbacks, from a fiber that closes its lifetime, or where waiting
     * would form a startup cycle, stop returns at once and the stop completes later.
     * A not-started actor keeps its snapshot and never runs its initial actions.
     * `fromFinalizer` marks the call from the lifetime's own stop finalizer, which never
     * waits for termination; `claimed` is the status a caller already swapped for `Stopped`.
     */
    const stopActor = (fromFinalizer: boolean, claimed?: ProcessingStatus): Effect.Effect<void> => Effect.gen(function* () {
      const adapterFiber = Ref.getUnsafe(terminalAdapterFiberId)
      const caller = yield* Effect.fiberId
      const closures = scopesClosingOn(caller)
      if (!fromFinalizer && (closures.includes(lifetime) || Option.exists(adapterFiber, (id) => id === caller))) {
        // A closing or terminal callback fiber cannot wait for its own completion.
        return
      }
      const callers = yield* ProcessingActors
      // A child closer and an awaited startup both need to return before this actor finishes.
      const closingChild = !fromFinalizer && closures.some((scope) => scopeIsWithin(scope, lifetime))
      const inside = closingChild || callers.includes(actor) || startupWouldCycle(yield* Ref.get(startupWaits), callers, actor)
      const previous = yield* Ref.modify(processingStatus, (status) =>
        !fromFinalizer && lifetime.state._tag === "Closed"
          ? [Types.ProcessingStatus.Stopped, status] as const
          : [claimed ?? status, Types.ProcessingStatus.Stopped] as const
      )
      yield* Ref.set(registrationAllowed, false)
      if (previous === Types.ProcessingStatus.Stopped) {
        if (fromFinalizer) {
          // The scope runs this finalizer before the closer publishes termination.
          yield* withSynchronousFlush(finish(true))
        } else {
          // A fork can inherit the actor marker while remaining independent of cleanup.
          const ownedWorker = ownsWorker(caller) || callers.some((ref) =>
            Option.exists(internalsOf(ref), (child) => child.ownsWorker(caller) && scopeIsWithin(child.lifetime, lifetime))
          )
          const waitingOnCaller = startupWouldCycle(
            Ref.getUnsafe(startupWaits), callers.filter((ref) => ref !== actor), actor
          )
          if (ownedWorker || closingChild || waitingOnCaller) return

          if (!(yield* Deferred.isDone(startup))) {
            yield* Deferred.done(stopping, Exit.void)
            if (yield* Ref.get(terminalAdapterPending)) {
              // A terminal adapter remains owned until it completes or the actor is stopped.
              yield* withSynchronousFlush(Scope.close(enclosing, Exit.void))
              yield* withSynchronousFlush(Effect.exit(Deferred.await(startup)))
            } else if (lifetime.state._tag !== "Closed" && Option.isNone(yield* Ref.get(finished))) {
              // Claim cleanup if termination stopped startup before it could finish.
              yield* withSynchronousFlush(interruptStartupAndFinish(false))
            }
          }
          if (!(yield* Deferred.isDone(ended))) {
            yield* withSynchronousFlush(Deferred.await(ended))
          }
        }
        return
      }
      yield* Queue.shutdown(mailbox)
      yield* Ref.set(deferredEffects, Chunk.empty())
      // The actor's scope may interrupt a re-entrant caller after this signal.
      yield* Deferred.done(stopping, Exit.void)
      if (previous === Types.ProcessingStatus.NotStarted) {
        yield* withSynchronousFlush(finish(false))
      } else if (inside) {
        if (fromFinalizer) {
          // The owner can close from an actor callback running in another fiber.
          yield* withSynchronousFlush(finish(true))
        }
        return
      } else if (fromFinalizer && resourceFirst) {
        // Let the closing scope run resources before it waits for the startup scope.
        yield* withSynchronousFlush(finish(true))
        return
      } else {
        yield* withSynchronousFlush(interruptStartupAndFinish(true))
      }
      if (!fromFinalizer) {
        yield* withSynchronousFlush(Deferred.await(ended))
      }
    }).pipe(Effect.uninterruptible)

    /** An inherited processing marker alone does not identify an actor's worker. */
    const ownsWorker = (id: number): boolean =>
      Option.exists(Ref.getUnsafe(startupFiberId), (worker) => worker === id) ||
      Option.exists(Ref.getUnsafe(stopTransitionFiberId), (worker) => worker === id) ||
      Option.exists(Ref.getUnsafe(processingFiber), (worker) => worker.id === id)

    /** Stops the actor from an ordinary caller. */
    const stop = stopActor(false)

    // The members of the actor, which is also its own reference (upstream `this.ref = this`).
    // The actor exists before its snapshot, because the initial snapshot is computed with the
    // actor as `self`; every member that reads the snapshot reads it only when it runs.
    const members = {
      [AR.ActorRefTypeId]: makeActorRefVariance<TSnapshot, TEvent, TEmitted>(),
      id,
      sessionId,
      systemId: options?.systemId,
      _syncSnapshot: options?.syncSnapshot === true,
      logic,
      // A spawned child keeps the src its parent named (upstream `options.src ?? logic`)
      src: options?.src ?? logic,
      system,
      _system: system,
      // Upstream `options?.clock ?? this.system._clock`
      clock: options?.clock ?? system._clock,
      _parent: parent,

      get ref(): ActorRef<TSnapshot, TEvent, TEmitted> {
        return actor
      },

      get snapshot(): SubscriptionRef.SubscriptionRef<TSnapshot> {
        return snapshotRef
      },

      // The `changes` stream, which ends and fails with the actor; its `changes` drops the
      // current snapshot
      get snapshotStream(): SnapshotStream<TSnapshot, unknown> {
        return { get: getSnapshot, stream: changes, changes: Stream.drop(changes, 1) }
      },

      get changes(): Stream.Stream<TSnapshot, unknown> {
        return changes
      },

      getSnapshot,

      getSnapshotUntyped: getSnapshot,

      getPersistedSnapshot,

      get emissions(): Stream.Stream<TEmitted> {
        return makeEmissions()
      },

      send,

      // The send of other actors, the system relay and the scheduler: it never waits (SD-23)
      sendUntyped: (event: EventObject) => enqueue(event as TEvent),

      // A start from inside an actor's processing or callbacks never waits for this actor's
      // events (SD-23); the caller's marker is read before `start` sets its own
      start: Effect.flatMap(ProcessingActors, (callers) =>
        Effect.uninterruptibleMask((restore) => Effect.gen(function* () {
          if ((yield* ClosingActors).includes(actor) || (yield* CapturedClosingActors).includes(actor)) {
            // A scope finalizer cannot wait for the closure that is running it.
            return
          }
          // Classify the caller at the claim, before a completed result can become a later no-op.
          const [starting, overlapping] = yield* Ref.modify(processingStatus, (status) => {
            const pending = !Deferred.isDoneUnsafe(startup)
            const starting = status === Types.ProcessingStatus.NotStarted && lifetime.state._tag !== "Closed"
            return [[starting, pending] as const, starting ? Types.ProcessingStatus.Running : status] as const
          })
          if (!starting && scopesClosingOn(yield* Effect.fiberId).includes(lifetime)) {
            // Captured finalizer services can omit this actor's current closing marker.
            return
          }
          const caller = callers[callers.length - 1]
          const token = {}
          const callerWaits = caller === undefined
            ? startupWaits
            : Option.getOrElse(startupWaitsOf(caller), () => startupWaits)
          let registered = false
          if (caller !== undefined && overlapping) {
            registered = yield* Ref.modify(callerWaits, (waits) =>
              startupWouldCycle(waits, callers, actor)
                ? [false, waits] as const
                : [true, [...waits, { caller, target: actor, token }]] as const
            )
          }
          const operation = Effect.gen(function* () {
            if (starting) {
              // The final scope callback must leave a self-closing startup to publish its own exit.
              const finishStartup = Effect.andThen(Ref.set(startupFinishing, true), finish(true)).pipe(Effect.uninterruptible)
              const continueStartup = Effect.gen(function* () {
                if (lifetime.state._tag !== "Closed" && (yield* Ref.get(processingStatus)) === Types.ProcessingStatus.Running) {
                  return true
                }
                if (lifetime.state._tag !== "Closed") {
                  yield* finishStartup
                }
                return false
              })
              const installed = yield* Deferred.make<void>()
              /** Recovers either worker installation without using its failed scheduler. */
              const recoverInstallation = (failure: Exit.Failure<void, never>): Effect.Effect<void> =>
                Effect.gen(function* () {
                  const accepted = yield* Ref.modify(startupInstallationFailure, (previous) => {
                    const running = Ref.getUnsafe(processingStatus) === Types.ProcessingStatus.Running
                    const open = lifetime.state._tag !== "Closed" && !Deferred.isDoneUnsafe(startup)
                    const unclaimed = Option.isNone(previous) && Option.isNone(Ref.getUnsafe(startupExitAfterClose))
                    return running && open && unclaimed
                      ? [true, Option.some(failure)] as const
                      : [false, previous] as const
                  })
                  if (accepted) {
                    // Do not publish the failed worker before its owned cleanup finishes.
                    yield* Ref.set(startupFinishing, true)
                    const recover = Effect.gen(function* () {
                      const cleanup = yield* Effect.exit(stopActor(false))
                      yield* Deferred.done(installed, Exit.void)
                      if (Exit.isFailure(cleanup)) {
                        yield* Effect.catchCause(reportUnhandledError(cleanup.cause), () => Effect.void)
                      }
                    }).pipe(Effect.updateService(ProcessingActors, () => []))
                    yield* Effect.provideService(
                      Effect.gen(function* () {
                        const ready = yield* Deferred.make<void>()
                        // Attach recovery to the actor before it can close the lifetime.
                        yield* Effect.forkIn(
                          Effect.andThen(Deferred.await(ready), recover),
                          enclosing,
                          { startImmediately: true, uninterruptible: true }
                        )
                        yield* Deferred.done(ready, Exit.void)
                      }),
                      Scheduler.Scheduler,
                      new Scheduler.MixedScheduler(schedulerMode)
                    )
                  } else {
                    // A stop or another completed outcome already won the handoff.
                    yield* Deferred.done(installed, Exit.void)
                  }
                })
              const work = Effect.gen(function* () {
                // A closed scope can reject the worker before it executes on Effect 4.1.
                // Effect 4.0 can execute a prefix, so check before any registration.
                /** Rechecks scope state after an Effect suspension. */
                const scopeClosed = () => lifetime.state._tag === "Closed"
                if (scopeClosed()) {
                  return
                }
                // The worker may run before its caller receives the handle from forkIn.
                yield* Effect.withFiber((fiber) => Effect.andThen(
                  Ref.set(startupFiberId, Option.some(fiber.id)),
                  Ref.set(startupFiber, Option.some(fiber))
                ))
                if (scopeClosed() || (yield* Ref.get(processingStatus)) !== Types.ProcessingStatus.Running) {
                  return
                }
                const startSnapshot = yield* SubscriptionRef.get(snapshotRef)

                // Register with the system under the session id, and again under the systemId while
                // the snapshot is active (upstream `start`: `_register`, then `_set`). Another actor
                // that took the systemId since creation is a defect, as upstream's `_set` throws from
                // `start`; a parent that starts this actor turns it into its own error (SD-4)
                yield* Effect.ensuring(
                  Effect.gen(function* () {
                    yield* system.register(sessionId, actor)
                    if (!scopeClosed() && (yield* Ref.get(processingStatus)) === Types.ProcessingStatus.Running &&
                      Option.isSome(systemId) && startSnapshot.status === "active") {
                      yield* Effect.orDie(system._set(systemId.value, actor))
                    }
                  }),
                  Effect.gen(function* () {
                    // Stop may unregister before an in-flight registration completes.
                    if (scopeClosed() || (yield* Ref.get(processingStatus)) !== Types.ProcessingStatus.Running) {
                      yield* system.unregister(actor)
                    }
                  })
                )
                if (!(yield* continueStartup)) {
                  return
                }

                // A child that syncs its snapshot relays each active snapshot it publishes from now
                // on, the one it starts from included, to its parent as `xstate.snapshot.<id>`
                // (upstream `start`); the subscription ends with the actor's scope. Upstream gives
                // that observer an empty error listener, so it counts as one with an error listener.
                if (options?.syncSnapshot === true && Option.isSome(parent)) {
                  const parentRef = parent.value
                  yield* observe(
                    (snapshot) =>
                      snapshot.status === "active"
                        ? system.relay(actor, parentRef, new SnapshotEvent({ actorId: id, snapshot }))
                        : Effect.void,
                    "withErrorListener"
                  ).pipe(Scope.provide(lifetime))
                }

                // Upstream `start`: the inspection functions see the init event, with the parent as its
                // source (none for a root actor), also for an actor that ends at start
                const initEvent: EventObject = new InitEvent({ input: options?.input })
                yield* system._sendInspectionEvent({ type: "@xstate.event", sourceRef: parent, actorRef: actor, event: initEvent })
                if (!(yield* continueStartup)) {
                  return
                }

                // The error of an actor that ends at start (upstream `_error`; no `@xstate.snapshot`)
                const errorAtStart = (snapshot: TSnapshot, error: unknown) =>
                  Effect.andThen(failWith(snapshot, error, true), finishStartup)

                // A snapshot that already has status `error` (its computation failed, or it was
                // restored so) errors the actor at once (upstream `start`, case 'error'): no
                // `logic.start`, no initial action, no child spawned at creation starts, and no
                // processing fiber runs; the scope closes, so those children stop (SD-27)
                if (startSnapshot.status === "error") {
                  return yield* errorAtStart(startSnapshot, Option.getOrUndefined(startSnapshot.error))
                }

                // The delayed events of a restored active snapshot resume before `logic.start` starts
                // its children (upstream `system.start`), so each child resumes its own after them (P4)
                if (startSnapshot.status === "active") {
                  yield* resumeRestoredEvents(startSnapshot)
                }

                if (!(yield* continueStartup)) {
                  return
                }

                // Call logic.start if defined, in the actor's scope with the caller's services. What
                // it throws, fails or dies with is the actor's error (upstream `start` catch). A
                // snapshot that is already `done` (its initial microsteps reached a top-level final
                // state, or it was restored so) skips it (upstream `start`, case 'done')
                const startFailed = yield* Effect.uninterruptibleMask((restoreStart) => Effect.gen(function* () {
                  const startExit = yield* pipe(
                    Option.fromNullishOr(logic.start),
                    Option.filter(() => startSnapshot.status !== "done"),
                    Option.match({
                      onNone: () => Effect.succeed(Exit.void),
                      onSome: (logicStart) =>
                        Effect.exit(restoreStart(
                          Effect.suspend(() => logicStart(startSnapshot, ...capabilityFor(logic))).pipe(
                            Effect.provideService(ProcessingActors, [actor]),
                            Effect.provide(actorScopeLayer),
                            Scope.provide(lifetime),
                            Effect.provideContext(services),
                            Effect.onExit((exit) => {
                              if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
                                const error = Cause.squash(exit.cause)
                                const recordFailure = Ref.update(startupFailure, (previous) =>
                                  Ref.getUnsafe(processingStatus) === Types.ProcessingStatus.Running &&
                                      lifetime.state._tag !== "Closed"
                                    ? Option.some(error)
                                    : previous
                                )
                                const reportCleanup = exit.cause.reasons.some(Cause.isInterruptReason) &&
                                    exit.cause.reasons.some(Cause.isDieReason)
                                  ? Effect.catchCause(reportUnhandledError(exit.cause), () => Effect.void)
                                  : Effect.void
                                // Report interruption cleanup without replacing the actor outcome.
                                return Effect.andThen(recordFailure, reportCleanup)
                              }
                              return Effect.void
                            })
                          )
                        )),
                    })
                  )
                  if (Exit.isSuccess(startExit)) {
                    return false
                  }
                  if (Cause.hasInterruptsOnly(startExit.cause)) {
                    const interruptions: ReadonlyArray<Cause.Interrupt> = startExit.cause.reasons.flatMap((reason) =>
                      Cause.isInterruptReason(reason) ? [reason] : []
                    )
                    return yield* Effect.failCause(Cause.fromReasons<never>(interruptions))
                  }
                  const failure = yield* Ref.get(startupFailure)
                  if (Option.isNone(failure)) {
                    // Stop claimed termination before this failure was observed.
                    return false
                  }
                  // Once the callback fails, stop must preserve its actor error through cleanup.
                  yield* errorAtStart(startSnapshot, failure.value)
                  yield* Ref.set(startupExitAfterClose, Option.some(Exit.void))
                  if (yield* Deferred.isDone(closed)) {
                    yield* Deferred.done(startup, Exit.void)
                  }
                  return true
                }))
                if (startFailed || !(yield* continueStartup)) {
                  return
                }

                // Upstream `update` with the init event: the custom actions, emits and sends queued at
                // creation run, in order (the first one that fails is the actor's error, and the ones
                // after it never run); then every observer receives the snapshot the actor starts from,
                // so a subscriber added before `start` receives it once (SD-24; the `changes` streams
                // hold it since the creation, so a stream read before `start` sees it only once); then
                // the inspection functions see `@xstate.snapshot`. A done actor ends at start (upstream
                // `update`, case 'done'): no processing fiber runs, its parent hears of it, and it
                // finishes, so its scheduled events are cancelled and its scope closes (SD-27). An
                // initial action that fails errors the actor, which ends here too (upstream `_error`
                // inside `update`)
                // With the caller's services of `createActor`, as `logic.start` and the processing fiber
                // (SD-8): an initial action that returns an Effect reads them
                const goesOn = yield* update(yield* SubscriptionRef.get(snapshotRef), initEvent, true).pipe(
                  Effect.provideContext(services)
                )
                // The devTools option runs after update, including an initial action failure.
                const devTools = options?.devTools
                const adapter = devTools === true ? devToolsAdapter : devTools
                if (!goesOn) {
                  if (startSnapshot.status !== "done" && adapter !== undefined && adapter !== false) {
                    yield* Ref.set(terminalAdapterPending, true)
                    yield* Effect.ensuring(
                      Effect.gen(function* () {
                        // Preserve upstream's cleanup-before-adapter order, including cleanup defects.
                        yield* finishStartup
                        const ownerClosed = () => enclosing.state._tag === "Closed"
                        if (ownerClosed()) {
                          return
                        }
                        const callback = yield* Effect.forkIn(
                          Effect.orDie(Effect.gen(function* () {
                            const callbackId = yield* Effect.fiberId
                            yield* Ref.set(terminalAdapterFiberId, Option.some(callbackId))
                            // A callback closing its own owner cannot continue after that close.
                            yield* Scope.addFinalizer(enclosing, Effect.flatMap(
                              Effect.fiberId,
                              (closingId) => closingId === callbackId ? Effect.interrupt : Effect.void
                            ))
                            if (!ownerClosed()) {
                              yield* Effect.suspend(() => adapter(actor))
                            }
                          })),
                          enclosing,
                          { startImmediately: true }
                        )
                        // An open owner lets the adapter finish; closing it interrupts the callback.
                        const outcome = yield* Fiber.await(callback)
                        if (Exit.isFailure(outcome) &&
                          (!Cause.hasInterruptsOnly(outcome.cause) || !ownerClosed())) {
                          yield* outcome
                        }
                      }),
                      Effect.gen(function* () {
                        yield* Ref.set(terminalAdapterFiberId, Option.none())
                        yield* Ref.set(terminalAdapterPending, false)
                        if (lifetime.state._tag === "Closed") {
                          yield* Scope.close(enclosing, Exit.void)
                        }
                      })
                    )
                  } else {
                    yield* finishStartup
                  }
                  return
                }
                if (!(yield* continueStartup)) {
                  return
                }

                // An active actor propagates a devTools defect before its mailbox starts.
                if (adapter !== undefined && adapter !== false) {
                  yield* Effect.orDie(Effect.suspend(() => adapter(actor))).pipe(
                    Effect.onExit((exit) => {
                      if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause) &&
                        Ref.getUnsafe(processingStatus) === Types.ProcessingStatus.Running) {
                        // Observe the defect before stop can claim termination.
                        return Ref.update(startupExitAfterClose, (previous) =>
                          Option.isNone(previous) ? Option.some(exit) : previous
                        )
                      }
                      return Effect.void
                    })
                  )
                }
                if (!(yield* continueStartup)) {
                  return
                }

                // Install the mailbox worker as one interrupt-protected handoff.
                const mailboxInstallation = yield* Effect.exit(Effect.uninterruptible(Effect.gen(function* () {
                  if (lifetime.state._tag === "Closed" || (yield* Ref.get(processingStatus)) !== Types.ProcessingStatus.Running) {
                    return
                  }
                  // Attach the gated worker using a scheduler independent of the one being installed.
                  const mailboxReady = yield* Deferred.make<void>()
                  const fiber = yield* Effect.provideService(
                    Effect.forkIn(
                      Effect.andThen(
                        Effect.interruptible(Deferred.await(mailboxReady)),
                        processLoop.pipe(
                          Effect.provideService(ProcessingActors, [actor]),
                          Scope.provide(lifetime),
                          Effect.provideContext(services),
                          Effect.provideService(Scheduler.Scheduler, actorScheduler)
                        )
                      ),
                      lifetime,
                      { startImmediately: true }
                    ),
                    Scheduler.Scheduler,
                    new Scheduler.MixedScheduler(schedulerMode)
                  )
                  yield* Ref.set(processingFiber, Option.some(fiber))
                  yield* trackWaiter(startupBarrier)
                  const accepted = yield* Queue.offer(mailbox, { kind: "barrier", processed: startupBarrier })
                  if (!accepted) {
                    yield* releaseWaiter(startupBarrier)
                  }
                  yield* Effect.sync(() => {
                    let returned = false
                    let invoked = false
                    actorScheduler.makeDispatcher().scheduleTask(() => {
                      if (returned) {
                        Deferred.doneUnsafe(mailboxReady, Exit.void)
                      } else {
                        invoked = true
                      }
                    }, 0)
                    returned = true
                    if (invoked) Deferred.doneUnsafe(mailboxReady, Exit.void)
                  })
                })))
                if (Exit.isFailure(mailboxInstallation)) {
                  yield* recoverInstallation(mailboxInstallation)
                }
              }).pipe(
                Effect.onExit((exit) => Effect.gen(function* () {
                  let selfInterrupted = false
                  if (Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)) {
                    const currentFiber = yield* Effect.fiberId
                    selfInterrupted = exit.cause.reasons.some((reason) =>
                      Cause.isInterruptReason(reason) && reason.fiberId === currentFiber)
                    if (selfInterrupted) {
                      // External interruption can follow a self-interruption before this handler runs.
                      yield* Ref.update(startupExitAfterClose, (previous) => Option.isSome(previous) ? previous : Option.some(exit))
                    }
                  }
                  const selfFinishing = yield* Ref.get(startupFinishing)
                  if (Exit.isFailure(exit) && !selfFinishing && lifetime.state._tag !== "Closed") {
                    const running = (yield* Ref.get(processingStatus)) === Types.ProcessingStatus.Running
                    if (Cause.hasInterruptsOnly(exit.cause) && (running || selfInterrupted)) {
                      // Preserve the original interruption through the last scope finalizer.
                      yield* Ref.update(startupExitAfterClose, (previous) => Option.isSome(previous) ? previous : Option.some(exit))
                      yield* Ref.set(startupFinishing, true)
                      yield* Effect.onExit(
                        Effect.andThen(stop, finish(true)),
                        (cleanupExit) => Exit.isFailure(cleanupExit) ? Deferred.done(startup, exit) : Effect.void
                      )
                    }
                  }
                  const finishing = yield* Ref.get(startupFinishing)
                  if ((finishing && (yield* Deferred.isDone(closed))) ||
                    (!finishing && lifetime.state._tag !== "Closed" &&
                      (yield* Ref.get(processingStatus)) === Types.ProcessingStatus.Running)) {
                    yield* Deferred.done(startup, exit)
                  }
                })),
                Effect.updateService(ProcessingActors, () => [actor]),
                preserveClosingAncestry
              )
              const installation = yield* Effect.exit(Effect.gen(function* () {
                // The worker cannot run user startup before its scope owns its handle.
                const fiber = yield* Effect.provideService(
                  Effect.forkIn(Effect.andThen(Deferred.await(installed), work), startupLifetime, { startImmediately: true }),
                  Scheduler.Scheduler,
                  actorScheduler
                )
                yield* Ref.set(startupFiber, Option.some(fiber))
                yield* Effect.sync(() => {
                  let returned = false
                  let invoked = false
                  actorScheduler.makeDispatcher().scheduleTask(() => {
                    if (returned) {
                      Deferred.doneUnsafe(installed, Exit.void)
                    } else {
                      invoked = true
                    }
                  }, 0)
                  returned = true
                  if (invoked) Deferred.doneUnsafe(installed, Exit.void)
                })
              }))
              if (Exit.isFailure(installation)) {
                yield* recoverInstallation(installation)
              }
            }
            if (caller !== undefined) {
              // Internal callers wait for startup unless that wait would form a cycle.
              if (registered) {
                const waiting = hasStoppingWait(caller)
                  ? Effect.raceFirst(
                    Effect.interruptible(Deferred.await(startup)),
                    Effect.interruptible(caller[ActorStoppingWaitKey])
                  )
                  : Deferred.await(startup)
                yield* restore(withSynchronousFlush(waiting))
              }
              return
            }
            if (!starting && !overlapping) {
              const outcome = yield* Effect.exit(Deferred.await(startup))
              if (Exit.isFailure(outcome) || (yield* Deferred.isDone(startupBarrier.done))) {
                // A later start is a no-op, including after a startup defect.
                return
              }
            }

            // Caller waits stay interruptible; they do not own the startup worker.
            yield* restore(withSynchronousFlush(Deferred.await(startup)))
            if ((yield* Ref.get(processingStatus)) === Types.ProcessingStatus.Running) {
              yield* restore(withSynchronousFlush(Deferred.await(startupBarrier.done)))
            }
            // A stop that overtakes the barrier still owes this caller its scope cleanup.
            if ((yield* Ref.get(processingStatus)) === Types.ProcessingStatus.Stopped) {
              yield* restore(withSynchronousFlush(Deferred.await(closed)))
            }
          })
          if (registered) {
            yield* Effect.ensuring(operation, Ref.update(callerWaits, (waits) => waits.filter((wait) => wait.token !== token)))
          } else {
            yield* operation
          }
        }))),

      // Upstream `stop`: an actor with a parent throws before `_stop`, so it goes on; its
      // parent stops it through the internal stop. The type has no error channel: a defect
      stop: Option.isSome(parent)
        ? Effect.die(new Errors.ActorError({ message: "A non-root actor cannot be stopped directly.", actorId: id }))
        : stop,

      // An observer without an error listener (upstream `subscribe(fn)`)
      subscribe: (observer: (snapshot: TSnapshot) => Effect.Effect<void>) => observe(observer, "withoutErrorListener"),

      // Upstream `select`: its subscription is an observer with `next` only, so without an
      // error listener; the last value given changes only when a value is given
      select: <TSelected>(
        selector: (snapshot: TSnapshot) => TSelected,
        equalityFn: (a: TSelected, b: TSelected) => boolean = Object.is
      ): Readable<TSelected> => ({
        get: Effect.map(getSnapshot, selector),
        subscribe: (observer) =>
          Effect.gen(function* () {
            // The last value given; until one is given, the value selected from the snapshot
            // held at the attachment (upstream `previousSelected`)
            const lastGiven = yield* Ref.make(Option.none<TSelected>())
            const held = yield* observeWith(
              (attachedTo) => (snapshot) =>
                Effect.suspend(() => {
                  const value = selector(snapshot)
                  return Effect.flatMap(
                    Ref.modify(lastGiven, (last) => {
                      const previous = Option.getOrElse(last, () => selector(attachedTo))
                      return equalityFn(previous, value) ? [false, Option.some(previous)] : [true, Option.some(value)]
                    }),
                    (changed) => (changed ? observer(value) : Effect.void)
                  )
                }),
              "withoutErrorListener"
            )
            // Upstream selects from the held snapshot as it subscribes; a snapshot that reached
            // the observer since then has set the value already
            const selected = yield* Effect.sync(() => selector(held))
            yield* Ref.update(lastGiven, (last) => Option.orElse(last, () => Option.some(selected)))
          }),
        // Suspended: the actor's `changes` exists only once the actor is built
        changes: Stream.suspend(() =>
          changes.pipe(
            Stream.map(selector),
            Stream.mapAccum(
              () => Option.none<TSelected>(),
              (lastGiven, value) =>
                Option.exists(lastGiven, (last) => equalityFn(last, value)) ? [lastGiven, []] : [Option.some(value), [value]]
            )
          )
        ),
      }),

      on: <TType extends TEmitted["type"] | "*">(
        type: TType,
        handler: (event: AR.EmittedOfType<TEmitted, TType>) => Effect.Effect<void>
      ) =>
        Effect.gen(function* () {
          // The listeners of `type` only receive events of that type (or every event for "*")
          const listener: EmitListener<TEmitted> = { handler: handler as (event: TEmitted) => Effect.Effect<void> }
          yield* Ref.update(eventListeners, (listeners) =>
            HashMap.set(listeners, type, [...listenersOf(listeners, type), listener])
          )

          // The scope's close removes this registration only
          yield* Effect.addFinalizer(() =>
            Ref.update(eventListeners, (listeners) =>
              HashMap.set(listeners, type, listenersOf(listeners, type).filter((other) => other !== listener))
            )
          )
        }),
    } satisfies Omit<Actor<TSnapshot, TEvent, TEmitted>, ActorTypeId | keyof Pipeable.Pipeable | keyof Inspectable.Inspectable>

    // Copy property descriptors, not values: Object.assign would run the getters here. The
    // target is a new object of the actor prototype, or the one a parent's spawn handed out
    const actor: Actor<TSnapshot, TEvent, TEmitted> = Object.defineProperties(
      target as Actor<TSnapshot, TEvent, TEmitted>,
      Object.getOwnPropertyDescriptors(members)
    )
    // Direct scope finalizers inherit the closing marker when an owner closes this actor.
    yield* Scope.addFinalizerExit(enclosing, closeLifetime)

    // What the creation of its children reads (D12), under a module-private key
    const internals: ActorInternals = {
      lifetime,
      ownsWorker,
      processingStatus: Ref.get(processingStatus),
      stopping,
      revokeRegistration: Ref.set(registrationAllowed, false),
      stop,
      stopAfterQueued: Effect.uninterruptibleMask((restore) => Effect.gen(function* () {
        if (scopesClosingOn(yield* Effect.fiberId).includes(lifetime)) {
          return yield* stop
        }
        const claimed = yield* Ref.modify(processingStatus, (status) => {
          const idle = status === Types.ProcessingStatus.NotStarted ||
            (status === Types.ProcessingStatus.Running &&
              Option.isNone(Ref.getUnsafe(processingFiber)) && Queue.sizeUnsafe(mailbox) === 0)
          // A send and this claim cannot both pass the empty-mailbox boundary.
          return idle ? [Option.some(status), Types.ProcessingStatus.Stopped] as const : [Option.none(), status] as const
        })
        if (Option.isSome(claimed)) {
          return yield* stopActor(false, claimed.value)
        }
        if ((yield* Ref.get(processingStatus)) === Types.ProcessingStatus.Running) {
          // A mailbox that is shut down refuses it: the actor is stopping anyway
          yield* Queue.offer(mailbox, stopEnvelope)
        }
        // Upstream processes the stop of an idle child at once, so the parent's next deferred
        // effect (the start of a child that replaces it) runs after the child's cleanup. The
        // child's processing never waits for its parent: its sends only queue (SD-23).
        // An externally stopped parent must finish its macrostep before closing this child.
        const callers = yield* ProcessingActors
        const caller = callers[callers.length - 1]
        const callerInternals = Option.flatMap(Option.fromNullishOr(caller), internalsOf)
        if (Option.isSome(callerInternals) && caller !== undefined) {
          const waits = Option.getOrElse(startupWaitsOf(caller), () => startupWaits)
          const token = {}
          const registered = yield* Ref.modify(waits, (pending) =>
            startupWouldCycle(pending, callers, actor)
              ? [false, pending] as const
              : [true, [...pending, { caller, target: actor, token }]] as const
          )
          if (!registered) return
          const installed = Option.isSome(yield* Ref.get(processingFiber))
          const started = yield* Deferred.isDone(startup)
          // An installed worker must process its queued stop. If its parent stops, release
          // the child's startup waits first, then keep waiting for the child's queued stop.
          // A still-starting child instead releases the parent's macrostep on termination.
          const waiting = installed && started
            ? Effect.raceFirst(
              Effect.interruptible(Deferred.await(ended)),
              Effect.interruptible(Effect.andThen(
                Deferred.await(callerInternals.value.stopping),
                Effect.andThen(Deferred.done(stopping, Exit.void), Deferred.await(ended))
              ))
            )
            : Effect.raceFirst(
              Effect.interruptible(Deferred.await(ended)),
              Effect.interruptible(Deferred.await(callerInternals.value.stopping))
            )
          yield* Effect.ensuring(
            restore(waiting),
            Ref.update(waits, (pending) => pending.filter((wait) => wait.token !== token))
          )
        } else {
          yield* restore(Deferred.await(ended))
        }
      })),
    }
    Object.defineProperty(actor, ActorInternalsKey, { value: internals })
    Object.defineProperty(actor, ActorStoppingWaitKey, { value: Deferred.await(stopping) })
    Object.defineProperty(actor, StartupWaitsKey, { value: ownedStartupWaits })
    Object.defineProperty(actor, ActorLifetimeKey, { value: lifetime })
    const allowsRegistration = () => Ref.getUnsafe(registrationAllowed) &&
      enclosing.state._tag !== "Closed" && lifetime.state._tag !== "Closed"
    Object.defineProperty(actor, RegistrationAllowedKey, { value: allowsRegistration })
    // Construction can be interrupted before the normal stop finalizer exists.
    constructionCleanup = Effect.andThen(Ref.set(registrationAllowed, false), system.unregister(actor))
    // The enclosing finalizer runs before actor resource finalizers while creation is pending.
    yield* Scope.addFinalizer(enclosing, Effect.suspend(() =>
      Ref.getUnsafe(stopFinalizerInstalled) ? Effect.void : constructionCleanup))
    // The delivery behind `send`, without its inspection event, for a relay that waits (SD-28)
    const waitingDelivery: WaitingDelivery = (event) => deliver(event as TEvent)
    Object.defineProperty(actor, WaitingDeliveryKey, { value: waitingDelivery })
    // The drain of a system's settle (SD-28): from outside every actor's processing, a running
    // actor processes the entries queued now (a barrier, as at `start`); then the count
    const drain: Drain = Effect.gen(function* () {
      const running = (yield* Ref.get(processingStatus)) === Types.ProcessingStatus.Running
      if (running && (yield* ProcessingActors).length === 0) {
        yield* queueAndWait((processed) => ({ kind: "barrier", processed }))
      }
      return yield* Ref.get(processedEntries)
    })
    Object.defineProperty(actor, DrainKey, { value: drain })

    // Create actor scope
    const actorScope: ActorScopeService = {
      self: actor,
      id,
      sessionId,
      system,
      // Upstream `options?.logger ?? this.system._logger`
      logger: Option.orElse(Option.fromNullishOr(options?.logger), () => system._logger),
      // Upstream `actorScope.defer`, called by a built-in action's execution: the effect runs
      // after the current macrostep. Before `start` that execution is itself deferred
      // (`actionExecutor`), so at `start` it queues the effect behind every initial action:
      // the initial custom actions run first, and one that fails drops the effect
      defer: (effect) =>
        runOrDefer(Ref.update(deferredEffects, Chunk.append(effect))),
      // Upstream `actorScope.emit`: the delivery itself, at once. The engine defers each emit
      // of a macrostep, so the listeners run after the commit and read the new snapshot (A6)
      emit: (event) =>
        Effect.gen(function* () {
          // The `emissions` streams first
          yield* PubSub.publish(emissionsPubSub, Option.some(event as TEmitted))

          // Then the `on` listeners, as upstream's loop calls them: one at a time, each to its
          // end, the listeners of the event's type first and then the "*" ones, each in the order
          // they were added; the ones present now (a listener added meanwhile waits for the next
          // emit). A listener that throws, fails or dies is reported through the logger; the
          // other listeners and the actor go on (SD-21, upstream `emit`)
          const listeners = yield* Ref.get(eventListeners)
          yield* Effect.forEach(
            [...listenersOf(listeners, event.type), ...listenersOf(listeners, "*")],
            (listener) => isolateCallback(() => listener.handler(event as TEmitted)),
            { discard: true }
          )
        }),
      // Upstream `executeStop` and `actorScope.stopChild`
      stopChild: (child) =>
        Effect.gen(function* () {
          // The actor and its descendants give their systemIds up at once, so the same
          // macrostep may register another actor under them. Upstream does it before it checks
          // that the actor is a child; its session ids are global, so an actor of another
          // system is not in this one. Here they are per system (SD-9): only an actor of this
          // system is unregistered.
          const isChild = Option.exists(child._parent, (childParent) => childParent === actor)
          if (child._system === system) {
            yield* unregisterRecursively(system, child, isChild)
          }
          // Only a child may be stopped: stopping another actor is this actor's error (SD-4),
          // raised where upstream's `actorScope.stopChild` throws
          const asChild = (stopIt: Effect.Effect<void>): Effect.Effect<void> =>
            isChild
              ? stopIt
              : Effect.die(
                  new Errors.ActorError({
                    message: `Cannot stop child actor ${child.id} of ${id} because it is not a child`,
                    actorId: id,
                  })
                )
          const childInternals = internalsOf(child)
          if (
            Option.isSome(childInternals) &&
            (yield* childInternals.value.processingStatus) === Types.ProcessingStatus.Running
          ) {
            // A running child stops after this macrostep commits and after the events already
            // sent to it, those of this macrostep's exit actions included: its stop waits behind
            // them. For an actor that is not a child, the error comes there too, with the
            // committed snapshot, after the deferred effects before it (upstream `update`)
            return yield* Ref.update(deferredEffects, Chunk.append(asChild(childInternals.value.stopAfterQueued)))
          }
          // A child that has not started (spawned in this macrostep) stops at once, so it never
          // starts; for an actor that is not a child, the error comes inside the transition
          yield* asChild(Option.match(childInternals, { onNone: () => Effect.void, onSome: (internals) => internals.stop }))
        }),
      actionExecutor: (action) =>
        runOrDefer(
          pipe(
            system._sendInspectionEvent({
              type: "@xstate.action",
              actorRef: actor,
              action: { type: action.type, params: action.params },
            }),
            Effect.andThen(action.exec)
          )
        ),
      allocateChild,
      // The child lives in this actor's scope (D12). It starts after the current macrostep, or
      // at `start` for the initial snapshot (upstream `actorScope.defer` in `spawn` and
      // `executeSpawn`); `start` does nothing for a child that was stopped before. A child
      // whose start fails errors itself and relays its error event here (SD-4).
      spawnChild: (child, request) =>
        Effect.gen(function* () {
          const built = yield* buildChild(child, request, actor).pipe(Scope.provide(lifetime))
          yield* Ref.update(deferredEffects, Chunk.append(built.start))
        }),
      // The child lives in this actor's scope (D12); the machine's `start` starts it
      // validation (D11) reaches the child with this actor's `validateSnapshot` option
      restoreChild: (request) =>
        restoreChild(request, actor, options?.validateSnapshot === true).pipe(Scope.provide(lifetime)),
      // Only an actor of this module can be started; `start` does nothing for one that started
      startChild: (child) => (isActor(child) ? child.start : Effect.void),
    }

    // Create layer for ActorScope
    const actorScopeLayer = Layer.succeed(AL.ActorScope, actorScope)

    // The inspection functions see the actor once it exists, before it registers its systemId
    // and computes its snapshot (upstream constructor): an actor that a macrostep creates is
    // reported even when that macrostep then fails
    yield* inspectAsCallback({ type: "@xstate.actor", actorRef: actor })

    // Registered under its systemId before its snapshot is computed, so the initial
    // snapshot's own actions find it (upstream constructor `_set`). A second actor under a
    // systemId in use is a defect, as the upstream constructor throws; inside a spawn or an
    // invoke the parent's transition turns it into status `error` (SD-4)
    yield* Option.match(systemId, {
      onNone: () => Effect.void,
      // An older parent system can finish its write after the owner revokes registration.
      onSome: (key) => Effect.suspend(() => allowsRegistration()
        ? Effect.ensuring(
          Effect.orDie(system._set(key, actor)),
          Effect.suspend(() => allowsRegistration() ? Effect.void : system.unregister(actor))
        )
        : Effect.void),
    })

    // The snapshot at creation (upstream `_initState`); the input reaches the logic as given.
    // A restore also reads the persisted delayed events (P4), which `start` resumes, and with
    // the `validateSnapshot` option checks the restored snapshot (D11); a failure of either
    // gives status `error`, as a failed restore does
    const input = options?.input as TInput
    const computeSnapshot: Effect.Effect<TSnapshot, unknown, AL.ActorScope | Scope.Scope | R> = Option.match(
      Option.fromNullishOr(options?.snapshot),
      {
        onNone: () => logic.getInitialSnapshot(input),
        onSome: (persisted) =>
          Effect.gen(function* () {
            const events = yield* decodeScheduledEvents(persisted)
            const restored = yield* Option.match(Option.fromNullishOr(logic.restoreSnapshot), {
              // Upstream uses a snapshot as it is when the logic cannot restore one
              onNone: () => Effect.succeed(persisted as TSnapshot),
              onSome: (restore) => restore(persisted, ...capabilityFor(logic)),
            })
            const checked = options?.validateSnapshot === true ? yield* validateRestoredSnapshot(persisted, restored) : restored
            yield* Ref.set(restoredEvents, events)
            return checked
          }),
      }
    )
    const initialSnapshot: TSnapshot = yield* computeSnapshot.pipe(
      Effect.provide(actorScopeLayer),
      Scope.provide(lifetime),
      preserveClosingAncestry,
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.interrupt
          : // Upstream stores `{ status: 'error', error }`: the snapshot has no other field
            // to give, so it is typed as the logic's snapshot, as upstream does
            Effect.succeed(Snap.error(Cause.squash(cause)) as unknown as TSnapshot)
      )
    )
    const snapshotRef = yield* SubscriptionRef.make<TSnapshot>(initialSnapshot)
    // The observers attached now, with the snapshot the actor holds (`hold` sets both)
    const observing = yield* Ref.make<Observing<TSnapshot>>({ held: initialSnapshot, observers: [] })
    yield* Ref.set(initialised, true)
    // What the `changes` streams read: the same snapshots in the same order, each after the
    // deferred effects of its step, then the last item after cleanup.
    const streamItems = yield* SubscriptionRef.make<StreamItem<TSnapshot>>({ snapshot: initialSnapshot, last: false })

    // An actor whose initial snapshot is not active (done or error) gives its systemId up
    // again (upstream constructor `_unregister`)
    if (Option.isSome(systemId) && initialSnapshot.status !== "active") {
      yield* system.unregister(actor)
    }

    // The current snapshot, then each published one (SD-24); live before `start` too. A
    // running stream is an observer with an error listener (upstream `subscribe({ error })`,
    // D6): an error snapshot is never one of its values; when the stream reaches it, it fails
    // with the actor's error once the actor has errored (SD-4), as upstream's `_error` calls
    // each error listener after the snapshot is set. An initially done snapshot is visible
    // before cleanup, but the last item ends the stream. Its snapshot is a
    // value only when the stream has not just given that very snapshot, so a stream run after
    // the end gives the final snapshot, and a running one ends with no repeated value.
    const changes: Stream.Stream<TSnapshot, unknown> = Stream.unwrap(
      Effect.as(
        countObserver("withErrorListener"),
        SubscriptionRef.changes(streamItems).pipe(
          Stream.takeUntil((item) => item.last),
          Stream.mapAccum(
            () => Option.none<TSnapshot>(),
            (given, item) =>
              item.last && Option.exists(given, (snapshot) => snapshot === item.snapshot)
                ? [given, []]
                : [Option.some(item.snapshot), [item.snapshot]]
          ),
          Stream.mapEffect((snapshot) => (snapshot.status === "error" ? Deferred.await(errored) : Effect.succeed(snapshot)))
        )
      )
    )

    // The events the actor emits from the time the stream runs, each after the macrostep that
    // emits it commits; the stream ends when the actor ends (stop, done or error), after the
    // last buffered event. The bus gives late subscribers the terminal marker immediately.
    const makeEmissions = (): Stream.Stream<TEmitted> =>
      Stream.fromPubSub(emissionsPubSub).pipe(
        Stream.takeWhile(Option.isSome),
        Stream.map((emitted) => emitted.value)
      )

    /**
     * Processes one event (upstream `_process`): its macrostep, the commit, and the stop
     * procedure when the macrostep ends the actor. Gives whether the processing goes on.
     */
    const processEnvelope = (envelope: Envelope<TEvent>): Effect.Effect<boolean, never, R | AL.ActorScope> =>
      Effect.gen(function* () {
        // An event taken after a stop is dropped; the stop lets its sender return
        if ((yield* Ref.get(processingStatus)) === Types.ProcessingStatus.Stopped) {
          return false
        }

        // The stop its parent queued behind the events sent before it (upstream `xstate.stop`):
        // the entries after it are dropped, and the stop procedure runs as the loop ends
        if (envelope.kind === "stop") {
          yield* Ref.set(processingStatus, Types.ProcessingStatus.Stopped)
          yield* Queue.shutdown(mailbox)
          return false
        }

        // The events queued before an external `start` returned are processed: it may return
        if (envelope.kind === "barrier") {
          yield* releaseWaiter(envelope.processed)
          return true
        }

        // Upstream `_process` hands every event to the logic, whatever the snapshot's status: a
        // done or errored snapshot never gets here (its `update` ended the processing), and a
        // `stopped` one that a custom logic gave, or that was restored, keeps taking events, as
        // upstream `update` has no case for `stopped`
        const currentSnapshot = yield* SubscriptionRef.get(snapshotRef)

        // The `@xstate.event` inspection event was sent when the event was sent (upstream
        // `_relay`), so the processing reports it no more
        const event = envelope.event

        // Run the transition. What the user code in it throws, fails or dies with stops the
        // macrostep, and the actor errors with that value (upstream `_process` catch, SD-4),
        // so the sender of the event never waits for a dead actor (SD-23). The actor keeps the
        // snapshot it had before the event, so nothing the macrostep changed or spawned is in
        // it, and it drops the macrostep's deferred effects: none of its sends goes out and no
        // child it spawned starts (SD-27, A9b). As upstream, no `@xstate.snapshot` follows.
        const transitioned = yield* Effect.exit(logic.transition(currentSnapshot, event, ...capabilityFor(logic)))
        if (Exit.isFailure(transitioned)) {
          const error = Cause.squash(transitioned.cause)
          yield* Ref.set(deferredEffects, Chunk.empty())
          yield* failWith(currentSnapshot, error)
          return false
        }
        const transitionResult = transitioned.value

        // Update snapshot (the `changes` streams receive it in `update`, after the deferred
        // effects, as upstream's observers do)
        yield* hold(transitionResult)

        // The deferred effects, the observers, the end of a done or errored actor (a machine
        // that took no transition for a child's error event errors with the child's raw error)
        // and the `@xstate.snapshot` inspection event (upstream `update`); the loop's end
        // finishes an actor that ended
        if (!(yield* update(transitionResult, event))) {
          return false
        }

        // A stop from inside this macrostep ends the processing after its commit; the stop
        // procedure lets the sender return once the actor is stopped
        if ((yield* Ref.get(processingStatus)) === Types.ProcessingStatus.Stopped) {
          return false
        }
        yield* release(envelope)
        return true
      })

    /** Selects the event probes once so the disabled loop goes straight to processing. */
    const handleEnvelope = Option.isSome(diagnostics)
      ? (envelope: Envelope<TEvent>) =>
        envelope.kind === "event" && Ref.getUnsafe(processingStatus) !== Types.ProcessingStatus.Stopped
          ? Diagnostics.macrostep(diagnostics.value, Math.max(0, Queue.sizeUnsafe(mailbox)), processEnvelope(envelope))
          : processEnvelope(envelope)
      : processEnvelope

    /**
     * The actor's processing fiber (D12): one event at a time, in mailbox order. Each event's
     * processing is uninterruptible, so a stop lets the macrostep in progress commit. However
     * the processing ends (a stop, a done or errored snapshot, the scope closing), a stopped
     * actor finishes.
     */
    const processLoop: Effect.Effect<void, never, R> = Effect.gen(function* () {
      while (true) {
        // A shut-down mailbox interrupts the take
        const envelope = yield* Queue.take(mailbox)
        const goesOn = yield* Effect.uninterruptible(handleEnvelope(envelope))
        if (envelope.kind !== "barrier") {
          yield* Ref.update(processedEntries, (count) => count + 1)
        }
        if (!goesOn) {
          return
        }
      }
    }).pipe(
      Effect.onExit((exit) =>
        Effect.gen(function* () {
          // Every error of user code is handled inside the processing (transitions, deferred
          // effects) or isolated (listeners, subscribers, inspection functions, SD-21). A
          // defect of the processing itself is still the actor's error, so no sender waits for
          // a dead actor (SD-4, SD-23)
          if (
            Exit.isFailure(exit) &&
            !Cause.hasInterruptsOnly(exit.cause) &&
            (yield* Ref.get(processingStatus)) !== Types.ProcessingStatus.Stopped
          ) {
            yield* failWith(yield* SubscriptionRef.get(snapshotRef), Cause.squash(exit.cause))
          }
          if ((yield* Ref.get(processingStatus)) === Types.ProcessingStatus.Stopped) {
            yield* finish(true)
          }
        })
      ),
      // Provide the ActorScope once for the whole loop, not per event
      Effect.provide(actorScopeLayer)
    )

    // Closing the scope that owns the actor (the caller's, or its parent's) releases it: it
    // stops as `stop` does, but its logic never takes the stop event. Upstream has no such
    // scope: an actor that nobody stops is never stopped, so its logic never sees `xstate.stop`.
    // A running, active actor ends with status `stopped`. After an explicit stop it does nothing.
    yield* Scope.addFinalizer(lifetime, Effect.andThen(Ref.set(released, true), stopActor(true)))
    yield* Ref.set(stopFinalizerInstalled, true)
    if (Option.isSome(diagnostics)) yield* Diagnostics.created(diagnostics.value)

    return actor
    }), (exit) => Exit.isFailure(exit) ? constructionCleanup : Effect.void)
  })

// ============================================================
// DEFERRED EFFECTS
// ============================================================

/**
 * Runs `effect`, user code, and gives `Some` of what it failed or died with (the original
 * value, `Cause.squash`), `None` when it succeeds. An interruption stays an interruption.
 */
const failureOf = <R>(effect: Effect.Effect<unknown, unknown, R>): Effect.Effect<Option.Option<unknown>, never, R> =>
  Effect.matchCauseEffect(effect, {
    onSuccess: () => Effect.succeed(Option.none()),
    onFailure: (cause) => (Cause.hasInterruptsOnly(cause) ? Effect.interrupt : Effect.succeed(Option.some(Cause.squash(cause)))),
  })

/** One `on` registration: its own object, so the scope's close removes exactly this one. */
interface EmitListener<TEmitted> {
  /** The caller's handler; its failures are isolated and logged (SD-21). */
  readonly handler: (event: TEmitted) => Effect.Effect<void>
}

/** The listeners of `type`, in the order they were added; none when nothing listens to it. */
const listenersOf = <TEmitted>(
  listeners: HashMap.HashMap<string, ReadonlyArray<EmitListener<TEmitted>>>,
  type: string
): ReadonlyArray<EmitListener<TEmitted>> => Option.getOrElse(HashMap.get(listeners, type), () => [])

/**
 * Runs the deferred effects, in order, one at a time, until none is left (upstream `update`:
 * `while (deferredFn = this._deferred.shift())`), so an effect queued while they run, such
 * as the send that an initial built-in action queues at `start`, runs in the same pass. The
 * first one that fails or dies ends the run: the ones after it are dropped, and its error is
 * given back (`Some`, the original value) for the actor to error with (SD-4).
 */
const runDeferredEffects = (
  deferredEffects: Ref.Ref<Chunk.Chunk<Effect.Effect<void>>>
): Effect.Effect<Option.Option<unknown>> =>
  Effect.gen(function* () {
    while (true) {
      const next = yield* Ref.modify(deferredEffects, (effects) => [Chunk.head(effects), Chunk.drop(effects, 1)] as const)
      if (Option.isNone(next)) {
        return Option.none()
      }
      const failure = yield* failureOf(next.value)
      if (Option.isSome(failure)) {
        yield* Ref.set(deferredEffects, Chunk.empty())
        return failure
      }
    }
  })

/**
 * Alias for make.
 *
 * @since 0.1.0
 * @category Constructors
 */
export const createActor = make

// ============================================================
// SPAWN FUNCTION (per parent)
// ============================================================

/**
 * Creates the Effect form of a spawn function for the children of `parent` (D12): each call
 * creates a child of `parent`, which joins the parent's system and lives in the parent's
 * scope, and starts it. A child joins its parent's system (upstream), so the `system`
 * argument is not read. Actions and assigners spawn through their synchronous `spawn`, of the
 * root type `Spawner`. The result has the type of the deprecated `ActorLogic.SpawnFunction`
 * (ledger DEV-43), which this signature does not name.
 *
 * @since 0.1.0
 * @category Constructors
 */
export const createSpawnFunction = (
  _system: ActorSystemService,
  parent: AR.AnyActorRef
) => <TLogic extends AL.AnyLogicSlot>(
  logic: TLogic & NotInlineChild,
  options?: Types.SpawnOptions<TLogic>
) =>
  Effect.gen(function* () {
    const child = yield* buildChild(
      allocateChild(),
      {
        logic,
        src: logic,
        id: Option.fromUndefinedOr(options?.id),
        systemId: Option.fromUndefinedOr(options?.systemId),
        input: options?.input,
        syncSnapshot: options?.syncSnapshot ?? false,
      },
      parent
    )
    // A start never fails: a child whose start fails errors itself (SD-4)
    yield* child.start
    return child
  }) as unknown as Effect.Effect<
    ActorRef<
      AL.ActorLogic.SnapshotOf<TLogic>,
      AL.ActorLogic.EventOf<TLogic>,
      AL.ActorLogic.EmittedOf<TLogic>
    >,
    never,
    Scope.Scope
  >
