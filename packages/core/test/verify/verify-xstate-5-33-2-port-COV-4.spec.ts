/**
 * COV-4: the shared private helpers of `src/internal`, in the cases the baseline left unhit.
 *
 * init-testing layer 4 (test design R-008, P1-014, P1-015). The outbox is on the delivery path
 * of every `emit`, `sendBack` and observer call: a delivery posted from inside a delivery of
 * the same outbox runs at once, inside it (upstream's plain call, depth first); one that waits
 * goes on in its own fiber, which the close of the outbox's scope interrupts; after the close
 * every post is dropped. `isolateCallback` reports what a callback fails or dies with once
 * through the logger and swallows it (SD-21), and keeps an interruption an interruption. The
 * delivery guards find the drain of an actor and the settle of a system (SD-28) only where the
 * `Actor` and `ActorSystem` modules put them. The `finiteDelay` registry (`delay.ts`) clamps a
 * result to `[0, max]`, gives the bound for `NaN` and for a value that is no delay, and counts as
 * sure to fire only a wrapper it recorded, never a copy of one.
 */
import { assert, describe, it, vi } from "@effect/vitest"
import { Cause, Clock, Context, Deferred, Duration, Effect, Exit, Fiber, Logger, Metric, Option, Scope } from "effect"
import { makeActorSystem } from "../../src/ActorSystem.js"
import { ActorLifetimeKey, CapturedClosingActors, ClosingActors, OwnerCloseSupervisor } from "../../src/internal/actorOwnership.js"
import { canRegister, DrainKey, hasDrain, hasSettle, RegistrationAllowedKey, SettleKey } from "../../src/internal/delivery.js"
import * as Diagnostics from "../../src/internal/diagnostics.js"
import * as Outbox from "../../src/internal/outbox.js"
import type { ActorLogic, AnyActorLogic, AnyLogicSlot } from "../../src/ActorLogic.js"
import { raise } from "../../src/actions/raise.js"
import { stopChild } from "../../src/actions/stopChild.js"
import { fromAgent } from "../../src/actors/fromAgent.js"
import { fromEffect } from "../../src/actors/fromEffect.js"
import { createActor, createMachine } from "../../src/index.js"
import {
  AgentBrand,
  hasAgentBrand,
  type IsAgentLogic,
  markAgentLogic,
  type NotAgentLogic,
} from "../../src/internal/agentBrand.js"
import { delayOf } from "../../src/internal/actionDelay.js"
import { clampDelay, finiteDelayOf, isFiniteDelay, registerFiniteDelay } from "../../src/internal/delay.js"
import { isolateCallback, reportUnhandledError } from "../../src/internal/reportError.js"

/** Lets every other ready fiber take twenty turns. */
const settle = Effect.gen(function* () {
  for (let turn = 0; turn < 20; turn++) {
    yield* Effect.yieldNow
  }
})

/** One log entry as a test logger saw it. */
interface Entry {
  readonly logLevel: string
  readonly message: ReadonlyArray<unknown>
}

/** Runs `program` with a logger that keeps every log entry in `entries`. */
const withLogger = <A, E, R>(entries: Array<Entry>, program: Effect.Effect<A, E, R>) =>
  program.pipe(
    Effect.provide(
      Logger.layer([
        Logger.make((options) => {
          entries.push({
            logLevel: options.logLevel,
            message: Array.isArray(options.message) ? options.message : [options.message],
          })
        }),
      ])
    )
  )

/** Ordinary effect logic: it carries no agent brand. */
const ordinaryLogic = fromEffect(({ input }: { input: number }) => Effect.succeed(input + 1))

/** Effect logic marked as agent logic, as `fromAgent` marks its own. */
const agentLogic = markAgentLogic(fromEffect(({ input }: { input: number }) => Effect.succeed(input + 1)))

/** `true` only when `A` and `B` are the same type, so a `boolean` result does not pass for `true`. */
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false

/** Accepts only `true`: a brand case below that does not hold fails `pnpm typecheck`. */
type Holds<T extends true> = T

/** The brand cases of `IsAgentLogic` (TS-115: a union is checked whole, never distributed). */
export type AgentBrandCases = [
  Holds<Equals<IsAgentLogic<typeof agentLogic>, true>>,
  Holds<Equals<IsAgentLogic<typeof ordinaryLogic>, false>>,
  Holds<Equals<IsAgentLogic<typeof agentLogic | typeof ordinaryLogic>, true>>,
  Holds<Equals<IsAgentLogic<never>, false>>,
  Holds<Equals<IsAgentLogic<AnyActorLogic>, false>>,
]

/** Ordinary logic fits a slot that refuses agent logic. */
export const acceptedOrdinary: AnyActorLogic & NotAgentLogic = ordinaryLogic

// @ts-expect-error agent logic does not fit a slot that refuses it ([AgentBrand] is not never)
export const refusedAgent: AnyActorLogic & NotAgentLogic = agentLogic

// @ts-expect-error agent logic does not widen to a declared AnyActorLogic, which keeps the capability optional
export const widenedAgent: AnyActorLogic = agentLogic

// @ts-expect-error agent logic does not widen to a declared ActorLogic, which keeps the capability optional
export const widenedTyped: ActorLogic<any, any, any> = agentLogic

/** Agent logic fits the slot the library's generics read. */
const slot: AnyLogicSlot = agentLogic

// @ts-expect-error the slot does not widen on to AnyActorLogic, so two steps are no way round the refusal
export const widenedTwice: AnyActorLogic = slot

describe("COV-4 shared private helpers (src/internal)", () => {
  it("[COV-4] agentBrand: the run-time marker is a non-enumerable symbol property that survives structural copies", () => {
    const descriptor = Object.getOwnPropertyDescriptor(agentLogic, AgentBrand)
    assert.isDefined(descriptor)
    assert.isFalse(descriptor?.enumerable)
    assert.isFalse(descriptor?.writable)
    assert.isFalse(Object.keys(agentLogic).includes(String(AgentBrand)))
    assert.isFalse(JSON.stringify(Object.keys(agentLogic)).includes("AgentBrand"))
    assert.strictEqual(AgentBrand, Symbol.for("@jambudipa/xstate-effect/AgentBrand"))

    assert.isTrue(hasAgentBrand(agentLogic))
    assert.isTrue(hasAgentBrand({ ...agentLogic }))
    assert.isTrue(hasAgentBrand(Object.assign({}, agentLogic)))
    const hidden = agentLogic as unknown as AnyActorLogic
    assert.isTrue(hasAgentBrand(hidden))

    assert.isFalse(hasAgentBrand(ordinaryLogic))
    assert.isFalse(hasAgentBrand({ ...ordinaryLogic }))
    assert.isFalse(hasAgentBrand(undefined))
    assert.isFalse(hasAgentBrand(null))
    assert.isFalse(hasAgentBrand("agent"))
    assert.isFalse(hasAgentBrand({ [AgentBrand]: "yes" }))
  })

  it("[COV-4] agentBrand: marking returns the same logic and leaves other logic of the same kind unmarked", () => {
    const logic = fromEffect(() => Effect.void)
    const marked = markAgentLogic(logic)
    assert.strictEqual<unknown>(marked, logic)
    assert.strictEqual<unknown>(markAgentLogic(marked), logic)
    assert.isTrue(hasAgentBrand(logic))
    assert.isFalse(hasAgentBrand(fromEffect(() => Effect.void)))
  })

  it.effect("[COV-4] agentBrand: the marker survives a provide in place of a declared actor", () =>
    Effect.sync(() => {
      const hidden = agentLogic as unknown as AnyActorLogic
      const machine = createMachine({ invoke: { src: "worker" } })
      const provided = machine.provide({ actors: { worker: hidden } })
      assert.isTrue(hasAgentBrand(provided.implementations.actors?.["worker"]))
      assert.isFalse(hasAgentBrand(machine.implementations.actors?.["worker"]))
    })
  )

  it.effect("[COV-4] outbox: a delivery posted inside a delivery runs at once, depth first; one that waits goes on in its own fiber without holding later posts", () =>
    Effect.gen(function* () {
      const order: Array<string> = []
      const gate = yield* Deferred.make<void>()
      const scope = yield* Scope.make()
      const outbox = yield* Outbox.make.pipe(Scope.provide(scope))

      outbox.post(
        Effect.sync(() => {
          order.push("outer start")
          outbox.post(
            Effect.gen(function* () {
              order.push("inner start")
              yield* Deferred.await(gate)
              order.push("inner end")
            })
          )
          order.push("outer end")
        })
      )
      outbox.post(
        Effect.sync(() => {
          order.push("next")
        })
      )
      // Each post ran its delivery before it returned; the inner one waits in its own fiber
      assert.deepStrictEqual(order, ["outer start", "inner start", "outer end", "next"])

      yield* Deferred.succeed(gate, undefined)
      yield* settle
      assert.deepStrictEqual(order, ["outer start", "inner start", "outer end", "next", "inner end"])
      yield* Scope.close(scope, Exit.void)
    })
  )

  it.effect("[COV-4] outbox: independent close interrupts both deliveries and drops queued and late posts", () =>
    Effect.gen(function* () {
      const order: Array<string> = []
      const outerCleanupStarted = yield* Deferred.make<void>()
      const releaseOuterCleanup = yield* Deferred.make<void>()
      const innerCleanupStarted = yield* Deferred.make<void>()
      const releaseInnerCleanup = yield* Deferred.make<void>()
      const scope = yield* Scope.fork(yield* Effect.scope, "sequential")
      const outbox = yield* Outbox.make.pipe(Scope.provide(scope))

      outbox.post(
        Effect.gen(function* () {
          order.push("outer start")
          outbox.post(
            Effect.gen(function* () {
              order.push("inner start")
              return yield* Effect.never
            }).pipe(
              Effect.onInterrupt(() => Effect.gen(function* () {
                yield* Deferred.succeed(innerCleanupStarted, undefined)
                yield* Deferred.await(releaseInnerCleanup)
                order.push("inner interrupted")
              }))
            )
          )
          return yield* Effect.never
        }).pipe(
          Effect.onInterrupt(() => Effect.gen(function* () {
            yield* Deferred.succeed(outerCleanupStarted, undefined)
            yield* Deferred.await(releaseOuterCleanup)
            order.push("outer interrupted")
          }))
        )
      )
      outbox.post(Effect.sync(() => { order.push("queued") }))
      const beforeClose = [...order]

      const closing = yield* Effect.forkChild(Scope.close(scope, Exit.void), { startImmediately: true })
      yield* Deferred.await(outerCleanupStarted)
      const pendingDuringOuterCleanup = closing.pollUnsafe() === undefined
      outbox.post(Effect.sync(() => { order.push("posted during close") }))
      yield* Deferred.succeed(releaseOuterCleanup, undefined)

      yield* Deferred.await(innerCleanupStarted)
      const pendingDuringInnerCleanup = closing.pollUnsafe() === undefined
      yield* Deferred.succeed(releaseInnerCleanup, undefined)
      yield* Fiber.join(closing)
      order.push("close completed")

      outbox.post(Effect.sync(() => { order.push("posted after close") }))
      yield* settle
      assert.deepStrictEqual(beforeClose, ["outer start", "inner start"])
      assert.isTrue(pendingDuringOuterCleanup)
      assert.isTrue(pendingDuringInnerCleanup)
      assert.deepStrictEqual(order, ["outer start", "inner start", "outer interrupted", "inner interrupted", "close completed"])
    })
  )

  it.effect("[COV-4] outbox: the first prefix runs inline, a held burst drains in order, and nested defects are isolated", () =>
    Effect.gen(function* () {
      const order: Array<string | number> = []
      const entries: Array<Entry> = []
      const release = yield* Deferred.make<void>()
      const drained = yield* Deferred.make<void>()
      const burst = Array.from({ length: 128 }, (_, index) => index)
      yield* withLogger(
        entries,
        Effect.gen(function* () {
          const scope = yield* Scope.fork(yield* Effect.scope, "sequential")
          const outbox = yield* Outbox.make.pipe(Scope.provide(scope))
          outbox.post(
            Effect.gen(function* () {
              order.push("first start")
              yield* Deferred.await(release)
              outbox.post(
                Effect.gen(function* () {
                  order.push("nested start")
                  return yield* Effect.die("nested delivery")
                })
              )
              order.push("first end")
            })
          )
          assert.deepStrictEqual(order, ["first start"])

          outbox.post(Effect.die("queued delivery"))
          for (const value of burst) {
            outbox.post(Effect.sync(() => { order.push(value) }))
          }
          outbox.post(Effect.asVoid(Deferred.succeed(drained, undefined)))
          assert.deepStrictEqual(order, ["first start"])

          yield* Deferred.succeed(release, undefined)
          yield* Deferred.await(drained)
          yield* Scope.close(scope, Exit.void)
        })
      )

      assert.deepStrictEqual(order, ["first start", "nested start", "first end", ...burst])
      assert.deepStrictEqual(
        entries.map((entry) => [entry.logLevel, entry.message]),
        [["Error", ["nested delivery"]], ["Error", ["queued delivery"]]]
      )
    })
  )

  it.effect("[COV-4] isolateCallback: a failure or a defect is reported once with the original value and goes no further; an interruption stays an interruption", () =>
    Effect.gen(function* () {
      const entries: Array<Entry> = []
      const original = new Error("listener failed")

      const failed = yield* withLogger(entries, Effect.exit(isolateCallback(() => Effect.fail(original))))
      const died = yield* withLogger(entries, Effect.exit(isolateCallback(() => Effect.die("listener died"))))
      assert.isTrue(Exit.isSuccess(failed))
      assert.isTrue(Exit.isSuccess(died))
      assert.deepStrictEqual(
        entries.map((entry) => [entry.logLevel, entry.message]),
        [
          ["Error", [original]],
          ["Error", ["listener died"]],
        ]
      )

      const interrupted = yield* withLogger(entries, Effect.exit(isolateCallback(() => Effect.interrupt)))
      assert.isTrue(Exit.isFailure(interrupted))
      assert.isTrue(Exit.isFailure(interrupted) && Cause.hasInterruptsOnly(interrupted.cause))
      assert.strictEqual(entries.length, 2, "an interruption is not reported")
    })
  )

  it.effect("[COV-4] reportUnhandledError: logs the original value once at level Error", () =>
    Effect.gen(function* () {
      const entries: Array<Entry> = []
      const original = { reason: "unhandled" }
      yield* withLogger(entries, reportUnhandledError(original))
      assert.deepStrictEqual(
        entries.map((entry) => [entry.logLevel, entry.message]),
        [["Error", [original]]]
      )
    })
  )

  it("[COV-4] registration guard allows ordinary references and honors a runtime revocation", () => {
    assert.isTrue(canRegister({}))
    assert.isTrue(canRegister({ [RegistrationAllowedKey]: () => true }))
    assert.isFalse(canRegister({ [RegistrationAllowedKey]: () => false }))
    assert.isTrue(canRegister({ [RegistrationAllowedKey]: "not a guard" }))
  })

  it.effect("[COV-4] delivery guards: an actor keeps a drain that gives its processed count, a system keeps a settle; other objects keep neither", () =>
    Effect.gen(function* () {
      const actor = yield* createActor(
        createMachine({ types: {} as { events: { type: "PING" } }, on: { PING: {} } })
      )
      yield* actor.start
      yield* actor.send({ type: "PING" })
      yield* actor.send({ type: "PING" })
      const system = yield* makeActorSystem()

      assert.isTrue(hasDrain(actor))
      assert.strictEqual(hasDrain(actor) ? yield* actor[DrainKey] : -1, 2)
      assert.isTrue(hasSettle(actor._system))
      assert.isTrue(hasSettle(system))
      assert.isFalse(Object.keys(system).includes(String(SettleKey)))
      assert.isFalse(hasSettle({}))
      assert.isFalse(hasSettle({ [SettleKey]: "not an effect" }))
      const notADrain = { ...actor, [DrainKey]: 0 }
      assert.isFalse(hasDrain(notADrain))
      if (hasSettle(system)) {
        yield* system[SettleKey]
      }
    })
  )
})

// ---------------------------------------------------------------- two copies of the library (F14)

/** The modules of a second copy of the library, as a duplicate install gives a program. */
const secondCopy = Effect.promise(() => {
  vi.resetModules()
  return Promise.all([
    import("../../src/index.js"),
    import("../../src/graph/settlement.js"),
    import("../../src/actors/fromAgent.js"),
    import("../../src/internal/actionDelay.js"),
    import("../../src/internal/stopTarget.js"),
    import("../../src/internal/actorOwnership.js"),
    import("../../src/internal/diagnostics.js"),
  ]).then(([root, settlement, agents, actionDelay, stopTarget, actorOwnership, diagnostics]) =>
    ({ root, settlement, agents, actionDelay, stopTarget, actorOwnership, diagnostics }))
})

describe("COV-4 two copies of the library in one program", () => {
  it.effect("[COV-4] a closed child from another copy cannot register after inspection", () =>
    Effect.forEach(["startup-first", "resource-first"] as const, (policy) => Effect.gen(function* () {
      const copy = yield* secondCopy
      const parentOwner = yield* Scope.make()
      const childOwner = yield* Scope.make()
      const observers = yield* Scope.make()
      const inspectionEntered = yield* Deferred.make<void>()
      const inspectionRelease = yield* Deferred.make<void>()
      const snapshotEntered = yield* Deferred.make<void>()
      const snapshotRelease = yield* Deferred.make<void>()
      const key = "cross-copy-closed-child"
      const parent = yield* Scope.provide(createActor(createMachine({
        initial: "ready",
        states: { ready: {} },
      }), {
        inspect: (event) => event.type === "@xstate.actor" && event.actorRef.id === "foreign-child"
          ? Effect.andThen(Deferred.succeed(inspectionEntered, undefined), Deferred.await(inspectionRelease))
          : Effect.void,
      }), parentOwner)
      const logic = copy.root.makeActorLogic({
        startupCleanupOrder: policy,
        getInitialSnapshot: () => Effect.andThen(
          Deferred.succeed(snapshotEntered, undefined),
          Effect.andThen(Deferred.await(snapshotRelease), Effect.succeed(copy.root.active()))
        ),
        transition: (snapshot) => Effect.succeed(snapshot),
        getPersistedSnapshot: (snapshot) => Effect.succeed(snapshot),
      })
      const creating = yield* Effect.forkIn(Scope.provide(copy.root.createActor(logic, {
        parent,
        id: "foreign-child",
        systemId: key,
      }), childOwner), observers, { startImmediately: true })

      yield* Deferred.await(inspectionEntered)
      yield* Scope.close(childOwner, Exit.void)
      const afterClose = yield* parent.system.get(key)
      yield* Deferred.succeed(inspectionRelease, undefined)
      yield* Deferred.await(snapshotEntered)
      const whileSnapshotHeld = yield* parent.system.get(key)
      yield* Deferred.succeed(snapshotRelease, undefined)
      yield* Fiber.join(creating)
      const afterCreation = yield* parent.system.get(key)
      yield* Scope.close(parentOwner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(Option.isNone(afterClose), policy)
      assert.isTrue(Option.isNone(whileSnapshotHeld), policy)
      assert.isTrue(Option.isNone(afterCreation), policy)
    }), { discard: true }))

  it.effect("[COV-4] actor ownership context is shared between copies without enumerable state", () =>
    Effect.gen(function* () {
      const copy = yield* secondCopy
      const owner = yield* Scope.make()
      const actor = yield* Scope.provide(createActor(createMachine({ initial: "ready", states: { ready: {} } })), owner)
      const descriptor = Object.getOwnPropertyDescriptor(actor, copy.actorOwnership.ActorLifetimeKey)
      const closing = yield* Effect.provideService(ClosingActors, copy.actorOwnership.ClosingActors, [actor])
      const captured = yield* Effect.provideService(copy.actorOwnership.CapturedClosingActors, CapturedClosingActors, [actor])
      const marker = { scope: owner, fiber: 17 }
      const supervisor = yield* Effect.provideService(OwnerCloseSupervisor,
        copy.actorOwnership.OwnerCloseSupervisor, Option.some(marker))

      assert.strictEqual(copy.actorOwnership.ActorLifetimeKey, ActorLifetimeKey)
      assert.isDefined(descriptor?.value)
      assert.strictEqual(descriptor?.enumerable, false)
      assert.strictEqual(descriptor?.writable, false)
      assert.strictEqual(descriptor?.configurable, false)
      assert.strictEqual(closing[0], actor)
      assert.strictEqual(captured[0], actor)
      assert.isTrue(Option.contains(supervisor, marker))
      yield* Scope.close(owner, Exit.void)
    })
  )

  it.effect("[COV-4] a stop target and an action delay written by one copy read in the other", () =>
    Effect.gen(function* () {
      const copy = yield* secondCopy
      assert.isTrue(Option.contains(copy.stopTarget.stopTargetOf(stopChild("agent")), "agent"))
      assert.isTrue(Option.contains(delayOf(copy.root.raise({ type: "LATER" }, { delay: 10 })), 10))
      assert.isTrue(Option.contains(copy.actionDelay.delayOf(raise({ type: "LATER" }, { delay: 10 })), 10))
      // Each stays out of the definition's enumerable form, as a WeakMap entry was
      assert.deepStrictEqual(Object.keys(stopChild("agent")).sort(), ["exec", "type"])
      assert.deepStrictEqual(Object.getOwnPropertySymbols({ ...stopChild("agent") }), [])
    })
  )

  it.effect("[COV-4] the proof of one copy finds a stop of an invoked agent that the other copy's stopChild wrote", () =>
    Effect.gen(function* () {
      const copy = yield* secondCopy
      const agent = copy.agents.fromAgent({ budget: 1, deadline: 1000, tools: {}, turn: () => Effect.void })
      const machine = copy.root.createMachine({
        id: "stopped",
        initial: "asking",
        states: {
          asking: { invoke: { src: "agent", id: "agent", onDone: "done" }, on: { STOP: { actions: stopChild("agent") } } },
          done: { type: "final" },
        },
      } as never, { actors: { agent } } as never)
      const exit = yield* Effect.exit(copy.settlement.proveSettlement(machine))
      const error = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined
      assert.deepInclude(JSON.stringify(error), "StopsInvokedAgent")
    })
  )

  it.effect("[COV-4] agent logic of one copy under the runtime of the other fails closed: the actor errors, and no turn runs", () =>
    Effect.gen(function* () {
      const copy = yield* secondCopy
      const runs = { count: 0 }
      const turn = () => Effect.sync(() => runs.count++)
      const ownAgent = fromAgent({ budget: 1, deadline: 1000, tools: {}, turn })
      const otherAgent = copy.agents.fromAgent({ budget: 1, deadline: 1000, tools: {}, turn })
      const config = {
        id: "crossed",
        initial: "asking",
        states: {
          asking: { invoke: { src: "agent", id: "agent", input: undefined, onDone: "done" } },
          done: { type: "final" as const },
        },
      }
      // This copy's machine and agent under the other copy's actor runtime
      const underOther = yield* copy.root.createActor(createMachine(config as never, { actors: { agent: ownAgent } } as never))
      yield* underOther.start
      assert.strictEqual((yield* underOther.getSnapshotUntyped).status, "error")
      // The other copy's agent in this copy's machine and runtime
      const inOwn = yield* createActor(createMachine(config as never, { actors: { agent: otherAgent } } as never))
      yield* inOwn.start
      assert.strictEqual((yield* inOwn.getSnapshotUntyped).status, "error")
      yield* settle
      assert.strictEqual(runs.count, 0)
    })
  )
})

describe("COV-4 the finiteDelay registry clamps a result and counts only a recorded wrapper (NEG-10)", () => {
  it("[COV-4] clampDelay keeps a value in [0, max], and gives max for NaN and for a value that is no delay", () => {
    const cases: ReadonlyArray<readonly [unknown, number]> = [
      [0, 0],
      [1, 1],
      [1000, 1000],
      [5000, 1000],
      [Infinity, 1000],
      [-5, 0],
      [-Infinity, 0],
      [NaN, 1000],
      [Duration.millis(250), 250],
      [Duration.seconds(2), 1000],
      [Duration.infinity, 1000],
      ["500", 1000],
      [undefined, 1000],
    ]
    for (const [value, expected] of cases) {
      assert.strictEqual(clampDelay(value, 1000), expected, String(value))
    }
    // -0 gives +0, not -0
    assert.isTrue(Object.is(clampDelay(-0, 1000), 0))
  })

  it("[COV-4] a recorded wrapper is sure to fire and keeps its entry; a copy of it, or a plain function, has none", () => {
    const fn = () => 10
    const wrapper = registerFiniteDelay(() => 10, { fn, max: 1000 })
    assert.isTrue(isFiniteDelay(wrapper))
    assert.deepStrictEqual(finiteDelayOf(wrapper), Option.some({ fn, max: 1000 }))
    const copied = Object.defineProperties(() => 10, Object.getOwnPropertyDescriptors(wrapper))
    for (const forged of [fn, copied, wrapper.bind(undefined), { ...wrapper }, "wrapper", undefined]) {
      assert.isFalse(isFiniteDelay(forged), String(forged))
      assert.isTrue(Option.isNone(finiteDelayOf(forged)))
    }
  })

  it("[COV-4] isFiniteDelay keeps its numeric and Duration answers", () => {
    for (const delay of [0, 10, Duration.seconds(1)]) {
      assert.isTrue(isFiniteDelay(delay), String(delay))
    }
    for (const delay of [Infinity, NaN, Duration.infinity]) {
      assert.isFalse(isFiniteDelay(delay), String(delay))
    }
  })
})

describe("COV-4 optional diagnostics helpers", () => {
  it.effect("[COV-4] a matching package copy reads the immutable system setting", () =>
    Effect.gen(function* () {
      const enabled = yield* makeActorSystem({ diagnostics: true })
      const disabled = yield* makeActorSystem()
      const { diagnostics } = yield* secondCopy
      const marker = Symbol.for("@jambudipa/xstate-effect/diagnostics")

      const captured = Option.getOrThrow(diagnostics.forSystem(enabled))
      assert.strictEqual(Context.get(captured, Metric.MetricRegistry), yield* Metric.MetricRegistry)
      assert.isTrue(Option.isNone(diagnostics.forSystem(disabled)))
      assert.deepStrictEqual(Object.getOwnPropertyDescriptor(enabled, marker), {
        value: captured,
        enumerable: false,
        writable: false,
        configurable: false,
      })
      assert.isTrue(Option.isNone(diagnostics.forSystem({ ...enabled })))
    })
  )

  it.effect("[COV-4] nested cleanup of a different system does not claim the caller's reasons", () =>
    Effect.gen(function* () {
      const first = yield* Diagnostics.capture
      const second = yield* Diagnostics.capture
      const reason = Cause.die("propagated across roots")
      yield* Diagnostics.withCleanup(first, Effect.andThen(
        Diagnostics.withCleanup(second, Diagnostics.cleanup(second, "second", "x:0", reason)),
        Diagnostics.cleanup(first, "first", "x:0", reason)
      ))

      const cleanup = (yield* Metric.snapshot).find(({ id }) => id === "xstate.actor.cleanup_failures")?.state
      assert.strictEqual(cleanup && "incremental" in cleanup ? cleanup.count : undefined, 2)
    }).pipe(Effect.provideService(Metric.MetricRegistry, new Map()))
  )

  it.effect("[COV-4] a defective timing sample preserves one execution and the macrostep's own failure", () =>
    Effect.forEach([1, 2], (failOnRead) => {
      const metricClockDefect = new Error("timing clock defect")
      let reads = 0
      let runs = 0
      const clock: Clock.Clock = {
        currentTimeMillisUnsafe: () => 0,
        currentTimeMillis: Effect.succeed(0),
        currentTimeNanosUnsafe: () => 0n,
        currentTimeNanos: Effect.succeed(0n),
        monotonicTimeNanosUnsafe: () => {
          reads++
          if (reads === failOnRead) throw metricClockDefect
          return 0n
        },
        monotonicTimeNanos: Effect.succeed(0n),
        sleep: () => Effect.void,
      }
      const work = Effect.sync(() => ++runs)

      return Effect.gen(function* () {
        const context = yield* Diagnostics.capture
        assert.strictEqual(yield* Diagnostics.macrostep(context, 4, work), 1)
        assert.strictEqual(reads, 2)
        assert.strictEqual(runs, 1)
        const metrics = yield* Metric.snapshot
        assert.deepStrictEqual(metrics.map((metric) => metric.id), ["xstate.actor.mailbox_depth"])

        reads = 0
        const failure = Effect.andThen(work, Effect.fail("original macrostep failure"))
        const exit = yield* Effect.exit(Diagnostics.macrostep(context, 0, failure))
        assert.deepStrictEqual(exit, Exit.fail("original macrostep failure"))
        assert.strictEqual(reads, 1, "a failed operation takes no end timestamp")
        assert.strictEqual(runs, 2)
        assert.deepStrictEqual(yield* Metric.snapshot, metrics)
      }).pipe(Effect.provide(Context.make(Clock.Clock, clock).pipe(
        Context.add(Metric.MetricRegistry, new Map())
      )))
    }, { discard: true })
  )
})
