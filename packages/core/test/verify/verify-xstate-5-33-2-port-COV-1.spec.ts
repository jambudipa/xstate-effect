/**
 * COV-1: the src root modules (runtime, engine, persistence) keep their documented behaviour
 * on the paths the rest of the suite does not reach.
 *
 * Coverage layer #1 of init-testing (P0, risk 6). Each test pins a behaviour that the module
 * docs, `docs/decisions.md`, `test/upstream/CONFORMANCE.md` or upstream xstate@5.33.2 define:
 *
 * - Persistence (`src/persistence.ts`, `StateMachine.restoreSnapshot`, `ActorLogic.make`): a
 *   context that JSON cannot hold fails to persist with a `SerializationError` that names the
 *   path; a persisted form without children fails to restore with a `RestoreError`; a live
 *   snapshot restores its inline-spawned children from their logic (upstream reads the child
 *   actor as the entry); a restored delayed event whose target is gone is dropped (P4); the
 *   opt-in validation (D11) names any configuration that does not complete the machine; a
 *   logic without `restoreSnapshot` takes the persisted snapshot as it is (upstream).
 * - Runtime (`src/Actor.ts`, `src/ActorSystem.ts`, `src/ActorRef.ts`): the default clock runs
 *   on the Effect clock; a logic that fails on the stop event errors the actor (SD-4); a child
 *   stopped twice in one macrostep stops once; `createSpawnFunction` starts a child of the
 *   parent in the parent's system; the module statics and the inspect forms; an observer
 *   attached after start runs before the send returns (upstream calls observers
 *   synchronously), and an observer call that waits leaves the actor running.
 * - Engine (`src/stateUtils.ts`, `src/StateNode.ts`, `src/StateMachine.ts`, `src/StateValue.ts`):
 *   selection over a value key that names no child fails with upstream's message;
 *   a transition to the root without `reenter` re-enters the root's initial child (an `initial`
 *   key that names no child keeps the upstream message: INV-1 asserts it, 433c4de2); the
 *   helpers on node lists, paths and history defaults; the node transformations and predicates.
 * - Emitted events (`src/Actor.ts`): the `emissions` stream ends when the actor ends.
 * - Settle (`src/ActorSystem.ts`, SD-28): a `SimulatedClock` increment returns after the
 *   events that each fired delivery sent within the system are processed.
 * - Schema setup (`src/setup.ts`, `src/StateMachine.ts`): a machine from `setupWithSchema`
 *   checks each event, its context, its input and its output against the schemas' types.
 * - Requirements (`src/Types.ts`, `src/setup.ts`, `src/StateMachine.ts`, SD-8): a setup
 *   machine requires the services of its config's inline actions and inline logic, and
 *   `provide` adds the services of the given implementations.
 * - Guard names (`src/Types.ts`): an inline `and`, `or` or `not` in a setup machine's config
 *   names only the setup's guards, each with params of its type.
 * - Custom logic (`src/ActorLogic.ts`): `makeActorLogic`'s `start` runs in the actor's scope,
 *   so a fiber it forks with `Effect.forkScoped` adds no requirement and ends with the actor.
 * - Type helpers (`src/ActorLogic.ts`, `src/ActorRef.ts`): the root's `ActorLogic.SnapshotOf<T>`
 *   and `ActorRef.SnapshotOf<T>` resolve, as the namespaces' `ActorLogic.ActorLogic.SnapshotOf<T>` do.
 * - Agent spawns (`src/spawn.ts`, `src/setup.ts`, `src/Errors.ts`, NEG-3, NEG-9): the `spawn` of
 *   an assigner and a setup's `spawnChild` refuse agent logic by type, inline or by a declared
 *   name, and a setup's `stopChild` refuses the id `types.children` gives an agent; a cast that
 *   hides the brand fails the spawn at run time with `AgentSpawnError`, and the agent never runs.
 * - Agent settlement (`src/Types.ts`, `src/setup.ts`, `src/internal/settlement.ts`, S1, S2, S15):
 *   an invocation of agent logic requires an `onDone` that leaves the invoking state on every
 *   branch, takes no `onError`, and types `event.output` as the agent's `Unsettled`; its done
 *   event is handled through no `on` key; when one of two agents in a state settles, the other
 *   is stopped and its `onDone` never runs.
 * - Agent invocation (`src/Types.ts`, NEG-1, NEG-2): agent logic is no inline invocation `src`,
 *   and a machine without setup invokes it neither inline nor by a name its `types` declare;
 *   ordinary logic still invokes inline.
 * - Agent runs and provide (`src/Actor.ts`, `src/testing/getNextSnapshot.ts`,
 *   `src/StateMachine.ts`, NEG-4, NEG-7, NEG-10): `createActor`, `Actor.make` and the pure
 *   helpers refuse agent logic by type, and a cast agent dies with `AgentRunError`; `provide`
 *   refuses agent logic in place of an ordinary actor by type and with `AgentProvideError`, and,
 *   in a machine with agent logic, a progress delay that is no positive integer literal by type
 *   and with `ProgressDelayError` for infinity, NaN or a function.
 * - Finite delays (`src/finiteDelay.ts`, `src/StateMachine.ts`, `src/internal/provideCheck.ts`):
 *   a `finiteDelay` is a progress delay in `setup`, `createMachine` and `provide`, by type and at
 *   run time; under a TestClock it fires at its result clamped to `[0, max]`, `max` for NaN; a
 *   restored actor waits only the time left; a throw in its function errors the actor; a plain
 *   function, a cast or copied wrapper and a wrapper with a cast bound stay refused.
 */
import { assert, describe, it } from "@effect/vitest"
import { Cause, Chunk, Context, Deferred, Duration, Effect, Equal, Exit, Fiber, HashMap, Inspectable, Logger, Metric, Option, Predicate, References, Result, Scheduler, Schema, Scope, Semaphore, Stream } from "effect"
import { TestClock } from "effect/testing"
import { vi } from "vitest"
import { ActorClass, allocateChild, buildChild, createSpawnFunction, restoreChild } from "../../src/Actor.js"
import type * as ActorLogicModule from "../../src/ActorLogic.js"
import { ActorScope, type ActorScopeService, createGuardContext } from "../../src/ActorLogic.js"
import * as ActorRefModule from "../../src/ActorRef.js"
import {
  active,
  assign,
  createActor,
  createMachine,
  emit,
  Errors,
  type EventObject,
  fromTransition,
  getInitialSnapshot,
  raise,
  SimulatedClock,
  isActorRef,
  makeActorLogic,
  makeOwnerCloseRequest,
  makeStopRequest,
  type OwnerCloseRequest,
  makeMachineSnapshot,
  type MachineSnapshot,
  sendTo,
  certified,
  setup,
  setupWithSchema,
  fromAgent,
  finiteDelay,
  type FiniteDelay,
  type SnapshotType,
  spawnChild,
  stopChild,
  type Unsettled,
  type AgentSnapshot,
  type AnyStateMachine,
  waitFor,
} from "../../src/index.js"
import { fromEffect } from "../../src/actors/fromEffect.js"
import type { TargetOf } from "../../src/settlement.js"
import { and, not, or } from "../../src/guards/index.js"
import { certify, explore, proveSettlement, timerFirings } from "../../src/graph/index.js"
import * as Root from "../../src/index.js"
import { markAgentLogic } from "../../src/internal/agentBrand.js"
import type { ActorLogic as RootActorLogic, ActorRef as RootActorRef, OwnerCloseRequest as RootOwnerCloseRequest, OwnerCloseSupervisorError as RootOwnerCloseSupervisorError, StopRequest as RootStopRequest, StopRequestSupervisorError as RootStopRequestSupervisorError, XStateError as RootXStateError } from "../../src/index.js"
import * as Persistence from "../../src/persistence.js"
import { resolveReferencedActor } from "../../src/spawn.js"
import * as StateNode from "../../src/StateNode.js"
import * as StateUtils from "../../src/stateUtils.js"
import * as StateValue from "../../src/StateValue.js"
import { createInertActorScope, getNextSnapshot, initialTransition, transition } from "../../src/testing/getNextSnapshot.js"
import * as Types from "../../src/Types.js"
import { guardEvaluationFailed } from "./upstream-messages.js"
import { checkWideConfigGate } from "./wide-config-gate.js"

// ---------------------------------------------------------------- helpers

/** Ordinary effect logic: spawnable everywhere. */
const ordinaryLogic = fromEffect(() => Effect.succeed(1))

/** Compile the acceptance fixtures instead of suppressing their expected errors. */
describe("COV-1 compile-time wide config gate", () => {
  it.effect("[COV-1] refuses unreadable configs and preserves contextual inline forms", () => Effect.sync(checkWideConfigGate))
})

/** Effect logic marked as agent logic, as `fromAgent` marks its own. */
const agentLogic = markAgentLogic(fromEffect(() => Effect.succeed(1)))

/** A setup with one agent actor, whose child id `types.children` declares, and one ordinary actor. */
const agentSetup = setup({
  types: {} as { context: { ref?: unknown }; children: { helper: "agent" } },
  actors: { agent: agentLogic, worker: ordinaryLogic },
})

/** Ordinary logic spawns as before through the assigner's `spawn` and the setup's `spawnChild`. */
export const spawnsOrdinary = agentSetup.createMachine({
  // The settlement proof needs a state that reaches a final state in a setup with agent actors
  context: {}, initial: "running", states: { running: { after: { 600000: "done" } }, done: { type: "final" } },
  entry: [
    agentSetup.assign(({ spawn }) => ({ ref: spawn(ordinaryLogic) })),
    agentSetup.assign(({ spawn }) => ({ ref: spawn("worker") })),
    agentSetup.spawnChild(ordinaryLogic),
    agentSetup.spawnChild("worker"),
  ],
})

export const refusesAgentSpawns = agentSetup.createMachine({
  context: {}, initial: "done", states: { done: { type: "final" } },
  entry: [
    // @ts-expect-error agent logic given inline to an assigner's spawn is refused ([AgentBrand] is not never)
    agentSetup.assign(({ spawn }) => ({ ref: spawn(agentLogic) })),
    // @ts-expect-error the declared name of agent logic is not spawnable through an assigner's spawn
    agentSetup.assign(({ spawn }) => ({ ref: spawn("agent", { id: "helper" }) })),
    // @ts-expect-error agent logic given inline to the setup's spawnChild is refused
    agentSetup.spawnChild(agentLogic),
    // @ts-expect-error the declared name of agent logic is not spawnable through the setup's spawnChild
    agentSetup.spawnChild("agent", { id: "helper" }),
    // @ts-expect-error the id types.children gives an agent is not stoppable through the setup's stopChild
    agentSetup.stopChild("helper"),
  ],
})

/** A machine without setup: its assigner's `spawn` takes any logic, and refuses agent logic by type. */
export const refusesWideSpawn = createMachine({
  types: {} as { context: { ref?: unknown } },
  context: {},
  // @ts-expect-error agent logic given to the wide spawn of a machine without setup is refused
  entry: assign(({ spawn }) => ({ ref: spawn(agentLogic) })),
})

/** Agent logic that settles at once with an `Unsettled` output. */
const settlingAgent = markAgentLogic(fromEffect((): Effect.Effect<Unsettled> => Effect.succeed({ reason: "silent", attempts: 3 })))

/** Agent logic that never settles, so only a state exit ends it. */
const pendingAgent = markAgentLogic(fromEffect((): Effect.Effect<Unsettled> => Effect.never))

/** A setup with two agent actors and one ordinary actor, and no declared events. */
const settlementSetup = setup({
  types: {} as { context: { settledBy: ReadonlyArray<string> } },
  actors: { agent: settlingAgent, slow: pendingAgent, worker: ordinaryLogic },
})

/** Agent invocations whose `onDone` leaves the invoking state on every branch compile. */
export const settlesAgents = settlementSetup.createMachine({
  id: "root",
  context: { settledBy: [] },
  initial: "outer",
  states: {
    outer: {
      id: "outer",
      initial: "waiting",
      states: {
        waiting: {
          invoke: [
            {
              src: "agent",
              onDone: {
                target: "stalled",
                actions: ({ event }) => {
                  typeHolds<Equals<typeof event.output, Option.Option<Unsettled>>>(true)
                },
              },
              onSnapshot: { actions: () => undefined },
            },
            { src: "slow", onDone: [{ guard: () => true, target: "#outer" }, "#done"] },
            { src: "worker" },
          ],
          // An agent state accepts at least one event (S21)
          on: { PING: {} },
        },
        stalled: { invoke: { src: "agent", onDone: "#root.done" }, on: { PING: {} } },
      },
    },
    done: { id: "done", type: "final" },
  },
})

export const refusesUnsettledAgents = settlementSetup.createMachine({
  context: { settledBy: [] },
  initial: "waiting",
  states: {
    waiting: {
      initial: "inner",
      // @ts-expect-error an agent invocation without onDone is refused (missing settlement handler)
      invoke: { src: "agent" },
      states: { inner: {} },
    },
    erroring: {
      // @ts-expect-error agent logic fails with never, so its invocation takes no onError
      invoke: { src: "agent", onDone: "done", onError: "done" },
    },
    done: { type: "final" },
  },
})

/**
 * The exit rules are checked over the config once its invocations type-check, so they live in
 * a machine of their own: TypeScript reports the first failing part of the config's type.
 */
export const refusesStayingSettlements = settlementSetup.createMachine({
  context: { settledBy: [] },
  initial: "targetless",
  states: {
    targetless: {
      // @ts-expect-error an onDone with no target does not leave the state (SettlementMustExit)
      invoke: { src: "agent", onDone: { actions: () => undefined } },
    },
    self: {
      // @ts-expect-error an onDone that targets the invoking state does not leave it (SettlementMustExit)
      invoke: { src: "agent", onDone: { target: "self", reenter: true } },
    },
    child: {
      initial: "inner",
      // @ts-expect-error an onDone that targets a child of the invoking state does not leave it (SettlementMustExit)
      invoke: { src: "agent", onDone: ".inner" },
      states: { inner: {} },
    },
    guarded: {
      // @ts-expect-error a guarded onDone with no unguarded fallback may not leave the state (SettlementMustExit)
      invoke: { src: "agent", onDone: [{ guard: () => true, target: "done" }] },
    },
    doneKey: {
      invoke: { src: "agent", id: "helper", onDone: "done" },
      // @ts-expect-error an agent's done event is handled only through its invocation's onDone
      on: { "xstate.done.actor.helper": "done", PING: {} },
    },
    done: { type: "final" },
  },
})

/** A setup with no agent actors: every setup machine's targets are typed (S6, S23). */
const targetSetup = setup({})

/** Every target form that names a state compiles: sibling, `.child`, `#id` paths, a region list, history. */
export const typesTargets = targetSetup.createMachine({
  id: "targets",
  initial: "a",
  on: { RESET: ".a" },
  states: {
    a: { on: { KEY: "b", CHILD: "b.inner", ID: "#deep.leaf", ROOT: "#targets.p", NONE: { actions: () => undefined } } },
    b: { initial: "inner", states: { inner: { always: { guard: () => false, target: "#targets.a" } }, hist: { type: "history" } } },
    deep: { id: "deep", initial: "leaf", states: { leaf: { after: { 10: "#targets.a" } } } },
    p: { type: "parallel", on: { BOTH: { target: [".l.x", ".r.y"] } }, states: { l: { initial: "x", states: { x: {} } }, r: { initial: "y", states: { y: {} } } } },
  },
})

/** Each target that names no state is refused with `UnknownTarget`, in every transition source. */
export const refusesUnknownTargets = targetSetup.createMachine({
  id: "unknown",
  initial: "a",
  // @ts-expect-error on the root a plain key names no state (UnknownTarget)
  on: { ROOT: "a" },
  states: {
    a: {
      // @ts-expect-error a sibling key that names no state (UnknownTarget)
      on: { KEY: "nowhere" },
      // @ts-expect-error an always target that names no state (UnknownTarget)
      always: { target: "#unknown.nowhere" },
    },
  },
})

/** Two nodes with one id are refused: a `#twin` target could name either (DuplicateStateId). */
export const refusesDuplicateIds = targetSetup.createMachine({
  initial: "a",
  states: {
    // @ts-expect-error the id twin is also b's (DuplicateStateId)
    a: { id: "twin" },
    // @ts-expect-error the id twin is also a's (DuplicateStateId)
    b: { id: "twin" },
  },
})

/** A history state with no default target is refused in a setup with agent actors (HistoryDefault). */
export const refusesHistoryWithoutDefault = settlementSetup.createMachine({
  context: { settledBy: [] },
  initial: "work",
  states: {
    // @ts-expect-error a history state needs a default target with agent actors (HistoryDefault)
    work: { initial: "one", states: { one: {}, hist: { type: "history" } } },
  },
})

/** `TargetOf` resolves a target the way the engine does, and gives `never` for one that names no state. */
type TargetConfig = { id: "m"; states: { a: { states: { b: {} } }; c: { id: "c" } } }
export const resolvesTargets: [
  TargetOf<TargetConfig, "a", "c">,
  TargetOf<TargetConfig, "a", ".b">,
  TargetOf<TargetConfig, "a.b", "#m.c">,
  [TargetOf<TargetConfig, "a", "d">] extends [never] ? "none" : "found",
  [TargetOf<TargetConfig, "", "a">] extends [never] ? "none" : "found",
] = ["c", "a.b", "c", "none", "none"]

/** Ordinary logic still invokes inline, in a setup machine and in a machine without setup (COMPAT-1). */
export const invokesOrdinaryInline = [
  settlementSetup.createMachine({
    context: { settledBy: [] },
    invoke: { src: ordinaryLogic, onDone: { actions: () => undefined } },
    // The settlement proof needs a state that reaches a final state in a setup with agent actors
    initial: "done",
    states: { done: { type: "final" } },
  }),
  createMachine({ invoke: { src: ordinaryLogic, id: "worker", onDone: { actions: () => undefined } } }),
]

export const refusesInlineAgent = settlementSetup.createMachine({
  context: { settledBy: [] },
  initial: "waiting",
  states: {
    waiting: {
      // @ts-expect-error agent logic given inline as an invocation's src is refused (NEG-1)
      invoke: { src: settlingAgent, onDone: "done" },
    },
    done: { type: "final" },
  },
})

export const refusesSetupLessAgent = createMachine({
  initial: "waiting",
  states: {
    waiting: {
      // @ts-expect-error agent logic is not an invocation's src in a machine without setup (NEG-2)
      invoke: { src: settlingAgent, onDone: "done" },
    },
    done: { type: "final" },
  },
})

export const refusesDeclaredSetupLessAgent = createMachine({
  types: {} as {
    actors: { src: "agent"; logic: typeof settlingAgent } | { src: "worker"; logic: typeof ordinaryLogic }
  },
  initial: "waiting",
  states: {
    waiting: {
      invoke: [
        { src: "worker" },
        // @ts-expect-error the declared name of agent logic is not invocable without setup (NEG-2)
        { src: "agent", onDone: "done" },
      ],
    },
    done: { type: "final" },
  },
})

/** The event schema of the agent tool `GO`. */
const GoTool = Schema.Struct({ type: Schema.Literal("GO") })

/** The event schema of a tool named like a built-in event. */
const BuiltInTool = Schema.Struct({ type: Schema.Literal("xstate.custom") })

/** Agent logic whose one tool is `GO`, and agent logic whose one tool has an `xstate.` name. */
const menuSetup = setup({
  types: {} as { context: { settledBy: ReadonlyArray<string> } },
  actors: {
    agent: fromAgent({ budget: 1, deadline: 10, tools: { GO: GoTool }, turn: () => Effect.void }),
    builtIn: fromAgent({ budget: 1, deadline: 10, tools: { "xstate.custom": BuiltInTool }, turn: () => Effect.void }),
  },
})

/**
 * The tool `GO` is on the menu of each agent state below (S21): the state's own targetless
 * `GO`, an ancestor's `GO` that exits, a sibling region's `GO`, and a concrete `GO` beside a
 * wildcard.
 */
export const offersMenuTools = menuSetup.createMachine({
  id: "menu",
  context: { settledBy: [] },
  type: "parallel",
  states: {
    own: {
      initial: "asking",
      states: { asking: { invoke: { src: "agent", onDone: "done" }, on: { GO: { actions: () => undefined } } }, done: { type: "final" } },
    },
    ancestor: {
      initial: "asking",
      on: { GO: ".done" },
      states: { asking: { invoke: { src: "agent", onDone: "done" } }, done: { type: "final" } },
    },
    sibling: { initial: "asking", states: { asking: { invoke: { src: "agent", onDone: "done" } }, done: { type: "final" } } },
    // `other` handles `GO` anywhere in its region; its timed close is its progress guarantee (settlement proof)
    other: {
      on: { GO: { actions: () => undefined } },
      initial: "open",
      states: { open: { after: { 600000: "closed" } }, closed: { type: "final" } },
    },
    wildcard: {
      initial: "asking",
      states: { asking: { invoke: { src: "agent", onDone: "done" }, on: { "*": "done", GO: "done" } }, done: { type: "final" } },
    },
  },
})

/** A tool whose event the invoking state does not accept is refused (AgentToolNotAccepted, S21). */
export const refusesUnacceptedTool = menuSetup.createMachine({
  context: { settledBy: [] },
  initial: "asking",
  states: {
    asking: {
      // @ts-expect-error the state accepts STOP but not the agent's tool GO (AgentToolNotAccepted)
      invoke: { src: "agent", onDone: "done" },
      on: { STOP: "done" },
    },
    done: { type: "final" },
  },
})

/** A state that accepts no event cannot invoke an agent (AgentStateAcceptsNoEvents, S21). */
export const refusesEmptyMenu = menuSetup.createMachine({
  context: { settledBy: [] },
  initial: "asking",
  states: {
    // @ts-expect-error asking accepts no event, so it cannot invoke an agent (AgentStateAcceptsNoEvents)
    asking: { invoke: { src: "agent", onDone: "done" } },
    done: { type: "final" },
  },
})

/** A wildcard is no tool: a state whose only key is `*` accepts no concrete event. */
export const refusesWildcardOnlyMenu = menuSetup.createMachine({
  context: { settledBy: [] },
  initial: "asking",
  states: {
    // @ts-expect-error a wildcard is no tool, so asking accepts no event (AgentStateAcceptsNoEvents)
    asking: { invoke: { src: "agent", onDone: "done" }, on: { "*": "done" } },
    done: { type: "final" },
  },
})

/** An ancestor's targetless `GO` does not exit the agent state, so `GO` is no tool there. */
export const refusesTargetlessAncestorTool = menuSetup.createMachine({
  context: { settledBy: [] },
  initial: "outer",
  states: {
    outer: {
      initial: "asking",
      on: { GO: { actions: () => undefined }, STOP: "done" },
      states: {
        // @ts-expect-error the ancestor's GO has no target, so it is no tool of asking (AgentToolNotAccepted)
        asking: { invoke: { src: "agent", onDone: "#done" } },
      },
    },
    done: { id: "done", type: "final" },
  },
})

/** `GO: undefined` on the agent state removes the ancestor's exiting `GO` from the menu. */
export const refusesForbiddenTool = menuSetup.createMachine({
  context: { settledBy: [] },
  initial: "outer",
  states: {
    outer: {
      initial: "asking",
      on: { GO: "#done", STOP: "#done" },
      states: {
        asking: {
          // @ts-expect-error GO: undefined forbids the inherited GO (AgentToolNotAccepted)
          invoke: { src: "agent", onDone: "#done" },
          on: { GO: undefined },
        },
      },
    },
    done: { id: "done", type: "final" },
  },
})

/** An `xstate.` event is never a tool, even when the state has a key for it. */
export const refusesBuiltInTool = menuSetup.createMachine({
  context: { settledBy: [] },
  initial: "asking",
  states: {
    asking: {
      // @ts-expect-error an xstate. event is never a tool (AgentToolNotAccepted)
      invoke: { src: "builtIn", onDone: "done" },
      on: { "xstate.custom": "done", STOP: "done" },
    },
    done: { type: "final" },
  },
})

/** Compiles only for `true`. */
const typeHolds = <T extends true>(holds: T): T => holds

/** True when `A` and `B` are the same type. */
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false

/** The services a machine's transitions require, without the actor scope every machine needs. */
type ServicesOf<TMachine> = TMachine extends { readonly transition: (...args: never) => Effect.Effect<infer _A, infer _E, infer R> }
  ? Exclude<R, ActorScope>
  : never

/** A service an inline action reads. */
class Mailbox extends Context.Service<Mailbox, { readonly sent: Array<string> }>()("cov1/Mailbox") {}


/** Controls the actor-owned scheduler in a single scoped test. */
const controlActorScheduler = (scheduler: Scheduler.Scheduler): Effect.Effect<void, never, Scope.Scope> =>
  Effect.gen(function* () {
    const runner = yield* Scheduler.Scheduler
    const prototype = Scheduler.MixedScheduler.prototype
    const makeDispatcher = prototype.makeDispatcher
    const shouldYield = prototype.shouldYield
    let actorScheduler: Scheduler.MixedScheduler | undefined
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        prototype.makeDispatcher = function (this: Scheduler.MixedScheduler) {
          const dispatcher = makeDispatcher.call(this)
          if (this === runner) return dispatcher
          actorScheduler ??= this
          if (this === actorScheduler) {
            const replacement = scheduler.makeDispatcher()
            dispatcher.scheduleTask = (task, priority) => replacement.scheduleTask(task, priority)
            dispatcher.flush = () => replacement.flush()
          }
          return dispatcher
        }
        prototype.shouldYield = function (this: Scheduler.MixedScheduler, fiber) {
          return this === actorScheduler ? scheduler.shouldYield(fiber) : shouldYield.call(this, fiber)
        }
      }),
      () => Effect.sync(() => {
        prototype.makeDispatcher = makeDispatcher
        prototype.shouldYield = shouldYield
      })
    )
  })

/** Holds tasks on the actor scheduler until a test releases or flushes them. */
const heldActorScheduler = () => {
  let holding = false
  let executed = 0
  const tasks: Array<{ readonly owner: object; readonly run: () => void }> = []
  const normal = new Scheduler.MixedScheduler("async")
  const scheduler: Scheduler.Scheduler = {
    executionMode: "async",
    shouldYield: () => false,
    makeDispatcher: () => {
      const fallback = normal.makeDispatcher()
      const owner = {}
      return {
        scheduleTask: (task, priority) => {
          if (!holding) return fallback.scheduleTask(task, priority)
          let ran = false
          tasks.push({ owner, run: () => {
            if (!ran) {
              ran = true
              executed += 1
              task()
            }
          } })
        },
        flush: () => {
          for (const entry of tasks) if (entry.owner === owner) entry.run()
          fallback.flush()
        },
      }
    },
  }
  return {
    scheduler,
    hold: () => { holding = true },
    release: () => {
      holding = false
      for (const entry of tasks) entry.run()
    },
    get pending() { return tasks.length },
    get executed() { return executed },
  }
}

/** A service a replacement action reads. */
class Audit extends Context.Service<Audit, { readonly lines: Array<string> }>()("cov1/Audit") {}

/** A value through `JSON.stringify` and `JSON.parse`, as a stored snapshot comes back. */
const throughJson = (value: unknown): unknown => {
  const parsed: unknown = JSON.parse(JSON.stringify(value))
  return parsed
}

/** The own fields of an object value; the test fails for any other value. */
const recordOf = (value: unknown): Record<string, unknown> => {
  if (!Predicate.isObject(value)) {
    return assert.fail(`not an object: ${String(value)}`)
  }
  return Object.fromEntries(Object.entries(value))
}

/** The `context` field of a snapshot, if it has one. */
const contextOf = (snapshot: SnapshotType): unknown => (Predicate.hasProperty(snapshot, "context") ? snapshot.context : undefined)

/** Lets every other ready fiber take a bounded number of turns. */
const settle = Effect.gen(function* () {
  for (let turn = 0; turn < 25; turn++) {
    yield* Effect.yieldNow
  }
})

/** Yields until `condition` holds, at most 200 turns; gives whether it holds. */
const eventually = (condition: Effect.Effect<boolean>) =>
  Effect.gen(function* () {
    for (let turn = 0; turn < 200; turn++) {
      if (yield* condition) {
        return true
      }
      yield* Effect.yieldNow
    }
    return yield* condition
  })

/** Drains an actor's `changes` in the background, so an error has a listener (SD-21). */
const listenForErrors = (actor: { readonly changes: Stream.Stream<unknown, unknown> }) =>
  actor.changes.pipe(Stream.runDrain, Effect.ignore, Effect.forkScoped({ startImmediately: true }))

// ---------------------------------------------------------------- fixtures

/** A counter logic snapshot: a base snapshot with a count. */
interface CountSnapshot extends SnapshotType {
  readonly count: number
}

describe("COV-1 timer registration and ownership", () => {
  it.effect("[COV-1] immediate Effect and native timers deliver once and leave no pending record", () =>
    Effect.forEach(["effect", "native"] as const, (mode) => Effect.gen(function* () {
      const immediate: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: () => false,
        makeDispatcher: () => ({ scheduleTask: (task) => task(), flush: () => {} }),
      }
      const clock = {
        setTimeout: (callback: () => void) => { callback(); return 1 },
        clearTimeout: () => {},
      }
      const actor = yield* createActor(ticker, mode === "native" ? { clock } : {})
      yield* actor.start
      const scheduler = actor.system.scheduler
      const schedule = scheduler.schedule(actor, actor, { type: "TICK" }, 0, Option.some("tick"))
      yield* Effect.provideService(schedule, Scheduler.Scheduler, immediate)
      yield* actor.send({ type: "BARRIER" })

      assert.deepStrictEqual(yield* scheduler.scheduledEvents, {}, mode)
      assert.strictEqual((yield* actor.getSnapshot).context.ticks, 1, mode)
    }), { discard: true })
  )

  it.effect("[COV-1] cancellation during native registration drops the record before the handle exists", () =>
    Effect.gen(function* () {
      let duringInstall = Effect.void
      let fire = () => {}
      const cleared: Array<unknown> = []
      const clock = {
        setTimeout: (callback: () => void) => {
          fire = callback
          Effect.runSync(duringInstall)
          return 1
        },
        clearTimeout: (handle: unknown) => { cleared.push(handle) },
      }
      const actor = yield* createActor(ticker, { clock })
      yield* actor.start
      const scheduler = actor.system.scheduler
      duringInstall = scheduler.cancel(actor, "tick")
      yield* scheduler.schedule(actor, actor, { type: "TICK" }, 0, Option.some("tick"))

      assert.deepStrictEqual(yield* scheduler.scheduledEvents, {})
      assert.deepStrictEqual(cleared, [])
      yield* Effect.sync(() => fire())
      yield* actor.send({ type: "BARRIER" })
      assert.strictEqual((yield* actor.getSnapshot).context.ticks, 1)
      assert.deepStrictEqual(yield* scheduler.scheduledEvents, {})
    })
  )

  it.effect("[COV-1] cancellation can clear a native handle as soon as the clock returns it", () =>
    Effect.gen(function* () {
      const held = heldActorScheduler()
      let paused = false
      const installer: Scheduler.Scheduler = { ...held.scheduler, shouldYield: () => paused }
      const callbacks: Array<() => void> = []
      const cleared: Array<unknown> = []
      const clock = {
        setTimeout: (callback: () => void) => {
          callbacks.push(callback)
          paused = true
          held.hold()
          return 1
        },
        clearTimeout: (handle: unknown) => { cleared.push(handle) },
      }
      const actor = yield* createActor(ticker, { clock })
      yield* actor.start
      const scheduler = actor.system.scheduler
      const registration = scheduler.schedule(actor, actor, { type: "TICK" }, 0, Option.some("tick"))
      const fiber = yield* Effect.forkChild(Effect.provideService(registration, Scheduler.Scheduler, installer), {
        startImmediately: true,
      })
      yield* scheduler.cancel(actor, "tick")
      paused = false
      held.release()
      yield* Fiber.join(fiber)

      assert.lengthOf(callbacks, 1)
      assert.deepStrictEqual(cleared, [1])
      assert.deepStrictEqual(yield* scheduler.scheduledEvents, {})
    })
  )

  it.effect("[COV-1] cancellation can claim a scoped Effect timer before its handle is installed", () =>
    Effect.gen(function* () {
      const actor = yield* createActor(ticker)
      yield* actor.start
      const scheduler = actor.system.scheduler
      const tasks: Array<() => void> = []
      let released = false
      const installer: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: () => !released && tasks.length === 0 && Object.keys(Effect.runSync(scheduler.scheduledEvents)).length > 0,
        makeDispatcher: () => ({
          scheduleTask: (task) => {
            if (released) task()
            else tasks.push(task)
          },
          flush: () => {},
        }),
      }
      const registration = scheduler.schedule(actor, actor, { type: "TICK" }, 0, Option.some("tick"))
      const fiber = yield* Effect.forkChild(Effect.provideService(registration, Scheduler.Scheduler, installer), {
        startImmediately: true,
      })
      const paused = tasks.length === 1 && fiber.pollUnsafe() === undefined
      yield* scheduler.cancel(actor, "tick")
      // Let the zero-delay worker run before the installer receives its handle.
      released = true
      for (const task of tasks) task()
      yield* Fiber.join(fiber)
      yield* TestClock.adjust("1 millis")
      yield* actor.send({ type: "BARRIER" })

      assert.isTrue(paused)
      assert.strictEqual((yield* actor.getSnapshot).context.ticks, 0)
      assert.deepStrictEqual(yield* scheduler.scheduledEvents, {})
    })
  )

  it.effect("[COV-1] failed native registration restores the earlier record and keeps its handle", () =>
    Effect.gen(function* () {
      const defect = new Error("native registration failed")
      let failInstall = false
      let inspectInstall = Effect.void
      let installing: ReadonlyArray<string> = []
      const cleared: Array<unknown> = []
      const clock = {
        setTimeout: () => {
          if (failInstall) {
            Effect.runSync(inspectInstall)
            throw defect
          }
          return 1
        },
        clearTimeout: (handle: unknown) => { cleared.push(handle) },
      }
      const actor = yield* createActor(ticker, { clock })
      const scheduler = actor.system.scheduler
      yield* scheduler.schedule(actor, actor, { type: "TICK" }, 10, Option.some("same"))
      const original = yield* scheduler.scheduledEvents
      inspectInstall = Effect.map(scheduler.scheduledEvents, (pending) => {
        installing = Object.values(pending).map((entry) => entry.event.type)
      })
      failInstall = true

      for (const id of ["new", "same"]) {
        const exit = yield* Effect.exit(scheduler.schedule(actor, actor, { type: "FAILED" }, 20, Option.some(id)))
        assert.isTrue(Exit.isFailure(exit) && Cause.squash(exit.cause) === defect)
        assert.include(installing, "FAILED")
        assert.deepStrictEqual(yield* scheduler.scheduledEvents, original)
      }

      yield* scheduler.cancel(actor, "same")
      assert.deepStrictEqual(yield* scheduler.scheduledEvents, {})
      assert.deepStrictEqual(cleared, [1])
    })
  )

  it.effect("[COV-1] failed native registration preserves intervening cancellation and replacement", () =>
    Effect.forEach(["cancel", "replace"] as const, (operation) => Effect.gen(function* () {
      const defect = new Error("native registration failed")
      let duringInstall = Effect.void
      let attempts = 0
      const clock = {
        setTimeout: () => {
          attempts += 1
          if (attempts === 2) {
            Effect.runSync(duringInstall)
            throw defect
          }
          return attempts
        },
        clearTimeout: () => {},
      }
      const actor = yield* createActor(ticker, { clock })
      const scheduler = actor.system.scheduler
      const schedule = (type: string) => scheduler.schedule(actor, actor, { type }, 10, Option.some("same"))
      yield* schedule("TICK")
      duringInstall = operation === "cancel" ? scheduler.cancel(actor, "same") : schedule("REPLACED")

      const exit = yield* Effect.exit(schedule("FAILED"))
      assert.isTrue(Exit.isFailure(exit) && Cause.squash(exit.cause) === defect)
      const pending = Object.values(yield* scheduler.scheduledEvents).map((event) => event.event.type)
      assert.deepStrictEqual(pending, operation === "cancel" ? [] : ["REPLACED"])
    }), { discard: true })
  )

  it.effect("[COV-1] overlapping Effect registration failures restore the last valid record", () =>
    Effect.gen(function* () {
      const defect = new Error("Effect timer fork failed")
      const actor = yield* createActor(ticker)
      const scheduler = actor.system.scheduler
      const schedule = (type: string) => scheduler.schedule(actor, actor, { type }, 10, Option.some("same"))
      const pending = Effect.map(scheduler.scheduledEvents, (events) => Object.values(events).map((entry) => entry.event.type))
      yield* schedule("ORIGINAL")

      const tasks: Array<() => void> = []
      let released = false
      const innerScheduler: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: () => tasks.length === 0 && !released && Effect.runSync(pending).includes("INNER"),
        makeDispatcher: () => ({
          scheduleTask: (task) => {
            if (released) throw defect
            tasks.push(task)
          },
          flush: () => {},
        }),
      }
      const state: { inner?: Fiber.Fiber<void> } = {}
      const outerScheduler: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: () => false,
        makeDispatcher: () => ({
          scheduleTask: () => {
            state.inner = Effect.runFork(Effect.provideService(schedule("INNER"), Scheduler.Scheduler, innerScheduler))
            throw defect
          },
          flush: () => {},
        }),
      }

      const outer = yield* Effect.exit(Effect.provideService(schedule("OUTER"), Scheduler.Scheduler, outerScheduler))
      assert.isTrue(Exit.isFailure(outer) && Cause.squash(outer.cause) === defect)
      assert.lengthOf(tasks, 1)
      assert.deepStrictEqual(yield* pending, ["INNER"])
      released = true
      for (const task of tasks) task()
      const inner = yield* Fiber.await(Option.getOrThrow(Option.fromUndefinedOr(state.inner)))
      assert.isTrue(Exit.isFailure(inner) && Cause.squash(inner.cause) === defect)
      assert.deepStrictEqual(yield* pending, ["ORIGINAL"])
    })
  )

  it.effect("[COV-1] a failed native callback cannot erase a restored record or retract an inline delivery", () =>
    Effect.forEach(["late", "inline"] as const, (timing) => Effect.gen(function* () {
      const defect = new Error("native registration failed")
      const callbacks: Array<() => void> = []
      const clock = {
        setTimeout: (callback: () => void) => {
          callbacks.push(callback)
          if (callbacks.length === 1) return 1
          if (timing === "inline") callback()
          throw defect
        },
        clearTimeout: () => {},
      }
      const received: Array<string> = []
      const logic = fromTransition((count: number, event: EventObject) => {
        received.push(event.type)
        return count
      }, 0)
      const actor = yield* createActor(logic, { clock })
      yield* actor.start
      const scheduler = actor.system.scheduler
      const schedule = (type: string) => scheduler.schedule(actor, actor, { type }, 10, Option.some("same"))
      const pending = Effect.map(scheduler.scheduledEvents, (events) => Object.values(events).map((entry) => entry.event.type))
      yield* schedule("FIRST")
      const failed = yield* Effect.exit(schedule("FAILED"))
      assert.isTrue(Exit.isFailure(failed) && Cause.squash(failed.cause) === defect)

      yield* Effect.sync(() => callbacks[1]?.())
      yield* actor.send({ type: "BARRIER" })
      assert.deepStrictEqual(yield* pending, timing === "late" ? ["FIRST"] : [])
      yield* Effect.sync(() => callbacks[0]?.())
      yield* actor.send({ type: "BARRIER" })
      assert.deepStrictEqual(received, timing === "late"
        ? ["BARRIER", "FIRST", "BARRIER"]
        : ["FAILED", "BARRIER", "FIRST", "BARRIER"])
      assert.deepStrictEqual(yield* pending, [])
    }), { discard: true })
  )

  it.effect("[COV-1] yielding cannot separate a simulated timer's registration and physical order", () =>
    Effect.gen(function* () {
      const clock = new SimulatedClock()
      const setEffectTimeout = clock._setEffectTimeout.bind(clock)
      let registered = 0
      clock._setEffectTimeout = (fire, delay) => {
        registered += 1
        return setEffectTimeout(fire, delay)
      }
      const received: Array<string> = []
      const logic = fromTransition((count: number, event: EventObject) => {
        received.push(event.type)
        return count
      }, 0)
      const actor = yield* createActor(logic, { clock })
      yield* actor.start
      const scheduler = actor.system.scheduler
      const schedule = (type: string) => scheduler.schedule(actor, actor, { type }, 1, Option.some(type))
      const pending = Effect.map(scheduler.scheduledEvents, (events) => Object.values(events).map((entry) => entry.event.type))
      const tasks: Array<() => void> = []
      const installer: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: (fiber) => fiber.currentOpCount >= 1,
        makeDispatcher: () => ({ scheduleTask: (task) => { tasks.push(task) }, flush: () => {} }),
      }
      const first = yield* Effect.forkChild(Effect.provideService(schedule("FIRST"), Scheduler.Scheduler, installer), {
        startImmediately: true,
      })
      let recordBeforeClock = false
      for (let turn = 0; turn < 100 && registered === 0; turn++) {
        if ((yield* pending).length > 0) {
          recordBeforeClock = true
          break
        }
        tasks.shift()?.()
      }
      yield* schedule("SECOND")
      while (tasks.length > 0) tasks.shift()?.()
      yield* Fiber.join(first)
      const order = yield* pending
      yield* clock.increment(1)

      assert.isFalse(recordBeforeClock)
      assert.deepStrictEqual(order, ["FIRST", "SECOND"])
      assert.deepStrictEqual(received, order)
    })
  )

  it.effect("[COV-1] a duplicate's first delivery removes the key and leaves its later delivery eligible", () =>
    Effect.gen(function* () {
      const clock = new SimulatedClock()
      const received: Array<string> = []
      const logic = fromTransition((count: number, event: EventObject) => {
        received.push(event.type)
        return count
      }, 0)
      const actor = yield* createActor(logic, { clock })
      yield* actor.start
      const scheduler = actor.system.scheduler
      yield* scheduler.schedule(actor, actor, { type: "FIRST" }, 10, Option.some("same"))
      yield* scheduler.schedule(actor, actor, { type: "SECOND" }, 20, Option.some("same"))
      yield* scheduler.schedule(actor, actor, { type: "THIRD" }, 20, Option.some("other"))

      yield* clock.increment(10)
      assert.deepStrictEqual(received, ["FIRST"])
      assert.deepStrictEqual(Object.keys(yield* scheduler.scheduledEvents), [`${actor.sessionId}.other`])
      yield* scheduler.cancel(actor, "same")
      yield* clock.increment(10)
      assert.deepStrictEqual(received, ["FIRST", "SECOND", "THIRD"])
      assert.deepStrictEqual(yield* scheduler.scheduledEvents, {})
    })
  )

  it.effect("[COV-1] stopping a timer's source prevents delivery to a live sibling", () =>
    Effect.gen(function* () {
      const clock = new SimulatedClock()
      const root = yield* createActor(createMachine({
        entry: [
          spawnChild(ticker, { id: "source", systemId: "source" }),
          spawnChild(ticker, { id: "target", systemId: "target" }),
        ],
        on: { STOP_SOURCE: { actions: stopChild("source") } },
      }), { clock })
      yield* root.start
      const source = Option.getOrThrow(yield* root.system.get("source"))
      const target = Option.getOrThrow(yield* root.system.get("target"))
      const scheduler = root.system.scheduler
      yield* scheduler.schedule(source, target, { type: "TICK" }, 10, Option.some("tick"))
      assert.deepStrictEqual(Object.keys(yield* scheduler.scheduledEvents), [`${source.sessionId}.tick`])

      yield* root.send({ type: "STOP_SOURCE" })
      assert.deepStrictEqual(yield* scheduler.scheduledEvents, {})
      yield* clock.increment(10)
      const snapshot = yield* target.getSnapshotUntyped
      assert.deepStrictEqual(contextOf(snapshot), { ticks: 0 })
      assert.strictEqual(snapshot.status, "active")
    })
  )

  it.effect("[COV-1] native timer delivery retains its own scheduler, context and scope", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.fork(yield* Effect.scope, "sequential")
      const fallback = new Scheduler.MixedScheduler("async")
      let retired = false
      let forceYield = false
      const creator: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: () => forceYield,
        makeDispatcher: () => {
          const dispatcher = fallback.makeDispatcher()
          return {
            scheduleTask: (task, priority) => { if (!retired) dispatcher.scheduleTask(task, priority) },
            flush: () => dispatcher.flush(),
          }
        },
      }
      const captured = Context.Reference("cov1/timerContext", { defaultValue: () => "default" })
      const observed: Array<string> = []
      let fire = () => {}
      const clock = {
        setTimeout: (callback: () => void) => { fire = callback; return 1 },
        clearTimeout: () => {},
      }
      const actor = yield* Effect.scoped(Effect.gen(function* () {
        yield* Effect.addFinalizer(() => Effect.sync(() => { retired = true }))
        return yield* Scope.provide(Effect.provideService(
          Effect.provideService(createActor(ticker, { clock }), captured, "captured"),
          Scheduler.Scheduler,
          creator
        ), owner)
      }))
      const blocked = yield* Deferred.make<void>()
      let interrupted = false
      yield* actor.start
      yield* actor.system.inspect((event) => Effect.gen(function* () {
        if (event.type !== "@xstate.event") return
        switch (event.event.type) {
          case "INLINE":
            observed.push(yield* captured)
            return
          case "TICK":
            yield* Effect.yieldNow
            observed.push(yield* captured)
            return
          case "BLOCKED":
            return yield* Effect.onInterrupt(
              Effect.andThen(Deferred.succeed(blocked, undefined), Effect.never),
              () => Effect.sync(() => { interrupted = true })
            )
        }
      }))
      const schedule = (type: string) => actor.system.scheduler.schedule(actor, actor, { type }, 0, Option.some("timer"))
      yield* schedule("INLINE")
      yield* Effect.sync(() => fire())
      assert.deepStrictEqual(observed, ["captured"])
      yield* actor.send({ type: "BARRIER" })

      forceYield = true
      yield* schedule("TICK")
      yield* Effect.sync(() => fire())
      const delivered = yield* eventually(Effect.map(actor.getSnapshot, (snapshot) => snapshot.context.ticks === 1))
      assert.isTrue(delivered)
      assert.deepStrictEqual(observed, ["captured", "captured"])

      yield* schedule("BLOCKED")
      yield* Effect.sync(() => fire())
      assert.isTrue(yield* waitForStartupLatch(blocked))
      const closing = yield* Effect.forkChild(Scope.close(owner, Exit.void), { startImmediately: true })
      assert.isTrue(yield* eventually(Effect.sync(() => closing.pollUnsafe() !== undefined)))
      yield* Fiber.join(closing)
      assert.isTrue(retired)
      assert.isTrue(interrupted)
    })
  )
})

describe("COV-1 supervised stop requests", () => {
  it.effect("[COV-1] [P0] a terminal finalizer requests stop without waiting for its own cleanup", () =>
    Effect.forEach(["sequential", "parallel"] as const, (strategy) =>
      Effect.forEach(["startup-first", "resource-first"] as const, (startupCleanupOrder) =>
        Effect.forEach([false, true], (raced) => Effect.gen(function* () {
          const owner = yield* Scope.make(strategy)
          const supervisor = yield* Scope.make()
          const observers = yield* Scope.make()
          const entered = yield* Deferred.make<void>()
          const finalizerEntered = yield* Deferred.make<void>()
          const release = yield* Deferred.make<void>()
          const ready = yield* Deferred.make<RootStopRequest>()
          const accepted = yield* Deferred.make<"accepted" | "unavailable">()
          const initialError = new Error("terminal entry failure")
          const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
            ...counterMembers,
            startupCleanupOrder,
            getInitialSnapshot: () => Effect.gen(function* () {
              const scope = yield* ActorScope
              yield* scope.defer(Effect.die(initialError))
              return { ...active(), count: 0 }
            }),
          })
          const actor = yield* Scope.provide(createActor(logic, {
            devTools: (self) => Effect.gen(function* () {
              // Construction here inherits the actor's processing context.
              const request = yield* Scope.provide(makeStopRequest(self), supervisor)
              yield* Deferred.succeed(ready, request)
              return yield* Effect.onInterrupt(
                Effect.andThen(Deferred.done(entered, Exit.void), Effect.never),
                () => Effect.updateContext(Effect.gen(function* () {
                  const acceptance = yield* raced ? Effect.raceFirst(request.request, Effect.never) : request.request
                  yield* Deferred.succeed(accepted, acceptance)
                  yield* Deferred.done(finalizerEntered, Exit.void)
                  yield* Deferred.await(release)
                }), (_context: Context.Context<never>) => Context.empty())
              )
            }),
          }), owner)
          yield* listenForErrors(actor)
          const start = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
          const adapterEntered = yield* waitForStartupLatch(entered)
          const request = yield* Deferred.await(ready)
          const close = yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
          const finalizerReached = yield* waitForStartupLatch(finalizerEntered)
          const acknowledgement = yield* Deferred.await(accepted)
          const repeated = yield* request.request
          const completion = yield* Effect.forkIn(request.completion, observers, { startImmediately: true })
          const stop = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
          yield* settle
          const waited = [start, completion, stop].every((fiber) => fiber.pollUnsafe() === undefined)
          yield* Deferred.done(release, Exit.void)
          const returned = yield* eventually(Effect.sync(() =>
            [start, close, completion, stop].every((fiber) => fiber.pollUnsafe() !== undefined)))
          const startExit = start.pollUnsafe()
          const stopExit = stop.pollUnsafe()
          const closeExit = close.pollUnsafe()
          const completionExit = completion.pollUnsafe()
          const repeatedAfter = yield* request.request
          if (returned) {
            yield* Scope.close(supervisor, Exit.void)
            yield* Scope.close(observers, Exit.void)
          }

          assert.isTrue(adapterEntered)
          assert.isTrue(finalizerReached)
          assert.strictEqual(acknowledgement, "accepted")
          assert.strictEqual(repeated, "accepted")
          assert.strictEqual(repeatedAfter, "accepted")
          assert.isTrue(waited)
          assert.isTrue(returned)
          assert.isTrue(startExit !== undefined && Exit.isSuccess(startExit))
          assert.isTrue(stopExit !== undefined && Exit.isSuccess(stopExit))
          assert.isTrue(closeExit !== undefined && Exit.isSuccess(closeExit))
          assert.isTrue(completionExit !== undefined && Exit.isSuccess(completionExit) && Exit.isSuccess(completionExit.value))
        }), { discard: true }), { discard: true }), { discard: true })
  )

  it.effect("[COV-1] [P0] a stop request retains the actor's captured service", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      const ready = yield* Deferred.make<RootStopRequest>()
      const lines: Array<string> = []
      const logic = makeActorLogic<CountSnapshot, EventObject, unknown, EventObject, Audit>({
        getInitialSnapshot: () => Effect.succeed({ ...active(), count: 0 }),
        getPersistedSnapshot: (snapshot) => Effect.succeed({ count: snapshot.count }),
        transition: (snapshot, event) => event.type === "xstate.stop"
          ? Effect.gen(function* () {
            const service = yield* Audit
            service.lines.push("stop")
            const stopped: CountSnapshot = { ...snapshot, status: "stopped" }
            return stopped
          })
          : Effect.succeed(snapshot),
      })
      const actor = yield* Scope.provide(Effect.provideService(createActor(logic, {
        devTools: (self) => Effect.gen(function* () {
          const request = yield* Scope.provide(makeStopRequest(self), supervisor)
          yield* Deferred.succeed(ready, request)
        }),
      }), Audit, { lines }), owner)
      yield* actor.start
      const request = yield* Deferred.await(ready)
      const acknowledgement = yield* request.request
      const completion = yield* request.completion
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(supervisor, Exit.void)

      assert.strictEqual(acknowledgement, "accepted")
      assert.isTrue(Exit.isSuccess(completion))
      assert.deepStrictEqual(lines, ["stop"])
    })
  )

  it("[COV-1] [P0] a stop request works with a synchronous actor", () => {
    const result = Effect.runSync(Effect.scoped(Effect.gen(function* () {
      const actor = yield* createActor(createMachine({}))
      yield* actor.start
      const request = yield* makeStopRequest(actor)
      const acknowledgement = yield* request.request
      const completion = yield* request.completion
      return { acknowledgement, completion }
    })))
    assert.strictEqual(result.acknowledgement, "accepted")
    assert.isTrue(Exit.isSuccess(result.completion))
  })

  it.effect("[COV-1] [P0] stop request completion preserves an actor stop defect", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      const parent = yield* Scope.provide(createActor(createMachine({})), owner)
      const child = yield* Scope.provide(createActor(createMachine({}), { parent }), owner)
      const direct = yield* Effect.exit(child.stop)
      const request = yield* Scope.provide(makeStopRequest(child), supervisor)
      const acknowledgement = yield* request.request
      const completion = yield* request.completion
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(supervisor, Exit.void)

      assert.strictEqual(acknowledgement, "accepted")
      assert.isTrue(Exit.isFailure(direct) && Exit.isFailure(completion) &&
        Cause.squash(completion.cause) === Cause.squash(direct.cause))
    })
  )

  it.effect("[COV-1] [P0] stop requests reject an unsafe or unknown actor scope", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      const recorded = yield* Deferred.make<Scope.Scope>()
      const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
        ...counterMembers,
        getInitialSnapshot: () => Effect.gen(function* () {
          yield* Deferred.succeed(recorded, yield* Effect.scope)
          return { ...active(), count: 0 }
        }),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      const lifetime = yield* Deferred.await(recorded)
      const child = yield* Scope.fork(lifetime, "sequential")
      const enclosing = lifetime.parent ?? lifetime
      const enclosingError = yield* Effect.flip(Scope.provide(makeStopRequest(actor), enclosing))
      const ownError = yield* Effect.flip(Scope.provide(makeStopRequest(actor), lifetime))
      const childError = yield* Effect.flip(Scope.provide(makeStopRequest(actor), child))
      // A spread omits the actor's private, non-enumerable ownership key.
      const unknownError = yield* Effect.flip(Scope.provide(makeStopRequest({ ...actor }), supervisor))
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(supervisor, Exit.void)

      assert.notStrictEqual(enclosing, lifetime)
      assert.strictEqual(enclosingError._tag, "StopRequestSupervisorError")
      assert.strictEqual(ownError._tag, "StopRequestSupervisorError")
      assert.strictEqual(childError._tag, "StopRequestSupervisorError")
      assert.strictEqual(unknownError._tag, "StopRequestSupervisorError")
    })
  )

  it.effect("[COV-1] [P0] a closed supervisor makes repeated requests unavailable", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      const actor = yield* Scope.provide(createActor(makeActorLogic(counterMembers)), owner)
      const request = yield* Scope.provide(makeStopRequest(actor), supervisor)
      yield* Scope.close(supervisor, Exit.void)
      const first = yield* request.request
      const second = yield* request.request
      const completion = yield* request.completion
      const alreadyClosed = yield* Scope.provide(makeStopRequest(actor), supervisor)
      const later = yield* alreadyClosed.request
      const laterCompletion = yield* alreadyClosed.completion
      yield* Scope.close(owner, Exit.void)

      assert.strictEqual(first, "unavailable")
      assert.strictEqual(second, "unavailable")
      assert.strictEqual(later, "unavailable")
      assert.isTrue(Exit.isFailure(completion) && Cause.hasInterruptsOnly(completion.cause))
      assert.isTrue(Exit.isFailure(laterCompletion) && Cause.hasInterruptsOnly(laterCompletion.cause))
    })
  )

  it.effect("[COV-1] [P0] stop request completion retains its cleanup defect", () =>
    Effect.forEach(["startup-first", "resource-first"] as const, (startupCleanupOrder) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      const observers = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const defect = new Error("stop resource cleanup defect")
      const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
        ...counterMembers,
        startupCleanupOrder,
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.die(defect))
          yield* Deferred.done(entered, Exit.void)
          return yield* Effect.never
        }),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      const reached = yield* waitForStartupLatch(entered)
      const request = yield* Scope.provide(makeStopRequest(actor), supervisor)
      const acknowledgement = yield* request.request
      const completion = yield* request.completion
      const completionAgain = yield* request.completion
      const repeated = yield* request.request
      const startReturned = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined))
      const startExit = starting.pollUnsafe()
      yield* Effect.exit(Scope.close(owner, Exit.void))
      yield* Scope.close(supervisor, Exit.void)
      if (startReturned) yield* Scope.close(observers, Exit.void)

      assert.isTrue(reached)
      assert.isTrue(startReturned)
      assert.isTrue(startExit !== undefined && Exit.isSuccess(startExit))
      assert.strictEqual(acknowledgement, "accepted")
      assert.strictEqual(repeated, "accepted")
      assert.strictEqual(completionAgain, completion)
      assert.isTrue(Exit.isFailure(completion) && Cause.squash(completion.cause) === defect)
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] stop request completion waits for its worker's child cleanup", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      const observers = yield* Scope.make()
      const cleanupEntered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      let cleaned = false
      const logic = makeActorLogic<CountSnapshot, EventObject, unknown>({
        getInitialSnapshot: () => Effect.succeed({ ...active(), count: 0 }),
        getPersistedSnapshot: (snapshot) => Effect.succeed({ count: snapshot.count }),
        transition: (snapshot, event) => event.type === "xstate.stop"
          ? Effect.gen(function* () {
            yield* Effect.forkChild(Effect.onInterrupt(Effect.never, () => Effect.gen(function* () {
              yield* Deferred.done(cleanupEntered, Exit.void)
              yield* Deferred.await(release)
              cleaned = true
            })), { startImmediately: true })
            const stopped: CountSnapshot = { ...snapshot, status: "stopped" }
            return stopped
          })
          : Effect.succeed(snapshot),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      yield* actor.start
      const request = yield* Scope.provide(makeStopRequest(actor), supervisor)
      const acknowledgement = yield* request.request
      const entered = yield* waitForStartupLatch(cleanupEntered)
      const completion = yield* Effect.forkIn(request.completion, observers, { startImmediately: true })
      yield* settle
      const waited = completion.pollUnsafe() === undefined
      yield* Deferred.done(release, Exit.void)
      const returned = yield* eventually(Effect.sync(() => completion.pollUnsafe() !== undefined))
      const completionExit = completion.pollUnsafe()
      if (returned) {
        yield* Scope.close(owner, Exit.void)
        yield* Scope.close(supervisor, Exit.void)
        yield* Scope.close(observers, Exit.void)
      }

      assert.strictEqual(acknowledgement, "accepted")
      assert.isTrue(entered)
      assert.isTrue(waited)
      assert.isTrue(returned)
      assert.isTrue(cleaned)
      assert.isTrue(completionExit !== undefined && Exit.isSuccess(completionExit) && Exit.isSuccess(completionExit.value))
    })
  )

  it.effect("[COV-1] [P0] supervisor interruption is part of the stop worker's final exit", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      const observers = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      let cleaned = false
      const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
        ...counterMembers,
        start: () => Effect.addFinalizer(() => Effect.gen(function* () {
          yield* Deferred.done(entered, Exit.void)
          yield* Deferred.await(release)
          cleaned = true
        })),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      yield* actor.start
      const request = yield* Scope.provide(makeStopRequest(actor), supervisor)
      const acknowledgement = yield* request.request
      const reached = yield* waitForStartupLatch(entered)
      const completion = yield* Effect.forkIn(request.completion, observers, { startImmediately: true })
      const closing = yield* Effect.forkIn(Scope.close(supervisor, Exit.void), observers, { startImmediately: true })
      yield* settle
      const waited = completion.pollUnsafe() === undefined && closing.pollUnsafe() === undefined
      yield* Deferred.done(release, Exit.void)
      const returned = yield* eventually(Effect.sync(() =>
        completion.pollUnsafe() !== undefined && closing.pollUnsafe() !== undefined))
      const completionExit = completion.pollUnsafe()
      const closeExit = closing.pollUnsafe()
      if (returned) {
        yield* Scope.close(owner, Exit.void)
        yield* Scope.close(observers, Exit.void)
      }

      assert.strictEqual(acknowledgement, "accepted")
      assert.isTrue(reached)
      assert.isTrue(waited)
      assert.isTrue(returned)
      assert.isTrue(cleaned)
      assert.isTrue(closeExit !== undefined && Exit.isSuccess(closeExit))
      assert.isTrue(completionExit !== undefined && Exit.isSuccess(completionExit) &&
        Exit.isFailure(completionExit.value) && Cause.hasInterrupts(completionExit.value.cause))
    })
  )
})

type Inc = { readonly type: "INC" }

/** The count a persisted counter holds, 0 when it holds none. */
const persistedCount = (persisted: unknown): number =>
  Predicate.hasProperty(persisted, "count") && Predicate.isNumber(persisted.count) ? persisted.count : 0

/** The members of a counter logic: `INC` adds one; it persists `{ count }`. */
const counterMembers = {
  transition: (snapshot: CountSnapshot, _event: Inc) => Effect.succeed({ ...snapshot, count: snapshot.count + 1 }),
  getInitialSnapshot: (_input: unknown) => Effect.succeed({ ...active(), count: 0 }),
  getPersistedSnapshot: (snapshot: CountSnapshot) => Effect.succeed({ count: snapshot.count }),
}

/** `ticks` counts `TICK`; nothing else. */
const ticker = createMachine({
  id: "cov1-ticker",
  context: { ticks: 0 },
  on: { TICK: { actions: assign({ ticks: ({ context }) => context.ticks + 1 }) } },
})

/**
 * `a -GO-> b`; the parallel `p` (regions `r1`, `r2`) and the root also take `GO`, so a
 * selection that finds nothing below a node falls back to the node's own transition.
 */
const selection = createMachine({
  id: "cov1-select",
  initial: "a",
  on: { GO: ".b" },
  states: {
    a: { on: { GO: "b" } },
    b: {},
    p: {
      type: "parallel",
      on: { GO: "#cov1-select.a" },
      states: {
        r1: { initial: "x", states: { x: {} } },
        r2: { initial: "y", states: { y: {} } },
      },
    },
  },
})

/** A snapshot of `machine` at `value` with `status` and `children`, and no context, history or output. */
const snapshotAt = <TChildren extends Record<string, unknown>>(
  machine: MachineSnapshot.Machine,
  value: StateValue.StateValue,
  status: "active" | "done",
  children: TChildren
) => makeMachineSnapshot({ value, context: {}, status, children, historyValue: {}, tags: [], output: Option.none(), error: Option.none(), machine })

/** A snapshot of `selection` at `value`, active, with no children. */
const selectionSnapshot = (value: StateValue.StateValue) => snapshotAt(selection, value, "active", {})

// ---------------------------------------------------------------- COV-1


/** Waits for a startup latch with the test clock so a missing signal cannot hang the test. */
const waitForStartupLatch = (entered: Deferred.Deferred<void>) =>
  Effect.gen(function* () {
    const waiting = yield* Effect.forkChild(
      Effect.timeoutOption(Deferred.await(entered), "1 second"),
      { startImmediately: true }
    )
    yield* TestClock.adjust("1 second")
    return Option.isSome(yield* Fiber.join(waiting))
  })

describe("COV-1 mailbox waiters", () => {
  it.effect("[COV-1] a held burst preserves event and acknowledgement order across sender interruption and stop", () =>
    Effect.forEach(["drain", "stop"] as const, (outcome) => Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const secondEntered = yield* Deferred.make<void>()
      const releaseSecond = yield* Deferred.make<void>()
      const processed: Array<number> = []
      const acknowledged: Array<number> = []
      const actor = yield* createActor(makeActorLogic<CountSnapshot, { type: "ITEM"; index: number }, unknown>({
        ...counterMembers,
        transition: (snapshot, event) => Effect.gen(function* () {
          if (event.type !== "ITEM") return snapshot
          if (event.index === 0) {
            yield* Deferred.succeed(entered, undefined)
            yield* Deferred.await(release)
          }
          if (event.index === 1) {
            yield* Deferred.succeed(secondEntered, undefined)
            yield* Deferred.await(releaseSecond)
          }
          processed.push(event.index)
          return { ...snapshot, count: snapshot.count + 1 }
        }),
      }))
      yield* actor.start
      const send = (index: number) => Effect.forkChild(
        Effect.tap(actor.send({ type: "ITEM", index }), () => Effect.sync(() => { acknowledged.push(index) })),
        { startImmediately: true }
      )
      const first = yield* send(0)
      yield* Deferred.await(entered)
      const second = yield* send(1)
      const interrupted = yield* send(2)
      const last = yield* send(3)
      const pending = [first, second, interrupted, last].every((fiber) => fiber.pollUnsafe() === undefined)
      yield* Fiber.interrupt(interrupted)
      const interruption = yield* Fiber.await(interrupted)
      const stop = outcome === "stop"
        ? yield* Effect.forkChild(actor.stop, { startImmediately: true })
        : undefined
      const held = [...processed]
      yield* Deferred.succeed(release, undefined)
      yield* Fiber.join(first)
      if (outcome === "drain") {
        yield* Deferred.await(secondEntered)
        const stillPending = [second, last].every((fiber) => fiber.pollUnsafe() === undefined)
        yield* Deferred.succeed(releaseSecond, undefined)
        assert.isTrue(stillPending)
      }
      yield* Fiber.join(second)
      yield* Fiber.join(last)
      if (stop !== undefined) yield* Fiber.join(stop)

      assert.isTrue(pending)
      assert.isTrue(Exit.isFailure(interruption) && Cause.hasInterruptsOnly(interruption.cause))
      assert.deepStrictEqual(held, [])
      assert.deepStrictEqual(processed, outcome === "stop" ? [0] : [0, 1, 2, 3])
      assert.deepStrictEqual(acknowledged, [0, 1, 3])
    }), { discard: true }))

  it.effect("[COV-1] deferred work holds snapshot delivery after the actor commits state", () =>
    Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const actor = yield* createActor(makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        transition: (snapshot, event) => Effect.gen(function* () {
          if (event.type !== "INC") return snapshot
          const scope = yield* ActorScope
          yield* scope.defer(Effect.andThen(Deferred.succeed(entered, undefined), Deferred.await(release)))
          return { ...snapshot, count: snapshot.count + 1 }
        }),
      }))
      yield* actor.start
      const sending = yield* Effect.forkChild(actor.send({ type: "INC" }), { startImmediately: true })
      yield* Deferred.await(entered)
      const held = yield* actor.getSnapshot
      const changes = yield* Effect.forkChild(
        Stream.runCollect(Stream.take(actor.changes, 2)),
        { startImmediately: true }
      )
      const delivered: Array<number> = []
      yield* actor.subscribe((snapshot) => Effect.sync(() => { delivered.push(snapshot.count) }))
      const beforeRelease = [...delivered]
      yield* Deferred.succeed(release, undefined)
      yield* Fiber.join(sending)
      const replayAndUpdate = yield* Fiber.join(changes)

      assert.strictEqual(held.count, 1)
      assert.deepStrictEqual(beforeRelease, [])
      assert.deepStrictEqual(Array.from(replayAndUpdate, (snapshot) => snapshot.count), [0, 1])
      assert.deepStrictEqual(delivered, [1])
    }))
})

describe("COV-1 terminal publication", () => {
  it.effect("[COV-1] [P0] a child publishes its outcome after defective cleanup", () =>
    Effect.forEach(["done", "error"] as const, (outcome) => {
      const original = new Error("original child error")
      const firstDefect = new Error("first child cleanup defect")
      const secondDefect = new Error("second child cleanup defect")
      const reported: Array<Cause.Cause<unknown>> = []
      return Effect.provide(Effect.gen(function* () {
        const owner = yield* Scope.make()
        const callers = yield* Scope.make()
        const cleanupEntered = yield* Deferred.make<void>()
        const releaseCleanup = yield* Deferred.make<void>()
        const cleanups: Array<Error> = []
        const notifications: Array<unknown> = []
        const snapshots: Array<string> = []
        const parent = yield* Scope.provide(createActor(makeActorLogic<CountSnapshot, EventObject, unknown>({
          ...counterMembers,
          transition: (snapshot, event) => Effect.sync(() => {
            if (event.type === "xstate.done.actor.terminal-child") notifications.push(event.type)
            if (event.type === "xstate.error.actor.terminal-child" && "error" in event) notifications.push(event.error)
            return snapshot
          }),
        })), owner)
        yield* parent.start
        const child = yield* Scope.provide(createActor(makeActorLogic<CountSnapshot, Inc, unknown>({
          ...counterMembers,
          start: () => Effect.gen(function* () {
            yield* Effect.addFinalizer(() => Effect.andThen(
              Effect.sync(() => { cleanups.push(secondDefect) }),
              Effect.die(secondDefect)
            ))
            yield* Effect.addFinalizer(() => Effect.gen(function* () {
              yield* Deferred.succeed(cleanupEntered, undefined)
              yield* Deferred.await(releaseCleanup)
              cleanups.push(firstDefect)
              return yield* Effect.die(firstDefect)
            }))
          }),
          transition: (snapshot) => outcome === "done"
            ? Effect.succeed({ ...snapshot, status: "done" })
            : Effect.die(original),
        }), { id: "terminal-child", parent }), owner)
        yield* child.start
        yield* child.subscribe((snapshot) => Effect.sync(() => { snapshots.push(snapshot.status) }))
        const early = yield* Effect.forkIn(Stream.runCollect(child.changes), callers, { startImmediately: true })
        const emissions = yield* Effect.forkIn(Stream.runCollect(child.emissions), callers, { startImmediately: true })
        const sending = yield* Effect.forkIn(child.send({ type: "INC" }), callers, { startImmediately: true })
        const entered = yield* waitForStartupLatch(cleanupEntered)
        const late = yield* Effect.forkIn(Stream.runCollect(child.changes), callers, { startImmediately: true })
        const held = yield* child.getSnapshot
        yield* settle
        const waited = [early, late, emissions, sending].every((fiber) => fiber.pollUnsafe() === undefined)
        const notifiedBeforeCleanup = snapshots.length + notifications.length
        yield* Deferred.succeed(releaseCleanup, undefined)
        const returned = yield* eventually(Effect.sync(() =>
          [early, late, emissions, sending].every((fiber) => fiber.pollUnsafe() !== undefined)))
        yield* parent.send({ type: "BARRIER" })
        const earlyExit = early.pollUnsafe()
        const lateExit = late.pollUnsafe()
        if (returned) {
          const after = yield* Effect.exit(Stream.runCollect(child.changes))
          if (outcome === "done") {
            assert.isTrue(Exit.isSuccess(after))
            if (Exit.isSuccess(after)) assert.deepStrictEqual(after.value, [held])
          } else {
            assert.isTrue(Exit.isFailure(after) && Cause.squash(after.cause) === original)
          }
          assert.deepStrictEqual(yield* Stream.runCollect(child.emissions), [])
          yield* Scope.close(owner, Exit.void)
          yield* Scope.close(callers, Exit.void)
        }

        assert.isTrue(entered)
        assert.strictEqual(held.status, outcome)
        assert.isTrue(waited, "all readers and the send await cleanup")
        assert.strictEqual(notifiedBeforeCleanup, 0)
        assert.isTrue(returned, "defective cleanup releases readers and the send")
        assert.deepStrictEqual(cleanups, [firstDefect, secondDefect])
        assert.lengthOf(reported, 1, "only the lifetime closer reports its cleanup cause")
        assert.deepStrictEqual(reported[0]?.reasons.flatMap((reason) =>
          Cause.isDieReason(reason) ? [reason.defect] : []), [firstDefect, secondDefect])
        if (outcome === "done") {
          assert.isTrue(earlyExit !== undefined && Exit.isSuccess(earlyExit))
          assert.isTrue(lateExit !== undefined && Exit.isSuccess(lateExit))
          if (earlyExit !== undefined && Exit.isSuccess(earlyExit)) {
            assert.deepStrictEqual(earlyExit.value.map((snapshot) => snapshot.status), ["active", "done"])
          }
          if (lateExit !== undefined && Exit.isSuccess(lateExit)) {
            assert.deepStrictEqual(lateExit.value.map((snapshot) => snapshot.status), ["active", "done"])
          }
          assert.deepStrictEqual(snapshots, ["done"])
          assert.deepStrictEqual(notifications, ["xstate.done.actor.terminal-child"])
        } else {
          assert.strictEqual(Option.getOrUndefined(held.error), original)
          assert.isTrue(earlyExit !== undefined && Exit.isFailure(earlyExit) && Cause.squash(earlyExit.cause) === original)
          assert.isTrue(lateExit !== undefined && Exit.isFailure(lateExit) && Cause.squash(lateExit.cause) === original)
          assert.deepStrictEqual(snapshots, [])
          assert.deepStrictEqual(notifications, [original])
        }
      }), Logger.layer([Logger.make((entry) => {
        if (entry.cause.reasons.some((reason) => Cause.isDieReason(reason) && reason.defect === firstDefect)) {
          reported.push(entry.cause)
          if (outcome === "error") throw new Error("cleanup reporter defect")
        }
      })]))
    }, { discard: true })
  )

  it.effect("[COV-1] [P0] independent stops and owner closure share held cleanup", () =>
    Effect.forEach(["stop", "owner"] as const, (claimant) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const callers = yield* Scope.make()
      const cleanupEntered = yield* Deferred.make<void>()
      const releaseCleanup = yield* Deferred.make<void>()
      const reentered = yield* Deferred.make<void>()
      const independent = yield* Deferred.make<Fiber.Fiber<void>>()
      const defect = new Error("root cleanup defect")
      let cleanupCount = 0
      let stopSelf = Effect.void
      const actor = yield* Scope.provide(createActor(makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.addFinalizer(() => Effect.gen(function* () {
          yield* Deferred.succeed(cleanupEntered, undefined)
          yield* stopSelf
          yield* Deferred.succeed(independent, yield* Effect.forkIn(stopSelf, callers, { startImmediately: true }))
          yield* Deferred.succeed(reentered, undefined)
          yield* Deferred.await(releaseCleanup)
          cleanupCount += 1
          return yield* Effect.die(defect)
        })),
      })), owner)
      stopSelf = actor.stop
      yield* actor.start
      const early = yield* Effect.forkIn(Stream.runCollect(actor.changes), callers, { startImmediately: true })
      const close = Scope.close(owner, Exit.void)
      const first = yield* Effect.forkIn(claimant === "stop" ? actor.stop : close, callers, { startImmediately: true })
      const entered = yield* waitForStartupLatch(cleanupEntered)
      const reentryReturned = yield* eventually(Deferred.isDone(reentered))
      const second = yield* Effect.forkIn(actor.stop, callers, { startImmediately: true })
      const third = yield* Effect.forkIn(claimant === "stop" ? close : actor.stop, callers, { startImmediately: true })
      const late = yield* Effect.forkIn(Stream.runCollect(actor.changes), callers, { startImmediately: true })
      yield* settle
      const inherited = reentryReturned ? [yield* Deferred.await(independent)] : []
      const fibers = [first, second, third, early, late, ...inherited]
      const completedWhileHeld = fibers.flatMap((fiber, index) => fiber.pollUnsafe() === undefined
        ? [] : [["claimant", "stop", "stop or owner", "early reader", "late reader", "inherited stop"][index]])
      yield* Deferred.succeed(releaseCleanup, undefined)
      const returned = yield* eventually(Effect.sync(() => fibers.every((fiber) => fiber.pollUnsafe() !== undefined)))
      if (returned) {
        assert.isTrue(Exit.isSuccess(yield* Fiber.await(second)))
        assert.isTrue(Exit.isSuccess(yield* Fiber.await(late)))
        yield* close
        yield* Scope.close(callers, Exit.void)
      }

      assert.isTrue(entered)
      assert.isTrue(reentryReturned, "the running finalizer can call stop")
      assert.deepStrictEqual(completedWhileHeld, [], claimant + " holds independent callers")
      assert.isTrue(returned, claimant + " releases independent callers after the defect")
      assert.strictEqual(cleanupCount, 1)
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] a child worker can stop its parent during owner closure", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const callers = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const order: Array<string> = []
      let stopParent = Effect.void
      const child = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.addFinalizer(() => Effect.sync(() => { order.push("child cleanup") })),
        transition: (snapshot) => Effect.gen(function* () {
          yield* Deferred.succeed(entered, undefined)
          yield* Deferred.await(release)
          yield* stopParent
          order.push("parent stop returned")
          return snapshot
        }),
      })
      const parent = yield* Scope.provide(createActor(createMachine({
        invoke: { id: "child", src: child },
      })), owner)
      stopParent = parent.stop
      yield* parent.start
      const reference = (yield* parent.getSnapshot).children.child
      if (reference === undefined) return yield* Effect.die("child actor is unavailable")
      yield* reference.sendUntyped({ type: "INC" })
      const handlingEvent = yield* waitForStartupLatch(entered)
      const closing = yield* Effect.forkIn(Scope.close(owner, Exit.void), callers, { startImmediately: true })
      const parentStopped = yield* eventually(Effect.map(parent.getSnapshot, (snapshot) => snapshot.status === "stopped"))
      const waited = closing.pollUnsafe() === undefined
      yield* Deferred.succeed(release, undefined)
      const closed = yield* eventually(Effect.sync(() => closing.pollUnsafe() !== undefined))
      if (closed) yield* Scope.close(callers, Exit.void)

      assert.isTrue(handlingEvent)
      assert.isTrue(parentStopped)
      assert.isTrue(waited)
      assert.isTrue(closed)
      assert.deepStrictEqual(order, ["parent stop returned", "child cleanup"])
    })
  )

  it.effect("[COV-1] [P0] a child cleanup fiber can stop its waiting parent with captured context", () =>
    Effect.forEach([true, false], (overlapping) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const callers = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const independent = yield* Deferred.make<Fiber.Fiber<void>>()
      const releaseCleanup = yield* Deferred.make<void>()
      const returned = yield* Deferred.make<void>()
      let stopParent = Effect.void
      const child = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
        ...counterMembers,
        getInitialSnapshot: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.gen(function* () {
            yield* Deferred.succeed(entered, undefined)
            yield* Deferred.await(release)
            yield* stopParent
            yield* Deferred.succeed(returned, undefined)
            if (overlapping) {
              yield* Deferred.succeed(independent, yield* Effect.forkIn(stopParent, callers, { startImmediately: true }))
            }
            yield* Deferred.await(releaseCleanup)
          }))
          return { ...active(), count: 0 }
        }),
        transition: (snapshot, event: EventObject) =>
          Effect.succeed(event.type === "INC" ? { ...snapshot, status: "done" } : snapshot),
      })
      const machine = overlapping
        ? createMachine({
          initial: "idle",
          states: {
            idle: { on: { OPEN: "running" } },
            running: { invoke: { id: "child", src: child } },
          },
        })
        : createMachine({ invoke: { id: "child", src: child } })
      const parent = yield* Scope.provide(createActor(machine), owner)
      stopParent = parent.stop
      yield* parent.start
      if (overlapping) yield* parent.send({ type: "OPEN" })
      const reference = (yield* parent.getSnapshot).children.child
      if (reference === undefined) return yield* Effect.die("child actor is unavailable")
      yield* reference.sendUntyped({ type: "INC" })
      const cleaning = yield* waitForStartupLatch(entered)
      const stopping = overlapping
        ? yield* Effect.forkIn(parent.stop, callers, { startImmediately: true })
        : undefined
      yield* settle
      const waited = stopping?.pollUnsafe() === undefined
      yield* Deferred.succeed(release, undefined)
      const reentered = yield* eventually(Deferred.isDone(returned))
      const forked = overlapping && (yield* eventually(Deferred.isDone(independent)))
      const otherStop = forked
        ? yield* Deferred.await(independent)
        : yield* Effect.forkIn(parent.stop, callers, { startImmediately: true })
      yield* settle
      const independentWaited = otherStop.pollUnsafe() === undefined
      yield* Deferred.succeed(releaseCleanup, undefined)
      const completed = yield* eventually(Effect.sync(() =>
        (stopping === undefined || stopping.pollUnsafe() !== undefined) && otherStop.pollUnsafe() !== undefined))
      if (completed) {
        yield* Scope.close(owner, Exit.void)
        yield* Scope.close(callers, Exit.void)
      }

      assert.isTrue(cleaning)
      assert.isTrue(waited)
      assert.isTrue(reentered, overlapping ? "the child re-enters parent stop" : "the child requests parent stop first")
      assert.isTrue(!overlapping || forked, "the finalizer starts the independent fork")
      assert.isTrue(independentWaited, "the independent fork still waits for cleanup")
      assert.isTrue(completed)
      assert.strictEqual((yield* parent.getSnapshot).status, "stopped")
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] a parallel resource finalizer requests stop under an independent supervisor", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      const callers = yield* Scope.make()
      const accepted = yield* Deferred.make<"accepted" | "unavailable">()
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      let requestStop: Effect.Effect<"accepted" | "unavailable"> = Effect.succeed("unavailable")
      const actor = yield* Scope.provide(createActor(makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          const resources = yield* Scope.fork(yield* Effect.scope, "parallel")
          yield* Scope.addFinalizer(resources, Effect.gen(function* () {
            yield* Deferred.succeed(accepted, yield* requestStop)
          }))
          yield* Scope.addFinalizer(resources, Effect.andThen(
            Deferred.succeed(entered, undefined),
            Deferred.await(release)
          ))
        }),
      })), owner)
      const request = yield* Scope.provide(makeStopRequest(actor), supervisor)
      requestStop = request.request
      yield* actor.start
      const stopping = yield* Effect.forkIn(actor.stop, callers, { startImmediately: true })
      const cleaning = yield* waitForStartupLatch(entered)
      const acknowledged = yield* eventually(Deferred.isDone(accepted))
      const stoppingAgain = yield* Effect.forkIn(actor.stop, callers, { startImmediately: true })
      const completion = yield* Effect.forkIn(request.completion, callers, { startImmediately: true })
      const fibers = [stopping, stoppingAgain, completion]
      yield* settle
      const waited = fibers.every((fiber) => fiber.pollUnsafe() === undefined)
      yield* Deferred.succeed(release, undefined)
      const completed = yield* eventually(Effect.sync(() => fibers.every((fiber) => fiber.pollUnsafe() !== undefined)))
      if (completed) {
        yield* Scope.close(owner, Exit.void)
        yield* Scope.close(supervisor, Exit.void)
        yield* Scope.close(callers, Exit.void)
      }

      assert.isTrue(cleaning)
      assert.isTrue(acknowledged)
      assert.strictEqual(yield* Deferred.await(accepted), "accepted")
      assert.isTrue(waited)
      assert.isTrue(completed)
      const outcome = completion.pollUnsafe()
      assert.isTrue(outcome !== undefined && Exit.isSuccess(outcome) && Exit.isSuccess(outcome.value))
    })
  )

  it.effect("[COV-1] [P0] an active stop snapshot reaches subscribers after cleanup", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const callers = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const observed: Array<number> = []
      const actor = yield* Scope.provide(createActor(makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.addFinalizer(() => Effect.andThen(
          Deferred.succeed(entered, undefined),
          Deferred.await(release)
        )),
        transition: (snapshot, event: EventObject) =>
          Effect.succeed(event.type === "xstate.stop" ? { ...snapshot, count: 1 } : snapshot),
      })), owner)
      yield* actor.start
      yield* Scope.provide(actor.subscribe((snapshot) => Effect.sync(() => { observed.push(snapshot.count) })), callers)
      const reading = yield* Effect.forkIn(Stream.runCollect(actor.changes), callers, { startImmediately: true })
      const stopping = yield* Effect.forkIn(actor.stop, callers, { startImmediately: true })
      const cleaning = yield* waitForStartupLatch(entered)
      const snapshot = yield* actor.getSnapshot
      const held = [...observed]
      const readerWaited = reading.pollUnsafe() === undefined
      yield* Deferred.succeed(release, undefined)
      const completed = yield* eventually(Effect.sync(() =>
        reading.pollUnsafe() !== undefined && stopping.pollUnsafe() !== undefined))
      if (completed) {
        assert.deepStrictEqual((yield* Fiber.join(reading)).map((item) => item.count), [0, 1])
        yield* Scope.close(owner, Exit.void)
        yield* Scope.close(callers, Exit.void)
      }

      assert.isTrue(cleaning)
      assert.strictEqual(snapshot.status, "active")
      assert.strictEqual(snapshot.count, 1)
      assert.deepStrictEqual(held, [])
      assert.isTrue(readerWaited)
      assert.isTrue(completed)
      assert.deepStrictEqual(observed, [1])
    })
  )

  it.effect("[COV-1] [P0] state exit waits for defective child cleanup and drains its emissions", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const callers = yield* Scope.make()
      const cleanupEntered = yield* Deferred.make<void>()
      const releaseCleanup = yield* Deferred.make<void>()
      const emitted = yield* Deferred.make<void>()
      const collected: Array<unknown> = []
      const finalizerData: Array<unknown> = []
      const child = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        transition: (snapshot, event: EventObject) => Effect.gen(function* () {
          if (event.type === "xstate.stop") return { ...snapshot, status: "stopped" }
          const scope = yield* ActorScope
          yield* scope.emit({ type: "NOTICE" })
          return snapshot
        }),
        start: () => Effect.gen(function* () {
          const { self } = yield* ActorScope
          yield* Effect.addFinalizer(() => Effect.gen(function* () {
            finalizerData.push((yield* self.getSnapshotUntyped).status, ...collected)
            yield* Deferred.succeed(cleanupEntered, undefined)
            yield* Deferred.await(releaseCleanup)
            return yield* Effect.die("state-exit child cleanup defect")
          }))
        }),
      })
      const actor = yield* Scope.provide(createActor(createMachine({
        initial: "live",
        states: {
          live: { invoke: { id: "child", src: child }, on: { LEAVE: "idle" } },
          idle: {},
        },
      })), owner)
      yield* actor.start
      const reference = (yield* actor.getSnapshot).children.child
      if (!ActorClass.isActor(reference)) return yield* Effect.die("child actor is unavailable")
      const collecting = yield* Effect.forkIn(Stream.runForEach(reference.emissions, (event) =>
        Effect.andThen(
          Effect.sync(() => { collected.push(event.type) }),
          Deferred.succeed(emitted, undefined)
        )), callers, { startImmediately: true })
      const reading = yield* Effect.forkIn(Stream.runCollect(reference.changes), callers, { startImmediately: true })
      yield* reference.sendUntyped({ type: "INC" })
      const collectedBeforeExit = yield* waitForStartupLatch(emitted)
      const leaving = yield* Effect.forkIn(actor.send({ type: "LEAVE" }), callers, { startImmediately: true })
      const entered = yield* waitForStartupLatch(cleanupEntered)
      const fibers = [collecting, reading, leaving]
      const waited = fibers.every((fiber) => fiber.pollUnsafe() === undefined)
      yield* Deferred.succeed(releaseCleanup, undefined)
      const returned = yield* eventually(Effect.sync(() => fibers.every((fiber) => fiber.pollUnsafe() !== undefined)))
      if (returned) {
        const snapshots = yield* Fiber.join(reading)
        assert.strictEqual(snapshots.at(-1)?.status, "stopped")
        assert.deepStrictEqual(yield* Stream.runCollect(reference.emissions), [])
        assert.strictEqual((yield* actor.getSnapshot).value, "idle")
        assert.strictEqual((yield* actor.getSnapshot).status, "active")
        yield* Scope.close(owner, Exit.void)
        yield* Scope.close(callers, Exit.void)
      }

      assert.isTrue(collectedBeforeExit)
      assert.isTrue(entered)
      assert.isTrue(waited)
      assert.isTrue(returned)
      assert.deepStrictEqual(finalizerData, ["stopped", "NOTICE"])
    })
  )

  it.effect("[COV-1] [P0] readers see an initial done snapshot once and await cleanup", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const cleanupEntered = yield* Deferred.make<void>()
      const releaseCleanup = yield* Deferred.make<void>()
      const defect = new Error("initial done cleanup defect")
      const seen: Array<CountSnapshot> = []
      const duringCleanup: Array<CountSnapshot> = []
      const finalizerReads: Array<CountSnapshot> = []
      let readSnapshot: Effect.Effect<CountSnapshot> = Effect.die("snapshot reader is unavailable")
      const actor = yield* Scope.provide(createActor(makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
        ...counterMembers,
        getInitialSnapshot: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.gen(function* () {
            const snapshot = yield* readSnapshot
            finalizerReads.push(snapshot)
            yield* Deferred.succeed(cleanupEntered, undefined)
            yield* Deferred.await(releaseCleanup)
            return yield* Effect.die(defect)
          }))
          return { ...active(), status: "done", count: 0 }
        }),
      })), owner)
      readSnapshot = actor.getSnapshot
      const initial = yield* readSnapshot
      const read = (snapshots: Array<CountSnapshot>) => Stream.runForEach(actor.changes, (snapshot) =>
        Effect.sync(() => { snapshots.push(snapshot) }))
      const early = yield* Effect.forkChild(read(seen), { startImmediately: true })
      const cancelled = yield* Effect.forkChild(Stream.runDrain(actor.changes), { startImmediately: true })
      yield* settle
      const beforeStart = early.pollUnsafe()
      yield* Fiber.interrupt(cancelled)
      const cancellation = yield* Fiber.await(cancelled)
      const bounded = yield* Stream.runCollect(Stream.take(actor.changes, 1))
      const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const entered = yield* waitForStartupLatch(cleanupEntered)
      const later = yield* Effect.forkChild(read(duringCleanup), { startImmediately: true })
      yield* settle
      const seenDuringCleanup = [...duringCleanup]
      const bothWaited = early.pollUnsafe() === undefined && later.pollUnsafe() === undefined
      yield* Deferred.succeed(releaseCleanup, undefined)
      const started = yield* Fiber.await(starting)
      yield* Fiber.join(early)
      yield* Fiber.join(later)
      const late = yield* Stream.runCollect(actor.changes)
      yield* Scope.close(owner, Exit.void)

      assert.isUndefined(beforeStart)
      assert.isTrue(Exit.isFailure(cancellation) && Cause.hasInterruptsOnly(cancellation.cause))
      assert.isTrue(entered)
      assert.isTrue(bothWaited)
      assert.deepStrictEqual(bounded, [initial])
      assert.deepStrictEqual(seenDuringCleanup, [initial])
      assert.deepStrictEqual(seen, [initial])
      assert.deepStrictEqual(duringCleanup, [initial])
      assert.deepStrictEqual(late, [initial])
      assert.deepStrictEqual(finalizerReads, [initial])
      assert.isTrue(Exit.isFailure(started) && Cause.squash(started.cause) === defect)
    })
  )
})

describe("COV-1 owner close requests", () => {
  it("[COV-1] [P0] owner-close errors preserve exhaustive XStateError handlers", () => {
    const handleExistingError = (error: RootXStateError): string => {
      switch (error._tag) {
        case "TransitionError":
        case "InitializationError":
        case "ActorError":
        case "GuardError":
        case "ActionError":
        case "StateNodeNotFoundError":
        case "SerializationError":
        case "RestoreError":
        case "InvalidPersistedSnapshotError":
        case "StartError":
        case "InvokeError":
        case "DelayError":
        case "AgentSpawnError":
        case "AgentRunError":
        case "AgentProvideError":
        case "ProgressDelayError":
          return error._tag
        default: {
          const unhandled: never = error
          return unhandled
        }
      }
    }
    typeHolds<Equals<Extract<RootXStateError, RootOwnerCloseSupervisorError>, never>>(true)
    typeHolds<Equals<Extract<RootXStateError, RootStopRequestSupervisorError>, never>>(true)
    const helperError: RootOwnerCloseSupervisorError = new Errors.OwnerCloseSupervisorError({ message: "unsafe supervisor" })
    const startError = new Errors.StartError({ message: "startup failed", actorId: "example" })
    assert.strictEqual(handleExistingError(startError), "StartError")
    assert.strictEqual(helperError._tag, "OwnerCloseSupervisorError")
  })


  it.effect("[COV-1] [P0] independent owner requests wait for inherited finalizer cleanup", () =>
    Effect.forEach([false, true], (inherited) =>
      Effect.forEach([false, true], (sibling) =>
        Effect.forEach([false, true], (closeSupervisor) => Effect.gen(function* () {
        const owner = yield* Scope.make()
        const supervisor = sibling ? yield* Scope.fork(owner, "sequential") : yield* Scope.make()
        const observers = yield* Scope.make()
        const external = yield* Deferred.make<RootOwnerCloseRequest>()
        const ready = yield* Deferred.make<RootOwnerCloseRequest>()
        const entered = yield* Deferred.make<void>()
        const release = yield* Deferred.make<void>()
        const lines: Array<string> = []
        const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Audit | Scope.Scope>({
          ...counterMembers,
          startupCleanupOrder: "resource-first",
          start: () => Effect.addFinalizer(() => Effect.gen(function* () {
            const service = yield* Audit
            const closer = inherited
              ? yield* Effect.orDie(Scope.provide(makeOwnerCloseRequest(owner), supervisor))
              : yield* Deferred.await(external)
            yield* Deferred.succeed(ready, closer)
            yield* Deferred.done(entered, Exit.void)
            yield* Deferred.await(release)
            service.lines.push("resource")
          })),
        })
        const actor = yield* Scope.provide(Effect.provideService(createActor(logic), Audit, { lines }), owner)
        if (!inherited) {
          const closer = yield* Scope.provide(makeOwnerCloseRequest(owner), supervisor)
          yield* Deferred.succeed(external, closer)
        }
        yield* actor.start
        const stop = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
        const finalizerEntered = yield* waitForStartupLatch(entered)
        const closer = yield* Deferred.await(ready)
        const acknowledgement = yield* closer.request
        const completion = yield* Effect.forkIn(closer.completion, observers, { startImmediately: true })
        const ownerClaimed = yield* eventually(Effect.sync(() => owner.state._tag === "Closed"))
        const supervising = closeSupervisor
          ? Option.some(yield* Effect.forkIn(Scope.close(supervisor, Exit.void), observers, { startImmediately: true }))
          : Option.none()
        yield* settle
        const waited = stop.pollUnsafe() === undefined && completion.pollUnsafe() === undefined &&
          Option.match(supervising, { onNone: () => true, onSome: (fiber) => fiber.pollUnsafe() === undefined })
        const held = lines.length === 0
        yield* Deferred.done(release, Exit.void)
        const returned = yield* eventually(Effect.sync(() =>
          stop.pollUnsafe() !== undefined && completion.pollUnsafe() !== undefined &&
          Option.match(supervising, { onNone: () => true, onSome: (fiber) => fiber.pollUnsafe() !== undefined })))
        const stopExit = stop.pollUnsafe()
        const completionExit = completion.pollUnsafe()
        const supervisorExit = Option.flatMap(supervising, (fiber) => Option.fromNullishOr(fiber.pollUnsafe()))
        if (returned) {
          yield* Scope.close(owner, Exit.void)
          yield* Scope.close(supervisor, Exit.void)
          yield* Scope.close(observers, Exit.void)
        }

        assert.isTrue(finalizerEntered)
        assert.strictEqual(acknowledgement, "accepted")
        assert.isTrue(ownerClaimed)
        assert.isTrue(waited)
        assert.isTrue(held)
        assert.isTrue(returned)
        assert.deepStrictEqual(lines, ["resource"])
        assert.isTrue(stopExit !== undefined && Exit.isSuccess(stopExit))
        assert.isTrue(Option.isNone(supervising) || Option.exists(supervisorExit, Exit.isSuccess))
        assert.isTrue(completionExit !== undefined && Exit.isSuccess(completionExit) &&
          completionExit.value.claimed && (closeSupervisor
            ? Exit.isFailure(completionExit.value.exit) && Cause.hasInterrupts(completionExit.value.exit.cause)
            : Exit.isSuccess(completionExit.value.exit)))
        }), { discard: true }), { discard: true }), { discard: true })
  )

  it.effect("[COV-1] [P0] actor-owned close requests retain their finalizer ancestry", () =>
    Effect.forEach(["startup-first", "resource-first"] as const, (startupCleanupOrder) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const ready = yield* Deferred.make<RootOwnerCloseRequest>()
      const acknowledged = yield* Deferred.make<"accepted" | "unavailable">()
      const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
        ...counterMembers,
        startupCleanupOrder,
        start: () => Effect.gen(function* () {
          const lifetime = yield* Effect.scope
          const supervisor = yield* Scope.fork(lifetime, "sequential")
          yield* Effect.addFinalizer(() => Effect.gen(function* () {
            const closer = yield* Effect.orDie(Scope.provide(makeOwnerCloseRequest(owner), supervisor))
            yield* Deferred.succeed(ready, closer)
            yield* Deferred.succeed(acknowledged, yield* closer.request)
          }))
        }),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      yield* actor.start
      const stopped = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
      const closer = yield* Deferred.await(ready)
      const completion = yield* Effect.forkIn(closer.completion, observers, { startImmediately: true })
      const returned = yield* eventually(Effect.sync(() =>
        stopped.pollUnsafe() !== undefined && completion.pollUnsafe() !== undefined))
      const stoppedExit = stopped.pollUnsafe()
      const completedExit = completion.pollUnsafe()
      const accepted = yield* Deferred.await(acknowledged)
      if (returned) yield* Scope.close(observers, Exit.void)

      assert.strictEqual(accepted, "accepted")
      assert.isTrue(returned)
      assert.isTrue(stoppedExit !== undefined && Exit.isSuccess(stoppedExit))
      assert.isTrue(completedExit !== undefined && Exit.isSuccess(completedExit) &&
        completedExit.value.claimed && Exit.isSuccess(completedExit.value.exit))
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] owner-close witnesses resolve legacy actors by identity", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      const otherScope = yield* Scope.make()
      const lifetime = yield* Deferred.make<Scope.Scope>()
      const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
        ...counterMembers,
        start: () => Effect.flatMap(Effect.scope, (scope) => Deferred.succeed(lifetime, scope)),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      yield* actor.start
      const actorScope = yield* Deferred.await(lifetime)
      const legacy: ActorRefModule.ActorRefBase = Object.create(actor)
      const closing = Context.Reference<ReadonlyArray<ActorRefModule.ActorRefBase>>(
        "@jambudipa/xstate-effect/Actor/ClosingActors", { defaultValue: () => [] }
      )
      const known: Root.OwnerCloseScopeWitness = { actor, scope: actorScope }
      const unknown: Root.OwnerCloseScopeWitness = { actor: legacy, scope: actorScope }
      const construct = (witnesses: ReadonlyArray<Root.OwnerCloseScopeWitness>) =>
        Effect.provideService(Scope.provide(makeOwnerCloseRequest(owner, Exit.void, witnesses), supervisor),
          closing, [legacy, legacy, actor])

      const missing = yield* Effect.flip(construct([]))
      const duplicate = yield* Effect.flip(construct([unknown, unknown]))
      const conflict = yield* Effect.flip(construct([unknown, { actor, scope: otherScope }]))
      const closer = yield* construct([known, unknown])
      // Extra witnesses are allowed when a nested context contains fewer markers.
      const extra = yield* Scope.provide(makeOwnerCloseRequest(owner, Exit.void, [unknown]), supervisor)
      const accepted = yield* closer.request
      const result = yield* closer.completion
      yield* Scope.close(supervisor, Exit.void)
      yield* Scope.close(otherScope, Exit.void)

      assert.strictEqual(missing.unknownActors?.length, 1)
      assert.strictEqual(missing.unknownActors?.[0], legacy)
      assert.match(duplicate.message, /more than one/)
      assert.match(conflict.message, /conflicts/)
      assert.strictEqual(accepted, "accepted")
      assert.isTrue(result.claimed)
      assert.isTrue(Exit.isSuccess(result.exit))
      assert.strictEqual(yield* extra.request, "unavailable")
    })
  )

  it.effect("[COV-1] [P0] an actor-owned worker can overlap an external stop", () =>
    Effect.forEach(["startup-first", "resource-first"] as const, (startupCleanupOrder) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const ready = yield* Deferred.make<RootOwnerCloseRequest>()
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      let finalized = false
      const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
        ...counterMembers,
        startupCleanupOrder,
        start: () => Effect.gen(function* () {
          const closer = yield* Effect.orDie(makeOwnerCloseRequest(owner))
          yield* Deferred.succeed(ready, closer)
          yield* Effect.addFinalizer(() => Effect.gen(function* () {
            yield* Deferred.done(entered, Exit.void)
            yield* Deferred.await(release)
            finalized = true
          }))
        }),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      yield* actor.start
      const closer = yield* Deferred.await(ready)
      const stopped = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
      const enteredCleanup = yield* waitForStartupLatch(entered)
      const accepted = yield* closer.request
      const completion = yield* Effect.forkIn(closer.completion, observers, { startImmediately: true })
      const workerFinished = yield* eventually(Effect.sync(() => completion.pollUnsafe() !== undefined))
      const heldStop = stopped.pollUnsafe() === undefined && !finalized
      yield* Deferred.done(release, Exit.void)
      const returned = yield* eventually(Effect.sync(() => stopped.pollUnsafe() !== undefined))
      const stoppedExit = stopped.pollUnsafe()
      const completedExit = completion.pollUnsafe()
      if (returned && workerFinished) yield* Scope.close(observers, Exit.void)

      assert.isTrue(enteredCleanup)
      assert.strictEqual(accepted, "accepted")
      assert.isTrue(workerFinished)
      assert.isTrue(heldStop)
      assert.isTrue(returned && finalized)
      assert.isTrue(stoppedExit !== undefined && Exit.isSuccess(stoppedExit))
      assert.isTrue(completedExit !== undefined && Exit.isSuccess(completedExit) &&
        completedExit.value.claimed && Exit.isSuccess(completedExit.value.exit))
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] an independent close cannot inherit an owned worker's closing marker", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const actorOwner = yield* Scope.fork(owner, "sequential")
      const observers = yield* Scope.make()
      const ready = yield* Deferred.make<RootOwnerCloseRequest>()
      const independentReady = yield* Deferred.make<Fiber.Fiber<void>>()
      const release = yield* Deferred.make<void>()
      let finalized = false
      const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        start: () => Effect.gen(function* () {
          const lifetime = yield* Effect.scope
          const supervisor = yield* Scope.fork(lifetime, "sequential")
          yield* Effect.addFinalizer(() => Effect.gen(function* () {
            const closer = yield* Scope.provide(Effect.orDie(makeOwnerCloseRequest(owner)), supervisor)
            assert.strictEqual(yield* closer.request, "accepted")
            yield* Deferred.succeed(ready, closer)
            yield* Deferred.await(release)
            finalized = true
          }))
        }),
      })
      const actor = yield* Scope.provide(createActor(logic), actorOwner)
      yield* actor.start
      yield* Scope.addFinalizer(owner, Effect.gen(function* () {
        const independent = yield* Effect.forkIn(Scope.close(actorOwner, Exit.void), observers, {
          startImmediately: true,
        })
        yield* Deferred.succeed(independentReady, independent)
      }))
      const stopped = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
      const reached = yield* eventually(Effect.sync(() => Deferred.isDoneUnsafe(ready)))
      const forked = yield* eventually(Effect.sync(() => Deferred.isDoneUnsafe(independentReady)))
      if (!reached || !forked) {
        yield* Deferred.done(release, Exit.void)
        return yield* Effect.die("the owned close worker did not reach its finalizer")
      }
      const independent = yield* Deferred.await(independentReady)
      const closer = yield* Deferred.await(ready)
      const completion = yield* Effect.forkIn(closer.completion, observers, { startImmediately: true })
      yield* settle
      const waited = independent.pollUnsafe() === undefined && stopped.pollUnsafe() === undefined && !finalized
      const workerReturned = yield* eventually(Effect.sync(() => completion.pollUnsafe() !== undefined))
      yield* Deferred.done(release, Exit.void)
      const returned = yield* eventually(Effect.sync(() =>
        stopped.pollUnsafe() !== undefined && independent.pollUnsafe() !== undefined))
      const completed = completion.pollUnsafe()
      const independentExit = independent.pollUnsafe()
      if (returned && workerReturned) yield* Scope.close(observers, Exit.void)

      assert.isTrue(waited, "the independent close waits for the actor finalizer")
      assert.isTrue(workerReturned, "the actor-owned worker can re-enter its actor")
      assert.isTrue(returned && finalized)
      assert.isTrue(independentExit !== undefined && Exit.isSuccess(independentExit))
      assert.isTrue(completed !== undefined && Exit.isSuccess(completed) &&
        completed.value.claimed && Exit.isSuccess(completed.value.exit))
    })
  )

  it.effect("[COV-1] [P0] an independent fork cannot borrow a close worker's supervisor", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const lifetime = yield* Deferred.make<Scope.Scope>()
      const supervisorContext = Context.Reference<Option.Option<{ readonly scope: Scope.Scope; readonly fiber: number }>>(
        "@jambudipa/xstate-effect/Actor/OwnerCloseSupervisor", { defaultValue: Option.none }
      )
      const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        start: () => Effect.gen(function* () {
          yield* Deferred.succeed(lifetime, yield* Effect.scope)
          yield* Effect.addFinalizer(() => Effect.gen(function* () {
            yield* Deferred.done(entered, Exit.void)
            yield* Deferred.await(release)
          }))
        }),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      yield* actor.start
      const actorScope = yield* Deferred.await(lifetime)
      const stopped = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
      const enteredCleanup = yield* waitForStartupLatch(entered)
      const parentFiber = yield* Effect.fiberId
      let childFiber = parentFiber
      const independent = yield* Effect.provideService(
        Effect.forkIn(Effect.gen(function* () {
          childFiber = yield* Effect.fiberId
          yield* Scope.close(owner, Exit.void)
        }), observers, { startImmediately: true }),
        supervisorContext,
        Option.some({ scope: actorScope, fiber: parentFiber })
      )
      yield* settle
      const waited = independent.pollUnsafe() === undefined && stopped.pollUnsafe() === undefined
      yield* Deferred.done(release, Exit.void)
      const returned = yield* eventually(Effect.sync(() =>
        independent.pollUnsafe() !== undefined && stopped.pollUnsafe() !== undefined))
      const independentExit = independent.pollUnsafe()
      const stoppedExit = stopped.pollUnsafe()
      if (returned) yield* Scope.close(observers, Exit.void)

      assert.isTrue(enteredCleanup)
      assert.notStrictEqual(childFiber, parentFiber)
      assert.isTrue(waited)
      assert.isTrue(returned)
      assert.isTrue(independentExit !== undefined && Exit.isSuccess(independentExit))
      assert.isTrue(stoppedExit !== undefined && Exit.isSuccess(stoppedExit))
    })
  )

  it.effect("[COV-1] [P0] legacy processing markers remain unless a witness identifies their scope", () =>
    Effect.forEach([false, true], (withWitness) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      const lifetime = yield* Deferred.make<Scope.Scope>()
      const observed = yield* Deferred.make<ReadonlyArray<ActorRefModule.ActorRefBase>>()
      const processing = Context.Reference<ReadonlyArray<ActorRefModule.ActorRefBase>>(
        "@jambudipa/xstate-effect/Actor/ProcessingActors", { defaultValue: () => [] }
      )
      const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
        ...counterMembers,
        start: () => Effect.flatMap(Effect.scope, (scope) => Deferred.succeed(lifetime, scope)),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      yield* actor.start
      const actorScope = yield* Deferred.await(lifetime)
      const legacy: ActorRefModule.ActorRefBase = Object.create(actor)
      yield* Scope.addFinalizer(owner, Effect.asVoid(Effect.flatMap(processing, (actors) =>
        Deferred.succeed(observed, actors))))
      const witnesses: ReadonlyArray<Root.OwnerCloseScopeWitness> = withWitness
        ? [{ actor: legacy, scope: actorScope }]
        : []
      const closer = yield* Effect.provideService(
        Scope.provide(makeOwnerCloseRequest(owner, Exit.void, witnesses), supervisor),
        processing,
        [legacy]
      )
      const accepted = yield* closer.request
      const result = yield* closer.completion
      const captured = yield* Deferred.await(observed)
      yield* Scope.close(supervisor, Exit.void)

      assert.strictEqual(accepted, "accepted")
      assert.isTrue(result.claimed && Exit.isSuccess(result.exit))
      assert.deepStrictEqual(captured, withWitness ? [] : [legacy])
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] direct and raced requests preserve both cleanup orders", () =>
    Effect.forEach(["sequential", "parallel"] as const, (strategy) =>
      Effect.forEach(["startup-first", "resource-first"] as const, (startupCleanupOrder) =>
        Effect.forEach([false, true], (raced) => Effect.gen(function* () {
          const owner = yield* Scope.make(strategy)
          const supervisor = yield* Scope.make()
          const observers = yield* Scope.make()
          const closer = yield* Scope.provide(makeOwnerCloseRequest(owner), supervisor)
          const startupEntered = yield* Deferred.make<void>()
          const trigger = yield* Deferred.make<void>()
          const interruptEntered = yield* Deferred.make<void>()
          const interruptRelease = yield* Deferred.make<void>()
          const resourceEntered = yield* Deferred.make<void>()
          const resourceRelease = yield* Deferred.make<void>()
          const order: Array<string> = []
          const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
            ...counterMembers,
            startupCleanupOrder,
            start: () => Effect.gen(function* () {
              yield* Effect.addFinalizer(() => Effect.gen(function* () {
                order.push("resource-enter")
                yield* Deferred.done(resourceEntered, Exit.void)
                yield* Deferred.await(resourceRelease)
                order.push("resource-exit")
              }))
              return yield* Effect.onInterrupt(Effect.gen(function* () {
                yield* Deferred.done(startupEntered, Exit.void)
                yield* Deferred.await(trigger)
                yield* raced ? Effect.raceFirst(closer.request, Effect.never) : closer.request
                return yield* Effect.never
              }), () => Effect.gen(function* () {
                order.push("interrupt-enter")
                yield* Deferred.done(interruptEntered, Exit.void)
                yield* Deferred.await(interruptRelease)
                order.push("interrupt-exit")
              }))
            }),
          })
          const actor = yield* Scope.provide(createActor(logic, { systemId: "requested-owner-close" }), owner)
          const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
          const started = yield* waitForStartupLatch(startupEntered)
          const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
          const completion = yield* Effect.forkIn(closer.completion, observers, { startImmediately: true })
          yield* Deferred.done(trigger, Exit.void)
          const interrupted = yield* waitForStartupLatch(interruptEntered)
          if (startupCleanupOrder === "resource-first") yield* waitForStartupLatch(resourceEntered)
          yield* settle
          const resourceBeforeInterruptRelease = yield* Deferred.isDone(resourceEntered)
          const waitingDuringInterrupt = [starting, sending, completion].every((fiber) => fiber.pollUnsafe() === undefined)
          yield* Deferred.done(interruptRelease, Exit.void)
          const resourceStarted = yield* waitForStartupLatch(resourceEntered)
          yield* settle
          const waitingDuringResource = [starting, sending, completion].every((fiber) => fiber.pollUnsafe() === undefined)
          yield* Deferred.done(resourceRelease, Exit.void)
          const returned = yield* eventually(Effect.sync(() =>
            [starting, sending, completion].every((fiber) => fiber.pollUnsafe() !== undefined)))
          const startupExit = starting.pollUnsafe()
          const sendExit = sending.pollUnsafe()
          const outcome = yield* Fiber.join(completion)
          const registered = yield* actor.system.get("requested-owner-close")
          const repeated = yield* closer.request
          yield* Scope.close(supervisor, Exit.void)
          yield* Scope.close(observers, Exit.void)

          assert.isTrue(started)
          assert.isTrue(interrupted)
          assert.strictEqual(resourceBeforeInterruptRelease, startupCleanupOrder === "resource-first")
          assert.isTrue(waitingDuringInterrupt)
          assert.isTrue(resourceStarted)
          assert.isTrue(waitingDuringResource)
          assert.isTrue(returned)
          assert.isTrue(startupExit !== undefined && Exit.isSuccess(startupExit))
          assert.isTrue(sendExit !== undefined && Exit.isSuccess(sendExit))
          assert.isTrue(outcome.claimed)
          assert.isTrue(Exit.isSuccess(outcome.exit))
          assert.isTrue(Option.isNone(registered))
          assert.strictEqual(repeated, "accepted")
          assert.isBelow(order.indexOf("interrupt-enter"), order.indexOf("interrupt-exit"))
          assert.isBelow(order.indexOf("resource-enter"), order.indexOf("resource-exit"))
          if (startupCleanupOrder === "startup-first") {
            assert.isBelow(order.indexOf("interrupt-exit"), order.indexOf("resource-enter"))
          } else {
            assert.isBelow(order.indexOf("resource-enter"), order.indexOf("interrupt-exit"))
          }
        }), { discard: true }), { discard: true }), { discard: true })
  )

  it.effect("[COV-1] [P0] an actor can own its close worker and retain its services", () =>
    Effect.forEach(["startup-first", "resource-first"] as const, (startupCleanupOrder) =>
      Effect.forEach([false, true], (raced) => Effect.gen(function* () {
        const owner = yield* Scope.make()
        const observers = yield* Scope.make()
        const installed = yield* Deferred.make<OwnerCloseRequest>()
        const trigger = yield* Deferred.make<void>()
        const audit = { lines: new Array<string>() }
        const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope | Audit>({
          ...counterMembers,
          startupCleanupOrder,
          start: () => Effect.gen(function* () {
            const closer = yield* Effect.mapError(makeOwnerCloseRequest(owner), (cause) =>
              new Errors.StartError({ message: "Cannot create close worker", actorId: "actor-owned-request", cause }))
            yield* Effect.addFinalizer(() => Effect.gen(function* () {
              const service = yield* Audit
              service.lines.push("cleanup")
            }))
            yield* Deferred.succeed(installed, closer)
            yield* Deferred.await(trigger)
            yield* raced ? Effect.raceFirst(closer.request, Effect.never) : closer.request
            return yield* Effect.never
          }),
        })
        const actor = yield* Effect.provideService(
          Scope.provide(createActor(logic, { systemId: "actor-owned-request" }), owner),
          Audit,
          audit
        )
        const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
        const closer = yield* Deferred.await(installed)
        const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
        const completion = yield* Effect.forkIn(closer.completion, observers, { startImmediately: true })
        yield* Deferred.done(trigger, Exit.void)
        const returned = yield* eventually(Effect.sync(() =>
          [starting, sending, completion].every((fiber) => fiber.pollUnsafe() !== undefined)))
        const outcome = yield* Fiber.join(completion)
        const registered = yield* actor.system.get("actor-owned-request")
        yield* Scope.close(observers, Exit.void)

        assert.isTrue(returned)
        assert.isTrue(outcome.claimed)
        assert.isTrue(Exit.isSuccess(outcome.exit))
        assert.isTrue(Option.isNone(registered))
        assert.deepStrictEqual(audit.lines, ["cleanup"])
      }), { discard: true }), { discard: true })
  )

  it.effect("[COV-1] [P0] closure during worker installation cannot leave unowned work", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      let reads = 0
      let closedDuringInstall = false
      const controlled = new Proxy(supervisor, {
        get(target, key, receiver) {
          if (key === "state" && ++reads === 2) {
            closedDuringInstall = true
            Effect.runSync(Scope.close(supervisor, Exit.void))
          }
          return Reflect.get(target, key, receiver)
        },
      })
      const closer = yield* Scope.provide(makeOwnerCloseRequest(owner), controlled)
      const acknowledgement = yield* closer.request
      const outcome = yield* closer.completion
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(closedDuringInstall)
      assert.strictEqual(acknowledgement, "unavailable")
      assert.isFalse(outcome.claimed)
      assert.isTrue(Exit.isFailure(outcome.exit))
      if (Exit.isFailure(outcome.exit)) assert.isTrue(Cause.hasInterrupts(outcome.exit.cause))
    })
  )

  it("[COV-1] [P0] an opted-in close can complete synchronous actor startup", () => {
    for (const raced of [false, true]) {
      const result = Effect.runSync(Effect.gen(function* () {
        const owner = yield* Scope.make()
        const supervisor = yield* Scope.make()
        const closer = yield* Scope.provide(makeOwnerCloseRequest(owner), supervisor)
        const order: Array<string> = []
        const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
          ...counterMembers,
          start: () => Effect.gen(function* () {
            yield* Effect.addFinalizer(() => Effect.sync(() => { order.push("cleanup") }))
            yield* raced ? Effect.raceFirst(closer.request, Effect.never) : closer.request
            return yield* Effect.never
          }),
        })
        const actor = yield* Scope.provide(createActor(logic, { systemId: "sync-owner-request" }), owner)
        yield* actor.start
        const completion = yield* closer.completion
        const registered = yield* actor.system.get("sync-owner-request")
        yield* Scope.close(supervisor, Exit.void)
        return { order, completion, registered }
      }))
      assert.deepStrictEqual(result.order, ["cleanup"])
      assert.isTrue(result.completion.claimed)
      assert.isTrue(Exit.isSuccess(result.completion.exit))
      assert.isTrue(Option.isNone(result.registered))
    }
  })

  it.effect("[COV-1] [P0] a synchronous caller closes an asynchronously created actor", () =>
    Effect.forEach([false, true], (raced) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      const closer = yield* Scope.provide(makeOwnerCloseRequest(owner), supervisor)
      const order: Array<string> = []
      const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.sync(() => { order.push("cleanup") }))
          yield* raced ? Effect.raceFirst(closer.request, Effect.never) : closer.request
          return yield* Effect.never
        }),
      })
      const actor = yield* Scope.provide(createActor(logic, { systemId: "async-actor-sync-request" }), owner)
      const start = Effect.runSyncExit(actor.start)
      const completion = Effect.runSyncExit(closer.completion)
      const registered = yield* actor.system.get("async-actor-sync-request")
      yield* Scope.close(supervisor, Exit.void)

      assert.isTrue(Exit.isSuccess(start))
      assert.isTrue(Exit.isSuccess(completion))
      assert.deepStrictEqual(order, ["cleanup"])
      assert.isTrue(Option.isNone(registered))
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] parallel owner ancestry rejects a worker that it would wait for", () =>
    Effect.forEach(["owner", "child", "parallel-child"] as const, (kind) =>
      Effect.gen(function* () {
        const owner = yield* Scope.make(kind === "parallel-child" ? "sequential" : "parallel")
        const supervisor = kind === "owner"
          ? owner
          : yield* Scope.fork(owner, kind === "parallel-child" ? "parallel" : "sequential")
        const priorParent = supervisor.parent
        const error = yield* Effect.flip(Scope.provide(makeOwnerCloseRequest(owner), supervisor))
        const ownerStillOpen = owner.state._tag !== "Closed"
        const sameParent = supervisor.parent === priorParent
        yield* Scope.close(owner, Exit.void)

        assert.instanceOf(error, Errors.OwnerCloseSupervisorError)
        assert.isTrue(ownerStillOpen)
        assert.isTrue(sameParent)
      }), { discard: true })
  )

  it.effect("[COV-1] [P0] close results distinguish another owner close and preserve its defect", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      const observers = yield* Scope.make()
      const closer = yield* Scope.provide(makeOwnerCloseRequest(owner), supervisor)
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const defect = new Error("owner close defect")
      yield* Scope.provide(Effect.addFinalizer(() => Effect.gen(function* () {
        yield* Deferred.done(entered, Exit.void)
        yield* Deferred.await(release)
        return yield* Effect.die(defect)
      })), owner)
      const external = yield* Effect.forkIn(Effect.exit(Scope.close(owner, Exit.void)), observers, { startImmediately: true })
      const started = yield* waitForStartupLatch(entered)
      const acknowledged = yield* closer.request
      const outcome = yield* closer.completion
      const externalPending = external.pollUnsafe() === undefined
      yield* Deferred.done(release, Exit.void)
      const externalExit = yield* Fiber.join(external)
      yield* Scope.close(supervisor, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(started)
      assert.strictEqual(acknowledged, "accepted")
      assert.isFalse(outcome.claimed)
      assert.isTrue(Exit.isSuccess(outcome.exit))
      assert.isTrue(externalPending)
      assert.isTrue(Exit.isFailure(externalExit))
      if (Exit.isFailure(externalExit)) {
        assert.strictEqual(Result.getOrUndefined(Cause.findDefect(externalExit.cause)), defect)
      }
    })
  )

  it.effect("[COV-1] [P0] owned requests retain cleanup defects after a caller is interrupted", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      const observers = yield* Scope.make()
      const closer = yield* Scope.provide(makeOwnerCloseRequest(owner), supervisor)
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const defect = new Error("request cleanup defect")
      yield* Scope.provide(Effect.addFinalizer(() => Effect.gen(function* () {
        yield* Deferred.done(entered, Exit.void)
        yield* Deferred.await(release)
        return yield* Effect.die(defect)
      })), owner)
      const acknowledged = yield* Deferred.make<"accepted" | "unavailable">()
      const request = yield* Effect.forkIn(Effect.gen(function* () {
        yield* Deferred.succeed(acknowledged, yield* closer.request)
        return yield* Effect.never
      }), observers, { startImmediately: true })
      const started = yield* waitForStartupLatch(entered)
      const acknowledgement = yield* Deferred.await(acknowledged)
      yield* Fiber.interrupt(request)
      const interrupted = request.pollUnsafe()
      const completionPending = yield* Effect.forkIn(closer.completion, observers, { startImmediately: true })
      const pending = completionPending.pollUnsafe() === undefined
      yield* Deferred.done(release, Exit.void)
      const outcome = yield* Fiber.join(completionPending)
      yield* Scope.close(supervisor, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(started)
      assert.isTrue(pending)
      assert.isTrue(interrupted !== undefined && Exit.isFailure(interrupted))
      assert.strictEqual(acknowledgement, "accepted")
      assert.isTrue(outcome.claimed)
      assert.isTrue(Exit.isFailure(outcome.exit))
      if (Exit.isFailure(outcome.exit)) {
        assert.strictEqual(Result.getOrUndefined(Cause.findDefect(outcome.exit.cause)), defect)
      }
    })
  )

  it.effect("[COV-1] [P0] a request retains its close exit and survives its creator scheduler", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      const observers = yield* Scope.make()
      const tasks: Array<() => void> = []
      let schedulerClosed = false
      const scheduler: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: () => false,
        makeDispatcher: () => ({
          scheduleTask: (task) => { if (!schedulerClosed) tasks.push(task) },
          flush: () => { while (!schedulerClosed && tasks.length > 0) tasks.shift()?.() },
        }),
      }
      const requestedExit = Exit.fail("owner-exit")
      let finalizerExit: Option.Option<Exit.Exit<unknown, unknown>> = Option.none()
      yield* Scope.addFinalizerExit(owner, (exit) => Effect.sync(() => { finalizerExit = Option.some(exit) }))
      const closer = yield* Effect.provideService(
        Scope.provide(makeOwnerCloseRequest(owner, requestedExit), supervisor),
        Scheduler.Scheduler,
        scheduler
      )
      schedulerClosed = true
      tasks.length = 0
      const request = yield* Effect.forkIn(closer.request, observers, { startImmediately: true })
      const returned = yield* eventually(Effect.sync(() => request.pollUnsafe() !== undefined))
      const acknowledgement = yield* Fiber.join(request)
      const outcome = yield* closer.completion
      yield* Scope.close(supervisor, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(returned)
      assert.strictEqual(acknowledgement, "accepted")
      assert.isTrue(outcome.claimed)
      assert.isTrue(Exit.isSuccess(outcome.exit))
      assert.isTrue(Option.isSome(finalizerExit))
      if (Option.isSome(finalizerExit)) assert.strictEqual(finalizerExit.value, requestedExit)
    })
  )

  it.effect("[COV-1] [P0] owner-close completion waits for the worker's child cleanup", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      const observers = yield* Scope.make()
      const childEntered = yield* Deferred.make<void>()
      const cleanupEntered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      yield* Scope.addFinalizer(owner, Effect.gen(function* () {
        yield* Effect.forkChild(Effect.onInterrupt(
          Effect.andThen(Deferred.done(childEntered, Exit.void), Effect.never),
          () => Effect.andThen(Deferred.done(cleanupEntered, Exit.void), Deferred.await(release))
        ), { startImmediately: true })
        yield* Deferred.await(childEntered)
      }))
      const closer = yield* Scope.provide(makeOwnerCloseRequest(owner), supervisor)
      const acknowledgement = yield* closer.request
      const completion = yield* Effect.forkIn(closer.completion, observers, { startImmediately: true })
      const childCleaning = yield* waitForStartupLatch(cleanupEntered)
      yield* settle
      const completionPending = completion.pollUnsafe() === undefined
      yield* Deferred.done(release, Exit.void)
      const outcome = yield* Fiber.join(completion)
      yield* Scope.close(supervisor, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.strictEqual(acknowledgement, "accepted")
      assert.isTrue(childCleaning)
      assert.isTrue(completionPending)
      assert.isTrue(outcome.claimed)
      assert.isTrue(Exit.isSuccess(outcome.exit))
    })
  )

  it.effect("[COV-1] [P0] owner-close completion records supervisor interruption", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      const observers = yield* Scope.make()
      const cleanupEntered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      yield* Scope.addFinalizer(owner, Effect.andThen(
        Deferred.done(cleanupEntered, Exit.void),
        Deferred.await(release)
      ))
      const closer = yield* Scope.provide(makeOwnerCloseRequest(owner), supervisor)
      const acknowledgement = yield* closer.request
      const cleaning = yield* waitForStartupLatch(cleanupEntered)
      const completion = yield* Effect.forkIn(closer.completion, observers, { startImmediately: true })
      const closing = yield* Effect.forkIn(Scope.close(supervisor, Exit.void), observers, { startImmediately: true })
      yield* settle
      const closingPending = closing.pollUnsafe() === undefined
      const completionPending = completion.pollUnsafe() === undefined
      yield* Deferred.done(release, Exit.void)
      const outcome = yield* Fiber.join(completion)
      yield* Fiber.join(closing)
      yield* Scope.close(observers, Exit.void)

      assert.strictEqual(acknowledgement, "accepted")
      assert.isTrue(cleaning)
      assert.isTrue(closingPending)
      assert.isTrue(completionPending)
      assert.isTrue(outcome.claimed)
      assert.isTrue(Exit.isFailure(outcome.exit))
      if (Exit.isFailure(outcome.exit)) assert.isTrue(Cause.hasInterrupts(outcome.exit.cause))
    })
  )

  it.effect("[COV-1] [P0] supervisor closure waits for accepted cleanup and retains defects", () =>
    Effect.forEach([false, true], (defective) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      const observers = yield* Scope.make()
      const closer = yield* Scope.provide(makeOwnerCloseRequest(owner), supervisor)
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const defect = new Error("supervised cleanup defect")
      yield* Scope.provide(Effect.addFinalizer(() => Effect.gen(function* () {
        yield* Deferred.done(entered, Exit.void)
        yield* Deferred.await(release)
        if (defective) return yield* Effect.die(defect)
      })), owner)
      const acknowledgement = yield* closer.request
      const started = yield* waitForStartupLatch(entered)
      const closing = yield* Effect.forkIn(Scope.close(supervisor, Exit.void), observers, { startImmediately: true })
      yield* settle
      const closingPending = closing.pollUnsafe() === undefined
      yield* Deferred.done(release, Exit.void)
      const outcome = yield* closer.completion
      yield* Fiber.join(closing)
      yield* Scope.close(observers, Exit.void)

      assert.strictEqual(acknowledgement, "accepted")
      assert.isTrue(started)
      assert.isTrue(closingPending)
      assert.isTrue(outcome.claimed)
      if (defective) {
        assert.isTrue(Exit.isFailure(outcome.exit))
        if (Exit.isFailure(outcome.exit)) {
          assert.strictEqual(Result.getOrUndefined(Cause.findDefect(outcome.exit.cause)), defect)
        }
      } else {
        assert.isTrue(Exit.isSuccess(outcome.exit) ||
          (Exit.isFailure(outcome.exit) && Cause.hasInterrupts(outcome.exit.cause)))
      }
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] closing an empty owner still records its claimant", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      const closer = yield* Scope.provide(makeOwnerCloseRequest(owner), supervisor)
      const acknowledged = yield* closer.request
      const outcome = yield* closer.completion
      yield* Scope.close(supervisor, Exit.void)

      assert.strictEqual(acknowledged, "accepted")
      assert.isTrue(outcome.claimed)
      assert.isTrue(Exit.isSuccess(outcome.exit))
    })
  )

  it.effect("[COV-1] [P0] closed supervisors and owners produce distinct results", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const supervisor = yield* Scope.make()
      yield* Scope.close(supervisor, Exit.void)
      const unavailable = yield* Scope.provide(makeOwnerCloseRequest(owner), supervisor)
      const unavailableRequest = yield* unavailable.request
      const unavailableExit = yield* unavailable.completion
      const laterSupervisor = yield* Scope.make()
      const laterUnavailable = yield* Scope.provide(makeOwnerCloseRequest(owner), laterSupervisor)
      yield* Scope.close(laterSupervisor, Exit.void)
      const laterRequest = yield* laterUnavailable.request
      const laterExit = yield* laterUnavailable.completion
      const openSupervisor = yield* Scope.make()
      yield* Scope.close(owner, Exit.void)
      const alreadyClosed = yield* Scope.provide(makeOwnerCloseRequest(owner), openSupervisor)
      const accepted = yield* alreadyClosed.request
      const closedExit = yield* alreadyClosed.completion
      yield* Scope.close(openSupervisor, Exit.void)

      assert.strictEqual(unavailableRequest, "unavailable")
      assert.isFalse(unavailableExit.claimed)
      assert.isTrue(Exit.isFailure(unavailableExit.exit))
      assert.strictEqual(laterRequest, "unavailable")
      assert.isFalse(laterExit.claimed)
      assert.isTrue(Exit.isFailure(laterExit.exit))
      assert.strictEqual(accepted, "accepted")
      assert.isFalse(closedExit.claimed)
      assert.isTrue(Exit.isSuccess(closedExit.exit))
    })
  )
})

describe("COV-1 actor construction registration", () => {
  it.effect.each([
    { policy: "startup-first", phase: "inspection" },
    { policy: "startup-first", phase: "write" },
    { policy: "resource-first", phase: "inspection" },
    { policy: "resource-first", phase: "write" },
  ] as const)("[COV-1] [P0] legacy registry with $policy cleanup and a held $phase", ({ policy, phase }) =>
    Effect.gen(function* () {
      const scope = yield* Effect.scope
      const owner = yield* Scope.fork(scope)
      const held = yield* Deferred.make<void>()
      const resume = yield* Deferred.make<void>()
      const snapshot = yield* Deferred.make<Option.Option<ActorRefModule.ActorRefBase>>()
      const resumeSnapshot = yield* Deferred.make<void>()
      const key = "legacy-child"
      const hold = Effect.andThen(Deferred.succeed(held, undefined), Deferred.await(resume))
      const parent = yield* Scope.provide(createActor(makeActorLogic(counterMembers), {
        inspect: (event) => phase === "inspection" &&
            event.type === "@xstate.actor" && event.actorRef.id === "child"
          ? hold
          : Effect.void,
      }), owner)

      // This legacy registry slot never checks the child's registration guard.
      let registered = Option.none<ActorRefModule.ActorRefBase>()
      let writes = 0
      const set = parent.system._set
      const get = parent.system.get
      const unregister = parent.system.unregister
      const setMock = vi.spyOn(parent.system, "_set").mockImplementation((id, ref) =>
        id !== key ? set(id, ref) : Effect.gen(function* () {
          writes += 1
          if (phase === "write" && ref.id === "child") yield* hold
          registered = Option.some(ref)
        }))
      const getMock = vi.spyOn(parent.system, "get").mockImplementation((id) =>
        id === key ? Effect.sync(() => registered) : get(id))
      const unregisterMock = vi.spyOn(parent.system, "unregister").mockImplementation((ref) =>
        Effect.andThen(unregister(ref), Effect.sync(() => {
          if (Option.exists(registered, (current) => current === ref)) registered = Option.none()
        })))
      yield* Effect.addFinalizer(() => Effect.sync(() => {
        setMock.mockRestore()
        getMock.mockRestore()
        unregisterMock.mockRestore()
      }))

      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: policy,
        getInitialSnapshot: () => Effect.gen(function* () {
          yield* Deferred.succeed(snapshot, yield* parent.system.get(key))
          yield* Deferred.await(resumeSnapshot)
          return yield* counterMembers.getInitialSnapshot(undefined)
        }),
      })
      const creating = yield* Effect.forkChild(createActor(logic, {
        parent,
        id: "child",
        systemId: key,
      }), { startImmediately: true })
      yield* Deferred.await(held)
      yield* Scope.close(owner, Exit.void)
      const afterClose = yield* parent.system.get(key)
      yield* Deferred.succeed(resume, undefined)
      const atSnapshot = yield* Deferred.await(snapshot)
      const childWrites = writes
      const replacement = yield* createActor(makeActorLogic(counterMembers), { parent, systemId: key })
      yield* Deferred.succeed(resumeSnapshot, undefined)
      const original = yield* Fiber.join(creating)
      const afterCreation = yield* parent.system.get(key)

      assert.isTrue(Option.isNone(afterClose))
      assert.isTrue(Option.isNone(atSnapshot), "the legacy slot is empty when the snapshot starts")
      assert.strictEqual(childWrites, phase === "inspection" ? 0 : 1)
      assert.strictEqual((yield* original.getSnapshot).count, 0)
      assert.isTrue(Option.exists(afterCreation, (ref) => ref === replacement))
    }))

  it.effect("[COV-1] [P0] owner closure revokes construction registration before held work resumes", () =>
    Effect.forEach(["startup-first", "resource-first"] as const, (policy) =>
      Effect.forEach(["inspection", "snapshot"] as const, (phase) => Effect.gen(function* () {
        const owner = yield* Scope.make()
        const observers = yield* Scope.make()
        const replacementOwner = yield* Scope.make()
        const inspected = yield* Deferred.make<ActorRefModule.ActorRefBase>()
        const inspectionRelease = yield* Deferred.make<void>()
        const snapshotEntered = yield* Deferred.make<void>()
        const snapshotRelease = yield* Deferred.make<void>()
        const key = "construction-registration"
        const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
          ...counterMembers,
          startupCleanupOrder: policy,
          getInitialSnapshot: () => Effect.andThen(
            Deferred.succeed(snapshotEntered, undefined),
            Effect.andThen(Deferred.await(snapshotRelease), counterMembers.getInitialSnapshot(undefined))
          ),
        })
        const creating = yield* Effect.forkIn(Scope.provide(createActor(logic, {
          systemId: key,
          inspect: (event) => event.type === "@xstate.actor"
            ? Effect.andThen(
              Deferred.succeed(inspected, event.actorRef),
              phase === "inspection" ? Deferred.await(inspectionRelease) : Effect.void
            )
            : Effect.void,
        }), owner), observers, { startImmediately: true })
        const original = yield* Deferred.await(inspected)
        if (!ActorClass.isActor(original)) return yield* Effect.die("inspection did not receive an actor")
        if (phase === "snapshot") yield* Deferred.await(snapshotEntered)
        const beforeClose = yield* original.system.get(key)
        yield* Scope.close(owner, Exit.void)
        const afterClose = yield* original.system.get(key)
        const replacementExit = yield* Effect.exit(Scope.provide(createActor(makeActorLogic(counterMembers), {
          parent: original,
          systemId: key,
        }), replacementOwner))
        if (phase === "inspection") {
          yield* Deferred.succeed(inspectionRelease, undefined)
        }
        const reachedSnapshot = yield* waitForStartupLatch(snapshotEntered)
        const whileHeld = yield* original.system.get(key)
        yield* Deferred.succeed(snapshotRelease, undefined)
        const originalExit = yield* Fiber.await(creating)
        const afterResumption = yield* original.system.get(key)
        yield* Scope.close(replacementOwner, Exit.void)
        yield* Scope.close(observers, Exit.void)

        assert.strictEqual(Option.isSome(beforeClose), phase === "snapshot", `${policy} ${phase}: initial registration`)
        assert.isTrue(reachedSnapshot, `${policy} ${phase}: snapshot resumes`)
        assert.isTrue(Option.isNone(afterClose), `${policy} ${phase}: revoked at closure`)
        assert.isTrue(Exit.isSuccess(replacementExit), `${policy} ${phase}: replacement can reuse ID`)
        if (Exit.isSuccess(replacementExit)) {
          assert.isTrue(Option.exists(whileHeld, (ref) => ref === replacementExit.value))
          assert.isTrue(Option.exists(afterResumption, (ref) => ref === replacementExit.value))
        }
        assert.isTrue(Exit.isSuccess(originalExit), `${policy} ${phase}: creation retains its closed-owner outcome`)
      }), { discard: true }), { discard: true }))

  it.effect("[COV-1] [P0] interrupting creation removes its registration while the owner stays open", () =>
    Effect.forEach(["startup-first", "resource-first"] as const, (policy) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const inspected = yield* Deferred.make<ActorRefModule.ActorRefBase>()
      const snapshotEntered = yield* Deferred.make<void>()
      const snapshotRelease = yield* Deferred.make<void>()
      const key = "interrupted-construction"
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: policy,
        getInitialSnapshot: () => Effect.andThen(
          Deferred.succeed(snapshotEntered, undefined),
          Effect.andThen(Deferred.await(snapshotRelease), counterMembers.getInitialSnapshot(undefined))
        ),
      })
      const creating = yield* Effect.forkIn(Scope.provide(createActor(logic, {
        systemId: key,
        inspect: (event) => event.type === "@xstate.actor"
          ? Effect.asVoid(Deferred.succeed(inspected, event.actorRef))
          : Effect.void,
      }), owner), observers, { startImmediately: true })
      const original = yield* Deferred.await(inspected)
      if (!ActorClass.isActor(original)) return yield* Effect.die("inspection did not receive an actor")
      yield* Deferred.await(snapshotEntered)
      const beforeInterruption = yield* original.system.get(key)
      yield* Fiber.interrupt(creating)
      const interrupted = yield* Fiber.await(creating)
      const afterInterruption = yield* original.system.get(key)
      const replacementExit = yield* Effect.exit(Scope.provide(createActor(makeActorLogic(counterMembers), {
        parent: original,
        systemId: key,
      }), observers))
      const afterReplacement = yield* original.system.get(key)
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(Option.exists(beforeInterruption, (ref) => ref === original))
      assert.isTrue(Exit.isFailure(interrupted) && Cause.hasInterruptsOnly(interrupted.cause))
      assert.isTrue(Option.isNone(afterInterruption), policy)
      assert.isTrue(Exit.isSuccess(replacementExit), `${policy}: replacement can reuse ID`)
      if (Exit.isSuccess(replacementExit)) {
        assert.isTrue(Option.exists(afterReplacement, (ref) => ref === replacementExit.value))
      }
    }), { discard: true }))
})

describe("COV-1 invoked actor resource ownership", () => {
  it.effect.each([
    { scenario: "independent work", constrained: false, exitWhileWaiting: false, expectedPeak: 2 },
    { scenario: "shared permit handoff", constrained: true, exitWhileWaiting: false, expectedPeak: 1 },
    { scenario: "state exit with a held permit", constrained: true, exitWhileWaiting: true, expectedPeak: 1 },
  ])("[COV-1] invoked resources release after $scenario", ({ constrained, exitWhileWaiting, expectedPeak }) =>
    Effect.gen(function* () {
      const SharedPermit = Context.Service<Semaphore.Semaphore>("COV-1/SharedPermit")
      const permit = yield* Semaphore.make(1)
      const firstEntered = yield* Deferred.make<void>()
      const secondReady = yield* Deferred.make<void>()
      const secondEntered = yield* Deferred.make<void>()
      const releaseFirst = yield* Deferred.make<void>()
      const releases: Array<string> = []
      let active = 0
      let peak = 0
      let secondInterrupted = false
      const work = (id: string, entered: Deferred.Deferred<void>, hold: Effect.Effect<void>) => {
        const resource = Effect.acquireUseRelease(
          Effect.sync(() => {
            active += 1
            peak = Math.max(active, peak)
          }),
          () => Effect.andThen(Deferred.succeed(entered, undefined), hold),
          () => Effect.sync(() => {
            active -= 1
            releases.push(id)
          })
        )
        const run = Effect.gen(function* () {
          if (id === "second") {
            yield* Deferred.await(firstEntered)
            yield* Deferred.succeed(secondReady, undefined)
          }
          if (constrained) {
            const shared = yield* SharedPermit
            return yield* shared.withPermit(resource)
          }
          return yield* resource
        })
        return fromEffect(() => id === "second"
          ? Effect.onInterrupt(run, () => Effect.sync(() => { secondInterrupted = true }))
          : run)
      }
      const holder = { id: "first", src: work("first", firstEntered, Deferred.await(releaseFirst)) }
      const waiter = { id: "second", src: work("second", secondEntered, Effect.never) }
      const machine = createMachine({
        initial: "work",
        states: {
          work: {
            // Stop the waiter while the holder still has the permit.
            invoke: exitWhileWaiting ? [waiter, holder] : [holder, waiter],
            on: { LEAVE: "idle" },
          },
          idle: {},
        },
      })
      const actor = yield* Effect.provideService(createActor(machine), SharedPermit, permit)
      yield* actor.start
      yield* Deferred.await(firstEntered)
      yield* Deferred.await(secondReady)
      if (constrained) {
        assert.isFalse(yield* Deferred.isDone(secondEntered), "the second child waits for the shared permit")
        if (!exitWhileWaiting) yield* Deferred.succeed(releaseFirst, undefined)
      }
      if (!exitWhileWaiting) yield* Deferred.await(secondEntered)
      assert.strictEqual(peak, expectedPeak)
      assert.strictEqual(active, expectedPeak)

      yield* actor.send({ type: "LEAVE" })
      assert.strictEqual(active, 0)
      assert.isTrue(secondInterrupted)
      assert.strictEqual(yield* Deferred.isDone(secondEntered), !exitWhileWaiting)
      assert.sameMembers(releases, exitWhileWaiting ? ["first"] : ["first", "second"])
      assert.isTrue(Option.isSome(yield* permit.withPermitsIfAvailable(1)(Effect.void)))
    }))

  it.effect("[COV-1] [P0] stop waits for a held action and then for invoked Effect cleanup", () =>
    Effect.gen(function* () {
      const actionEntered = yield* Deferred.make<void>()
      const releaseAction = yield* Deferred.make<void>()
      const invocationEntered = yield* Deferred.make<void>()
      const cleanupEntered = yield* Deferred.make<void>()
      const releaseCleanup = yield* Deferred.make<void>()
      const cleanupFinished = yield* Deferred.make<void>()
      const invoked = fromEffect(() => Effect.onInterrupt(
        Effect.andThen(Deferred.succeed(invocationEntered, undefined), Effect.never),
        () => Effect.gen(function* () {
          yield* Deferred.succeed(cleanupEntered, undefined)
          yield* Deferred.await(releaseCleanup)
          yield* Deferred.succeed(cleanupFinished, undefined)
        })
      ))
      const parent = yield* createActor(createMachine({
        context: { committed: false },
        initial: "working",
        states: {
          working: {
            invoke: { src: invoked },
            on: {
              HOLD: {
                actions: [
                  () => Effect.andThen(Deferred.succeed(actionEntered, undefined), Deferred.await(releaseAction)),
                  assign({ committed: true }),
                ],
              },
            },
          },
        },
      }))
      yield* parent.start
      const invokedBeforeAction = yield* waitForStartupLatch(invocationEntered)
      const sending = yield* Effect.forkChild(parent.send({ type: "HOLD" }), { startImmediately: true })
      const reachedAction = yield* waitForStartupLatch(actionEntered)
      const stopping = yield* Effect.forkChild(parent.stop, { startImmediately: true })
      const stoppedBeforeAction = yield* eventually(Effect.sync(() => stopping.pollUnsafe() !== undefined))
      const interruptedBeforeAction = yield* Deferred.isDone(cleanupEntered)

      yield* Deferred.succeed(releaseAction, undefined)
      const reachedCleanup = yield* waitForStartupLatch(cleanupEntered)
      const stoppedBeforeCleanup = yield* eventually(Effect.sync(() => stopping.pollUnsafe() !== undefined))
      yield* Deferred.succeed(releaseCleanup, undefined)
      yield* Fiber.join(stopping)
      const finishedAtStop = yield* Deferred.isDone(cleanupFinished)
      yield* Fiber.join(sending)

      assert.isTrue(invokedBeforeAction)
      assert.isTrue(reachedAction)
      assert.isFalse(stoppedBeforeAction)
      assert.isFalse(interruptedBeforeAction)
      assert.isTrue(reachedCleanup)
      assert.isFalse(stoppedBeforeCleanup)
      assert.isTrue(finishedAtStop)
      const snapshot = yield* parent.getSnapshot
      assert.strictEqual(snapshot.status, "stopped")
      assert.isTrue(snapshot.context.committed)
    })
  )
})

describe("COV-1 actor-owned startup", () => {
  it.effect("[COV-1] [P0] a supervised owner close preserves the selected cleanup order", () =>
    Effect.forEach(["startup-first", "resource-first"] as const, (startupCleanupOrder) =>
      Effect.gen(function* () {
        const owner = yield* Scope.make()
        const supervisor = yield* Scope.make()
        const observers = yield* Scope.make()
        const closeRequested = yield* Deferred.make<void>()
        const startupEntered = yield* Deferred.make<void>()
        const requestClose = yield* Deferred.make<void>()
        const interruptEntered = yield* Deferred.make<void>()
        const interruptRelease = yield* Deferred.make<void>()
        const resourceClosed = yield* Deferred.make<void>()
        const order: Array<string> = []
        const closing = yield* Effect.forkIn(
          Effect.andThen(Deferred.await(closeRequested), Scope.close(owner, Exit.void)),
          supervisor,
          { startImmediately: true }
        )
        const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
          ...counterMembers,
          startupCleanupOrder,
          start: () => Effect.gen(function* () {
            yield* Effect.addFinalizer(() => Effect.gen(function* () {
              order.push("resource")
              yield* Deferred.succeed(resourceClosed, undefined)
            }))
            return yield* Effect.onInterrupt(
              Effect.gen(function* () {
                yield* Deferred.succeed(startupEntered, undefined)
                yield* Deferred.await(requestClose)
                yield* Deferred.succeed(closeRequested, undefined)
                return yield* Effect.never
              }),
              () => Effect.gen(function* () {
                order.push("interrupt-enter")
                yield* Deferred.succeed(interruptEntered, undefined)
                yield* Deferred.await(interruptRelease)
                order.push("interrupt-exit")
              })
            )
          }),
        })
        const actor = yield* Scope.provide(createActor(logic, { systemId: "supervised-owner-close" }), owner)
        const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
        const started = yield* waitForStartupLatch(startupEntered)
        const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
        yield* settle
        const waitingForStartup = starting.pollUnsafe() === undefined && sending.pollUnsafe() === undefined
        yield* Deferred.succeed(requestClose, undefined)
        const interrupted = yield* waitForStartupLatch(interruptEntered)
        if (startupCleanupOrder === "resource-first") {
          yield* eventually(Deferred.isDone(resourceClosed))
        }
        yield* settle
        const resourceBeforeRelease = yield* Deferred.isDone(resourceClosed)
        const waitingForCleanup = closing.pollUnsafe() === undefined && starting.pollUnsafe() === undefined &&
          sending.pollUnsafe() === undefined
        yield* Deferred.succeed(interruptRelease, undefined)
        const returned = yield* eventually(Effect.sync(() =>
          closing.pollUnsafe() !== undefined && starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined))
        const results = [closing.pollUnsafe(), starting.pollUnsafe(), sending.pollUnsafe()]
        const registered = yield* actor.system.get("supervised-owner-close")
        if (returned) {
          yield* Scope.close(supervisor, Exit.void)
          yield* Scope.close(observers, Exit.void)
        }

        assert.isTrue(started)
        assert.isTrue(waitingForStartup)
        assert.isTrue(interrupted)
        assert.isTrue(waitingForCleanup)
        assert.strictEqual(resourceBeforeRelease, startupCleanupOrder === "resource-first")
        assert.isTrue(returned)
        assert.isTrue(results.every((result) => result !== undefined && Exit.isSuccess(result)))
        assert.isTrue(Option.isNone(registered))
        if (startupCleanupOrder === "startup-first") {
          assert.deepStrictEqual(order, ["interrupt-enter", "interrupt-exit", "resource"])
        } else {
          assert.isBelow(order.indexOf("resource"), order.indexOf("interrupt-exit"))
        }
      }), { discard: true })
  )

  it.effect("[COV-1] [P0] AC-1 interrupting a startup caller leaves the actor able to process a queued event", () =>
    Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const starts = { count: 0 }
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          starts.count += 1
          yield* Deferred.succeed(entered, undefined)
          yield* Deferred.await(release)
        }),
      })
      const actor = yield* createActor(logic)
      yield* actor.send({ type: "INC" })
      const caller = yield* Effect.forkChild(actor.start, { startImmediately: true })
      assert.isTrue(yield* waitForStartupLatch(entered), "custom startup reached its latch")
      yield* Fiber.interrupt(caller)
      yield* Deferred.succeed(release, undefined)
      const delivered = yield* eventually(Effect.map(actor.getSnapshot, (snapshot) => snapshot.count === 1))
      const exit = caller.pollUnsafe()
      yield* actor.stop

      assert.isTrue(delivered, "the actor processes the message after its caller is interrupted")
      assert.strictEqual(starts.count, 1)
      assert.isTrue(exit !== undefined && Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause))
    })
  )

  it.effect("[COV-1] [P0] AC-2 concurrent starts wait for one startup and preserve queued event order", () =>
    Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const starts = { count: 0 }
      const observed: Array<number> = []
      type Ordered = { readonly type: "INC"; readonly sequence: number }
      const logic = makeActorLogic<CountSnapshot, Ordered, unknown>({
        ...counterMembers,
        transition: (snapshot, event) => Effect.sync(() => {
          observed.push(event.sequence)
          return { ...snapshot, count: snapshot.count + 1 }
        }),
        start: () => Effect.gen(function* () {
          starts.count += 1
          yield* Deferred.succeed(entered, undefined)
          yield* Deferred.await(release)
        }),
      })
      const actor = yield* createActor(logic)
      yield* actor.send({ type: "INC", sequence: 1 })
      yield* actor.send({ type: "INC", sequence: 2 })
      const first = yield* Effect.forkChild(actor.start, { startImmediately: true })
      assert.isTrue(yield* waitForStartupLatch(entered), "the first start reached its latch")
      const second = yield* Effect.forkChild(actor.start, { startImmediately: true })
      yield* settle
      const secondWaited = second.pollUnsafe() === undefined
      yield* Deferred.succeed(release, undefined)
      const bothReturned = yield* eventually(Effect.sync(() => first.pollUnsafe() !== undefined && second.pollUnsafe() !== undefined))
      const order = [...observed]
      yield* actor.stop

      assert.isTrue(secondWaited, "the second external start waits for startup")
      assert.isTrue(bothReturned, "both starts return after startup")
      assert.strictEqual(starts.count, 1)
      assert.deepStrictEqual(order, [1, 2])
    })
  )

  it.effect("[COV-1] [P0] interrupting one of two starts leaves the other waiting for delivery", () =>
    Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      let starts = 0
      const actor = yield* createActor(makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          starts += 1
          yield* Deferred.succeed(entered, undefined)
          yield* Deferred.await(release)
        }),
      }))
      yield* actor.send({ type: "INC" })
      const first = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(entered)
      const second = yield* Effect.forkChild(actor.start, { startImmediately: true })
      yield* Fiber.interrupt(first)
      yield* settle
      const secondWaited = second.pollUnsafe() === undefined
      yield* Deferred.succeed(release, undefined)
      const completed = yield* eventually(Effect.sync(() => second.pollUnsafe() !== undefined))
      const count = (yield* actor.getSnapshot).count
      const firstExit = yield* Fiber.await(first)
      yield* actor.stop
      yield* Fiber.interrupt(second)

      assert.isTrue(reachedStartup)
      assert.isTrue(secondWaited)
      assert.isTrue(completed)
      assert.strictEqual(starts, 1)
      assert.strictEqual(count, 1, "the remaining caller waits for the queued event")
      assert.isTrue(Exit.isFailure(firstExit) && Cause.hasInterruptsOnly(firstExit.cause))
    })
  )

  it.effect("[COV-1] [P0] a claimed overlapping start preserves the startup interruption", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const tasks: Array<() => void> = []
      let secondEntered = false
      const scheduler: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: () => true,
        makeDispatcher: () => ({
          scheduleTask: (task) => { tasks.push(task) },
          flush: () => {
            for (let step = 0; step < 1000; step++) {
              const task = tasks.shift()
              if (task === undefined) {
                return
              }
              task()
            }
          },
        }),
      }
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          yield* Deferred.succeed(entered, undefined)
          yield* Deferred.await(release)
          return yield* Effect.interrupt
        }),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      const first = yield* Effect.forkIn(actor.start, owner)
      const reachedStartup = yield* waitForStartupLatch(entered)
      const second = yield* Effect.forkIn(
        Effect.provideService(
          Effect.andThen(Effect.sync(() => { secondEntered = true }), actor.start),
          Scheduler.Scheduler,
          scheduler
        ),
        owner
      )
      let waitingBeforeRelease = false
      for (let step = 0; step < 1000; step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
        if (secondEntered && tasks.length === 0 && second.pollUnsafe() === undefined) {
          waitingBeforeRelease = true
          break
        }
      }
      const enteredBeforeRelease = secondEntered
      yield* Deferred.succeed(release, undefined)
      const firstExit = yield* Fiber.await(first)
      for (let step = 0; step < 1000 && second.pollUnsafe() === undefined; step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const secondExit = second.pollUnsafe()
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(reachedStartup)
      assert.isTrue(enteredBeforeRelease, "the second caller enters while startup is pending")
      assert.isTrue(waitingBeforeRelease, "the caller reached the startup wait before release")
      assert.isTrue(Exit.isFailure(firstExit) && Cause.hasInterruptsOnly(firstExit.cause))
      assert.isTrue(
        secondExit !== undefined && Exit.isFailure(secondExit) && Cause.hasInterruptsOnly(secondExit.cause),
        "the overlapping caller receives the original interruption"
      )
    })
  )

  it.effect("[COV-1] [P0] a repeated start returns while a later macrostep is blocked", () =>
    Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const logic = makeActorLogic<CountSnapshot, { readonly type: "GO" }, unknown>({
        ...counterMembers,
        transition: (snapshot, event: EventObject) => event.type === "GO"
          ? Effect.as(Effect.andThen(Deferred.succeed(entered, undefined), Deferred.await(release)), snapshot)
          : Effect.succeed(snapshot),
      })
      const actor = yield* createActor(logic)
      yield* actor.start
      const sending = yield* Effect.forkChild(actor.send({ type: "GO" }), { startImmediately: true })
      const enteredMacrostep = yield* waitForStartupLatch(entered)
      const restarting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      yield* settle
      const returnedBeforeRelease = restarting.pollUnsafe() !== undefined
      yield* Deferred.succeed(release, undefined)
      yield* Fiber.await(sending)
      yield* Fiber.await(restarting)
      yield* actor.stop

      assert.isTrue(enteredMacrostep)
      assert.isTrue(returnedBeforeRelease, "a completed startup is a no-op")
    })
  )

  it.effect("[COV-1] [P0] starts that overlap the initial mailbox barrier wait for queued delivery", () =>
    Effect.gen(function* () {
      const startEntered = yield* Deferred.make<void>()
      const startRelease = yield* Deferred.make<void>()
      const eventEntered = yield* Deferred.make<void>()
      const eventRelease = yield* Deferred.make<void>()
      const logic = makeActorLogic<CountSnapshot, { readonly type: "GO" }, unknown>({
        ...counterMembers,
        start: () => Effect.andThen(Deferred.succeed(startEntered, undefined), Deferred.await(startRelease)),
        transition: (snapshot, event: EventObject) => event.type === "GO"
          ? Effect.as(Effect.andThen(Deferred.succeed(eventEntered, undefined), Deferred.await(eventRelease)), snapshot)
          : Effect.succeed(snapshot),
      })
      const actor = yield* createActor(logic)
      yield* actor.send({ type: "GO" })
      const first = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(startEntered)
      const second = yield* Effect.forkChild(actor.start, { startImmediately: true })
      yield* Deferred.succeed(startRelease, undefined)
      const reachedEvent = yield* waitForStartupLatch(eventEntered)
      const third = yield* Effect.forkChild(actor.start, { startImmediately: true })
      yield* settle
      const allWaited = [first, second, third].every((fiber) => fiber.pollUnsafe() === undefined)
      yield* Fiber.interrupt(first)
      yield* Deferred.succeed(eventRelease, undefined)
      const remainingReturned = yield* eventually(Effect.sync(() => second.pollUnsafe() !== undefined && third.pollUnsafe() !== undefined))
      yield* Fiber.interrupt(second)
      yield* Fiber.interrupt(third)
      yield* actor.stop

      assert.isTrue(reachedStartup)
      assert.isTrue(reachedEvent)
      assert.isTrue(allWaited, "all external starts wait for the initial queued event")
      assert.isTrue(remainingReturned, "the barrier survives interruption of its first caller")
    })
  )

  it.effect("[COV-1] [P0] an initial barrier waits for an intervening stop and cleanup", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const eventEntered = yield* Deferred.make<void>()
      const eventRelease = yield* Deferred.make<void>()
      const cleanupEntered = yield* Deferred.make<void>()
      const cleanupRelease = yield* Deferred.make<void>()
      const tasks: Array<() => void> = []
      let callerId: number | undefined
      const scheduler: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: (fiber) => {
          callerId ??= fiber.id
          return fiber.id === callerId
        },
        makeDispatcher: () => ({
          scheduleTask: (task) => { tasks.push(task) },
          flush: () => {
            for (let step = 0; step < 1000; step++) {
              const task = tasks.shift()
              if (task === undefined) {
                return
              }
              task()
            }
          },
        }),
      }
      const logic = makeActorLogic<CountSnapshot, { readonly type: "GO" }, unknown>({
        ...counterMembers,
        transition: (snapshot, event: EventObject) => {
          if (event.type === "GO") {
            return Effect.as(Effect.andThen(Deferred.succeed(eventEntered, undefined), Deferred.await(eventRelease)), snapshot)
          }
          const stopped: CountSnapshot = { ...snapshot, status: "stopped" }
          return Effect.succeed(event.type === "xstate.stop" ? stopped : snapshot)
        },
        start: () => Effect.addFinalizer(() =>
          Effect.andThen(Deferred.succeed(cleanupEntered, undefined), Deferred.await(cleanupRelease))),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      yield* actor.send({ type: "GO" })
      const starting = yield* Effect.forkIn(
        Effect.provideService(actor.start, Scheduler.Scheduler, scheduler),
        owner,
        { startImmediately: true }
      )
      for (let step = 0; step < 1000 && !(yield* Deferred.isDone(eventEntered)); step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const reachedEvent = yield* Deferred.isDone(eventEntered)
      yield* settle
      const stopping = yield* Effect.forkChild(actor.stop, { startImmediately: true })
      yield* settle
      for (let step = 0; step < 1000; step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const waitedForEvent = starting.pollUnsafe() === undefined && stopping.pollUnsafe() === undefined
      yield* Deferred.succeed(eventRelease, undefined)
      const reachedCleanup = yield* waitForStartupLatch(cleanupEntered)
      const waitedForCleanup = starting.pollUnsafe() === undefined && stopping.pollUnsafe() === undefined
      yield* Deferred.succeed(cleanupRelease, undefined)
      for (let step = 0; step < 1000 && starting.pollUnsafe() === undefined; step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const startExit = yield* Fiber.await(starting)
      yield* Fiber.await(stopping)
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(reachedEvent)
      assert.isTrue(waitedForEvent, "start and stop wait for the active macrostep")
      assert.isTrue(reachedCleanup)
      assert.isTrue(waitedForCleanup, "start and stop wait for cleanup")
      assert.isTrue(Exit.isSuccess(startExit))
    })
  )

  it.effect("[COV-1] [P0] AC-3 stopping during startup releases starts and sends before the startup latch opens", () =>
    Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const finalizers = { count: 0 }
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        transition: (snapshot, event: EventObject) => {
          const stopped: CountSnapshot = { ...snapshot, status: "stopped" }
          return Effect.succeed(event.type === "xstate.stop" ? stopped : { ...snapshot, count: snapshot.count + 1 })
        },
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.sync(() => { finalizers.count += 1 }))
          yield* Deferred.succeed(entered, undefined)
          yield* Deferred.await(release)
        }),
      })
      const actor = yield* createActor(logic, { systemId: "cov1-startup-stop" })
      const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      assert.isTrue(yield* waitForStartupLatch(entered), "startup reached its latch")
      const sending = yield* Effect.forkChild(actor.send({ type: "INC" }), { startImmediately: true })
      const stopping = yield* Effect.forkChild(actor.stop, { startImmediately: true })
      const stopReturned = yield* eventually(Effect.sync(() => stopping.pollUnsafe() !== undefined))
      const startReturned = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined))
      const sendReturned = yield* eventually(Effect.sync(() => sending.pollUnsafe() !== undefined))
      const snapshot = yield* actor.getSnapshot
      const registered = yield* actor.system.get("cov1-startup-stop")
      const cleanupCount = finalizers.count
      const startExit = starting.pollUnsafe()
      yield* Deferred.succeed(release, undefined)
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(sending)
      yield* Fiber.interrupt(stopping)

      assert.isTrue(startReturned, "stop releases the pending startup")
      assert.isTrue(startExit !== undefined && Exit.isSuccess(startExit), "external stop does not become a startup interruption")
      assert.isTrue(stopReturned, "stop returns after cleanup")
      assert.isTrue(sendReturned, "stop releases the pending send")
      assert.strictEqual(snapshot.status, "stopped")
      assert.isTrue(Option.isNone(registered), "the stopped actor unregisters")
      assert.strictEqual(cleanupCount, 1)
    })
  )

  it.effect("[COV-1] [P0] an external release preserves startup interruption cleanup order", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const startupEntered = yield* Deferred.make<void>()
      const interruptEntered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const order: Array<string> = []
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        transition: (snapshot, event: EventObject) => Effect.sync(() => {
          if (event.type === "xstate.stop") order.push("stop transition")
          return event.type === "xstate.stop" ? { ...snapshot, status: "stopped" } : snapshot
        }),
        start: () => Effect.gen(function* () {
          const lifetime = yield* Scope.Scope
          yield* Scope.addFinalizer(lifetime, Effect.gen(function* () {
            order.push("resource finalizer")
            yield* Deferred.succeed(release, undefined)
          }))
          yield* Deferred.succeed(startupEntered, undefined)
          return yield* Effect.onInterrupt(Effect.never, () => Effect.gen(function* () {
            order.push("interruption enters")
            yield* Deferred.succeed(interruptEntered, undefined)
            yield* Deferred.await(release)
            order.push("interruption exits")
          }))
        }),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(startupEntered)
      yield* settle
      const stopping = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
      const reachedInterrupt = yield* waitForStartupLatch(interruptEntered)
      yield* settle
      const beforeRelease = [...order]
      const waitedForRelease = starting.pollUnsafe() === undefined && stopping.pollUnsafe() === undefined
      yield* Deferred.succeed(release, undefined)
      const returned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && stopping.pollUnsafe() !== undefined))
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(stopping)
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(reachedStartup)
      assert.isTrue(reachedInterrupt)
      assert.isTrue(waitedForRelease)
      assert.deepStrictEqual(beforeRelease, ["interruption enters"])
      assert.isTrue(returned)
      assert.deepStrictEqual(order, [
        "interruption enters",
        "interruption exits",
        "stop transition",
        "resource finalizer",
      ])
    })
  )

  it.effect("[COV-1] [P0] owner closure interrupts startup in the selected cleanup order", () =>
    Effect.forEach(["startup-first", "resource-first"] as const, (startupCleanupOrder) =>
      Effect.gen(function* () {
        const owner = yield* Scope.make()
        const observers = yield* Scope.make()
        const entered = yield* Deferred.make<void>()
        const interrupted = yield* Deferred.make<void>()
        const releaseInterruption = yield* Deferred.make<void>()
        const resourceEntered = yield* Deferred.make<void>()
        const order: Array<string> = []
        const interruptors = new Set<number>()
        let resourceClosed = false
        let interruptionDone = false
        let earlyReturn = false
        const recordReturn = Effect.sync(() => {
          if (!resourceClosed || !interruptionDone) earlyReturn = true
        })
        const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
          ...counterMembers,
          startupCleanupOrder,
          start: () => Effect.gen(function* () {
            yield* Effect.addFinalizer(() => Effect.gen(function* () {
              order.push("resource-enter")
              yield* Deferred.succeed(resourceEntered, undefined)
              yield* Deferred.await(interrupted)
              resourceClosed = true
              order.push("resource-exit")
            }))
            return yield* Effect.onInterrupt(
              Effect.andThen(Deferred.succeed(entered, undefined), Effect.never),
              (ids) => Effect.gen(function* () {
                for (const id of ids) interruptors.add(id)
                order.push("interrupt-enter")
                yield* Deferred.succeed(interrupted, undefined)
                yield* Deferred.await(releaseInterruption)
                interruptionDone = true
                order.push("interrupt-exit")
              })
            )
          }),
        })
        const actor = yield* Scope.provide(createActor(logic, { systemId: "owner-interrupt-order" }), owner)
        const starting = yield* Effect.forkIn(Effect.ensuring(actor.start, recordReturn), observers, { startImmediately: true })
        assert.isTrue(yield* waitForStartupLatch(entered))
        const sending = yield* Effect.forkIn(Effect.ensuring(actor.send({ type: "INC" }), recordReturn), observers, {
          startImmediately: true,
        })
        yield* settle
        const closing = yield* Effect.forkIn(
          Effect.ensuring(Scope.close(owner, Exit.void), recordReturn),
          observers,
          { startImmediately: true }
        )
        const reachedInterruption = yield* eventually(Deferred.isDone(interrupted))
        if (startupCleanupOrder === "resource-first" && reachedInterruption) {
          yield* eventually(Effect.sync(() => resourceClosed))
        }
        const enteredBeforeRelease = yield* Deferred.isDone(resourceEntered)
        const closedBeforeRelease = resourceClosed
        const waitedForInterruption = closing.pollUnsafe() === undefined && starting.pollUnsafe() === undefined &&
          sending.pollUnsafe() === undefined
        if (!reachedInterruption) yield* Deferred.succeed(interrupted, undefined)
        yield* Deferred.succeed(releaseInterruption, undefined)
        const returned = yield* eventually(Effect.sync(() =>
          closing.pollUnsafe() !== undefined && starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined))
        yield* Fiber.join(closing)
        yield* Fiber.join(starting)
        yield* Fiber.join(sending)
        const registered = yield* actor.system.get("owner-interrupt-order")
        yield* Scope.close(observers, Exit.void)

        assert.isTrue(reachedInterruption, startupCleanupOrder + " interrupts before waiting for resource cleanup")
        assert.isTrue(waitedForInterruption)
        assert.strictEqual(enteredBeforeRelease, startupCleanupOrder === "resource-first")
        assert.strictEqual(closedBeforeRelease, startupCleanupOrder === "resource-first")
        assert.isTrue(returned)
        assert.isTrue(resourceClosed)
        assert.isTrue(interruptionDone)
        assert.isFalse(earlyReturn)
        assert.isTrue(interruptors.has(closing.id), "owner closure remains the interruptor")
        assert.isTrue(Option.isNone(registered))
        if (startupCleanupOrder === "startup-first") {
          assert.deepStrictEqual(order, ["interrupt-enter", "interrupt-exit", "resource-enter", "resource-exit"])
        } else {
          assert.isBelow(order.indexOf("resource-exit"), order.indexOf("interrupt-exit"))
        }
      }), { discard: true })
  )

  it.effect("[COV-1] [P0] an independent owner close preserves default interruption order", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const independent = yield* Scope.make()
      const observers = yield* Scope.make()
      const closingReady = yield* Deferred.make<Fiber.Fiber<void>>()
      const beginClose = yield* Deferred.make<void>()
      const interrupted = yield* Deferred.make<void>()
      const releaseInterruption = yield* Deferred.make<void>()
      const order: Array<string> = []
      const interruptors = new Set<number>()
      let earlyReturn = false
      const recordReturn = Effect.sync(() => {
        if (!order.includes("interrupt-exit") || !order.includes("resource")) earlyReturn = true
      })
      const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.sync(() => { order.push("resource") }))
          return yield* Effect.onInterrupt(
            Effect.gen(function* () {
              const closing = yield* Effect.forkIn(
                Effect.andThen(Deferred.await(beginClose), Scope.close(owner, Exit.void)),
                independent,
                { startImmediately: true }
              )
              yield* Deferred.succeed(closingReady, closing)
              return yield* Effect.never
            }),
            (ids) => Effect.gen(function* () {
              for (const id of ids) interruptors.add(id)
              order.push("interrupt-enter")
              yield* Deferred.succeed(interrupted, undefined)
              yield* Deferred.await(releaseInterruption)
              order.push("interrupt-exit")
            })
          )
        }),
      })
      const actor = yield* Scope.provide(createActor(logic, { systemId: "independent-owner-close" }), owner)
      const starting = yield* Effect.forkIn(Effect.ensuring(actor.start, recordReturn), observers, { startImmediately: true })
      const closing = yield* Deferred.await(closingReady)
      const sending = yield* Effect.forkIn(Effect.ensuring(actor.send({ type: "INC" }), recordReturn), observers, {
        startImmediately: true,
      })
      yield* settle
      yield* Deferred.succeed(beginClose, undefined)
      assert.isTrue(yield* waitForStartupLatch(interrupted))
      const waitedForCleanup = closing.pollUnsafe() === undefined && starting.pollUnsafe() === undefined &&
        sending.pollUnsafe() === undefined
      const heldOrder = [...order]
      yield* Deferred.succeed(releaseInterruption, undefined)
      const returned = yield* eventually(Effect.sync(() =>
        closing.pollUnsafe() !== undefined && starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined))
      yield* Fiber.join(closing)
      yield* Fiber.join(starting)
      yield* Fiber.join(sending)
      const registered = yield* actor.system.get("independent-owner-close")
      yield* Scope.close(independent, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(waitedForCleanup)
      assert.deepStrictEqual(heldOrder, ["interrupt-enter"])
      assert.isTrue(returned)
      assert.deepStrictEqual(order, ["interrupt-enter", "interrupt-exit", "resource"])
      assert.isFalse(earlyReturn)
      assert.isTrue(interruptors.has(closing.id))
      assert.isTrue(Option.isNone(registered))
    })
  )

  it.effect("[COV-1] [P0] owner-first resource cleanup releases a concurrent stop", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const started = yield* Deferred.make<void>()
      const resourceEntered = yield* Deferred.make<void>()
      const releaseResource = yield* Deferred.make<void>()
      const resourceClosed = yield* Deferred.make<void>()
      let cleaned = 0
      let interrupted = false
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        transition: (snapshot, event: EventObject) => Effect.succeed(
          event.type === "xstate.stop" ? { ...snapshot, status: "stopped" } : snapshot
        ),
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.gen(function* () {
            yield* Deferred.succeed(resourceEntered, undefined)
            yield* Deferred.await(releaseResource)
            cleaned += 1
            yield* Deferred.succeed(resourceClosed, undefined)
          }))
          yield* Deferred.succeed(started, undefined)
          return yield* Effect.onInterrupt(Effect.never, () =>
            Effect.andThen(Deferred.await(resourceClosed), Effect.sync(() => { interrupted = true })))
        }),
      })
      const actor = yield* Scope.provide(createActor(logic, { systemId: "owner-first-start" }), owner)
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      assert.isTrue(yield* waitForStartupLatch(started))
      const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
      const closing = yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
      assert.isTrue(yield* waitForStartupLatch(resourceEntered))
      const stopping = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
      yield* settle
      assert.isUndefined(closing.pollUnsafe())
      assert.isUndefined(starting.pollUnsafe())
      assert.isUndefined(sending.pollUnsafe())
      assert.isUndefined(stopping.pollUnsafe())

      yield* Deferred.succeed(releaseResource, undefined)
      assert.isTrue(yield* eventually(Effect.sync(() =>
        closing.pollUnsafe() !== undefined && starting.pollUnsafe() !== undefined &&
        sending.pollUnsafe() !== undefined && stopping.pollUnsafe() !== undefined)))
      yield* Fiber.join(closing)
      yield* Fiber.join(starting)
      yield* Fiber.join(sending)
      yield* Fiber.join(stopping)
      assert.strictEqual(cleaned, 1)
      assert.isTrue(interrupted)
      assert.isTrue(Option.isNone(yield* actor.system.get("owner-first-start")))
      assert.strictEqual((yield* actor.getSnapshot).status, "stopped")
      yield* Scope.close(observers, Exit.void)
    })
  )

  it.effect("[COV-1] [P0] resource-first creation finishes after its owner closes", () =>
    Effect.forEach(["already-closed", "during-snapshot"] as const, (order) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      let starts = 0
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        getInitialSnapshot: () => Effect.andThen(
          Deferred.succeed(entered, undefined),
          Effect.andThen(Deferred.await(release), counterMembers.getInitialSnapshot(undefined))
        ),
        start: () => Effect.sync(() => { starts += 1 }),
      })
      if (order === "already-closed") yield* Scope.close(owner, Exit.void)
      const creating = yield* Effect.forkIn(
        Scope.provide(createActor(logic, { systemId: "closed-owner-start" }), owner),
        observers,
        { startImmediately: true }
      )
      assert.isTrue(yield* waitForStartupLatch(entered))
      if (order === "during-snapshot") {
        yield* Scope.close(owner, Exit.void)
        assert.isUndefined(creating.pollUnsafe())
      }
      yield* Deferred.succeed(release, undefined)
      assert.isTrue(yield* eventually(Effect.sync(() => creating.pollUnsafe() !== undefined)), order)
      const actor = yield* Fiber.join(creating)
      yield* actor.start
      assert.strictEqual(starts, 0)
      assert.isTrue(Option.isNone(yield* actor.system.get("closed-owner-start")))
      yield* Scope.close(observers, Exit.void)
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] creation can return while an owner finalizer is held", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const snapshotEntered = yield* Deferred.make<void>()
      const snapshotRelease = yield* Deferred.make<void>()
      const cleanupEntered = yield* Deferred.make<void>()
      const cleanupRelease = yield* Deferred.make<void>()
      const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        getInitialSnapshot: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() =>
            Effect.andThen(Deferred.succeed(cleanupEntered, undefined), Deferred.await(cleanupRelease)))
          yield* Deferred.succeed(snapshotEntered, undefined)
          yield* Deferred.await(snapshotRelease)
          return yield* counterMembers.getInitialSnapshot(undefined)
        }),
      })
      const creating = yield* Effect.forkIn(Scope.provide(createActor(logic), owner), observers, { startImmediately: true })
      assert.isTrue(yield* waitForStartupLatch(snapshotEntered))
      const closing = yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
      assert.isTrue(yield* waitForStartupLatch(cleanupEntered))
      yield* Deferred.succeed(snapshotRelease, undefined)
      assert.isTrue(yield* eventually(Effect.sync(() => creating.pollUnsafe() !== undefined)))
      assert.isUndefined(closing.pollUnsafe())
      const actor = yield* Fiber.join(creating)
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      yield* settle
      assert.isUndefined(starting.pollUnsafe(), "external start waits for the held cleanup")
      yield* Deferred.succeed(cleanupRelease, undefined)
      assert.isTrue(yield* eventually(Effect.sync(() => closing.pollUnsafe() !== undefined && starting.pollUnsafe() !== undefined)))
      yield* Fiber.join(closing)
      yield* Fiber.join(starting)
      yield* Scope.close(observers, Exit.void)
    })
  )

  it.effect("[COV-1] [P0] resource-first cleanup releases startup and its callers", () =>
    Effect.forEach([
      { registration: "initial", termination: "stop" },
      { registration: "initial", termination: "owner" },
      { registration: "start", termination: "stop" },
      { registration: "start", termination: "owner" },
    ], ({ registration, termination }) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const startupEntered = yield* Deferred.make<void>()
      const interruptEntered = yield* Deferred.make<void>()
      const resourceEntered = yield* Deferred.make<void>()
      const resourceRelease = yield* Deferred.make<void>()
      const resourceClosed = yield* Deferred.make<void>()
      const observed = {
        resource: false,
        interruption: false,
        earlyReturn: false,
        interruptors: new Set<number>(),
      }
      const messages: Array<string> = []
      const recordReturn = Effect.sync(() => {
        if (!observed.resource || !observed.interruption) observed.earlyReturn = true
      })
      const registerResource = Effect.addFinalizer(() => Effect.gen(function* () {
        const mailbox = yield* Mailbox
        mailbox.sent.push("resource cleanup")
        yield* Deferred.succeed(resourceEntered, undefined)
        yield* Deferred.await(interruptEntered)
        yield* Deferred.await(resourceRelease)
        observed.resource = true
        yield* Deferred.succeed(resourceClosed, undefined)
      }))
      const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Mailbox | Scope.Scope>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        getInitialSnapshot: () => registration === "initial"
          ? Effect.andThen(registerResource, counterMembers.getInitialSnapshot(undefined))
          : counterMembers.getInitialSnapshot(undefined),
        transition: (snapshot, event: EventObject) =>
          Effect.succeed(event.type === "xstate.stop" ? { ...snapshot, status: "stopped" } : snapshot),
        start: () => Effect.gen(function* () {
          if (registration === "start") yield* registerResource
          yield* Deferred.succeed(startupEntered, undefined)
          return yield* Effect.onInterrupt(Effect.never, (interruptors) => Effect.gen(function* () {
            for (const interruptor of interruptors) observed.interruptors.add(interruptor)
            yield* Deferred.succeed(interruptEntered, undefined)
            yield* Deferred.await(resourceClosed)
            observed.interruption = true
          }))
        }),
      })
      const actor = yield* Scope.provide(
        Effect.provideService(createActor(logic, { systemId: "startup-resource-cycle" }), Mailbox, { sent: messages }),
        owner
      )
      const starting = yield* Effect.forkIn(Effect.ensuring(actor.start, recordReturn), observers, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(startupEntered)
      const sending = yield* Effect.forkIn(
        Effect.ensuring(actor.send({ type: "INC" }), recordReturn),
        observers,
        { startImmediately: true }
      )
      yield* settle
      const waitedForStartup = starting.pollUnsafe() === undefined && sending.pollUnsafe() === undefined
      const stopping = yield* Effect.forkIn(
        Effect.ensuring(termination === "stop" ? actor.stop : Scope.close(owner, Exit.void), recordReturn),
        observers,
        { startImmediately: true }
      )
      const reachedResource = yield* eventually(Deferred.isDone(resourceEntered))
      const interruptedBeforeRelease = yield* eventually(Deferred.isDone(interruptEntered))
      const waitedForCleanup = starting.pollUnsafe() === undefined && sending.pollUnsafe() === undefined &&
        stopping.pollUnsafe() === undefined
      yield* Deferred.succeed(resourceRelease, undefined)
      if (!interruptedBeforeRelease) yield* Deferred.succeed(interruptEntered, undefined)
      if (!reachedResource) {
        // Release the old cycle so a failing assertion does not leave a live fiber.
        yield* Deferred.succeed(resourceClosed, undefined)
      }
      const returned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined && stopping.pollUnsafe() !== undefined))
      const reachedInterrupt = yield* Deferred.isDone(interruptEntered)
      const snapshot = yield* actor.getSnapshot
      const registeredActor = yield* actor.system.get("startup-resource-cycle")
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(sending)
      yield* Fiber.interrupt(stopping)
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.strictEqual(logic.startupCleanupOrder, "resource-first")
      assert.isTrue(reachedStartup)
      assert.isTrue(waitedForStartup)
      assert.isTrue(reachedInterrupt)
      assert.isTrue(interruptedBeforeRelease, termination + " requests interruption before resource cleanup waits")
      assert.isTrue(reachedResource, "actor-scope cleanup starts without a manual release")
      assert.isTrue(waitedForCleanup)
      assert.isTrue(returned)
      assert.isTrue(observed.resource)
      assert.isTrue(observed.interruption)
      assert.isTrue(observed.interruptors.has(stopping.id), "the termination caller remains the interruptor")
      assert.isFalse(observed.earlyReturn, "external callers return after both finalizers")
      assert.deepStrictEqual(messages, ["resource cleanup"])
      assert.isTrue(Option.isNone(registeredActor))
      assert.strictEqual(snapshot.status, "stopped")
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] child resource-first logic closes before parent termination returns", () =>
    Effect.forEach([
      { placement: "invoke", termination: "stop" },
      { placement: "invoke", termination: "owner" },
      { placement: "spawn", termination: "stop" },
      { placement: "spawn", termination: "owner" },
    ], ({ placement, termination }) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const startupEntered = yield* Deferred.make<void>()
      const resourceEntered = yield* Deferred.make<void>()
      const resourceRelease = yield* Deferred.make<void>()
      const resourceClosed = yield* Deferred.make<void>()
      const interruptionDone = yield* Deferred.make<void>()
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        transition: (snapshot, event: EventObject) =>
          Effect.succeed(event.type === "xstate.stop" ? { ...snapshot, status: "stopped" } : snapshot),
        start: () => Effect.gen(function* () {
          const lifetime = yield* Scope.Scope
          yield* Scope.addFinalizer(lifetime, Effect.gen(function* () {
            yield* Deferred.succeed(resourceEntered, undefined)
            yield* Deferred.await(resourceRelease)
            yield* Deferred.succeed(resourceClosed, undefined)
          }))
          yield* Deferred.succeed(startupEntered, undefined)
          return yield* Effect.onInterrupt(Effect.never, () => Effect.gen(function* () {
            yield* Deferred.await(resourceClosed)
            yield* Deferred.succeed(interruptionDone, undefined)
          }))
        }),
      })
      const machine = placement === "invoke"
        ? createMachine({ invoke: { id: "dependent", systemId: "dependent-resource", src: logic } })
        : createMachine({ entry: spawnChild(logic, { id: "dependent", systemId: "dependent-resource" }) })
      const parent = yield* Scope.provide(createActor(machine), owner)
      const starting = yield* Effect.forkIn(parent.start, observers, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(startupEntered)
      const child = (yield* parent.getSnapshot).children.dependent
      if (!ActorClass.isActor(child)) {
        return yield* Effect.die("the dependent child was not built")
      }
      const childStarting = yield* Effect.forkIn(child.start, observers, { startImmediately: true })
      const sending = yield* Effect.forkIn(child.send({ type: "INC" }), observers, { startImmediately: true })
      const ending = yield* Effect.forkIn(
        termination === "stop" ? parent.stop : Scope.close(owner, Exit.void),
        observers,
        { startImmediately: true }
      )
      const reachedResource = yield* eventually(Deferred.isDone(resourceEntered))
      const waitedForCleanup = starting.pollUnsafe() === undefined && childStarting.pollUnsafe() === undefined &&
        sending.pollUnsafe() === undefined && ending.pollUnsafe() === undefined
      yield* Deferred.succeed(resourceRelease, undefined)
      if (!reachedResource) yield* Deferred.succeed(resourceClosed, undefined)
      const returned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && childStarting.pollUnsafe() !== undefined &&
        sending.pollUnsafe() !== undefined && ending.pollUnsafe() !== undefined))
      const completedInterruption = yield* Deferred.isDone(interruptionDone)
      const registration = yield* parent.system.get("dependent-resource")
      const snapshot = yield* child.getSnapshot
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(childStarting)
      yield* Fiber.interrupt(sending)
      yield* Fiber.interrupt(ending)
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(reachedStartup)
      assert.isTrue(reachedResource)
      assert.isTrue(waitedForCleanup, placement + " " + termination + " waits for child cleanup")
      assert.isTrue(returned)
      assert.isTrue(completedInterruption)
      assert.isTrue(Option.isNone(registration))
      assert.strictEqual(snapshot.status, "stopped")
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] a later stop completes resource-first startup already marked stopped", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const startupEntered = yield* Deferred.make<void>()
      const allowSelfStop = yield* Deferred.make<void>()
      const selfStopped = yield* Deferred.make<void>()
      const resourceEntered = yield* Deferred.make<void>()
      const resourceRelease = yield* Deferred.make<void>()
      const resourceClosed = yield* Deferred.make<void>()
      const interruptionDone = yield* Deferred.make<void>()
      let selfStop: Effect.Effect<void> = Effect.void
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        transition: (snapshot, event: EventObject) =>
          Effect.succeed(event.type === "xstate.stop" ? { ...snapshot, status: "stopped" } : snapshot),
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.gen(function* () {
            yield* Deferred.succeed(resourceEntered, undefined)
            yield* Deferred.await(resourceRelease)
            yield* Deferred.succeed(resourceClosed, undefined)
          }))
          yield* Deferred.succeed(startupEntered, undefined)
          yield* Deferred.await(allowSelfStop)
          yield* selfStop
          yield* Deferred.succeed(selfStopped, undefined)
          return yield* Effect.onInterrupt(Effect.never, () => Effect.gen(function* () {
            yield* Deferred.await(resourceClosed)
            yield* Deferred.succeed(interruptionDone, undefined)
          }))
        }),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      selfStop = actor.stop
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(startupEntered)
      const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
      yield* Deferred.succeed(allowSelfStop, undefined)
      const markedStopped = yield* waitForStartupLatch(selfStopped)
      yield* settle
      const stopping = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
      const reachedResource = yield* eventually(Deferred.isDone(resourceEntered))
      const waitedForCleanup = starting.pollUnsafe() === undefined && sending.pollUnsafe() === undefined &&
        stopping.pollUnsafe() === undefined
      yield* Deferred.succeed(resourceRelease, undefined)
      if (!reachedResource) yield* Deferred.succeed(resourceClosed, undefined)
      const returned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined && stopping.pollUnsafe() !== undefined))
      const interrupted = yield* Deferred.isDone(interruptionDone)
      const snapshot = yield* actor.getSnapshot
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(sending)
      yield* Fiber.interrupt(stopping)
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(reachedStartup)
      assert.isTrue(markedStopped)
      assert.isTrue(reachedResource)
      assert.isTrue(waitedForCleanup)
      assert.isTrue(returned)
      assert.isTrue(interrupted)
      assert.strictEqual(snapshot.status, "stopped")
    })
  )

  it.effect("[COV-1] [P0] resource-first cleanup waits for uninterruptible startup", () =>
    Effect.forEach(["stop", "owner"], (termination) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const startupEntered = yield* Deferred.make<void>()
      const startupRelease = yield* Deferred.make<void>()
      const resourceClosed = yield* Deferred.make<void>()
      let usedAfterClose = false
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        transition: (snapshot, event: EventObject) =>
          Effect.succeed(event.type === "xstate.stop" ? { ...snapshot, status: "stopped" } : snapshot),
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Deferred.succeed(resourceClosed, undefined))
          yield* Effect.uninterruptible(Effect.gen(function* () {
            yield* Deferred.succeed(startupEntered, undefined)
            yield* Deferred.await(startupRelease)
            usedAfterClose = yield* Deferred.isDone(resourceClosed)
          }))
        }),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(startupEntered)
      const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
      const ending = yield* Effect.forkIn(
        termination === "stop" ? actor.stop : Scope.close(owner, Exit.void),
        observers,
        { startImmediately: true }
      )
      const closedBeforeRelease = yield* eventually(Deferred.isDone(resourceClosed))
      const waitedForStartup = starting.pollUnsafe() === undefined && sending.pollUnsafe() === undefined &&
        ending.pollUnsafe() === undefined
      yield* Deferred.succeed(startupRelease, undefined)
      const returned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined && ending.pollUnsafe() !== undefined))
      const snapshot = yield* actor.getSnapshot
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(sending)
      yield* Fiber.interrupt(ending)
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(reachedStartup)
      assert.isTrue(closedBeforeRelease)
      assert.isTrue(waitedForStartup, termination + " waits for uninterruptible startup")
      assert.isTrue(usedAfterClose, "startup can continue after its resources close")
      assert.isTrue(returned)
      assert.strictEqual(snapshot.status, "stopped")
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] separate owner closure waits for terminal publication", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const startupEntered = yield* Deferred.make<void>()
      const resourceEntered = yield* Deferred.make<void>()
      const resourceRelease = yield* Deferred.make<void>()
      const tasks: Array<() => void> = []
      const scheduler: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: () => true,
        makeDispatcher: () => ({
          scheduleTask: (task) => { tasks.push(task) },
          flush: () => {
            for (let step = 0; step < 1000; step++) {
              const task = tasks.shift()
              if (task === undefined) return
              task()
            }
          },
        }),
      }
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        transition: (snapshot, event: EventObject) =>
          Effect.succeed(event.type === "xstate.stop" ? { ...snapshot, status: "stopped" } : snapshot),
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.andThen(
            Deferred.succeed(resourceEntered, undefined),
            Deferred.await(resourceRelease)
          ))
          yield* Deferred.succeed(startupEntered, undefined)
          return yield* Effect.never
        }),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(startupEntered)
      const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
      const stopping = yield* Effect.forkIn(
        Effect.provideService(actor.stop, Scheduler.Scheduler, scheduler),
        observers,
        { startImmediately: true }
      )
      for (let step = 0; step < 3000 && !(yield* Deferred.isDone(resourceEntered)); step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const reachedResource = yield* Deferred.isDone(resourceEntered)
      const closing = yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
      yield* settle
      const waitedForResource = closing.pollUnsafe() === undefined
      yield* Deferred.succeed(resourceRelease, undefined)
      for (let step = 0; step < 3000 && closing.pollUnsafe() === undefined; step++) {
        tasks.shift()?.()
        for (let turn = 0; turn < 3; turn++) yield* Effect.yieldNow
      }
      const ownerReturned = closing.pollUnsafe() !== undefined
      const lateStart = yield* Effect.forkIn(Effect.exit(actor.start), observers, { startImmediately: true })
      const lateChanges = yield* Effect.forkIn(Effect.exit(Stream.runCollect(actor.changes)), observers, { startImmediately: true })
      for (let turn = 0; turn < 100; turn++) yield* Effect.yieldNow
      const publishedAtOwnerReturn = lateStart.pollUnsafe() !== undefined && lateChanges.pollUnsafe() !== undefined
      for (let step = 0; step < 3000 && (
        starting.pollUnsafe() === undefined || sending.pollUnsafe() === undefined || stopping.pollUnsafe() === undefined
      ); step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const returned = starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined &&
        stopping.pollUnsafe() !== undefined && lateStart.pollUnsafe() !== undefined && lateChanges.pollUnsafe() !== undefined
      if (returned) {
        yield* Scope.close(owner, Exit.void)
        yield* Scope.close(observers, Exit.void)
      }

      assert.isTrue(reachedStartup)
      assert.isTrue(reachedResource)
      assert.isTrue(waitedForResource)
      assert.isTrue(ownerReturned)
      assert.isTrue(publishedAtOwnerReturn, "the startup and terminal stream are published before owner closure returns")
      assert.isTrue(returned)
    })
  )

  it.effect("[COV-1] [P0] resource-first cleanup progresses during a stop transition", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const startupEntered = yield* Deferred.make<void>()
      const transitionEntered = yield* Deferred.make<void>()
      const transitionRelease = yield* Deferred.make<void>()
      const resourceClosed = yield* Deferred.make<void>()
      const interruptionDone = yield* Deferred.make<void>()
      const order: Array<string> = []
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        transition: (snapshot, event: EventObject) => event.type === "xstate.stop"
          ? Effect.gen(function* () {
            order.push("transition-enter")
            yield* Deferred.succeed(transitionEntered, undefined)
            yield* Deferred.await(interruptionDone)
            yield* Deferred.await(transitionRelease)
            order.push("transition-exit")
            return { ...snapshot, status: "stopped" }
          })
          : Effect.succeed(snapshot),
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.gen(function* () {
            order.push("resource")
            yield* Deferred.succeed(resourceClosed, undefined)
          }))
          yield* Deferred.succeed(startupEntered, undefined)
          return yield* Effect.onInterrupt(Effect.never, () => Effect.gen(function* () {
            yield* Deferred.await(resourceClosed)
            order.push("interruption")
            yield* Deferred.succeed(interruptionDone, undefined)
          }))
        }),
      })
      const actor = yield* Scope.provide(createActor(logic, { systemId: "stop-resource-cycle" }), owner)
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(startupEntered)
      const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
      const stopping = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
      const reachedTransition = yield* waitForStartupLatch(transitionEntered)
      const resourceProgress = yield* eventually(Effect.andThen(
        Deferred.isDone(resourceClosed),
        (closed) => closed ? Deferred.isDone(interruptionDone) : Effect.succeed(false)
      ))
      // Release the old cycle so a failing assertion does not leave a live scope.
      if (!resourceProgress) yield* Deferred.succeed(resourceClosed, undefined)
      const closing = yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
      yield* settle
      const waiterState = {
        startup: starting.pollUnsafe() === undefined,
        send: sending.pollUnsafe() === undefined,
        stop: stopping.pollUnsafe() === undefined,
        owner: closing.pollUnsafe() === undefined,
      }
      const waitedForTransition = Object.values(waiterState).every(Boolean)
      yield* Deferred.succeed(transitionRelease, undefined)
      const returned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined &&
          stopping.pollUnsafe() !== undefined && closing.pollUnsafe() !== undefined))
      const snapshot = yield* actor.getSnapshot
      const registered = yield* actor.system.get("stop-resource-cycle")
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(sending)
      yield* Fiber.interrupt(stopping)
      yield* Fiber.interrupt(closing)
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(reachedStartup)
      assert.isTrue(reachedTransition)
      assert.isTrue(resourceProgress, "resource cleanup releases the transition without a manual signal")
      assert.isTrue(waitedForTransition, "callers wait for the transition: " + JSON.stringify(waiterState))
      assert.isTrue(returned)
      assert.strictEqual(snapshot.status, "stopped")
      assert.isTrue(Option.isNone(registered))
      assert.isTrue(order.indexOf("resource") < order.indexOf("interruption"))
      assert.isTrue(order.indexOf("interruption") < order.indexOf("transition-exit"))
    })
  )

  it.effect("[COV-1] [P0] a failed stop-transition worker releases the scope gate", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const startupEntered = yield* Deferred.make<void>()
      const resourceClosed = yield* Deferred.make<void>()
      const defect = new Error("stop transition scheduler defect")
      const baseScheduler = new Scheduler.MixedScheduler("async")
      let closerId: number | undefined
      let rejected = 0
      let transitionRan = false
      const scheduler: Scheduler.Scheduler = {
        executionMode: "async",
        makeDispatcher: () => baseScheduler.makeDispatcher(),
        shouldYield: (fiber) => {
          if (closerId !== undefined && fiber.id !== closerId && rejected === 0) {
            rejected += 1
            throw defect
          }
          return false
        },
      }
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        transition: (snapshot) => Effect.sync(() => {
          transitionRan = true
          return { ...snapshot, status: "stopped" }
        }),
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Deferred.succeed(resourceClosed, undefined))
          yield* Deferred.succeed(startupEntered, undefined)
          return yield* Effect.onInterrupt(Effect.never, () => Deferred.await(resourceClosed))
        }),
      })
      const actor = yield* Scope.provide(createActor(logic, { systemId: "failed-stop-worker" }), owner)
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(startupEntered)
      const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
      const stopping = yield* Effect.forkIn(
        Effect.provideService(Effect.provideService(Effect.exit(Effect.gen(function* () {
          closerId = yield* Effect.fiberId
          yield* actor.stop
        })), Scheduler.Scheduler, scheduler), Scheduler.MaxOpsBeforeYield, 1),
        observers,
        { startImmediately: true }
      )
      const returned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined && stopping.pollUnsafe() !== undefined))
      const stopExit = stopping.pollUnsafe()
      const snapshot = yield* actor.getSnapshot
      const registered = yield* actor.system.get("failed-stop-worker")
      const resourceEnded = yield* Deferred.isDone(resourceClosed)
      if (returned) {
        yield* Scope.close(owner, Exit.void)
        yield* Scope.close(observers, Exit.void)
      } else {
        yield* Deferred.succeed(resourceClosed, undefined)
      }

      assert.isTrue(reachedStartup)
      assert.isTrue(returned, "a failed worker does not strand the scope gate")
      assert.strictEqual(rejected, 1)
      assert.isFalse(transitionRan)
      assert.isTrue(
        stopExit !== undefined && Exit.isSuccess(stopExit) && Exit.isFailure(stopExit.value) &&
          stopExit.value.cause.reasons.some((reason) => Cause.isDieReason(reason) && reason.defect === defect),
        "stop retains the scheduler defect"
      )
      assert.isTrue(resourceEnded)
      assert.isTrue(Option.isNone(registered))
      assert.strictEqual(snapshot.status, "stopped")
    })
  )

  it.effect("[COV-1] [P0] a completed resource-first startup can close its owner during stop", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      let continued = false
      let cleanup = 0
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        transition: (snapshot, event: EventObject) => event.type === "xstate.stop"
          ? Effect.gen(function* () {
            yield* Scope.close(owner, Exit.void)
            continued = true
            return { ...snapshot, status: "stopped" }
          })
          : Effect.succeed(snapshot),
        start: () => Effect.addFinalizer(() => Effect.sync(() => { cleanup += 1 })),
      })
      const actor = yield* Scope.provide(createActor(logic, { systemId: "completed-stop-owner" }), owner)
      yield* actor.start
      yield* settle
      const stopping = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
      const returned = yield* eventually(Effect.sync(() => stopping.pollUnsafe() !== undefined))
      const snapshot = yield* actor.getSnapshot
      const registered = yield* actor.system.get("completed-stop-owner")
      if (returned) {
        yield* Scope.close(owner, Exit.void)
        yield* Scope.close(observers, Exit.void)
      }

      assert.isTrue(returned, "the stop transition does not wait for itself")
      assert.isTrue(continued)
      assert.strictEqual(cleanup, 1)
      assert.strictEqual(snapshot.status, "stopped")
      assert.isTrue(Option.isNone(registered))
    })
  )

  it.effect("[COV-1] [P0] a resource-first stop transition can close its owner", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const startupEntered = yield* Deferred.make<void>()
      const resourceClosed = yield* Deferred.make<void>()
      const interruptionDone = yield* Deferred.make<void>()
      let transitionContinued = false
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        transition: (snapshot, event: EventObject) => event.type === "xstate.stop"
          ? Effect.gen(function* () {
            yield* Scope.close(owner, Exit.void)
            transitionContinued = true
            yield* Deferred.await(interruptionDone)
            return { ...snapshot, status: "stopped" }
          })
          : Effect.succeed(snapshot),
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Deferred.succeed(resourceClosed, undefined))
          yield* Deferred.succeed(startupEntered, undefined)
          return yield* Effect.onInterrupt(Effect.never, () => Effect.gen(function* () {
            yield* Deferred.await(resourceClosed)
            yield* Deferred.succeed(interruptionDone, undefined)
          }))
        }),
      })
      const actor = yield* Scope.provide(createActor(logic, { systemId: "stop-transition-owner" }), owner)
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(startupEntered)
      const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
      const stopping = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
      const returned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined && stopping.pollUnsafe() !== undefined))
      const snapshot = yield* actor.getSnapshot
      const registered = yield* actor.system.get("stop-transition-owner")
      if (returned) {
        yield* Scope.close(owner, Exit.void)
        yield* Scope.close(observers, Exit.void)
      } else {
        yield* Deferred.succeed(resourceClosed, undefined)
      }

      assert.isTrue(reachedStartup)
      assert.isTrue(returned, "the transition does not wait for its own closure")
      assert.isTrue(transitionContinued)
      assert.strictEqual(snapshot.status, "stopped")
      assert.isTrue(Option.isNone(registered))
    })
  )

  it.effect("[COV-1] [P0] resource-first logic preserves a running macrostep before stop", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const order: Array<string> = []
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        transition: (snapshot, event: EventObject) => {
          if (event.type === "xstate.stop") {
            return Effect.sync(() => {
              order.push("stop transition")
              return { ...snapshot, status: "stopped" }
            })
          }
          return Effect.gen(function* () {
            order.push("event enters")
            yield* Deferred.succeed(entered, undefined)
            yield* Deferred.await(release)
            order.push("event exits")
            return snapshot
          })
        },
        start: () => Effect.addFinalizer(() => Effect.sync(() => { order.push("resource finalizer") })),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      yield* actor.start
      const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
      const reachedEvent = yield* waitForStartupLatch(entered)
      const stopping = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
      yield* settle
      const waitedForEvent = stopping.pollUnsafe() === undefined
      yield* Deferred.succeed(release, undefined)
      const returned = yield* eventually(Effect.sync(() =>
        sending.pollUnsafe() !== undefined && stopping.pollUnsafe() !== undefined))
      yield* Fiber.interrupt(sending)
      yield* Fiber.interrupt(stopping)
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(reachedEvent)
      assert.isTrue(waitedForEvent)
      assert.isTrue(returned)
      assert.deepStrictEqual(order, ["event enters", "event exits", "stop transition", "resource finalizer"])
    })
  )

  it.effect("[COV-1] [P0] resource-first interruption does not depend on a helper scheduler", () =>
    Effect.forEach(["stop", "owner"], (termination) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const resourceEntered = yield* Deferred.make<void>()
      const interrupted = yield* Deferred.make<void>()
      const resourceClosed = yield* Deferred.make<void>()
      const schedulerDefect = new Error("interruption helper scheduler defect")
      const baseScheduler = new Scheduler.MixedScheduler("async")
      let closerId: number | undefined
      let rejected = 0
      const scheduler: Scheduler.Scheduler = {
        executionMode: "async",
        makeDispatcher: () => baseScheduler.makeDispatcher(),
        shouldYield: (fiber) => {
          if (closerId !== undefined && fiber.id !== closerId && rejected === 0) {
            rejected += 1
            throw schedulerDefect
          }
          return false
        },
      }
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.gen(function* () {
            yield* Deferred.succeed(resourceEntered, undefined)
            yield* Deferred.await(interrupted)
            yield* Deferred.succeed(resourceClosed, undefined)
          }))
          yield* Deferred.succeed(entered, undefined)
          return yield* Effect.onInterrupt(Effect.never, () => Deferred.succeed(interrupted, undefined))
        }),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(entered)
      const ending = yield* Effect.forkIn(
        Effect.provideService(Effect.provideService(Effect.exit(Effect.gen(function* () {
          closerId = yield* Effect.fiberId
          yield* (termination === "stop" ? actor.stop : Scope.close(owner, Exit.void))
        })), Scheduler.Scheduler, scheduler), Scheduler.MaxOpsBeforeYield, 1),
        observers,
        { startImmediately: true }
      )
      const returnedWithoutRescue = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && ending.pollUnsafe() !== undefined))
      const requested = yield* Deferred.isDone(interrupted)
      const closed = yield* Deferred.isDone(resourceClosed)
      const endingExit = ending.pollUnsafe()
      // Release the old failure so an unsuccessful assertion leaves no live scope.
      yield* Deferred.succeed(interrupted, undefined)
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(ending)
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(reachedStartup)
      assert.isTrue(returnedWithoutRescue, termination + " does not strand resource cleanup")
      assert.isTrue(requested)
      assert.isTrue(closed)
      assert.strictEqual(rejected, 0, "the closer does not schedule an interruption helper")
      assert.isTrue(endingExit !== undefined && Exit.isSuccess(endingExit) && Exit.isSuccess(endingExit.value))
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] resource-first startup can close its own owner", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const startupEntered = yield* Deferred.make<void>()
      const closeOwner = yield* Deferred.make<void>()
      const resourceEntered = yield* Deferred.make<void>()
      const resourceRelease = yield* Deferred.make<void>()
      let continued = false
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.gen(function* () {
            yield* Deferred.succeed(resourceEntered, undefined)
            yield* Deferred.await(resourceRelease)
          }))
          yield* Deferred.succeed(startupEntered, undefined)
          yield* Deferred.await(closeOwner)
          yield* Scope.close(owner, Exit.void)
          continued = true
        }),
      })
      const actor = yield* Scope.provide(createActor(logic, { systemId: "startup-closes-owner" }), owner)
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(startupEntered)
      const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
      yield* Deferred.succeed(closeOwner, undefined)
      const reachedResource = yield* waitForStartupLatch(resourceEntered)
      const waitedForCleanup = starting.pollUnsafe() === undefined && sending.pollUnsafe() === undefined
      yield* Deferred.succeed(resourceRelease, undefined)
      const returned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined))
      const exit = starting.pollUnsafe()
      const registered = yield* actor.system.get("startup-closes-owner")
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(sending)
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(reachedStartup)
      assert.isTrue(reachedResource)
      assert.isTrue(waitedForCleanup)
      assert.isTrue(returned, "the startup worker does not wait for itself")
      assert.isTrue(exit !== undefined && Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause))
      assert.isFalse(continued)
      assert.isTrue(Option.isNone(registered))
    })
  )

  it.effect("[COV-1] [P0] self-interrupted startup can close its resource child scope", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const startupEntered = yield* Deferred.make<void>()
      const interruptNow = yield* Deferred.make<void>()
      const resourceEntered = yield* Deferred.make<void>()
      const resourceRelease = yield* Deferred.make<void>()
      const resourceClosed = yield* Deferred.make<void>()
      let cleanups = 0
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        start: () => Effect.gen(function* () {
          const resources = yield* Scope.fork(yield* Effect.scope, "sequential")
          yield* Scope.addFinalizer(resources, Effect.gen(function* () {
            cleanups += 1
            yield* Deferred.succeed(resourceEntered, undefined)
            yield* Deferred.await(resourceRelease)
            yield* Deferred.succeed(resourceClosed, undefined)
          }))
          yield* Deferred.succeed(startupEntered, undefined)
          yield* Deferred.await(interruptNow)
          return yield* Effect.onInterrupt(Effect.interrupt, () => Effect.gen(function* () {
            yield* Scope.close(resources, Exit.void)
            yield* Deferred.await(resourceClosed)
          }))
        }),
      })
      const actor = yield* Scope.provide(createActor(logic, { systemId: "startup-self-resource" }), owner)
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(startupEntered)
      const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
      yield* Deferred.succeed(interruptNow, undefined)
      const reachedResource = yield* waitForStartupLatch(resourceEntered)
      const waitedForCleanup = starting.pollUnsafe() === undefined && sending.pollUnsafe() === undefined
      yield* Deferred.succeed(resourceRelease, undefined)
      const returned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined))
      const exit = starting.pollUnsafe()
      const registered = yield* actor.system.get("startup-self-resource")
      const ownerOpen = owner.state._tag !== "Closed"
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(sending)
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(reachedStartup)
      assert.isTrue(reachedResource)
      assert.isTrue(waitedForCleanup)
      assert.isTrue(returned)
      assert.isTrue(exit !== undefined && Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause))
      assert.isTrue(Option.isNone(registered))
      assert.isTrue(ownerOpen, "resource cleanup does not close the owner")
      assert.strictEqual(cleanups, 1)
    })
  )

  it.effect("[COV-1] [P0] resource-first startup preserves self-interruption", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      let cleanups = 0
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        start: () => Effect.andThen(
          Effect.addFinalizer(() => Effect.sync(() => { cleanups += 1 })),
          Effect.interrupt
        ),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const returned = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined))
      const exit = starting.pollUnsafe()
      yield* Fiber.interrupt(starting)
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(returned)
      assert.isTrue(exit !== undefined && Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause))
      assert.strictEqual(cleanups, 1)
    })
  )

  it.effect("[COV-1] [P0] resource-first cleanup preserves defects and releases callers", () =>
    Effect.forEach(["stop", "owner"], (termination) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const startupEntered = yield* Deferred.make<void>()
      const resourceClosed = yield* Deferred.make<void>()
      const defect = { message: "resource cleanup defect" }
      const observed = { resource: 0, interruption: 0 }
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.gen(function* () {
            observed.resource += 1
            yield* Deferred.succeed(resourceClosed, undefined)
            return yield* Effect.die(defect)
          }))
          yield* Deferred.succeed(startupEntered, undefined)
          return yield* Effect.onInterrupt(Effect.never, () => Effect.gen(function* () {
            yield* Deferred.await(resourceClosed)
            observed.interruption += 1
          }))
        }),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(startupEntered)
      const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
      yield* settle
      const ending = yield* Effect.forkIn(
        Effect.exit(termination === "stop" ? actor.stop : Scope.close(owner, Exit.void)),
        observers,
        { startImmediately: true }
      )
      const returned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined && ending.pollUnsafe() !== undefined))
      const endingExit = ending.pollUnsafe()
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(sending)
      yield* Fiber.interrupt(ending)
      yield* Effect.exit(Scope.close(owner, Exit.void))
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(reachedStartup)
      assert.isTrue(returned, termination + " releases callers after defective cleanup")
      assert.isTrue(
        endingExit !== undefined && Exit.isSuccess(endingExit) && Exit.isFailure(endingExit.value) &&
          Cause.squash(endingExit.value.cause) === defect,
        termination + " preserves the cleanup defect"
      )
      assert.strictEqual(observed.resource, 1)
      assert.strictEqual(observed.interruption, 1)
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] termination reports defects in startup interruption cleanup", () =>
    Effect.forEach([
      { policy: "startup-first", termination: "stop", reporterDefects: false },
      { policy: "startup-first", termination: "owner", reporterDefects: false },
      { policy: "resource-first", termination: "stop", reporterDefects: false },
      { policy: "resource-first", termination: "owner", reporterDefects: false },
      { policy: "startup-first", termination: "stop", reporterDefects: true },
      { policy: "startup-first", termination: "owner", reporterDefects: true },
      { policy: "resource-first", termination: "stop", reporterDefects: true },
      { policy: "resource-first", termination: "owner", reporterDefects: true },
    ] satisfies ReadonlyArray<{
      readonly policy: "startup-first" | "resource-first"
      readonly termination: "stop" | "owner"
      readonly reporterDefects: boolean
    }>, ({ policy, termination, reporterDefects }) => {
      const entries: Array<Logger.Options<unknown>> = []
      const defect = new Error("startup interruption cleanup defect")
      const reporterDefect = new Error("cleanup reporter defect")
      return Effect.provide(
        Effect.gen(function* () {
          const owner = yield* Scope.make()
          const observers = yield* Scope.make()
          const entered = yield* Deferred.make<void>()
          const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
            ...counterMembers,
            startupCleanupOrder: policy,
            transition: (snapshot, event: EventObject) =>
              Effect.succeed(event.type === "xstate.stop" ? { ...snapshot, status: "stopped" } : snapshot),
            start: () => Effect.andThen(
              Deferred.succeed(entered, undefined),
              Effect.onInterrupt(Effect.never, () => Effect.die(defect))
            ),
          })
          const actor = yield* Scope.provide(createActor(logic), owner)
          const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
          const reachedStartup = yield* waitForStartupLatch(entered)
          const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
          const ending = yield* Effect.forkIn(
            termination === "stop" ? actor.stop : Scope.close(owner, Exit.void),
            observers,
            { startImmediately: true }
          )
          const returned = yield* eventually(Effect.sync(() =>
            starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined && ending.pollUnsafe() !== undefined))
          const snapshot = yield* actor.getSnapshot
          const reported = entries.some((entry) => entry.cause.reasons.some((reason) =>
            Cause.isDieReason(reason) && reason.defect === defect
          ))
          yield* Fiber.interrupt(starting)
          yield* Fiber.interrupt(sending)
          yield* Fiber.interrupt(ending)
          yield* Scope.close(owner, Exit.void)
          yield* Scope.close(observers, Exit.void)

          assert.isTrue(reachedStartup)
          assert.isTrue(returned, policy + " " + termination + " releases all callers")
          assert.isTrue(reported, policy + " " + termination + " reports the cleanup cause")
          assert.notStrictEqual(snapshot.status, "error", "cleanup does not replace the actor outcome")
        }),
        Logger.layer([Logger.make((entry) => {
          entries.push(entry)
          if (reporterDefects) throw reporterDefect
        })])
      )
    }, { discard: true })
  )

  it.effect("[COV-1] [P0] external stop cleanup defects do not strand a startup caller", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.die("external stop cleanup defect"))
          yield* Deferred.succeed(entered, undefined)
          return yield* Effect.never
        }),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      const starting = yield* Effect.forkIn(actor.start, owner, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(entered)
      const stopping = yield* Effect.forkChild(Effect.exit(actor.stop), { startImmediately: true })
      const stopReturned = yield* eventually(Effect.sync(() => stopping.pollUnsafe() !== undefined))
      const startReturned = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined))
      const startExit = starting.pollUnsafe()
      yield* Effect.exit(Scope.close(owner, Exit.void))

      assert.isTrue(reachedStartup)
      assert.isTrue(stopReturned)
      assert.isTrue(startReturned, "the cleanup defect does not strand startup")
      assert.isTrue(startExit !== undefined && Exit.isSuccess(startExit))
    })
  )

  it.effect("[COV-1] [P0] AC-4 closing the owner scope cancels startup and unregisters the actor", () =>
    Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const finalizers = { count: 0 }
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.sync(() => { finalizers.count += 1 }))
          yield* Deferred.succeed(entered, undefined)
          yield* Deferred.await(release)
        }),
      })
      const owner = yield* Scope.make()
      const actor = yield* Scope.provide(createActor(logic, { systemId: "cov1-startup-owner" }), owner)
      const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      assert.isTrue(yield* waitForStartupLatch(entered), "startup reached its latch")
      const sending = yield* Effect.forkChild(actor.send({ type: "INC" }), { startImmediately: true })
      const closing = yield* Effect.forkChild(Scope.close(owner, Exit.void), { startImmediately: true })
      const scopeClosed = yield* eventually(Effect.sync(() => closing.pollUnsafe() !== undefined))
      const startReturned = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined))
      const sendReturned = yield* eventually(Effect.sync(() => sending.pollUnsafe() !== undefined))
      const registered = yield* actor.system.get("cov1-startup-owner")
      const cleanupCount = finalizers.count
      yield* Deferred.succeed(release, undefined)
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(sending)
      yield* Fiber.interrupt(closing)

      assert.isTrue(startReturned, "owner closure releases the pending startup")
      assert.isTrue(scopeClosed, "the owner scope closes")
      assert.isTrue(sendReturned, "owner closure releases the pending send")
      assert.isTrue(Option.isNone(registered), "the actor unregisters")
      assert.strictEqual(cleanupCount, 1)
    })
  )

  it.effect("[COV-1] [P0] owner closure waits for child cleanup before releasing startup and sends", () =>
    Effect.gen(function* () {
      const startupEntered = yield* Deferred.make<void>()
      const startupRelease = yield* Deferred.make<void>()
      const cleanupEntered = yield* Deferred.make<void>()
      const cleanupRelease = yield* Deferred.make<void>()
      const child = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.addFinalizer(() =>
          Effect.andThen(Deferred.succeed(cleanupEntered, undefined), Deferred.await(cleanupRelease))),
      })
      const machine = createMachine({ id: "startup-owner-parent", invoke: { id: "child", src: child } })
      const owner = yield* Scope.make()
      const actor = yield* Scope.provide(createActor(machine, {
        systemId: "startup-owner-parent",
        devTools: () => Effect.andThen(Deferred.succeed(startupEntered, undefined), Deferred.await(startupRelease)),
      }), owner)
      const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(startupEntered)
      const sending = yield* Effect.forkChild(actor.send({ type: "PING" }), { startImmediately: true })
      const closing = yield* Effect.forkChild(Scope.close(owner, Exit.void), { startImmediately: true })
      const reachedCleanup = yield* waitForStartupLatch(cleanupEntered)
      const waitingDuringCleanup = [starting, sending, closing].map((fiber) => fiber.pollUnsafe() === undefined)
      yield* Deferred.succeed(cleanupRelease, undefined)
      yield* Deferred.succeed(startupRelease, undefined)
      const allReturned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined && closing.pollUnsafe() !== undefined))
      const registered = yield* actor.system.get("startup-owner-parent")
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(sending)
      yield* Fiber.interrupt(closing)

      assert.isTrue(reachedStartup, "the parent reached its startup handoff")
      assert.isTrue(reachedCleanup, "the child cleanup reached its latch")
      assert.deepStrictEqual(waitingDuringCleanup, [true, true, true])
      assert.isTrue(allReturned, "the owner and both callers return after child cleanup")
      assert.isTrue(Option.isNone(registered), "the parent unregisters")
    })
  )

  it.effect("[COV-1] [P0] a startup subscriber can close the actor owner", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const startupEntered = yield* Deferred.make<void>()
      const startupRelease = yield* Deferred.make<void>()
      const subscriberEntered = yield* Deferred.make<void>()
      const subscriberRelease = yield* Deferred.make<void>()
      const subscriberClosed = yield* Deferred.make<void>()
      const cleanupEntered = yield* Deferred.make<void>()
      const cleanupRelease = yield* Deferred.make<void>()
      let cleanups = 0
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.gen(function* () {
            yield* Deferred.succeed(cleanupEntered, undefined)
            yield* Deferred.await(cleanupRelease)
            cleanups += 1
          }))
          yield* Deferred.succeed(startupEntered, undefined)
          yield* Deferred.await(startupRelease)
        }),
      })
      const actor = yield* Scope.provide(createActor(logic, {
        systemId: "subscriber-owner-close",
        devTools: () => Effect.never,
      }), owner)
      yield* Scope.provide(actor.subscribe(() => Effect.gen(function* () {
        yield* Deferred.succeed(subscriberEntered, undefined)
        yield* Deferred.await(subscriberRelease)
        yield* Scope.close(owner, Exit.void)
        yield* Deferred.succeed(subscriberClosed, undefined)
      })), observers)
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(startupEntered)
      const overlapping = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
      yield* settle
      const waitedForStartup = starting.pollUnsafe() === undefined && overlapping.pollUnsafe() === undefined &&
        sending.pollUnsafe() === undefined
      yield* Deferred.succeed(startupRelease, undefined)
      const reachedSubscriber = yield* waitForStartupLatch(subscriberEntered)
      yield* Deferred.succeed(subscriberRelease, undefined)
      const reachedCleanup = yield* waitForStartupLatch(cleanupEntered)
      const waitedForCleanup = starting.pollUnsafe() === undefined && overlapping.pollUnsafe() === undefined &&
        sending.pollUnsafe() === undefined
      yield* Deferred.succeed(cleanupRelease, undefined)
      const returned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && overlapping.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined))
      const callbackReturned = yield* Deferred.isDone(subscriberClosed)
      const registration = yield* actor.system.get("subscriber-owner-close")
      const snapshot = yield* actor.getSnapshot
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(overlapping)
      yield* Fiber.interrupt(sending)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(reachedStartup)
      assert.isTrue(waitedForStartup)
      assert.isTrue(reachedSubscriber)
      assert.isTrue(reachedCleanup)
      assert.isTrue(waitedForCleanup, "external callers wait for cleanup")
      assert.isTrue(returned, "owner closure releases starts and sends")
      assert.isTrue(callbackReturned, "the subscriber returns in its own scope")
      assert.isTrue(Option.isNone(registration))
      assert.strictEqual(snapshot.status, "stopped")
      assert.strictEqual(cleanups, 1)
    })
  )

  it.effect("[COV-1] [P0] termination interrupts inspection during a child startup failure", () =>
    Effect.forEach(["custom", "initial"], (failurePoint) =>
      Effect.forEach(["stop", "owner"], (termination) => Effect.gen(function* () {
        const owner = yield* Scope.make()
        const inspectionEntered = yield* Deferred.make<void>()
        const inspectionRelease = yield* Deferred.make<void>()
        const error = new Errors.StartError({ message: "child startup failure", actorId: "failing" })
        const observed = { cleanup: 0, interrupted: false }
        const resource = makeActorLogic<CountSnapshot, Inc, unknown>({
          ...counterMembers,
          start: () => Effect.addFinalizer(() => Effect.sync(() => { observed.cleanup += 1 })),
        })
        const failing = failurePoint === "custom"
          ? makeActorLogic<CountSnapshot, Inc, unknown>({
            ...counterMembers,
            start: () => Effect.fail(error),
          })
          : createMachine({ entry: () => { throw error } })
        const parent = yield* Scope.provide(createActor(createMachine({
          invoke: [
            { id: "resource", systemId: "inspection-resource", src: resource },
            { id: "failing", systemId: "inspection-failing", src: failing },
          ],
        }), {
          systemId: "inspection-parent",
          inspect: (event) => event.type === "@xstate.event" && event.event.type === "xstate.error.actor.failing"
            ? Effect.onInterrupt(
              Effect.andThen(Deferred.succeed(inspectionEntered, undefined), Deferred.await(inspectionRelease)),
              () => Effect.sync(() => { observed.interrupted = true })
            )
            : Effect.void,
        }), owner)
        const children = (yield* parent.getSnapshot).children
        const child = children.failing
        if (!ActorClass.isActor(child)) {
          return yield* Effect.die("the failing child was not built")
        }
        const early = yield* Effect.forkChild(Stream.runDrain(child.changes), { startImmediately: true })
        const starting = yield* Effect.forkChild(parent.start, { startImmediately: true })
        const reachedInspection = yield* eventually(Deferred.isDone(inspectionEntered))
        const closing = yield* Effect.forkChild(
          termination === "stop" ? parent.stop : Scope.close(owner, Exit.void),
          { startImmediately: true }
        )
        const returnedBeforeRelease = yield* eventually(Effect.sync(() =>
          starting.pollUnsafe() !== undefined && closing.pollUnsafe() !== undefined && early.pollUnsafe() !== undefined))
        const childSnapshot = yield* child.getSnapshot
        const cleanupBeforeRelease = observed.cleanup
        const cancelledBeforeRelease = observed.interrupted
        const parentRegistration = yield* parent.system.get("inspection-parent")
        const childRegistration = yield* parent.system.get("inspection-failing")
        const resourceRegistration = yield* parent.system.get("inspection-resource")
        const earlyExit = early.pollUnsafe()
        yield* Deferred.succeed(inspectionRelease, undefined)
        yield* Fiber.interrupt(starting)
        yield* Fiber.interrupt(closing)
        yield* Fiber.interrupt(early)
        const late = yield* Effect.exit(Stream.runDrain(child.changes))
        yield* Scope.close(owner, Exit.void)

        assert.isTrue(reachedInspection, failurePoint + " reaches error inspection")
        assert.isTrue(returnedBeforeRelease, termination + " releases callers before inspection resumes")
        assert.isTrue(cancelledBeforeRelease, "the held inspection callback is interrupted")
        assert.strictEqual(cleanupBeforeRelease, 1, "the other child cleans up before termination returns")
        assert.strictEqual(childSnapshot.status, "error")
        assert.strictEqual(Option.getOrUndefined(childSnapshot.error), error)
        assert.isTrue(earlyExit !== undefined && Exit.isFailure(earlyExit) && Cause.squash(earlyExit.cause) === error)
        assert.isTrue(Exit.isFailure(late) && Cause.squash(late.cause) === error)
        assert.isTrue(Option.isNone(parentRegistration))
        assert.isTrue(Option.isNone(childRegistration))
        assert.isTrue(Option.isNone(resourceRegistration))
      }), { discard: true }), { discard: true })
  )

  it.effect("[COV-1] [P0] child error waiters finish after interrupted inspection and cleanup", () =>
    Effect.forEach(["owner", "stop"], (termination) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const startupEntered = yield* Deferred.make<void>()
      const startupRelease = yield* Deferred.make<void>()
      const inspectionEntered = yield* Deferred.make<void>()
      const inspectionRelease = yield* Deferred.make<void>()
      const cleanupEntered = yield* Deferred.make<void>()
      const cleanupRelease = yield* Deferred.make<void>()
      const error = new Errors.StartError({ message: "child startup failure", actorId: "failing" })
      const observed = { cleanup: 0, interrupted: false }
      const failing = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.gen(function* () {
            observed.cleanup += 1
            yield* Deferred.succeed(cleanupEntered, undefined)
            yield* Deferred.await(cleanupRelease)
          }))
          yield* Deferred.succeed(startupEntered, undefined)
          yield* Deferred.await(startupRelease)
          return yield* Effect.fail(error)
        }),
      })
      const parent = yield* Scope.provide(createActor(createMachine({
        invoke: { id: "failing", src: failing },
      }), {
        inspect: (event) => event.type === "@xstate.event" && event.event.type === "xstate.error.actor.failing"
          ? Effect.onInterrupt(
            Effect.andThen(Deferred.succeed(inspectionEntered, undefined), Deferred.await(inspectionRelease)),
            () => Effect.sync(() => { observed.interrupted = true })
          )
          : Effect.void,
      }), owner)
      const child = (yield* parent.getSnapshot).children.failing
      if (!ActorClass.isActor(child)) {
        return yield* Effect.die("the failing child was not built")
      }
      const starting = yield* Effect.forkIn(parent.start, observers, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(startupEntered)
      const sending = yield* Effect.forkIn(child.send({ type: "INC" }), observers, { startImmediately: true })
      const reading = yield* Effect.forkIn(Stream.runCollect(child.emissions), observers, { startImmediately: true })
      yield* settle
      const waitedBeforeFailure = sending.pollUnsafe() === undefined && reading.pollUnsafe() === undefined
      yield* Deferred.succeed(startupRelease, undefined)
      const reachedInspection = yield* waitForStartupLatch(inspectionEntered)
      const closing = yield* Effect.forkIn(
        termination === "stop" ? parent.stop : Scope.close(owner, Exit.void),
        observers,
        { startImmediately: true }
      )
      const reachedCleanup = yield* waitForStartupLatch(cleanupEntered)
      const waitedForCleanup = sending.pollUnsafe() === undefined && closing.pollUnsafe() === undefined
      yield* Deferred.succeed(cleanupRelease, undefined)
      const returned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined &&
        reading.pollUnsafe() !== undefined && closing.pollUnsafe() !== undefined))
      const late = yield* Effect.forkIn(Stream.runCollect(child.emissions), observers, { startImmediately: true })
      const lateReturned = yield* eventually(Effect.sync(() => late.pollUnsafe() !== undefined))
      const snapshot = yield* child.getSnapshot
      const interrupted = observed.interrupted
      yield* Deferred.succeed(inspectionRelease, undefined)
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(sending)
      yield* Fiber.interrupt(reading)
      yield* Fiber.interrupt(late)
      yield* Fiber.interrupt(closing)
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(reachedStartup)
      assert.isTrue(waitedBeforeFailure)
      assert.isTrue(reachedInspection)
      assert.isTrue(reachedCleanup)
      assert.isTrue(waitedForCleanup, "the send waits for child cleanup")
      assert.isTrue(returned, termination + " releases startup, send, emissions and termination")
      assert.isTrue(lateReturned, termination + " completes late emissions readers")
      assert.isTrue(interrupted, "termination interrupts the inspection")
      assert.strictEqual(observed.cleanup, 1)
      assert.strictEqual(snapshot.status, "error")
      assert.strictEqual(Option.getOrUndefined(snapshot.error), error)
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] a surviving parent receives a committed child error once", () =>
    Effect.forEach(["inspection", "delivery", "after-enqueue", "normal"] as const, (stopAt) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const inspectionEntered = yield* Deferred.make<void>()
      const inspectionRelease = yield* Deferred.make<void>()
      const error = new Errors.StartError({ message: "child startup failure", actorId: "failing" })
      const interruptor = yield* Effect.fiberId
      const received: unknown[] = []
      let interrupted = false
      let interruptedAfterEnqueue = false
      let child: ActorRefModule.ActorRefBase | undefined
      type ParentEvent = { readonly type: "STOP_CHILD" | "BARRIER" } |
        { readonly type: "xstate.error.actor.failing"; readonly error: unknown }
      const parentLogic = makeActorLogic<CountSnapshot, ParentEvent, unknown, EventObject, Scope.Scope>({
        ...counterMembers,
        transition: (snapshot, event) => Effect.gen(function* () {
          if (event.type === "STOP_CHILD" || (event.type === "xstate.error.actor.failing" && stopAt === "delivery")) {
            if (child === undefined) return yield* Effect.die("the child was not created")
            const actorScope = yield* ActorScope
            yield* actorScope.stopChild(child)
          }
          if (event.type === "xstate.error.actor.failing") received.push(event.error)
          return snapshot
        }),
      })
      const parent = yield* Scope.provide(createActor(parentLogic, {
        inspect: (event) => event.type === "@xstate.event" && event.event.type === "xstate.error.actor.failing"
          ? Effect.onInterrupt(
            Effect.andThen(Deferred.succeed(inspectionEntered, undefined), Deferred.await(inspectionRelease)),
            () => Effect.sync(() => { interrupted = true })
          )
          : Effect.void,
      }), owner)
      yield* parent.start
      if (stopAt === "after-enqueue") {
        const sendUntyped = parent.sendUntyped
        yield* Effect.sync(() => Object.defineProperty(parent, "sendUntyped", {
          value: (event: EventObject) => Effect.andThen(
            sendUntyped(event),
            event.type === "xstate.error.actor.failing"
              ? Effect.withFiber((fiber) => Effect.sync(() => {
                interruptedAfterEnqueue = true
                fiber.interruptUnsafe(interruptor)
              }))
              : Effect.void
          ),
        }))
      }
      const failing = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.fail(error),
      })
      const failingChild = yield* Scope.provide(createActor(failing, { parent, id: "failing" }), owner)
      child = failingChild
      const starting = yield* Effect.forkIn(failingChild.start, observers, { startImmediately: true })
      const inspected = yield* waitForStartupLatch(inspectionEntered)
      const beforeRelease = received.length
      let sent = true
      if (stopAt === "inspection") {
        const stop = yield* Effect.forkIn(parent.send({ type: "STOP_CHILD" }), observers, { startImmediately: true })
        sent = yield* eventually(Effect.sync(() => stop.pollUnsafe() !== undefined))
      } else {
        yield* Deferred.done(inspectionRelease, Exit.void)
      }
      const delivered = yield* eventually(Effect.sync(() => received.length === 1))
      const started = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined))
      const startExit = starting.pollUnsafe()
      // The barrier confirms that any earlier duplicate reached the parent before the assertion.
      const barrier = yield* Effect.forkIn(parent.send({ type: "BARRIER" }), observers, { startImmediately: true })
      const flushed = yield* eventually(Effect.sync(() => barrier.pollUnsafe() !== undefined))
      const barrierExit = barrier.pollUnsafe()
      const parentSnapshot = yield* parent.getSnapshot
      const childSnapshot = yield* failingChild.getSnapshot
      yield* Deferred.done(inspectionRelease, Exit.void)
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(inspected)
      assert.strictEqual(beforeRelease, 0, "inspection precedes error delivery")
      assert.isTrue(sent)
      assert.isTrue(started)
      assert.isTrue(startExit !== undefined && Exit.isSuccess(startExit))
      assert.isTrue(flushed && barrierExit !== undefined && Exit.isSuccess(barrierExit))
      assert.isTrue(delivered, stopAt + " delivers the child error")
      assert.deepStrictEqual(received, [error])
      assert.strictEqual(interrupted, stopAt === "inspection")
      assert.strictEqual(interruptedAfterEnqueue, stopAt === "after-enqueue")
      assert.strictEqual(parentSnapshot.status, "active")
      assert.strictEqual(childSnapshot.status, "error")
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] parent emissions end before owner closure waits for child cleanup", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const startupEntered = yield* Deferred.make<void>()
      const startupRelease = yield* Deferred.make<void>()
      const childEntered = yield* Deferred.make<void>()
      const forceRelease = yield* Deferred.make<void>()
      let parentEmissions: Stream.Stream<unknown> = Stream.empty
      const observed = { drained: false, finalized: false }
      const child = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.addFinalizer(() => Effect.gen(function* () {
          yield* Deferred.succeed(childEntered, undefined)
          yield* Effect.raceFirst(
            Effect.andThen(Stream.runDrain(parentEmissions), Effect.sync(() => { observed.drained = true })),
            Deferred.await(forceRelease)
          )
          observed.finalized = true
        })),
      })
      const parent = yield* Scope.provide(createActor(createMachine({
        invoke: { id: "emissions-child", src: child },
      }), {
        devTools: () => Effect.andThen(Deferred.succeed(startupEntered, undefined), Deferred.await(startupRelease)),
      }), owner)
      parentEmissions = parent.emissions
      const starting = yield* Effect.forkChild(parent.start, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(startupEntered)
      const reading = yield* Effect.forkChild(Stream.runCollect(parent.emissions), { startImmediately: true })
      const closing = yield* Effect.forkChild(Scope.close(owner, Exit.void), { startImmediately: true })
      const reachedChild = yield* waitForStartupLatch(childEntered)
      const closedBeforeRelease = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && reading.pollUnsafe() !== undefined && closing.pollUnsafe() !== undefined))
      const drainedBeforeRelease = observed.drained
      const finalizedBeforeRelease = observed.finalized
      yield* Deferred.succeed(forceRelease, undefined)
      yield* Deferred.succeed(startupRelease, undefined)
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(reading)
      yield* Fiber.interrupt(closing)

      assert.isTrue(reachedStartup)
      assert.isTrue(reachedChild)
      assert.isTrue(closedBeforeRelease, "owner closure releases startup and emissions readers")
      assert.isTrue(drainedBeforeRelease, "the child drains the parent emissions")
      assert.isTrue(finalizedBeforeRelease, "the child finalizer finishes")
    })
  )

  it.effect("[COV-1] [P0] owner closure preserves emissions order during child cleanup", () =>
    Effect.forEach(["owner", "stop"], (termination) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const cleanupEntered = yield* Deferred.make<void>()
      const cleanupRelease = yield* Deferred.make<void>()
      const child = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.addFinalizer(() =>
          Effect.andThen(Deferred.succeed(cleanupEntered, undefined), Deferred.await(cleanupRelease))),
      })
      const parent = yield* Scope.provide(createActor(createMachine({
        invoke: { id: "emissions-order-child", src: child },
      })), owner)
      yield* parent.start
      const reading = yield* Effect.forkChild(Stream.runCollect(parent.emissions), { startImmediately: true })
      const closing = yield* Effect.forkChild(
        termination === "owner" ? Scope.close(owner, Exit.void) : parent.stop,
        { startImmediately: true }
      )
      const reachedCleanup = yield* waitForStartupLatch(cleanupEntered)
      const readerReturned = yield* eventually(Effect.sync(() => reading.pollUnsafe() !== undefined))
      const closeWaited = closing.pollUnsafe() === undefined
      yield* Deferred.succeed(cleanupRelease, undefined)
      const bothReturned = yield* eventually(Effect.sync(() =>
        closing.pollUnsafe() !== undefined && reading.pollUnsafe() !== undefined))
      yield* Fiber.interrupt(closing)
      yield* Fiber.interrupt(reading)
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(reachedCleanup)
      assert.isTrue(closeWaited)
      assert.strictEqual(readerReturned, termination === "owner")
      assert.isTrue(bothReturned)
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] startup and transitions survive a closed creator scheduler", () =>
    Effect.forEach(["startup-first", "resource-first"] as const, (startupCleanupOrder) =>
      Effect.gen(function* () {
        const owner = yield* Scope.make()
        const observers = yield* Scope.make()
        const tasks: Array<() => void> = []
        let closed = false
        let starts = 0
        let events = 0
        const messages: Array<string> = []
        const schedulerMatches: Array<boolean> = []
        const scheduler: Scheduler.Scheduler = {
          executionMode: "async",
          shouldYield: () => false,
          makeDispatcher: () => ({
            scheduleTask: (task) => { if (!closed) tasks.push(task) },
            flush: () => { while (!closed && tasks.length > 0) tasks.shift()?.() },
          }),
        }
        const logic = makeActorLogic<CountSnapshot, { readonly type: "PING" }, unknown, EventObject, Mailbox>({
          ...counterMembers,
          startupCleanupOrder,
          getInitialSnapshot: () => Effect.gen(function* () {
            schedulerMatches.push((yield* Scheduler.Scheduler) === scheduler)
            return { ...active(), count: 0 }
          }),
          start: () => Effect.gen(function* () {
            yield* Effect.yieldNow
            schedulerMatches.push((yield* Scheduler.Scheduler) === scheduler)
            const mailbox = yield* Mailbox
            mailbox.sent.push("startup")
            starts += 1
          }),
          transition: (snapshot, event: EventObject) => event.type === "PING"
            ? Effect.gen(function* () {
              yield* Effect.yieldNow
              schedulerMatches.push((yield* Scheduler.Scheduler) === scheduler)
              const mailbox = yield* Mailbox
              mailbox.sent.push("transition")
              events += 1
              return snapshot
            })
            : Effect.succeed(snapshot),
        })
        const actor = yield* Effect.scoped(Effect.gen(function* () {
          const local = yield* Effect.acquireRelease(
            Effect.succeed(scheduler),
            () => Effect.sync(() => { closed = true; tasks.length = 0 })
          )
          return yield* Effect.provideService(
            Effect.provideService(
              Scope.provide(createActor(logic, { systemId: "closed-creator-scheduler" }), owner),
              Mailbox,
              { sent: messages }
            ),
            Scheduler.Scheduler,
            local
          )
        }))
        const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
        const startupReturned = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined))
        const sending = yield* Effect.forkIn(actor.send({ type: "PING" }), observers, { startImmediately: true })
        const returned = yield* eventually(Effect.sync(() =>
          starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined))
        const registered = yield* actor.system.get("closed-creator-scheduler")
        if (returned) {
          yield* Scope.close(owner, Exit.void)
          yield* Scope.close(observers, Exit.void)
        } else {
          yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
        }
        assert.isTrue(closed)
        assert.isTrue(startupReturned, "startup completes before the later send")
        assert.isTrue(returned, "startup and delivery do not depend on the closed scheduler")
        assert.strictEqual(starts, 1)
        assert.strictEqual(events, 1)
        assert.deepStrictEqual(messages, ["startup", "transition"])
        assert.deepStrictEqual(schedulerMatches, [true, false, false])
        assert.isTrue(Option.isSome(registered))
      }), { discard: true })
  )

  it.effect("[COV-1] [P0] startup survives closure of the first caller's scheduler", () =>
    Effect.forEach(["startup-first", "resource-first"] as const, (startupCleanupOrder) =>
      Effect.gen(function* () {
        const owner = yield* Scope.make()
        const observers = yield* Scope.make()
        const entered = yield* Deferred.make<void>()
        const release = yield* Deferred.make<void>()
        const tasks: Array<() => void> = []
        let closed = false
        let starts = 0
        let events = 0
        const scheduler: Scheduler.Scheduler = {
          executionMode: "async",
          shouldYield: () => false,
          makeDispatcher: () => ({
            scheduleTask: (task) => { if (!closed) tasks.push(task) },
            flush: () => { while (tasks.length > 0 && !closed) tasks.shift()?.() },
          }),
        }
        const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
          ...counterMembers,
          startupCleanupOrder,
          start: () => Effect.andThen(
            Effect.sync(() => { starts += 1 }),
            Effect.andThen(Deferred.succeed(entered, undefined), Deferred.await(release))
          ),
          transition: (snapshot, event: EventObject) => Effect.sync(() => {
            if (event.type === "INC") events += 1
            return snapshot
          }),
        })
        const actor = yield* Scope.provide(createActor(logic, { systemId: "caller-scheduler" }), owner)
        const first = yield* Effect.forkIn(Effect.scoped(Effect.gen(function* () {
          const local = yield* Effect.acquireRelease(
            Effect.succeed(scheduler),
            () => Effect.sync(() => { closed = true; tasks.length = 0 })
          )
          yield* Effect.provideService(actor.start, Scheduler.Scheduler, local)
        })), observers, { startImmediately: true })
        const reachedStartup = yield* waitForStartupLatch(entered)
        yield* Fiber.interrupt(first)
        const second = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
        const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
        yield* settle
        const waited = second.pollUnsafe() === undefined && sending.pollUnsafe() === undefined
        yield* Deferred.succeed(release, undefined)
        const returned = yield* eventually(Effect.sync(() =>
          second.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined))
        if (returned) {
          yield* Scope.close(owner, Exit.void)
          yield* Scope.close(observers, Exit.void)
        } else {
          yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
        }
        assert.isTrue(reachedStartup, "the actor starts without the caller's scheduler")
        assert.isTrue(closed)
        assert.isTrue(waited)
        assert.isTrue(returned)
        assert.strictEqual(starts, 1)
        assert.strictEqual(events, 1)
      }), { discard: true })
  )

  it("[COV-1] [P0] synchronous actor workflows complete with Effect.runSync", () => {
    for (const mode of ["default", "provided"] as const) {
      const messages: Array<string> = []
      const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Mailbox | Scope.Scope>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          const mailbox = yield* Mailbox
          mailbox.sent.push("start")
          yield* Effect.addFinalizer(() => Effect.sync(() => { mailbox.sent.push("cleanup") }))
        }),
        transition: (snapshot, event: EventObject) => Effect.gen(function* () {
          const mailbox = yield* Mailbox
          mailbox.sent.push(event.type)
          return event.type === "xstate.stop"
            ? { ...snapshot, status: "stopped" }
            : { ...snapshot, count: snapshot.count + 1 }
        }),
      })
      const program = Effect.provideService(Effect.scoped(Effect.gen(function* () {
        const actor = yield* createActor(logic)
        yield* actor.start
        yield* actor.send({ type: "INC" })
        const count = (yield* actor.getSnapshot).count
        yield* actor.stop
        return { count, status: (yield* actor.getSnapshot).status }
      })), Mailbox, { sent: messages })
      const run = mode === "provided"
        ? Effect.provideService(program, Scheduler.Scheduler, new Scheduler.MixedScheduler("sync"))
        : program
      assert.deepStrictEqual(Effect.runSync(run), { count: 1, status: "stopped" }, mode)
      assert.deepStrictEqual(messages, ["start", "INC", "xstate.stop", "cleanup"], mode)
    }
  })

  it("[COV-1] [P0] synchronous actor startups can start each other", () => {
    const starts: Array<string> = []
    let startFirst: Effect.Effect<void> = Effect.void
    let startSecond: Effect.Effect<void> = Effect.void
    const firstLogic = makeActorLogic<CountSnapshot, Inc, unknown>({
      ...counterMembers,
      start: () => Effect.andThen(
        Effect.sync(() => { starts.push("first") }),
        Effect.suspend(() => startSecond)
      ),
    })
    const secondLogic = makeActorLogic<CountSnapshot, Inc, unknown>({
      ...counterMembers,
      start: () => Effect.andThen(
        Effect.sync(() => { starts.push("second") }),
        Effect.suspend(() => startFirst)
      ),
    })
    Effect.runSync(Effect.scoped(Effect.gen(function* () {
      const first = yield* createActor(firstLogic)
      const second = yield* createActor(secondLogic)
      startFirst = first.start
      startSecond = second.start
      yield* first.start
      assert.strictEqual((yield* first.getSnapshot).status, "active")
      assert.strictEqual((yield* second.getSnapshot).status, "active")
    })))
    assert.deepStrictEqual(starts, ["first", "second"])
  })

  it.effect("[COV-1] [P0] synchronous no-op calls leave queued actor work alone", () =>
    Effect.scoped(Effect.gen(function* () {
      const held = heldActorScheduler()
      yield* controlActorScheduler(held.scheduler)
      const owner = yield* Scope.make()
      let events = 0
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        transition: (snapshot, event: EventObject) => Effect.sync(() => {
          if (event.type === "INC") events += 1
          return event.type === "xstate.stop" ? { ...snapshot, status: "stopped" } : snapshot
        }),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      const waiting = yield* Scope.provide(createActor(makeActorLogic<CountSnapshot, Inc, unknown>(counterMembers)), owner)
      const relay = yield* Scope.provide(createActor(makeActorLogic<CountSnapshot, { readonly type: "SEND" }, unknown>({
        ...counterMembers,
        transition: (snapshot) => Effect.as(actor.send({ type: "INC" }), snapshot),
      })), owner)
      yield* actor.start
      yield* relay.start
      yield* settle
      held.hold()
      yield* actor.sendUntyped({ type: "INC" })
      assert.isAbove(held.pending, 0)
      assert.strictEqual(events, 0)

      Effect.runSync(actor.start)
      Effect.runSync(waiting.send({ type: "INC" }))
      const invalid = Effect.runSyncExit(Reflect.apply(actor.send, undefined, ["INC"]))
      assert.isTrue(Exit.isFailure(invalid))
      Effect.runSync(relay.send({ type: "SEND" }))
      assert.strictEqual(events, 0, "no-op and re-entrant calls leave the actor queue pending")

      held.release()
      assert.isTrue(yield* eventually(Effect.sync(() => events === 2)))
      yield* Scope.close(owner, Exit.void)
    }))
  )

  it.effect("[COV-1] [P0] synchronous stop claims termination before flushing queued events", () =>
    Effect.scoped(Effect.gen(function* () {
      const held = heldActorScheduler()
      yield* controlActorScheduler(held.scheduler)
      const owner = yield* Scope.make()
      let events = 0
      const actor = yield* Scope.provide(createActor(makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        transition: (snapshot, event: EventObject) => Effect.sync(() => {
          if (event.type === "INC") events += 1
          return event.type === "xstate.stop" ? { ...snapshot, status: "stopped" } : snapshot
        }),
      })), owner)
      yield* actor.start
      yield* settle
      held.hold()
      yield* actor.sendUntyped({ type: "INC" })
      assert.isAbove(held.pending, 0)
      const immediate: Scheduler.Scheduler = {
        executionMode: "sync",
        shouldYield: () => false,
        makeDispatcher: () => ({ scheduleTask: (task) => task(), flush: () => undefined }),
      }
      Effect.runSync(Effect.provideService(actor.stop, Scheduler.Scheduler, immediate))
      assert.strictEqual(events, 0)
      assert.strictEqual((yield* actor.getSnapshot).status, "stopped")
      held.release()
      yield* Scope.close(owner, Exit.void)
    }))
  )

  it.effect("[COV-1] [P0] stopped synchronous sends do not flush queued actor work", () =>
    Effect.scoped(Effect.gen(function* () {
      const held = heldActorScheduler()
      yield* controlActorScheduler(held.scheduler)
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      let events = 0
      const actor = yield* Scope.provide(createActor(makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        transition: (snapshot, event: EventObject) => Effect.sync(() => {
          if (event.type === "INC") events += 1
          return event.type === "xstate.stop" ? { ...snapshot, status: "stopped" } : snapshot
        }),
      })), owner)
      yield* actor.start
      yield* settle
      held.hold()
      yield* actor.sendUntyped({ type: "INC" })
      assert.isAbove(held.pending, 0)
      const stopping = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
      const executedBefore = held.executed
      assert.strictEqual(executedBefore, 0)
      Effect.runSync(actor.send({ type: "INC" }))
      Effect.runSync(actor.start)
      assert.strictEqual(events, 0)
      assert.strictEqual(held.executed, executedBefore, "stopped calls do not flush the actor dispatcher")
      held.release()
      assert.isTrue(yield* eventually(Effect.sync(() => stopping.pollUnsafe() !== undefined)))
      yield* Fiber.join(stopping)
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(observers, Exit.void)
    }))
  )

  it.effect("[COV-1] [P0] a synchronous caller can use an asynchronously created actor", () =>
    Effect.scoped(Effect.gen(function* () {
      const actor = yield* createActor(makeActorLogic<CountSnapshot, Inc, unknown>(counterMembers))
      Effect.runSync(actor.start)
      Effect.runSync(actor.send({ type: "INC" }))
      assert.strictEqual((yield* actor.getSnapshot).count, 1)
      Effect.runSync(actor.stop)
    }))
  )

  it.effect("[COV-1] [P0] runSync rejects startup that waits for asynchronous work", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const completed = yield* Deferred.make<void>()
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          yield* Deferred.succeed(entered, undefined)
          yield* Deferred.await(release)
          yield* Deferred.succeed(completed, undefined)
        }),
      })
      const program = Scope.provide(Effect.gen(function* () {
        const actor = yield* createActor(logic)
        yield* actor.start
      }), owner)
      const exit = Effect.runSyncExit(program)
      assert.isTrue(Exit.isFailure(exit) && exit.cause.reasons.some((reason) =>
        Cause.isDieReason(reason) && Cause.isAsyncFiberError(reason.defect)))
      assert.isTrue(yield* Deferred.isDone(entered))
      assert.isFalse(yield* Deferred.isDone(completed))
      yield* Deferred.succeed(release, undefined)
      assert.isTrue(yield* eventually(Deferred.isDone(completed)))
      yield* Scope.close(owner, Exit.void)
    })
  )

  it.effect("[COV-1] [P0] synchronous actor work and recovery do not need asynchronous timers", () =>
    Effect.provideService(
      Effect.scoped(Effect.gen(function* () {
        const owner = yield* Scope.make()
        const observers = yield* Scope.make()
        const original: unknown = Reflect.get(globalThis, "setImmediate")
        let discarded = 0
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            Reflect.set(globalThis, "setImmediate", () => { discarded += 1 })
          }),
          () => Effect.sync(() => { Reflect.set(globalThis, "setImmediate", original) })
        )
        let starts = 0
        let events = 0
        let cleanups = 0
        const modes: Array<string> = []
        const logic = makeActorLogic<CountSnapshot, { readonly type: "PING" }, unknown>({
          ...counterMembers,
          start: () => Effect.gen(function* () {
            modes.push((yield* Scheduler.Scheduler).executionMode)
            starts += 1
          }),
          transition: (snapshot, event: EventObject) => event.type === "PING"
            ? Effect.gen(function* () {
              modes.push((yield* Scheduler.Scheduler).executionMode)
              events += 1
              return snapshot
            })
            : Effect.succeed(snapshot),
        })
        const actor = yield* Scope.provide(createActor(logic), owner)
        const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
        const sending = yield* Effect.forkIn(actor.send({ type: "PING" }), observers, { startImmediately: true })
        const returned = yield* eventually(Effect.sync(() =>
          starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined))

        const defect = new Error("synchronous scheduler defect")
        const fallback = new Scheduler.MixedScheduler("sync")
        let reject = false
        const scheduler: Scheduler.Scheduler = {
          executionMode: "sync",
          shouldYield: () => false,
          makeDispatcher: () => {
            const normal = fallback.makeDispatcher()
            return {
              scheduleTask: (task, priority) => {
                if (reject) {
                  reject = false
                  throw defect
                }
                normal.scheduleTask(task, priority)
              },
              flush: () => normal.flush(),
            }
          },
        }
        const failingLogic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
          ...counterMembers,
          getInitialSnapshot: () => Effect.as(
            Effect.addFinalizer(() => Effect.sync(() => { cleanups += 1 })),
            { ...active(), count: 0 }
          ),
        })
        const failing = yield* Scope.provide(createActor(failingLogic), owner)
        yield* controlActorScheduler(scheduler)
        reject = true
        const failingStart = yield* Effect.forkIn(Effect.exit(failing.start), observers, { startImmediately: true })
        const recoveryReturned = yield* eventually(Effect.sync(() => failingStart.pollUnsafe() !== undefined))
        const failure = failingStart.pollUnsafe()
        const rejectedTimers = discarded
        yield* Effect.sync(() => { Reflect.set(globalThis, "setImmediate", original) })
        const closing = yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
        const closed = yield* eventually(Effect.sync(() => closing.pollUnsafe() !== undefined))
        if (closed) yield* Scope.close(observers, Exit.void)

        assert.isTrue(returned, "startup and delivery do not depend on asynchronous timers")
        assert.strictEqual(starts, 1)
        assert.strictEqual(events, 1)
        assert.deepStrictEqual(modes, ["sync", "sync"])
        assert.isTrue(recoveryReturned, "scheduler failure recovery does not depend on asynchronous timers")
        assert.isTrue(failure !== undefined && Exit.isSuccess(failure) && Exit.isFailure(failure.value) &&
          failure.value.cause.reasons.some((reason) => Cause.isDieReason(reason) && reason.defect === defect))
        assert.strictEqual(cleanups, 1)
        assert.strictEqual(rejectedTimers, 0)
        assert.isTrue(closed)
      })),
      Scheduler.Scheduler,
      new Scheduler.MixedScheduler("sync")
    )
  )

  it.effect("[COV-1] [P0] a synchronous actor scheduler cannot run startup before throwing", () =>
    Effect.forEach(["startup-first", "resource-first"] as const, (startupCleanupOrder) =>
      Effect.scoped(Effect.gen(function* () {
        const owner = yield* Scope.make()
        const defect = new Error("owner scheduler ran then failed")
        const normal = new Scheduler.MixedScheduler("async")
        let reject = false
        let scheduled = 0
        let starts = 0
        let cleanups = 0
        const scheduler: Scheduler.Scheduler = {
          executionMode: "sync",
          shouldYield: () => false,
          makeDispatcher: () => {
            const fallback = normal.makeDispatcher()
            return {
              scheduleTask: (task, priority) => {
                if (reject && scheduled++ === 0) {
                  task()
                  throw defect
                }
                fallback.scheduleTask(task, priority)
              },
              flush: () => fallback.flush(),
            }
          },
        }
        const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
          ...counterMembers,
          startupCleanupOrder,
          getInitialSnapshot: () => Effect.as(
            Effect.addFinalizer(() => Effect.sync(() => { cleanups += 1 })),
            { ...active(), count: 0 }
          ),
          transition: (snapshot, event: EventObject) =>
            Effect.succeed(event.type === "xstate.stop" ? { ...snapshot, status: "stopped" } : snapshot),
          start: () => Effect.sync(() => { starts += 1 }),
        })
        const actor = yield* Scope.provide(
          Effect.provideService(createActor(logic, { systemId: "synchronous-owner-scheduler" }), Scheduler.Scheduler, scheduler),
          owner
        )
        yield* controlActorScheduler(scheduler)
        reject = true
        const result = yield* Effect.exit(actor.start)
        const registered = yield* actor.system.get("synchronous-owner-scheduler")
        yield* Scope.close(owner, Exit.void)

        assert.isTrue(Exit.isFailure(result) &&
          result.cause.reasons.some((reason) => Cause.isDieReason(reason) && reason.defect === defect))
        assert.strictEqual(starts, 0)
        assert.strictEqual(cleanups, 1)
        assert.isTrue(Option.isNone(registered))
      })), { discard: true })
  )

  it.effect("[COV-1] [P0] a startup fork defect cleans up and releases overlapping callers", () =>
    Effect.forEach([
      { startupCleanupOrder: "startup-first", mode: "plain" },
      { startupCleanupOrder: "resource-first", mode: "plain" },
      { startupCleanupOrder: "startup-first", mode: "interrupted" },
      { startupCleanupOrder: "resource-first", mode: "interrupted" },
      { startupCleanupOrder: "startup-first", mode: "cleanup-defect" },
      { startupCleanupOrder: "resource-first", mode: "cleanup-defect" },
      { startupCleanupOrder: "startup-first", mode: "stop-first" },
      { startupCleanupOrder: "resource-first", mode: "stop-first" },
      { startupCleanupOrder: "startup-first", mode: "owner-reentry" },
      { startupCleanupOrder: "resource-first", mode: "owner-reentry" },
      { startupCleanupOrder: "startup-first", mode: "owner-concurrent" },
      { startupCleanupOrder: "resource-first", mode: "owner-concurrent" },
      { startupCleanupOrder: "startup-first", mode: "queued-defect" },
      { startupCleanupOrder: "resource-first", mode: "queued-defect" },
      { startupCleanupOrder: "startup-first", mode: "sync-defect" },
      { startupCleanupOrder: "resource-first", mode: "sync-defect" },
    ] as const, ({ startupCleanupOrder, mode }) => {
      const entries: Array<Logger.Options<unknown>> = []
      const cleanupDefect = new Error("startup fork cleanup defect")
      return Effect.scoped(Effect.provide(Effect.gen(function* () {
        const owner = yield* Scope.make()
        const observers = yield* Scope.make()
        const resourceEntered = yield* Deferred.make<void>()
        const resourceRelease = yield* Deferred.make<void>()
        const stopEntered = yield* Deferred.make<void>()
        const stopRelease = yield* Deferred.make<void>()
        const defect = new Error("startup fork scheduler defect")
        const tasks: Array<() => void> = []
        let yielding = true
        let reject = false
        let rejected = 0
        let startupRan = false
        const scheduler: Scheduler.Scheduler = {
          executionMode: "async",
          shouldYield: () => yielding,
          makeDispatcher: () => ({
            scheduleTask: (task) => { tasks.push(task) },
            flush: () => {},
          }),
        }
        const normal = new Scheduler.MixedScheduler("async")
        const ownerScheduler: Scheduler.Scheduler = {
          executionMode: "async",
          shouldYield: () => false,
          makeDispatcher: () => {
            const fallback = normal.makeDispatcher()
            return {
              scheduleTask: (task, priority) => {
                if (reject) {
                  rejected += 1
                  if (mode === "queued-defect") tasks.push(task)
                  if (mode === "sync-defect") task()
                  throw defect
                }
                fallback.scheduleTask(task, priority)
              },
              flush: () => fallback.flush(),
            }
          },
        }
        const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
          ...counterMembers,
          startupCleanupOrder,
          getInitialSnapshot: () => Effect.gen(function* () {
            yield* Effect.addFinalizer(() => Effect.andThen(
              Effect.andThen(Deferred.succeed(resourceEntered, undefined), Deferred.await(resourceRelease)),
              mode === "cleanup-defect"
                ? Effect.die(cleanupDefect)
                : mode === "owner-reentry" ? Scope.close(owner, Exit.void) : Effect.void
            ))
            return { ...active(), count: 0 }
          }),
          transition: (snapshot, event: EventObject) => {
            if (event.type !== "xstate.stop") return Effect.succeed(snapshot)
            return Effect.andThen(
              mode === "stop-first"
                ? Effect.andThen(Deferred.succeed(stopEntered, undefined), Deferred.await(stopRelease))
                : Effect.void,
              Effect.succeed<CountSnapshot>({ ...snapshot, status: "stopped" })
            )
          },
          start: () => Effect.sync(() => { startupRan = true }),
        })
        const actor = yield* Scope.provide(
          Effect.provideService(createActor(logic, { systemId: "failed-start-worker" }), Scheduler.Scheduler, ownerScheduler),
          owner
        )
        const first = yield* Effect.forkIn(
          Effect.exit(Effect.provideService(actor.start, Scheduler.Scheduler, scheduler)),
          observers,
          { startImmediately: true }
        )
        let sending: Fiber.Fiber<void> | undefined
        for (let step = 0; step < 1000; step++) {
          tasks.shift()?.()
          const probe = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
          if (probe.pollUnsafe() === undefined) {
            sending = probe
            break
          }
        }
        const claimed = sending !== undefined && tasks.length === 1
        const second = yield* Effect.forkIn(Effect.exit(actor.start), observers, { startImmediately: true })
        const stopping = mode === "stop-first"
          ? yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
          : undefined
        const stopClaimed = mode !== "stop-first" || (yield* waitForStartupLatch(stopEntered))
        yield* controlActorScheduler(ownerScheduler)
        reject = true
        yielding = false
        tasks.shift()?.()
        yield* Deferred.succeed(stopRelease, undefined)
        const reachedCleanup = yield* waitForStartupLatch(resourceEntered)
        const waited = first.pollUnsafe() === undefined && second.pollUnsafe() === undefined &&
          sending !== undefined && sending.pollUnsafe() === undefined
        const closing = mode === "owner-concurrent"
          ? yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
          : undefined
        yield* settle
        const ownerWaited = closing === undefined || closing.pollUnsafe() === undefined
        const interrupter = mode === "interrupted"
          ? yield* Effect.forkIn(Fiber.interrupt(first), observers, { startImmediately: true })
          : undefined
        const interrupted = mode !== "interrupted" ||
          (yield* eventually(Effect.sync(() => interrupter?.pollUnsafe() !== undefined)))
        const othersWaited = second.pollUnsafe() === undefined && sending?.pollUnsafe() === undefined
        yield* Deferred.succeed(resourceRelease, undefined)
        const returned = yield* eventually(Effect.sync(() =>
          first.pollUnsafe() !== undefined && second.pollUnsafe() !== undefined && sending?.pollUnsafe() !== undefined &&
          (stopping === undefined || stopping.pollUnsafe() !== undefined) &&
          (closing === undefined || closing.pollUnsafe() !== undefined)))
        for (let step = 0; step < 1000 && tasks.length > 0; step++) tasks.shift()?.()
        yield* settle
        const firstExit = first.pollUnsafe()
        const secondExit = second.pollUnsafe()
        const reported = mode !== "cleanup-defect" || (yield* eventually(Effect.sync(() =>
          entries.some((entry) => entry.cause.reasons.some((reason) =>
            Cause.isDieReason(reason) && reason.defect === cleanupDefect)))))
        const snapshot = yield* actor.getSnapshot
        const registered = yield* actor.system.get("failed-start-worker")
        if (returned) {
          yield* Scope.close(owner, Exit.void)
          yield* Scope.close(observers, Exit.void)
        } else {
          yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
        }

        const hasDefect = (exit: Exit.Exit<Exit.Exit<void>> | undefined) =>
          exit !== undefined && Exit.isSuccess(exit) && Exit.isFailure(exit.value) &&
          exit.value.cause.reasons.some((reason) => Cause.isDieReason(reason) && reason.defect === defect)
        assert.isTrue(claimed, "the second start and send overlap the worker installation")
        assert.isTrue(stopClaimed, "stop claims termination before the fork defect")
        assert.strictEqual(rejected, 1)
        assert.isTrue(reachedCleanup)
        assert.isTrue(waited, "both starts and the send wait for resource cleanup")
        assert.isTrue(ownerWaited, "a concurrent owner waits for the actor cleanup")
        assert.isFalse(startupRan, "a queued failed worker cannot start after cleanup")
        assert.isTrue(interrupted, "the first caller remains interruptible during cleanup")
        assert.isTrue(othersWaited, "interrupting the first caller does not release the other callers")
        assert.isTrue(returned)
        if (mode === "interrupted") {
          assert.isTrue(firstExit !== undefined && Exit.isFailure(firstExit) && Cause.hasInterruptsOnly(firstExit.cause))
        } else if (mode === "stop-first") {
          assert.isTrue(firstExit !== undefined && Exit.isSuccess(firstExit) && Exit.isSuccess(firstExit.value))
        } else {
          assert.isTrue(hasDefect(firstExit), "the first start retains the scheduler defect")
        }
        if (mode === "stop-first") {
          assert.isTrue(secondExit !== undefined && Exit.isSuccess(secondExit) && Exit.isSuccess(secondExit.value))
        } else {
          assert.isTrue(hasDefect(secondExit), "the overlapping start shares the scheduler defect")
        }
        assert.isTrue(reported, "a cleanup defect is reported")
        assert.isTrue(Option.isNone(registered))
        assert.strictEqual(snapshot.status, "stopped")
      }), Logger.layer([Logger.make((entry) => { entries.push(entry) })])))
    }, { discard: true })
  )

  it.effect("[COV-1] [P0] a failed mailbox installation cleans up and releases callers", () =>
    Effect.forEach([
      { startupCleanupOrder: "startup-first", mode: "direct" },
      { startupCleanupOrder: "resource-first", mode: "direct" },
      { startupCleanupOrder: "startup-first", mode: "queued" },
      { startupCleanupOrder: "resource-first", mode: "queued" },
      { startupCleanupOrder: "startup-first", mode: "synchronous" },
      { startupCleanupOrder: "resource-first", mode: "synchronous" },
    ] as const, ({ startupCleanupOrder, mode }) => Effect.scoped(Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const cleanupEntered = yield* Deferred.make<void>()
      const cleanupRelease = yield* Deferred.make<void>()
      const defect = new Error("mailbox scheduler defect")
      const normal = new Scheduler.MixedScheduler("async")
      const queued: Array<() => void> = []
      let reject = false
      let rejected = 0
      let starts = 0
      let events = 0
      let cleanups = 0
      const scheduler: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: () => false,
        makeDispatcher: () => {
          const fallback = normal.makeDispatcher()
          return {
            scheduleTask: (task, priority) => {
              if (reject) {
                reject = false
                rejected += 1
                if (mode === "queued") queued.push(task)
                if (mode === "synchronous") task()
                throw defect
              }
              fallback.scheduleTask(task, priority)
            },
            flush: () => fallback.flush(),
          }
        },
      }
      const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
        ...counterMembers,
        startupCleanupOrder,
        getInitialSnapshot: () => Effect.as(
          Effect.addFinalizer(() => Effect.gen(function* () {
            cleanups += 1
            yield* Deferred.succeed(cleanupEntered, undefined)
            yield* Deferred.await(cleanupRelease)
          })),
          { ...active(), count: 0 }
        ),
        start: () => Effect.gen(function* () {
          starts += 1
          yield* Deferred.succeed(entered, undefined)
          yield* Deferred.await(release)
          reject = true
        }),
        transition: (snapshot, event: EventObject) => Effect.sync(() => {
          if (event.type === "INC") events += 1
          return event.type === "xstate.stop" ? { ...snapshot, status: "stopped" } : snapshot
        }),
      })
      const actor = yield* Scope.provide(createActor(logic, { systemId: "mailbox-install-defect" }), owner)
      yield* controlActorScheduler(scheduler)
      const first = yield* Effect.forkIn(Effect.exit(actor.start), observers, { startImmediately: true })
      const started = yield* waitForStartupLatch(entered)
      const second = yield* Effect.forkIn(Effect.exit(actor.start), observers, { startImmediately: true })
      const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
      yield* Deferred.succeed(release, undefined)
      const reachedCleanup = yield* waitForStartupLatch(cleanupEntered)
      const held = first.pollUnsafe() === undefined && second.pollUnsafe() === undefined &&
        sending.pollUnsafe() === undefined
      yield* Deferred.succeed(cleanupRelease, undefined)
      const returned = yield* eventually(Effect.sync(() =>
        first.pollUnsafe() !== undefined && second.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined))
      const firstExit = first.pollUnsafe()
      const secondExit = second.pollUnsafe()
      const registered = yield* actor.system.get("mailbox-install-defect")
      const lateStart = yield* Effect.forkIn(Effect.exit(actor.start), observers, { startImmediately: true })
      const lateSend = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
      const lateReturned = yield* eventually(Effect.sync(() =>
        lateStart.pollUnsafe() !== undefined && lateSend.pollUnsafe() !== undefined))
      for (const task of queued) task()
      yield* settle
      const snapshot = yield* actor.getSnapshot
      if (returned && lateReturned) {
        yield* Scope.close(owner, Exit.void)
        yield* Scope.close(observers, Exit.void)
      } else {
        yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
      }
      const hasDefect = (exit: Exit.Exit<Exit.Exit<void>> | undefined) =>
        exit !== undefined && Exit.isSuccess(exit) && Exit.isFailure(exit.value) &&
        exit.value.cause.reasons.some((reason) => Cause.isDieReason(reason) && reason.defect === defect)

      assert.isTrue(started)
      assert.strictEqual(rejected, 1)
      assert.isTrue(reachedCleanup, "a failed mailbox installation starts actor cleanup")
      assert.isTrue(held, "startup callers and the send wait for cleanup")
      assert.isTrue(returned, "startup callers and the send return after cleanup")
      assert.isTrue(hasDefect(firstExit), "the first caller receives the scheduling defect")
      assert.isTrue(hasDefect(secondExit), "the overlapping caller receives the same defect")
      assert.isTrue(lateReturned, "later calls cannot remain on an abandoned mailbox")
      assert.isTrue(Option.isNone(registered), "the failed actor unregisters")
      assert.strictEqual(starts, 1)
      assert.strictEqual(events, 0, "a failed mailbox worker cannot consume queued events")
      assert.strictEqual(cleanups, 1)
      assert.strictEqual(snapshot.status, "stopped")
    })), { discard: true })
  )

  it.effect("[COV-1] [P0] owner closure between the startup claim and worker installation releases waiters", () =>
    Effect.gen(function* () {
      const tasks: Array<() => void> = []
      const scheduler: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: () => true,
        makeDispatcher: () => ({
          scheduleTask: (task) => { tasks.push(task) },
          flush: () => {
            for (let step = 0; step < 1000; step++) {
              const task = tasks.shift()
              if (task === undefined) {
                return
              }
              task()
            }
          },
        }),
      }
      const work = { init: 0, start: 0 }
      const owner = yield* Scope.make()
      const actor = yield* Scope.provide(createActor(makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.sync(() => { work.start += 1 }),
      }), {
        systemId: "startup-claim-race",
        inspect: (event) => Effect.sync(() => {
          if (event.type === "@xstate.event" && event.event.type === "xstate.init") {
            work.init += 1
          }
        }),
      }), owner)
      const starting = yield* Effect.forkChild(
        Effect.provideService(actor.start, Scheduler.Scheduler, scheduler),
        { startImmediately: true }
      )
      let pendingSend: Fiber.Fiber<void> | undefined
      for (let step = 0; step < 1000; step++) {
        tasks.shift()?.()
        const probe = yield* Effect.forkChild(actor.send({ type: "INC" }), { startImmediately: true })
        if (probe.pollUnsafe() === undefined) {
          pendingSend = probe
          break
        }
      }
      const claimed = pendingSend !== undefined
      const queuedAtClaim = tasks.length
      yield* Scope.close(owner, Exit.void)
      for (let step = 0; step < 1000 && tasks.length > 0; step++) {
        tasks.shift()?.()
      }
      const startupReturned = starting.pollUnsafe() !== undefined
      const sendReturned = pendingSend?.pollUnsafe() !== undefined
      const registered = yield* actor.system.get("startup-claim-race")
      yield* Fiber.interrupt(starting)
      if (pendingSend !== undefined) {
        yield* Fiber.interrupt(pendingSend)
      }

      assert.isTrue(claimed, "a send waits after the actor claims running status")
      assert.strictEqual(queuedAtClaim, 1, "the caller is paused before it installs the worker")
      assert.isTrue(startupReturned, "the start caller returns after owner closure")
      assert.isTrue(sendReturned, "the pending send returns after owner closure")
      assert.deepStrictEqual(work, { init: 0, start: 0 })
      assert.isTrue(Option.isNone(registered))
    })
  )

  it.effect("[COV-1] [P0] registration racing stop leaves no system or session entry", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const registerEntered = yield* Deferred.make<void>()
      const registerRelease = yield* Deferred.make<void>()
      const unregisterEntered = yield* Deferred.make<void>()
      const unregisterRelease = yield* Deferred.make<void>()
      const tasks: Array<() => void> = []
      const sessions = new Set<string>()
      let callerId: number | undefined
      const scheduler: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: (fiber) => {
          callerId ??= fiber.id
          return fiber.id === callerId
        },
        makeDispatcher: () => ({
          scheduleTask: (task) => { tasks.push(task) },
          flush: () => {
            for (let step = 0; step < 1000; step++) {
              const task = tasks.shift()
              if (task === undefined) {
                return
              }
              task()
            }
          },
        }),
      }
      const actor = yield* Scope.provide(createActor(
        makeActorLogic<CountSnapshot, Inc, unknown>(counterMembers),
        { systemId: "startup-registration-stop" }
      ), owner)
      const register = actor.system.register
      const unregister = actor.system.unregister
      Object.defineProperty(actor.system, "register", {
        configurable: true,
        value: (...args: Parameters<typeof register>) => Effect.gen(function* () {
          yield* Deferred.succeed(registerEntered, undefined)
          yield* Deferred.await(registerRelease)
          const id = yield* register(...args)
          sessions.add(id)
          return id
        }),
      })
      Object.defineProperty(actor.system, "unregister", {
        configurable: true,
        value: (...args: Parameters<typeof unregister>) => Effect.gen(function* () {
          yield* unregister(...args)
          sessions.delete(args[0].sessionId)
          yield* Deferred.succeed(unregisterEntered, undefined)
          yield* Deferred.await(unregisterRelease)
        }),
      })
      const starting = yield* Effect.forkIn(
        Effect.provideService(actor.start, Scheduler.Scheduler, scheduler),
        owner,
        { startImmediately: true }
      )
      for (let step = 0; step < 1000 && !(yield* Deferred.isDone(registerEntered)); step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const reachedRegister = yield* Deferred.isDone(registerEntered)
      const stopping = yield* Effect.forkChild(actor.stop, { startImmediately: true })
      yield* settle
      yield* Deferred.succeed(registerRelease, undefined)
      yield* settle
      yield* Deferred.succeed(unregisterRelease, undefined)
      for (let step = 0; step < 1000 && (starting.pollUnsafe() === undefined || stopping.pollUnsafe() === undefined); step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const returned = starting.pollUnsafe() !== undefined && stopping.pollUnsafe() !== undefined
      const registered = yield* actor.system.get("startup-registration-stop")
      const sessionRegistered = sessions.has(actor.sessionId)
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(reachedRegister)
      assert.isTrue(returned)
      assert.isTrue(Option.isNone(registered), "stop removes the system ID")
      assert.isFalse(sessionRegistered, "stop removes the session ID")
    })
  )

  it.effect("[COV-1] [P0] a stopped child cannot reclaim a system ID during startup", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const setEntered = yield* Deferred.make<void>()
      const setRelease = yield* Deferred.make<void>()
      const setFinished = yield* Deferred.make<void>()
      const oldRef = allocateChild()
      const replacement = allocateChild()
      const childLogic = makeActorLogic<CountSnapshot, Inc, unknown>(counterMembers)
      const request = {
        logic: childLogic,
        src: childLogic,
        id: Option.some("old"),
        systemId: Option.some("startup-shared-child"),
        input: undefined,
        syncSnapshot: false,
      }
      const parentLogic = makeActorLogic<CountSnapshot, { readonly type: "GO" }, unknown>({
        ...counterMembers,
        transition: (snapshot, event: EventObject) => event.type !== "GO"
          ? Effect.succeed(snapshot)
          : Effect.gen(function* () {
            const scope = yield* ActorScope
            yield* scope.stopChild(oldRef)
            yield* Deferred.succeed(setRelease, undefined)
            yield* Deferred.await(setFinished)
            yield* scope.spawnChild(replacement, { ...request, id: Option.some("new") })
            return snapshot
          }),
      })
      const parent = yield* Scope.provide(createActor(parentLogic), owner)
      yield* listenForErrors(parent)
      yield* parent.start
      const child = yield* Scope.provide(buildChild(oldRef, request, parent), owner)
      const set = parent.system._set
      Object.defineProperty(parent.system, "_set", {
        configurable: true,
        value: (...args: Parameters<typeof set>) => args[1] === child
          ? Effect.andThen(
            Deferred.succeed(setEntered, undefined),
            Effect.andThen(Deferred.await(setRelease), Effect.tap(set(...args), () => Deferred.succeed(setFinished, undefined)))
          )
          : set(...args),
      })
      const starting = yield* Effect.forkChild(child.start, { startImmediately: true })
      const reachedSet = yield* waitForStartupLatch(setEntered)
      const sending = yield* Effect.forkChild(parent.send({ type: "GO" }), { startImmediately: true })
      const returned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined))
      const parentSnapshot = yield* parent.getSnapshot
      const registered = yield* parent.system.get("startup-shared-child")
      yield* parent.system.unregister(child)
      const afterOldCleanup = yield* parent.system.get("startup-shared-child")
      yield* Deferred.succeed(setRelease, undefined)
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(reachedSet)
      assert.isTrue(returned)
      assert.strictEqual(parentSnapshot.status, "active")
      assert.isTrue(Option.exists(registered, (ref) => ref.id === "new"), "the replacement owns the ID")
      assert.isTrue(Option.exists(afterOldCleanup, (ref) => ref.id === "new"), "old cleanup keeps the replacement")
    })
  )

  it.effect("[COV-1] [P0] an invalid sibling stop does not revoke later registration", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const firstRef = allocateChild()
      const siblingRef = allocateChild()
      const parentLogic = makeActorLogic<CountSnapshot, Inc, unknown>(counterMembers)
      const requesterLogic = makeActorLogic<CountSnapshot, { readonly type: "GO" }, unknown>({
        ...counterMembers,
        transition: (snapshot, event: EventObject) => event.type === "GO"
          ? Effect.as(Effect.flatMap(ActorScope, (scope) => scope.stopChild(siblingRef)), snapshot)
          : Effect.succeed(snapshot),
      })
      const siblingLogic = makeActorLogic<CountSnapshot, Inc, unknown>(counterMembers)
      const parent = yield* Scope.provide(createActor(parentLogic), owner)
      yield* parent.start
      const requester = yield* Scope.provide(buildChild(firstRef, {
        logic: requesterLogic,
        src: requesterLogic,
        id: Option.some("requester"),
        systemId: Option.none(),
        input: undefined,
        syncSnapshot: false,
      }, parent), owner)
      const sibling = yield* Scope.provide(buildChild(siblingRef, {
        logic: siblingLogic,
        src: siblingLogic,
        id: Option.some("sibling"),
        systemId: Option.some("startup-sibling"),
        input: undefined,
        syncSnapshot: false,
      }, parent), owner)
      yield* listenForErrors(requester)
      const before = yield* parent.system.get("startup-sibling")
      yield* requester.start
      yield* requester.send({ type: "GO" })
      const afterInvalidStop = yield* parent.system.get("startup-sibling")
      yield* sibling.start
      const afterStart = yield* parent.system.get("startup-sibling")
      const requesterSnapshot = yield* requester.getSnapshot
      const siblingSnapshot = yield* sibling.getSnapshot
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(Option.exists(before, (ref) => ref === sibling))
      assert.isTrue(Option.isNone(afterInvalidStop), "the invalid stop unregisters immediately")
      assert.isTrue(Option.exists(afterStart, (ref) => ref === sibling), "the sibling can register again")
      assert.strictEqual(requesterSnapshot.status, "error")
      assert.strictEqual(siblingSnapshot.status, "active")
    })
  )

  it.effect("[COV-1] [P0] closing the owner before its startup worker runs releases the caller", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const work = { init: 0, start: 0 }
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.sync(() => { work.start += 1 }),
      })
      const actor = yield* Scope.provide(createActor(logic, {
        systemId: "startup-unrun-worker",
        inspect: (event) => Effect.sync(() => {
          if (event.type === "@xstate.event" && event.event.type === "xstate.init") {
            work.init += 1
          }
        }),
      }), owner)
      const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const closing = yield* Effect.forkChild(Scope.close(owner, Exit.void), { startImmediately: true })
      const allReturned = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined && closing.pollUnsafe() !== undefined))
      const registered = yield* actor.system.get("startup-unrun-worker")
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(closing)

      assert.isTrue(allReturned, "scope closure releases the startup caller")
      assert.deepStrictEqual(work, { init: 0, start: 0 }, "the worker does not run after closure")
      assert.isTrue(Option.isNone(registered), "the worker does not register after closure")
    })
  )

  it.effect("[COV-1] [P0] a spawned child's initial action can start itself", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const seen: Array<string> = []
      const child = createMachine({
        entry: ({ self }) => {
          seen.push("entry")
          return ActorClass.isActor(self)
            ? Effect.andThen(self.start, Effect.sync(() => { seen.push("after-start") }))
            : Effect.void
        },
      })
      const parent = yield* Scope.provide(createActor(createMachine({
        on: { GO: { actions: spawnChild(child, { id: "self-starting-child" }) } },
      })), owner)
      yield* parent.start
      const sending = yield* Effect.forkIn(parent.send({ type: "GO" }), observers, { startImmediately: true })
      const returned = yield* eventually(Effect.sync(() => sending.pollUnsafe() !== undefined))
      const sendExit = sending.pollUnsafe()
      const closing = yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
      const closed = yield* eventually(Effect.sync(() => closing.pollUnsafe() !== undefined))
      if (closed) yield* Scope.close(observers, Exit.void)

      assert.isTrue(returned, "the parent send completes without a startup cycle")
      assert.isTrue(sendExit !== undefined && Exit.isSuccess(sendExit))
      assert.deepStrictEqual(seen, ["entry", "after-start"])
      assert.isTrue(closed)
    })
  )

  it.effect("[COV-1] [P0] child starts preserve their order and can address the parent macrostep", () =>
    Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const order: Array<string> = []
      let parentStart: Effect.Effect<void> = Effect.void
      let sendParent: Effect.Effect<void> = Effect.void
      const first = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          order.push("first:enter")
          yield* parentStart
          yield* sendParent
          yield* Deferred.succeed(entered, undefined)
          yield* Deferred.await(release)
          order.push("first:exit")
        }),
      })
      const second = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.sync(() => { order.push("second:start") }),
      })
      const machine = createMachine({
        id: "startup-ordered-parent",
        on: {
          GO: { actions: [() => { order.push("parent:action") }, spawnChild(first), spawnChild(second)] },
          CHILD: { actions: () => { order.push("parent:child") } },
        },
      })
      const actor = yield* createActor(machine)
      parentStart = actor.start
      sendParent = actor.send({ type: "CHILD" })
      yield* actor.start
      const sending = yield* Effect.forkChild(actor.send({ type: "GO" }), { startImmediately: true })
      const reachedChild = yield* waitForStartupLatch(entered)
      const waitedForFirst = sending.pollUnsafe() === undefined && !order.includes("second:start")
      yield* Deferred.succeed(release, undefined)
      const completed = yield* eventually(Effect.sync(() => sending.pollUnsafe() !== undefined && order.includes("parent:child")))
      yield* actor.stop
      yield* Fiber.interrupt(sending)

      assert.isTrue(reachedChild, "the first child starts during the parent macrostep")
      assert.isTrue(waitedForFirst, "the second child waits for the first child")
      assert.isTrue(completed, "the parent macrostep and its queued event finish")
      assert.deepStrictEqual(order, ["parent:action", "first:enter", "first:exit", "second:start", "parent:child"])
    })
  )

  it.effect("[COV-1] [P0] independently starting actors break a cross-system startup cycle", () =>
    Effect.gen(function* () {
      const firstEntered = yield* Deferred.make<void>()
      const secondEntered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      let startFirst: Effect.Effect<void> = Effect.void
      let startSecond: Effect.Effect<void> = Effect.void
      const firstLogic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.andThen(
          Deferred.succeed(firstEntered, undefined),
          Effect.andThen(Deferred.await(release), Effect.suspend(() => startSecond))
        ),
      })
      const secondLogic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.andThen(
          Deferred.succeed(secondEntered, undefined),
          Effect.andThen(Deferred.await(release), Effect.suspend(() => startFirst))
        ),
      })
      const first = yield* createActor(firstLogic)
      const second = yield* createActor(secondLogic)
      startFirst = first.start
      startSecond = second.start
      const firstStart = yield* Effect.forkChild(first.start, { startImmediately: true })
      const secondStart = yield* Effect.forkChild(second.start, { startImmediately: true })
      const bothEntered = (yield* waitForStartupLatch(firstEntered)) && (yield* waitForStartupLatch(secondEntered))
      yield* Deferred.succeed(release, undefined)
      const completed = yield* eventually(Effect.sync(() =>
        firstStart.pollUnsafe() !== undefined && secondStart.pollUnsafe() !== undefined))
      yield* Fiber.interrupt(firstStart)
      yield* Fiber.interrupt(secondStart)
      yield* Effect.all([first.stop, second.stop], { concurrency: "unbounded", discard: true })

      assert.isTrue(bothEntered)
      assert.isTrue(completed, "each startup releases the other without a cycle")
    })
  )

  it.effect("[COV-1] [P0] startup cycles span separately loaded actor modules", () =>
    Effect.gen(function* () {
      const copy = yield* Effect.promise(() => {
        vi.resetModules()
        return import("../../src/Actor.js")
      })
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const enteredA = yield* Deferred.make<void>()
      const enteredB = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      let startA: Effect.Effect<void> = Effect.void
      let startB: Effect.Effect<void> = Effect.void
      const first = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.andThen(
          Deferred.succeed(enteredA, undefined),
          Effect.andThen(Deferred.await(release), Effect.suspend(() => startB))
        ),
      })
      const second = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.andThen(
          Deferred.succeed(enteredB, undefined),
          Effect.andThen(Deferred.await(release), Effect.suspend(() => startA))
        ),
      })
      const actorA = yield* Scope.provide(createActor(first), owner)
      const actorB = yield* Scope.provide(copy.createActor(second), owner)
      startA = actorA.start
      startB = actorB.start
      const startingA = yield* Effect.forkIn(actorA.start, observers, { startImmediately: true })
      const startingB = yield* Effect.forkIn(actorB.start, observers, { startImmediately: true })
      const bothEntered = (yield* waitForStartupLatch(enteredA)) && (yield* waitForStartupLatch(enteredB))
      yield* Deferred.succeed(release, undefined)
      const returned = yield* eventually(Effect.sync(() =>
        startingA.pollUnsafe() !== undefined && startingB.pollUnsafe() !== undefined))
      const closing = yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
      const closed = yield* eventually(Effect.sync(() => closing.pollUnsafe() !== undefined))
      if (closed) yield* Scope.close(observers, Exit.void)

      assert.isTrue(bothEntered)
      assert.isTrue(returned, "both copies resolve the shared startup cycle")
      assert.isTrue(closed)
    })
  )

  it.effect("[COV-1] [P0] caller stop releases a cross-copy startup wait before the target starts", () =>
    Effect.gen(function* () {
      const copy = yield* Effect.promise(() => {
        vi.resetModules()
        return import("../../src/Actor.js")
      })
      const scope = yield* Effect.scope
      const callerOwner = yield* Scope.fork(scope)
      const targetOwner = yield* Scope.fork(scope)
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const started = yield* Deferred.make<void>()
      const target = yield* Scope.provide(copy.createActor(makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          yield* Deferred.succeed(entered, undefined)
          yield* Deferred.await(release)
          yield* Deferred.succeed(started, undefined)
        }),
      })), targetOwner)
      const caller = yield* Scope.provide(createActor(createMachine({
        on: { GO: { actions: () => target.start } },
      })), callerOwner)
      yield* caller.start
      const sending = yield* Effect.forkChild(caller.send({ type: "GO" }), { startImmediately: true })
      const reachedTarget = yield* waitForStartupLatch(entered)
      const sendWaitedForTarget = sending.pollUnsafe() === undefined
      const stopping = yield* Effect.forkChild(caller.stop, { startImmediately: true })
      yield* eventually(Effect.sync(() => stopping.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined))
      const stopBeforeRelease = stopping.pollUnsafe()
      const sendBeforeRelease = sending.pollUnsafe()
      const startedBeforeRelease = yield* Deferred.isDone(started)

      yield* Deferred.succeed(release, undefined)
      yield* Fiber.join(stopping)
      yield* Fiber.join(sending)
      yield* target.start
      yield* target.send({ type: "INC" })

      assert.notStrictEqual(copy.createActor, createActor)
      assert.isTrue(reachedTarget)
      assert.isTrue(sendWaitedForTarget)
      assert.deepStrictEqual(stopBeforeRelease, Exit.void, "caller stop completes while target startup is held")
      assert.deepStrictEqual(sendBeforeRelease, Exit.void, "caller send completes while target startup is held")
      assert.isFalse(startedBeforeRelease)
      assert.isTrue(yield* Deferred.isDone(started))
      const snapshot = yield* target.getSnapshot
      assert.strictEqual(snapshot.status, "active")
      assert.strictEqual(snapshot.count, 1)
    })
  )

  it.effect("[COV-1] [P0] stopping a parent cancels child startup blocking its macrostep", () =>
    Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const cleanup = { count: 0 }
      const order: Array<string> = []
      const child = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.sync(() => {
            cleanup.count += 1
            order.push("cleanup")
          }))
          yield* Deferred.succeed(entered, undefined)
          yield* Deferred.await(release)
        }),
      })
      const parent = yield* createActor(createMachine({
        id: "startup-parent-stop",
        on: { GO: { actions: [() => { order.push("first") }, spawnChild(child), () => { order.push("last") }] } },
      }))
      yield* parent.start
      const sending = yield* Effect.forkChild(parent.send({ type: "GO" }), { startImmediately: true })
      const reachedChild = yield* waitForStartupLatch(entered)
      const stopping = yield* Effect.forkChild(parent.stop, { startImmediately: true })
      const returned = yield* eventually(Effect.sync(() =>
        stopping.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined))
      const cleanupBeforeRelease = cleanup.count
      yield* Deferred.succeed(release, undefined)
      yield* Fiber.await(stopping)
      yield* Fiber.await(sending)

      assert.isTrue(reachedChild)
      assert.isTrue(returned, "parent stop and send return before child startup is released")
      assert.strictEqual(cleanupBeforeRelease, 1, "child cleanup runs before stop returns")
      assert.deepStrictEqual(order, ["first", "last", "cleanup"])
    })
  )

  it.effect("[COV-1] [P0] parent stop releases an installed child waiting for independent startup", () =>
    Effect.forEach([false, true], (stopParent) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const otherOwner = yield* Scope.make()
      const observers = yield* Scope.make()
      const externalEntered = yield* Deferred.make<void>()
      const releaseExternal = yield* Deferred.make<void>()
      const childEntered = yield* Deferred.make<void>()
      const parentEntered = yield* Deferred.make<void>()
      const order: Array<string> = []
      let starts = 0
      const external = yield* Scope.provide(createActor(makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          starts += 1
          yield* Deferred.succeed(externalEntered, undefined)
          yield* Deferred.await(releaseExternal)
        }),
      }), { systemId: "independent-startup" }), otherOwner)
      const childLogic = makeActorLogic<CountSnapshot, { readonly type: "WAIT" }, unknown, EventObject, Scope.Scope>({
        ...counterMembers,
        start: () => Effect.addFinalizer(() => Effect.sync(() => { order.push("cleanup") })),
        transition: (snapshot, event: EventObject) => Effect.gen(function* () {
          if (event.type === "WAIT") {
            order.push("wait-enter")
            yield* Deferred.succeed(childEntered, undefined)
            yield* external.start
            order.push("wait-exit")
            return snapshot
          }
          if (event.type === "xstate.stop") {
            order.push("stop")
            return { ...snapshot, status: "stopped" }
          }
          return snapshot
        }),
      })
      const parent = yield* Scope.provide(createActor(createMachine({
        entry: spawnChild(childLogic, { id: "blocked-child" }),
        on: { REMOVE: { actions: [() => Effect.asVoid(Deferred.succeed(parentEntered, undefined)), stopChild("blocked-child")] } },
      })), owner)
      yield* parent.start
      const child = (yield* parent.getSnapshot).children["blocked-child"]
      if (child === undefined) return yield* Effect.die("the child was not installed")
      const externalStarting = yield* Effect.forkIn(external.start, observers, { startImmediately: true })
      assert.isTrue(yield* waitForStartupLatch(externalEntered))
      const childSending = yield* Effect.forkIn(child.send({ type: "WAIT" }), observers, { startImmediately: true })
      assert.isTrue(yield* waitForStartupLatch(childEntered))
      const parentSending = yield* Effect.forkIn(parent.send({ type: "REMOVE" }), observers, { startImmediately: true })
      assert.isTrue(yield* waitForStartupLatch(parentEntered))
      yield* settle
      const waitedBeforeStop = parentSending.pollUnsafe() === undefined && childSending.pollUnsafe() === undefined
      const stopping = stopParent
        ? yield* Effect.forkIn(parent.stop, observers, { startImmediately: true })
        : undefined
      const returnedBeforeRelease = yield* eventually(Effect.sync(() =>
        parentSending.pollUnsafe() !== undefined && childSending.pollUnsafe() !== undefined &&
        (stopping === undefined || stopping.pollUnsafe() !== undefined)))
      const externalStillPending = externalStarting.pollUnsafe() === undefined
      const cleanedBeforeRelease = order.includes("cleanup")
      const registeredBeforeRelease = yield* external.system.get("independent-startup")
      yield* Deferred.succeed(releaseExternal, undefined)
      const returned = yield* eventually(Effect.sync(() =>
        externalStarting.pollUnsafe() !== undefined && parentSending.pollUnsafe() !== undefined &&
        childSending.pollUnsafe() !== undefined && (stopping === undefined || stopping.pollUnsafe() !== undefined)))
      yield* Fiber.join(externalStarting)
      yield* Fiber.join(parentSending)
      yield* Fiber.join(childSending)
      if (stopping !== undefined) yield* Fiber.join(stopping)
      const externalStatus = (yield* external.getSnapshot).status
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(otherOwner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(waitedBeforeStop)
      assert.strictEqual(returnedBeforeRelease, stopParent)
      assert.strictEqual(cleanedBeforeRelease, stopParent)
      assert.isTrue(externalStillPending)
      assert.isTrue(Option.isSome(registeredBeforeRelease))
      assert.isTrue(returned)
      assert.strictEqual(starts, 1)
      assert.strictEqual(externalStatus, "active")
      assert.deepStrictEqual(order, ["wait-enter", "wait-exit", "stop", "cleanup"])
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] child startup can stop a parent waiting for that startup", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const rescue = yield* Deferred.make<void>()
      let parentStop: Effect.Effect<void> = Effect.void
      let stopReturned = false
      const child = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          yield* Deferred.succeed(entered, undefined)
          const stopping = yield* Effect.forkIn(
            Effect.tap(parentStop, () => Effect.sync(() => { stopReturned = true })),
            owner,
            { startImmediately: true }
          )
          yield* Effect.raceFirst(Fiber.await(stopping), Deferred.await(rescue))
        }),
      })
      const parent = yield* Scope.provide(createActor(createMachine({
        id: "startup-child-stops-parent",
        on: { GO: { actions: spawnChild(child) } },
      })), owner)
      parentStop = parent.stop
      yield* parent.start
      const sending = yield* Effect.forkIn(parent.send({ type: "GO" }), owner, { startImmediately: true })
      const reachedChild = yield* waitForStartupLatch(entered)
      const returnedBeforeRescue = yield* eventually(Effect.sync(() =>
        stopReturned && sending.pollUnsafe() !== undefined))
      yield* Deferred.succeed(rescue, undefined)
      yield* Fiber.await(sending)
      const stopped = yield* eventually(Effect.map(parent.getSnapshot, (snapshot) => snapshot.status === "stopped"))
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(reachedChild)
      assert.isTrue(returnedBeforeRescue, "the re-entrant stop and parent return without a rescue")
      assert.isTrue(stopReturned)
      assert.isTrue(stopped, "the parent reaches its stopped snapshot")
    })
  )

  it.effect("[COV-1] [P0] a child that stops its waiting parent is cancelled if startup stays pending", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const cleanup = { count: 0 }
      let parentStop: Effect.Effect<void> = Effect.void
      const child = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.sync(() => { cleanup.count += 1 }))
          yield* Deferred.succeed(entered, undefined)
          yield* parentStop
          yield* Deferred.await(release)
        }),
      })
      const parent = yield* Scope.provide(createActor(createMachine({
        id: "startup-child-stops-parent-then-waits",
        on: { GO: { actions: spawnChild(child) } },
      })), owner)
      parentStop = parent.stop
      yield* parent.start
      const sending = yield* Effect.forkChild(parent.send({ type: "GO" }), { startImmediately: true })
      const reachedChild = yield* waitForStartupLatch(entered)
      const finished = yield* eventually(Effect.sync(() => sending.pollUnsafe() !== undefined))
      const cleanupBeforeRelease = cleanup.count
      const snapshotBeforeRelease = yield* parent.getSnapshot
      yield* Deferred.succeed(release, undefined)
      yield* Fiber.await(sending)
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(reachedChild)
      assert.isTrue(finished, "the parent does not wait for the child's later startup work")
      assert.strictEqual(cleanupBeforeRelease, 1, "the child closes before the parent returns")
      assert.strictEqual(snapshotBeforeRelease.status, "stopped")
    })
  )

  it.effect.each(["fresh", "restored"] as const)("[COV-1] [P0] a %s parent keeps its child start order", (mode) =>
    Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const order: Array<string> = []
      const first = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        getPersistedSnapshot: Effect.succeed,
        start: () => Effect.gen(function* () {
          order.push("first:enter")
          yield* Deferred.succeed(entered, undefined)
          yield* Deferred.await(release)
          order.push("first:exit")
        }),
      })
      const second = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        getPersistedSnapshot: Effect.succeed,
        start: () => Effect.sync(() => { order.push("second:start") }),
      })
      const machine = createMachine({
        id: "startup-independent-children",
        invoke: [{ id: "first", src: first }, { id: "second", src: second }],
      })
      const source = yield* createActor(machine)
      const parent = mode === "restored"
        ? yield* createActor(machine, { snapshot: yield* source.getPersistedSnapshot })
        : source
      const { children } = yield* parent.getSnapshot
      assert.deepStrictEqual(Object.keys(children), ["first", "second"])
      if (mode === "restored") {
        const original = (yield* source.getSnapshot).children
        assert.notStrictEqual(children.first, original.first)
        assert.notStrictEqual(children.second, original.second)
      }
      const child = children.first
      if (!ActorClass.isActor(child)) {
        return yield* Effect.die("the first child was not built")
      }
      const childStart = yield* Effect.forkChild(child.start, { startImmediately: true })
      const reachedChild = yield* waitForStartupLatch(entered)
      const parentStart = yield* Effect.forkChild(parent.start, { startImmediately: true })
      yield* settle
      const beforeRelease = [...order]
      yield* Deferred.succeed(release, undefined)
      const bothReturned = yield* eventually(Effect.sync(() =>
        childStart.pollUnsafe() !== undefined && parentStart.pollUnsafe() !== undefined))
      yield* Fiber.interrupt(childStart)
      yield* Fiber.interrupt(parentStart)
      yield* parent.stop

      assert.isTrue(reachedChild)
      assert.deepStrictEqual(beforeRelease, ["first:enter"])
      assert.isTrue(bothReturned)
      assert.deepStrictEqual(order, ["first:enter", "first:exit", "second:start"])
    })
  )

  it.effect("[COV-1] [P0] an independently starting child can re-enter its waiting parent", () =>
    Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const childRef = allocateChild()
      let startParent: Effect.Effect<void> = Effect.void
      const childLogic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.andThen(
          Deferred.succeed(entered, undefined),
          Effect.andThen(Deferred.await(release), Effect.suspend(() => startParent))
        ),
      })
      const parentLogic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.flatMap(ActorScope, (scope) => scope.startChild(childRef)),
      })
      const parent = yield* createActor(parentLogic)
      startParent = parent.start
      const child = yield* buildChild(childRef, {
        logic: childLogic,
        src: childLogic,
        id: Option.some("startup-reentrant-child"),
        systemId: Option.none(),
        input: undefined,
        syncSnapshot: false,
      }, parent)
      const childStart = yield* Effect.forkChild(child.start, { startImmediately: true })
      const reachedChild = yield* waitForStartupLatch(entered)
      const parentStart = yield* Effect.forkChild(parent.start, { startImmediately: true })
      yield* settle
      const parentWaited = parentStart.pollUnsafe() === undefined
      yield* Deferred.succeed(release, undefined)
      const completed = yield* eventually(Effect.sync(() =>
        childStart.pollUnsafe() !== undefined && parentStart.pollUnsafe() !== undefined))
      yield* Fiber.interrupt(childStart)
      yield* Fiber.interrupt(parentStart)
      yield* parent.stop

      assert.isTrue(reachedChild)
      assert.isTrue(parentWaited, "the parent waits for its independently starting child")
      assert.isTrue(completed, "child re-entry does not wait on its parent")
    })
  )

  it.effect("[COV-1] [P0] a parent can stop a child before its mailbox is installed", () =>
    Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const cleanup = { count: 0 }
      const childRef = allocateChild()
      const childLogic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.sync(() => { cleanup.count += 1 }))
          yield* Deferred.succeed(entered, undefined)
          yield* Deferred.await(release)
        }),
      })
      const parentLogic = makeActorLogic<CountSnapshot, { readonly type: "HALT" }, unknown>({
        ...counterMembers,
        transition: (snapshot, event: EventObject) => event.type === "HALT"
          ? Effect.as(Effect.flatMap(ActorScope, (scope) => scope.stopChild(childRef)), snapshot)
          : Effect.succeed(snapshot),
      })
      const parent = yield* createActor(parentLogic)
      yield* parent.start
      const child = yield* buildChild(childRef, {
        logic: childLogic,
        src: childLogic,
        id: Option.some("startup-child"),
        systemId: Option.some("startup-child"),
        input: undefined,
        syncSnapshot: false,
      }, parent)
      const starting = yield* Effect.forkChild(child.start, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(entered)
      const stopping = yield* Effect.forkChild(parent.send({ type: "HALT" }), { startImmediately: true })
      const allReturned = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined && stopping.pollUnsafe() !== undefined))
      const registered = yield* parent.system.get("startup-child")
      yield* Deferred.succeed(release, undefined)
      yield* parent.stop
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(stopping)

      assert.isTrue(reachedStartup)
      assert.isTrue(allReturned, "the parent does not wait for a missing child mailbox")
      assert.strictEqual(cleanup.count, 1)
      assert.isTrue(Option.isNone(registered))
    })
  )

  it.effect("[COV-1] [P0] a child processes its queued event before a deferred stop during startup", () =>
    Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const order: Array<string> = []
      const childRef = allocateChild()
      const childLogic = makeActorLogic<CountSnapshot, { readonly type: "PING" }, unknown>({
        ...counterMembers,
        start: () => Effect.andThen(Deferred.succeed(entered, undefined), Deferred.await(release)),
        transition: (snapshot, event: EventObject) => Effect.sync(() => {
          if (event.type === "PING") {
            order.push("ping")
          }
          if (event.type === "xstate.stop") {
            order.push("stop")
            const stopped: CountSnapshot = { ...snapshot, status: "stopped" }
            return stopped
          }
          return snapshot
        }),
      })
      const parentLogic = makeActorLogic<CountSnapshot, { readonly type: "HALT" }, unknown>({
        ...counterMembers,
        transition: (snapshot, event: EventObject) => event.type !== "HALT"
          ? Effect.succeed(snapshot)
          : Effect.gen(function* () {
            const scope = yield* ActorScope
            yield* scope.system.relay(scope.self, childRef, { type: "PING" })
            yield* scope.stopChild(childRef)
            return snapshot
          }),
      })
      const parent = yield* createActor(parentLogic)
      yield* parent.start
      const child = yield* buildChild(childRef, {
        logic: childLogic,
        src: childLogic,
        id: Option.some("queued-startup-child"),
        systemId: Option.none(),
        input: undefined,
        syncSnapshot: false,
      }, parent)
      const childStart = yield* Effect.forkChild(child.start, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(entered)
      const parentSend = yield* Effect.forkChild(parent.send({ type: "HALT" }), { startImmediately: true })
      yield* settle
      const parentWaited = parentSend.pollUnsafe() === undefined
      yield* Deferred.succeed(release, undefined)
      const bothReturned = yield* eventually(Effect.sync(() =>
        childStart.pollUnsafe() !== undefined && parentSend.pollUnsafe() !== undefined))
      yield* Fiber.interrupt(childStart)
      yield* Fiber.interrupt(parentSend)
      yield* parent.stop

      assert.isTrue(reachedStartup)
      assert.isTrue(parentWaited, "the parent waits for the queued event and child stop")
      assert.isTrue(bothReturned)
      assert.deepStrictEqual(order, ["ping", "stop"])
    })
  )

  it.effect("[COV-1] [P0] a deferred stop preserves every accepted startup event", () =>
    Effect.gen(function* () {
      let acceptedCases = 0
      let stoppedCases = 0
      const isStopInternals = (value: unknown): value is { readonly stopAfterQueued: Effect.Effect<void> } =>
        Predicate.hasProperty(value, "stopAfterQueued") && Effect.isEffect(value.stopAfterQueued)
      for (let offset = 0; offset < 80; offset++) {
        const owner = yield* Scope.make()
        const observers = yield* Scope.make()
        const entered = yield* Deferred.make<void>()
        const release = yield* Deferred.make<void>()
        const order: Array<string> = []
        const tasks: Array<() => void> = []
        const scheduler: Scheduler.Scheduler = {
          executionMode: "async",
          shouldYield: () => true,
          makeDispatcher: () => ({
            scheduleTask: (task) => { tasks.push(task) },
            flush: () => { while (tasks.length > 0) tasks.shift()?.() },
          }),
        }
        const logic = makeActorLogic<CountSnapshot, { readonly type: "PING" }, unknown>({
          ...counterMembers,
          start: () => Effect.andThen(Deferred.succeed(entered, undefined), Deferred.await(release)),
          transition: (snapshot, event: EventObject) => Effect.sync(() => {
            if (event.type === "PING") order.push("ping")
            if (event.type === "xstate.stop") {
              order.push("stop")
              return { ...snapshot, status: "stopped" }
            }
            return snapshot
          }),
        })
        const actor = yield* Scope.provide(createActor(logic), owner)
        const key = Object.getOwnPropertySymbols(actor).find((symbol) =>
          symbol.description === "@jambudipa/xstate-effect/Actor/internals")
        if (key === undefined) return yield* Effect.die("actor internals are unavailable")
        const internals: unknown = Reflect.get(actor, key)
        if (!isStopInternals(internals)) return yield* Effect.die("actor stop is unavailable")
        const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
        const reachedStartup = yield* waitForStartupLatch(entered)
        const stopping = yield* Effect.forkIn(
          Effect.provideService(internals.stopAfterQueued, Scheduler.Scheduler, scheduler),
          observers,
          { startImmediately: true }
        )
        for (let step = 0; step < offset; step++) {
          tasks.shift()?.()
          yield* Effect.yieldNow
        }
        const sending = yield* Effect.forkIn(actor.send({ type: "PING" }), observers, { startImmediately: true })
        const accepted = sending.pollUnsafe() === undefined
        if (accepted) acceptedCases += 1
        else stoppedCases += 1
        for (let step = 0; step < 200 && tasks.length > 0; step++) {
          tasks.shift()?.()
          yield* Effect.yieldNow
        }
        yield* Deferred.succeed(release, undefined)
        for (let step = 0; step < 1000 && (
          starting.pollUnsafe() === undefined || stopping.pollUnsafe() === undefined || sending.pollUnsafe() === undefined
        ); step++) {
          tasks.shift()?.()
          yield* Effect.yieldNow
        }
        const returned = starting.pollUnsafe() !== undefined && stopping.pollUnsafe() !== undefined &&
          sending.pollUnsafe() !== undefined
        if (returned) {
          yield* Scope.close(owner, Exit.void)
          yield* Scope.close(observers, Exit.void)
        }
        assert.isTrue(reachedStartup)
        assert.isTrue(returned, "the stop, start and send all complete")
        if (accepted) assert.deepStrictEqual(order, ["ping", "stop"], "an accepted event precedes stop")
      }
      assert.isAbove(acceptedCases, 0)
      assert.isAbove(stoppedCases, 0)
    })
  )

  it.effect("[COV-1] [P0] an event taken before mailbox handle installation commits before child stop", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const tasks: Array<{ readonly id: number | undefined; readonly run: () => void }> = []
      const ids: Array<number> = []
      const seen: Array<string> = []
      const childRef = allocateChild()
      const creatorId = yield* Effect.fiberId
      let lastId: number | undefined
      const scheduler: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: (fiber) => {
          if (fiber.id === creatorId) return false
          lastId = fiber.id
          let index = ids.indexOf(fiber.id)
          if (index < 0) {
            ids.push(fiber.id)
            index = ids.length - 1
          }
          return index < 2
        },
        makeDispatcher: () => ({
          scheduleTask: (task) => { tasks.push({ id: lastId, run: task }) },
          flush: () => {
            for (let step = 0; step < 1000; step++) {
              const task = tasks.shift()
              if (task === undefined) return
              task.run()
            }
          },
        }),
      }
      const childLogic = makeActorLogic<CountSnapshot, { readonly type: "GO" }, unknown>({
        ...counterMembers,
        transition: (snapshot, event: EventObject) => {
          if (event.type === "GO") {
            return Effect.gen(function* () {
              seen.push("event-enter")
              yield* Deferred.succeed(entered, undefined)
              yield* Deferred.await(release)
              seen.push("event-exit")
              return { ...snapshot, count: 1 }
            })
          }
          if (event.type === "xstate.stop") {
            return Effect.sync(() => {
              seen.push("stop")
              const stopped: CountSnapshot = { ...snapshot, status: "stopped" }
              return stopped
            })
          }
          return Effect.succeed(snapshot)
        },
      })
      const parentLogic = makeActorLogic<CountSnapshot, { readonly type: "HALT" }, unknown>({
        ...counterMembers,
        transition: (snapshot, event: EventObject) => event.type === "HALT"
          ? Effect.as(Effect.flatMap(ActorScope, (scope) => scope.stopChild(childRef)), snapshot)
          : Effect.succeed(snapshot),
      })
      const parent = yield* Scope.provide(createActor(parentLogic), owner)
      yield* parent.start
      const child = yield* Scope.provide(Effect.provideService(buildChild(childRef, {
        logic: childLogic,
        src: childLogic,
        id: Option.some("mailbox-before-handle"),
        systemId: Option.none(),
        input: undefined,
        syncSnapshot: false,
      }, parent), Scheduler.Scheduler, scheduler), owner)
      yield* child.send({ type: "GO" })
      const starting = yield* Effect.forkIn(
        Effect.provideService(child.start, Scheduler.Scheduler, scheduler),
        owner,
        { startImmediately: true }
      )
      for (let step = 0; step < 3000 && !(yield* Deferred.isDone(entered)); step++) {
        const task = ids.length > 1 ? tasks.splice(tasks.findIndex((entry) => entry.id !== ids[0]), 1)[0] : tasks.shift()
        task?.run()
        yield* Effect.yieldNow
      }
      // A guarded handoff may prevent the mailbox from taking the event before installation.
      for (let step = 0; step < 3000 && !(yield* Deferred.isDone(entered)); step++) {
        tasks.shift()?.run()
        yield* Effect.yieldNow
      }
      const reachedEvent = yield* Deferred.isDone(entered)
      const sending = yield* Effect.forkChild(parent.send({ type: "HALT" }), { startImmediately: true })
      yield* settle
      const beforeRelease = [...seen]
      const sendWaited = sending.pollUnsafe() === undefined
      yield* Deferred.succeed(release, undefined)
      for (let step = 0; step < 3000 && (sending.pollUnsafe() === undefined || starting.pollUnsafe() === undefined); step++) {
        tasks.shift()?.run()
        yield* Effect.yieldNow
      }
      const returned = sending.pollUnsafe() !== undefined && starting.pollUnsafe() !== undefined
      const snapshot = yield* child.getSnapshot
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(reachedEvent)
      assert.isTrue(sendWaited)
      assert.deepStrictEqual(beforeRelease, ["event-enter"])
      assert.isTrue(returned)
      assert.deepStrictEqual(seen, ["event-enter", "event-exit", "stop"])
      assert.strictEqual(snapshot.status, "stopped")
      assert.isTrue(Predicate.hasProperty(snapshot, "count") && snapshot.count === 1)
    })
  )

  it.effect("[COV-1] [P0] parent stop delivers the stop event to an installed transition child", () =>
    Effect.gen(function* () {
      const seen: Array<string> = []
      const child = fromTransition((count: number, event: EventObject) => {
        seen.push(event.type)
        return count + 1
      }, 0)
      const parent = yield* createActor(createMachine({
        entry: spawnChild(child, { id: "transition-child" }),
      }))
      yield* parent.start
      const spawned = (yield* parent.getSnapshot).children["transition-child"]
      if (spawned === undefined) return yield* Effect.die("the transition child was not built")
      const before = yield* spawned.getSnapshotUntyped
      yield* parent.stop
      const after = yield* spawned.getSnapshotUntyped

      assert.strictEqual(before.status, "active")
      assert.deepStrictEqual(seen, ["xstate.stop"])
      assert.strictEqual(after.status, "active")
    })
  )

  it.effect("[COV-1] [P0] a running child can stop its parent while its stop is queued", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const rescue = yield* Deferred.make<void>()
      const seen: Array<string> = []
      let parentStop: Effect.Effect<void> = Effect.void
      const child = makeActorLogic<CountSnapshot, { readonly type: "GO" }, unknown>({
        ...counterMembers,
        start: () => Effect.addFinalizer(() => Effect.sync(() => { seen.push("child-cleanup") })),
        transition: (snapshot, event: EventObject) => {
          if (event.type === "GO") {
            return Effect.gen(function* () {
              yield* Deferred.succeed(entered, undefined)
              yield* Deferred.await(release)
              const stopping = yield* Effect.forkIn(parentStop, observers, { startImmediately: true })
              const returned = yield* Effect.raceFirst(
                Effect.as(Fiber.await(stopping), true),
                Effect.as(Deferred.await(rescue), false)
              )
              if (returned) seen.push("parent-stop-returned")
              return snapshot
            })
          }
          if (event.type === "xstate.stop") {
            return Effect.sync(() => {
              seen.push("child-stop")
              const stopped: CountSnapshot = { ...snapshot, status: "stopped" }
              return stopped
            })
          }
          return Effect.succeed(snapshot)
        },
      })
      const parent = yield* Scope.provide(createActor(createMachine({
        invoke: { id: "running-child", src: child },
      })), owner)
      parentStop = parent.stop
      yield* parent.start
      const spawned = (yield* parent.getSnapshot).children["running-child"]
      if (spawned === undefined) return yield* Effect.die("the running child was not built")
      yield* spawned.sendUntyped({ type: "GO" })
      const reachedChild = yield* waitForStartupLatch(entered)
      const stopping = yield* Effect.forkIn(parent.stop, observers, { startImmediately: true })
      yield* settle
      const waitedForMacrostep = stopping.pollUnsafe() === undefined
      yield* Deferred.succeed(release, undefined)
      const returnedBeforeRescue = yield* eventually(Effect.sync(() =>
        stopping.pollUnsafe() !== undefined && seen.includes("parent-stop-returned")))
      yield* Deferred.succeed(rescue, undefined)
      const returned = yield* eventually(Effect.sync(() => stopping.pollUnsafe() !== undefined))
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(reachedChild)
      assert.isTrue(waitedForMacrostep)
      assert.isTrue(returnedBeforeRescue, "the child re-enters its stopping parent without a cycle")
      assert.isTrue(returned)
      assert.deepStrictEqual(seen, ["parent-stop-returned", "child-stop", "child-cleanup"])
    })
  )

  it.effect("[COV-1] [P0] parent stop releases a queued child stop during startup", () =>
    Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const seen: Array<string> = []
      const cleanup = { count: 0 }
      const childRef = allocateChild()
      const childLogic = makeActorLogic<CountSnapshot, { readonly type: "PING" }, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.sync(() => { cleanup.count += 1 }))
          yield* Deferred.succeed(entered, undefined)
          yield* Deferred.await(release)
        }),
        transition: (snapshot, event: EventObject) => Effect.sync(() => {
          if (event.type === "PING") {
            seen.push("ping")
          }
          if (event.type === "xstate.stop") {
            seen.push("stop")
            const stopped: CountSnapshot = { ...snapshot, status: "stopped" }
            return stopped
          }
          return snapshot
        }),
      })
      const parentLogic = makeActorLogic<CountSnapshot, { readonly type: "HALT" }, unknown>({
        ...counterMembers,
        transition: (snapshot, event: EventObject) => event.type !== "HALT"
          ? Effect.succeed(snapshot)
          : Effect.gen(function* () {
            const scope = yield* ActorScope
            yield* scope.system.relay(scope.self, childRef, { type: "PING" })
            yield* scope.stopChild(childRef)
            return snapshot
          }),
      })
      const parent = yield* createActor(parentLogic)
      yield* parent.start
      const child = yield* buildChild(childRef, {
        logic: childLogic,
        src: childLogic,
        id: Option.some("parent-stops-queued-child"),
        systemId: Option.none(),
        input: undefined,
        syncSnapshot: false,
      }, parent)
      const childStart = yield* Effect.forkChild(child.start, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(entered)
      const parentSend = yield* Effect.forkChild(parent.send({ type: "HALT" }), { startImmediately: true })
      yield* settle
      const queuedStopWaited = parentSend.pollUnsafe() === undefined
      const parentStop = yield* Effect.forkChild(parent.stop, { startImmediately: true })
      const allReturned = yield* eventually(Effect.sync(() =>
        childStart.pollUnsafe() !== undefined && parentSend.pollUnsafe() !== undefined &&
        parentStop.pollUnsafe() !== undefined))
      const cleanupBeforeRelease = cleanup.count
      const seenBeforeRelease = [...seen]
      yield* Deferred.succeed(release, undefined)
      yield* Fiber.await(childStart)
      yield* Fiber.await(parentSend)
      yield* Fiber.await(parentStop)

      assert.isTrue(reachedStartup)
      assert.isTrue(queuedStopWaited, "the child stop waits for the queued event")
      assert.isTrue(allReturned, "parent stop releases all callers before startup resumes")
      assert.strictEqual(cleanupBeforeRelease, 1, "the child finishes cleanup before stop returns")
      assert.deepStrictEqual(seenBeforeRelease, [])
    })
  )

  it.effect("[COV-1] [P0] a child can re-enter its parent while the parent starts", () =>
    Effect.gen(function* () {
      const order: Array<string> = []
      let startParent: Effect.Effect<void> = Effect.void
      const child = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.andThen(startParent, Effect.sync(() => { order.push("child:start") })),
      })
      const parent = yield* createActor(createMachine({
        id: "startup-reentrant-parent",
        invoke: { id: "child", src: child },
        entry: () => { order.push("parent:entry") },
      }))
      startParent = parent.start
      const starting = yield* Effect.forkChild(parent.start, { startImmediately: true })
      const completed = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined))
      yield* parent.stop
      yield* Fiber.interrupt(starting)

      assert.isTrue(completed, "the child does not wait on its parent startup")
      assert.deepStrictEqual(order, ["child:start", "parent:entry"])
    })
  )

  it.effect("[COV-1] [P0] concurrent callers observe the original custom startup error", () =>
    Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const error = new Errors.StartError({ message: "original startup error", actorId: "startup-error" })
      const cleanup = { count: 0 }
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.andThen(
          Effect.addFinalizer(() => Effect.sync(() => { cleanup.count += 1 })),
          Effect.andThen(Deferred.succeed(entered, undefined), Effect.andThen(Deferred.await(release), Effect.fail(error)))
        ),
      })
      const actor = yield* createActor(logic)
      yield* listenForErrors(actor)
      const first = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(entered)
      const second = yield* Effect.forkChild(actor.start, { startImmediately: true })
      yield* settle
      const secondWaited = second.pollUnsafe() === undefined
      yield* Deferred.succeed(release, undefined)
      const bothReturned = yield* eventually(Effect.sync(() => first.pollUnsafe() !== undefined && second.pollUnsafe() !== undefined))
      const firstExit = first.pollUnsafe()
      const secondExit = second.pollUnsafe()
      const snapshot = yield* actor.getSnapshot
      yield* Fiber.interrupt(first)
      yield* Fiber.interrupt(second)

      assert.isTrue(reachedStartup)
      assert.isTrue(secondWaited)
      assert.isTrue(bothReturned)
      assert.isTrue(firstExit !== undefined && Exit.isSuccess(firstExit))
      assert.isTrue(secondExit !== undefined && Exit.isSuccess(secondExit))
      assert.strictEqual(snapshot.status, "error")
      assert.strictEqual(Option.getOrUndefined(snapshot.error), error)
      assert.strictEqual(cleanup.count, 1)
    })
  )

  it.effect("[COV-1] [P0] startup callers share a cleanup defect after a custom start fails", () =>
    Effect.forEach([false, true], (stopDuringCleanup) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const startupEntered = yield* Deferred.make<void>()
      const startupRelease = yield* Deferred.make<void>()
      const cleanupEntered = yield* Deferred.make<void>()
      const cleanupRelease = yield* Deferred.make<void>()
      const error = new Errors.StartError({ message: "original startup error", actorId: "cleanup-defect" })
      const defect = new Error("startup cleanup defect")
      const cleanup = { count: 0 }
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.gen(function* () {
            cleanup.count += 1
            yield* Deferred.succeed(cleanupEntered, undefined)
            yield* Deferred.await(cleanupRelease)
            return yield* Effect.die(defect)
          }))
          yield* Deferred.succeed(startupEntered, undefined)
          yield* Deferred.await(startupRelease)
          return yield* Effect.fail(error)
        }),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      yield* listenForErrors(actor)
      const first = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(startupEntered)
      const second = yield* Effect.forkChild(actor.start, { startImmediately: true })
      yield* settle
      const secondWaited = second.pollUnsafe() === undefined
      yield* Deferred.succeed(startupRelease, undefined)
      const reachedCleanup = yield* waitForStartupLatch(cleanupEntered)
      const stopping = stopDuringCleanup ? yield* Effect.forkChild(actor.stop, { startImmediately: true }) : undefined
      yield* settle
      const stopWaited = stopping === undefined || stopping.pollUnsafe() === undefined
      const bothWaitedForCleanup = first.pollUnsafe() === undefined && second.pollUnsafe() === undefined
      const snapshot = yield* actor.getSnapshot
      yield* Deferred.succeed(cleanupRelease, undefined)
      const bothReturned = yield* eventually(Effect.sync(() =>
        first.pollUnsafe() !== undefined && second.pollUnsafe() !== undefined &&
        (stopping === undefined || stopping.pollUnsafe() !== undefined)))
      const firstExit = first.pollUnsafe()
      const secondExit = second.pollUnsafe()
      const stopExit = stopping?.pollUnsafe()
      yield* Fiber.interrupt(first)
      yield* Fiber.interrupt(second)
      if (stopping !== undefined) {
        yield* Fiber.interrupt(stopping)
      }
      const ownerExit = yield* Effect.exit(Scope.close(owner, Exit.void))

      assert.isTrue(reachedStartup)
      assert.isTrue(secondWaited)
      assert.isTrue(reachedCleanup)
      assert.isTrue(stopWaited)
      assert.isTrue(bothWaitedForCleanup)
      assert.isTrue(bothReturned)
      assert.isTrue(firstExit !== undefined && Exit.isFailure(firstExit) && Cause.squash(firstExit.cause) === defect)
      assert.isTrue(secondExit !== undefined && Exit.isFailure(secondExit) && Cause.squash(secondExit.cause) === defect)
      assert.isTrue(!stopDuringCleanup || (stopExit !== undefined && Exit.isSuccess(stopExit)))
      assert.strictEqual(snapshot.status, "error")
      assert.strictEqual(Option.getOrUndefined(snapshot.error), error)
      assert.strictEqual(cleanup.count, 1)
      assert.isTrue(Exit.isSuccess(ownerExit))
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] an observed startup failure survives later owner closure", () =>
    Effect.forEach(
      ["startup-first", "resource-first"] satisfies ReadonlyArray<"startup-first" | "resource-first">,
      (policy) => Effect.gen(function* () {
        const owner = yield* Scope.make()
        const observers = yield* Scope.make()
        const committed = yield* Deferred.make<void>()
        const release = yield* Deferred.make<void>()
        const error = new Errors.StartError({ message: "failure before owner closure", actorId: "owner-after-failure" })
        const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
          ...counterMembers,
          startupCleanupOrder: policy,
          start: () => Effect.fail(error),
        })
        const actor = yield* Scope.provide(createActor(logic), owner)
        yield* listenForErrors(actor)
        const unregister = actor.system.unregister
        Object.defineProperty(actor.system, "unregister", {
          configurable: true,
          value: (...args: Parameters<typeof unregister>) => Effect.gen(function* () {
            yield* unregister(...args)
            const snapshot = yield* actor.getSnapshot
            if (snapshot.status === "error") {
              yield* Deferred.succeed(committed, undefined)
              yield* Deferred.await(release)
            }
          }),
        })
        const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
        const reachedError = yield* waitForStartupLatch(committed)
        const beforeClose = yield* actor.getSnapshot
        const closing = yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
        yield* settle
        yield* Deferred.succeed(release, undefined)
        const returned = yield* eventually(Effect.sync(() =>
          starting.pollUnsafe() !== undefined && closing.pollUnsafe() !== undefined))
        const snapshot = yield* actor.getSnapshot
        if (returned) {
          yield* Scope.close(owner, Exit.void)
          yield* Scope.close(observers, Exit.void)
        }

        assert.isTrue(reachedError)
        assert.strictEqual(beforeClose.status, "error")
        assert.strictEqual(Option.getOrUndefined(beforeClose.error), error)
        assert.isTrue(returned)
        assert.strictEqual(snapshot.status, "error")
        assert.strictEqual(Option.getOrUndefined(snapshot.error), error)
      }),
      { discard: true }
    )
  )

  it.effect("[COV-1] [P0] owner closure wins over a later startup failure", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const failNow = yield* Deferred.make<void>()
      const cleanupEntered = yield* Deferred.make<void>()
      const cleanupRelease = yield* Deferred.make<void>()
      const error = new Errors.StartError({ message: "failure after owner closure", actorId: "owner-first" })
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.andThen(
            Deferred.succeed(cleanupEntered, undefined),
            Deferred.await(cleanupRelease)
          ))
          yield* Deferred.succeed(entered, undefined)
          return yield* Effect.uninterruptible(Effect.andThen(Deferred.await(failNow), Effect.fail(error)))
        }),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      yield* listenForErrors(actor)
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(entered)
      const closing = yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
      const reachedCleanup = yield* waitForStartupLatch(cleanupEntered)
      yield* Deferred.succeed(failNow, undefined)
      yield* settle
      const duringCleanup = yield* actor.getSnapshot
      const waited = starting.pollUnsafe() === undefined && closing.pollUnsafe() === undefined
      yield* Deferred.succeed(cleanupRelease, undefined)
      const returned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && closing.pollUnsafe() !== undefined))
      const snapshot = yield* actor.getSnapshot
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(closing)
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(reachedStartup)
      assert.isTrue(reachedCleanup)
      assert.isTrue(waited)
      assert.notStrictEqual(duringCleanup.status, "error", "closure claims termination before the failure")
      assert.isTrue(returned)
      assert.strictEqual(snapshot.status, "stopped")
      assert.isTrue(Option.isNone(snapshot.error))
    })
  )

  it.effect("[COV-1] [P0] an offered send waits for cleanup after mailbox shutdown", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const cleanupEntered = yield* Deferred.make<void>()
      const cleanupRelease = yield* Deferred.make<void>()
      const tasks: Array<() => void> = []
      let inspected = false
      const scheduler: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: () => true,
        makeDispatcher: () => ({
          scheduleTask: (task) => { tasks.push(task) },
          flush: () => {
            for (let step = 0; step < 500; step++) {
              const task = tasks.shift()
              if (task === undefined) return
              task()
            }
          },
        }),
      }
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "resource-first",
        start: () => Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Effect.andThen(
            Deferred.succeed(cleanupEntered, undefined),
            Deferred.await(cleanupRelease)
          ))
          yield* Deferred.succeed(entered, undefined)
          return yield* Effect.never
        }),
      })
      const actor = yield* Scope.provide(createActor(logic, {
        inspect: (event) => Effect.sync(() => {
          if (event.type === "@xstate.event" && event.event.type === "INC") inspected = true
        }),
      }), owner)
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(entered)
      const sending = yield* Effect.forkIn(
        Effect.provideService(actor.send({ type: "INC" }), Scheduler.Scheduler, scheduler),
        observers,
        { startImmediately: true }
      )
      // At this boundary the send has registered its waiter, but has not offered the event.
      for (let step = 0; step < 25; step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const waitingBeforeStop = inspected && sending.pollUnsafe() === undefined
      const stopping = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
      const reachedCleanup = yield* waitForStartupLatch(cleanupEntered)
      for (let step = 0; step < 1000 && sending.pollUnsafe() === undefined; step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const waitedForCleanup = sending.pollUnsafe() === undefined && stopping.pollUnsafe() === undefined
      yield* Deferred.succeed(cleanupRelease, undefined)
      for (let step = 0; step < 1000 && (sending.pollUnsafe() === undefined || stopping.pollUnsafe() === undefined); step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const returned = sending.pollUnsafe() !== undefined && stopping.pollUnsafe() !== undefined
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(sending)
      yield* Fiber.interrupt(stopping)
      yield* Scope.close(owner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(reachedStartup)
      assert.isTrue(waitingBeforeStop)
      assert.isTrue(reachedCleanup)
      assert.isTrue(waitedForCleanup, "the registered send waits for cleanup")
      assert.isTrue(returned)
    })
  )

  it.effect("[COV-1] [P0] a stop claim wins over a later startup failure", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const error = new Errors.StartError({ message: "failure after stop claim", actorId: "stop-first" })
      const tasks: Array<() => void> = []
      const scheduler: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: () => true,
        makeDispatcher: () => ({
          scheduleTask: (task) => { tasks.push(task) },
          flush: () => {
            for (let step = 0; step < 1000; step++) {
              const task = tasks.shift()
              if (task === undefined) return
              task()
            }
          },
        }),
      }
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        transition: (snapshot, event: EventObject) => Effect.succeed(
          event.type === "xstate.stop" ? { ...snapshot, status: "stopped" } : snapshot
        ),
        start: () => Effect.andThen(
          Deferred.succeed(entered, undefined),
          Effect.andThen(Deferred.await(release), Effect.fail(error))
        ),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      yield* listenForErrors(actor)
      const starting = yield* Effect.forkIn(actor.start, owner, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(entered)
      const stopping = yield* Effect.forkIn(
        Effect.provideService(actor.stop, Scheduler.Scheduler, scheduler),
        owner,
        { startImmediately: true }
      )
      let claimed = false
      for (let step = 0; step < 1000 && !claimed; step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
        // A send to a running actor waits. A send after the stop claim returns.
        const sensing = yield* Effect.forkChild(actor.send({ type: "INC" }), { startImmediately: true })
        for (let turn = 0; turn < 10 && sensing.pollUnsafe() === undefined; turn++) {
          yield* Effect.yieldNow
        }
        claimed = sensing.pollUnsafe() !== undefined
        yield* Fiber.interrupt(sensing)
      }
      yield* Deferred.succeed(release, undefined)
      yield* settle
      const beforeStopContinues = yield* actor.getSnapshot
      for (let step = 0; step < 2000 && (starting.pollUnsafe() === undefined || stopping.pollUnsafe() === undefined); step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const startExit = starting.pollUnsafe()
      const stopExit = stopping.pollUnsafe()
      const snapshot = yield* actor.getSnapshot
      const rescue = yield* Effect.forkChild(
        Effect.andThen(Fiber.interrupt(starting), Fiber.interrupt(stopping)),
        { startImmediately: true }
      )
      for (let step = 0; step < 1000 && rescue.pollUnsafe() === undefined; step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(reachedStartup)
      assert.isTrue(claimed, "stop claims termination before startup fails")
      assert.notStrictEqual(beforeStopContinues.status, "error")
      assert.isTrue(startExit !== undefined && Exit.isSuccess(startExit))
      assert.isTrue(stopExit !== undefined && Exit.isSuccess(stopExit))
      assert.strictEqual(snapshot.status, "stopped")
      assert.isTrue(Option.isNone(snapshot.error), "the later startup failure is not reported")
    })
  )

  it.effect("[COV-1] [P0] a startup failure before stop survives cleanup", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const committed = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const error = new Errors.StartError({ message: "original startup failure", actorId: "failure-before-stop" })
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.fail(error),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      yield* listenForErrors(actor)
      const unregister = actor.system.unregister
      Object.defineProperty(actor.system, "unregister", {
        configurable: true,
        value: (...args: Parameters<typeof unregister>) => Effect.gen(function* () {
          yield* unregister(...args)
          const snapshot = yield* actor.getSnapshot
          if (snapshot.status === "error") {
            yield* Deferred.succeed(committed, undefined)
            yield* Deferred.await(release)
          }
        }),
      })
      const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const reachedError = yield* waitForStartupLatch(committed)
      const beforeStop = yield* actor.getSnapshot
      const stopping = yield* Effect.forkChild(actor.stop, { startImmediately: true })
      yield* settle
      const waitedForCleanup = starting.pollUnsafe() === undefined && stopping.pollUnsafe() === undefined
      yield* Deferred.succeed(release, undefined)
      const bothReturned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && stopping.pollUnsafe() !== undefined))
      const startExit = starting.pollUnsafe()
      const stopExit = stopping.pollUnsafe()
      const snapshot = yield* actor.getSnapshot
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(stopping)
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(reachedError)
      assert.strictEqual(beforeStop.status, "error")
      assert.strictEqual(Option.getOrUndefined(beforeStop.error), error)
      assert.isTrue(waitedForCleanup, "both callers wait for the failure cleanup")
      assert.isTrue(bothReturned)
      assert.isTrue(startExit !== undefined && Exit.isSuccess(startExit))
      assert.isTrue(stopExit !== undefined && Exit.isSuccess(stopExit))
      assert.strictEqual(snapshot.status, "error")
      assert.strictEqual(Option.getOrUndefined(snapshot.error), error)
    })
  )

  it.effect("[COV-1] [P0] a completed active devTools defect survives a concurrent stop", () =>
    Effect.scoped(Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const defect = new Error("completed active devTools defect")
      const tasks: Array<() => void> = []
      const creatorId = yield* Effect.fiberId
      let callerId: number | undefined
      let callbackFinished = false
      const scheduler: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: (fiber) => {
          if (fiber.id === creatorId) return false
          callerId ??= fiber.id
          return fiber.id !== callerId
        },
        makeDispatcher: () => ({
          scheduleTask: (task) => { tasks.push(task) },
          flush: () => {
            for (let step = 0; step < 1000; step++) {
              const task = tasks.shift()
              if (task === undefined) return
              task()
            }
          },
        }),
      }
      const actor = yield* Scope.provide(Effect.provideService(createActor(createMachine({}), {
        devTools: () => Effect.onExit(
          Effect.andThen(Deferred.succeed(entered, undefined), Effect.andThen(Deferred.await(release), Effect.die(defect))),
          () => Effect.sync(() => { callbackFinished = true })
        ),
      }), Scheduler.Scheduler, scheduler), owner)
      yield* controlActorScheduler(scheduler)
      const first = yield* Effect.forkIn(Effect.provideService(actor.start, Scheduler.Scheduler, scheduler), observers, {
        startImmediately: true,
      })
      for (let step = 0; step < 3000 && !(yield* Deferred.isDone(entered)); step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const reachedAdapter = yield* Deferred.isDone(entered)
      const second = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      yield* Deferred.succeed(release, undefined)
      for (let step = 0; step < 3000 && !callbackFinished; step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      // Advance past the callback exit while the startup callers still wait.
      for (let step = 0; step < 8; step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const pendingBeforeStop = first.pollUnsafe() === undefined && second.pollUnsafe() === undefined
      const stopping = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
      for (let step = 0; step < 3000 &&
        (first.pollUnsafe() === undefined || second.pollUnsafe() === undefined || stopping.pollUnsafe() === undefined); step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const firstExit = first.pollUnsafe()
      const secondExit = second.pollUnsafe()
      const stopExit = stopping.pollUnsafe()
      const snapshot = yield* actor.getSnapshot
      yield* Scope.close(observers, Exit.void)
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(reachedAdapter)
      assert.isTrue(callbackFinished)
      assert.isTrue(pendingBeforeStop, "stop races the startup outcome handoff")
      assert.isTrue(firstExit !== undefined && Exit.isFailure(firstExit) && Cause.squash(firstExit.cause) === defect)
      assert.isTrue(secondExit !== undefined && Exit.isFailure(secondExit) && Cause.squash(secondExit.cause) === defect)
      assert.isTrue(stopExit !== undefined && Exit.isSuccess(stopExit))
      assert.strictEqual(snapshot.status, "stopped")
    }))
  )

  it.effect("[COV-1] [P0] stop wins before an active devTools callback finishes", () =>
    Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const defect = new Error("devTools defect after stop")
      const actor = yield* createActor(createMachine({}), {
        devTools: () => Effect.uninterruptible(Effect.andThen(
          Deferred.succeed(entered, undefined),
          Effect.andThen(Deferred.await(release), Effect.die(defect))
        )),
      })
      const first = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const reachedAdapter = yield* waitForStartupLatch(entered)
      const second = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const stopping = yield* Effect.forkChild(actor.stop, { startImmediately: true })
      const sending = yield* Effect.forkChild(actor.send({ type: "AFTER_STOP" }), { startImmediately: true })
      const sendReturned = yield* eventually(Effect.sync(() => sending.pollUnsafe() !== undefined))
      const stopWaits = stopping.pollUnsafe() === undefined
      yield* Deferred.succeed(release, undefined)
      const callersReturned = yield* eventually(Effect.sync(() =>
        first.pollUnsafe() !== undefined && second.pollUnsafe() !== undefined && stopping.pollUnsafe() !== undefined))
      const firstExit = first.pollUnsafe()
      const secondExit = second.pollUnsafe()
      const snapshot = yield* actor.getSnapshot

      assert.isTrue(reachedAdapter)
      assert.isTrue(sendReturned, "stop claims termination before the callback finishes")
      assert.isTrue(stopWaits)
      assert.isTrue(callersReturned)
      assert.isTrue(firstExit !== undefined && Exit.isSuccess(firstExit))
      assert.isTrue(secondExit !== undefined && Exit.isSuccess(secondExit))
      assert.strictEqual(snapshot.status, "stopped")
    })
  )

  it.live("[COV-1] [P0] stop completes readers after an initial error snapshot is held", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const error = new Error("initial action error")
      const tasks: Array<() => void> = []
      let callerId: number | undefined
      const scheduler: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: (fiber) => {
          callerId ??= fiber.id
          return fiber.id !== callerId
        },
        makeDispatcher: () => ({
          scheduleTask: (task) => { tasks.push(task) },
          flush: () => {
            for (let step = 0; step < 1000; step++) {
              const task = tasks.shift()
              if (task === undefined) return
              task()
            }
          },
        }),
      }
      const actor = yield* Scope.provide(createActor(createMachine({
        entry: () => { throw error },
      })), owner)
      const early = yield* Effect.forkIn(Stream.runCollect(actor.changes), observers, { startImmediately: true })
      const starting = yield* Effect.forkIn(Effect.provideService(actor.start, Scheduler.Scheduler, scheduler), observers, {
        startImmediately: true,
      })
      let snapshot = yield* actor.getSnapshot
      for (let step = 0; step < 3000 && snapshot.status !== "error"; step++) {
        tasks.shift()?.()
        snapshot = yield* actor.getSnapshot
      }
      const errorHeld = snapshot.status === "error" && Option.isSome(snapshot.error) && snapshot.error.value === error
      const stopping = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
      for (let step = 0; step < 3000 && (starting.pollUnsafe() === undefined || stopping.pollUnsafe() === undefined); step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const late = yield* Effect.forkIn(Stream.runCollect(actor.changes), observers, { startImmediately: true })
      for (let step = 0; step < 3000 && (early.pollUnsafe() === undefined || late.pollUnsafe() === undefined); step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const earlyExit = early.pollUnsafe()
      const lateExit = late.pollUnsafe()
      const startExit = starting.pollUnsafe()
      const stopExit = stopping.pollUnsafe()
      const finalSnapshot = yield* actor.getSnapshot
      yield* Scope.close(observers, Exit.void)
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(errorHeld)
      assert.isTrue(startExit !== undefined && Exit.isSuccess(startExit))
      assert.isTrue(stopExit !== undefined && Exit.isSuccess(stopExit))
      assert.isTrue(earlyExit !== undefined && Exit.isFailure(earlyExit) && Cause.squash(earlyExit.cause) === error)
      assert.isTrue(lateExit !== undefined && Exit.isFailure(lateExit) && Cause.squash(lateExit.cause) === error)
      assert.strictEqual(finalSnapshot.status, "error")
      assert.isTrue(Option.isSome(finalSnapshot.error) && finalSnapshot.error.value === error)
    })
  )

  it.effect("[COV-1] [P0] a devTools defect leaves sends pending until the active actor stops", () =>
    Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const defect = new Error("devTools defect")
      const actor = yield* createActor(createMachine({ id: "startup-devtools-defect" }), {
        systemId: "startup-devtools-defect",
        devTools: () => Effect.andThen(
          Deferred.succeed(entered, undefined),
          Effect.andThen(Deferred.await(release), Effect.die(defect))
        ),
      })
      const emissions = yield* Effect.forkChild(Stream.runCollect(actor.emissions), { startImmediately: true })
      const first = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const reachedAdapter = yield* waitForStartupLatch(entered)
      const second = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const sending = yield* Effect.forkChild(actor.send({ type: "GO" }), { startImmediately: true })
      yield* Deferred.succeed(release, undefined)
      const callersReturned = yield* eventually(Effect.sync(() =>
        first.pollUnsafe() !== undefined && second.pollUnsafe() !== undefined))
      const sendWaitsForStop = sending.pollUnsafe() === undefined
      const firstExit = yield* Fiber.await(first)
      const secondExit = yield* Fiber.await(second)
      const laterExit = yield* Effect.exit(actor.start)
      const activeSnapshot = yield* actor.getSnapshot
      const stillRegistered = yield* actor.system.get("startup-devtools-defect")
      const emissionsOpen = emissions.pollUnsafe() === undefined
      yield* actor.stop
      const stoppedSnapshot = yield* actor.getSnapshot
      const sendReturned = yield* eventually(Effect.sync(() => sending.pollUnsafe() !== undefined))
      const emissionsEnded = yield* eventually(Effect.sync(() => emissions.pollUnsafe() !== undefined))
      yield* Fiber.interrupt(first)
      yield* Fiber.interrupt(second)
      yield* Fiber.interrupt(sending)
      yield* Fiber.interrupt(emissions)

      assert.isTrue(reachedAdapter)
      assert.isTrue(callersReturned)
      assert.isTrue(sendWaitsForStop, "a send stays pending until the active actor stops")
      assert.isTrue(sendReturned, "stop releases the pending send")
      assert.isTrue(Exit.isFailure(firstExit) && Cause.squash(firstExit.cause) === defect)
      assert.isTrue(Exit.isFailure(secondExit) && Cause.squash(secondExit.cause) === defect)
      assert.isTrue(Exit.isSuccess(laterExit), "a later start does not repeat the defect")
      assert.strictEqual(activeSnapshot.status, "active")
      assert.isTrue(Option.isSome(stillRegistered), "the actor stays registered until stop")
      assert.isTrue(emissionsOpen, "the defect does not end emissions")
      assert.strictEqual(stoppedSnapshot.status, "stopped")
      assert.isTrue(emissionsEnded, "stop ends emissions")
    })
  )

  it.effect("[COV-1] [P0] a completed devTools defect still reaches a terminal startup caller", () =>
    Effect.gen(function* () {
      const defect = new Error("terminal adapter defect")
      const actor = yield* createActor(createMachine({
        entry: () => { throw new Error("initial entry failure") },
      }), { devTools: () => Effect.die(defect) })
      yield* listenForErrors(actor)
      const exit = yield* Effect.exit(actor.start)
      const snapshot = yield* actor.getSnapshot

      assert.isTrue(Exit.isFailure(exit) && Cause.squash(exit.cause) === defect)
      assert.strictEqual(snapshot.status, "error")
    })
  )

  it.effect("[COV-1] [P0] a terminal devTools defect during cancellation reaches startup", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const adapterEntered = yield* Deferred.make<void>()
      const cancelling = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const defect = new Error("terminal adapter cancellation defect")
      const actor = yield* Scope.provide(createActor(createMachine({
        entry: () => { throw new Error("initial entry failure") },
      }), {
        devTools: () => Effect.onInterrupt(
          Effect.andThen(Deferred.succeed(adapterEntered, undefined), Effect.never),
          () => Effect.andThen(
            Deferred.succeed(cancelling, undefined),
            Effect.andThen(Deferred.await(release), Effect.die(defect))
          )
        ),
      }), owner)
      yield* listenForErrors(actor)
      const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const reachedAdapter = yield* waitForStartupLatch(adapterEntered)
      const stopping = yield* Effect.forkChild(actor.stop, { startImmediately: true })
      const reachedCancellation = yield* waitForStartupLatch(cancelling)
      const waitingForAdapter = starting.pollUnsafe() === undefined
      yield* Deferred.succeed(release, undefined)
      if (!reachedCancellation) {
        yield* Scope.close(owner, Exit.void)
      }
      const startExit = yield* Fiber.await(starting)
      const stopExit = yield* Fiber.await(stopping)
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(reachedAdapter)
      assert.isTrue(reachedCancellation)
      assert.isTrue(waitingForAdapter)
      assert.isTrue(Exit.isSuccess(stopExit))
      assert.isTrue(Exit.isFailure(startExit) && Cause.squash(startExit.cause) === defect)
    })
  )

  it.effect("[COV-1] [P0] owner closure waits for a terminal devTools callback", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const adapterEntered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const defect = new Error("terminal adapter defect during owner closure")
      const actor = yield* Scope.provide(createActor(createMachine({
        entry: () => { throw new Error("initial entry failure") },
      }), {
        devTools: () => Effect.uninterruptible(Effect.andThen(
          Deferred.succeed(adapterEntered, undefined),
          Effect.andThen(Deferred.await(release), Effect.die(defect))
        )),
      }), owner)
      yield* listenForErrors(actor)
      const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const reachedAdapter = yield* waitForStartupLatch(adapterEntered)
      const closing = yield* Effect.forkChild(Scope.close(owner, Exit.void), { startImmediately: true })
      const ownerWaits = closing.pollUnsafe() === undefined
      const startWaits = starting.pollUnsafe() === undefined
      yield* Deferred.succeed(release, undefined)
      const startExit = yield* Fiber.await(starting)
      const closeExit = yield* Fiber.await(closing)

      assert.isTrue(reachedAdapter)
      assert.isTrue(ownerWaits, "the owner keeps the callback until it finishes")
      assert.isTrue(startWaits)
      assert.isTrue(Exit.isFailure(startExit) && Cause.squash(startExit.cause) === defect)
      assert.isTrue(Exit.isSuccess(closeExit))
    })
  )

  it.effect("[COV-1] [P0] stop waits for a terminal callback already owned by a closing scope", () =>
    Effect.forEach(["startup-first", "resource-first"] as const, (startupCleanupOrder) =>
      Effect.forEach([false, true], (defective) => Effect.gen(function* () {
        const owner = yield* Scope.make()
        const observers = yield* Scope.make()
        const adapterEntered = yield* Deferred.make<void>()
        const release = yield* Deferred.make<void>()
        const initialError = new Error("initial entry failure")
        const adapterDefect = new Error("terminal adapter defect")
        let callbackFinished = false
        const logic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Scope.Scope>({
          ...counterMembers,
          startupCleanupOrder,
          getInitialSnapshot: () => Effect.gen(function* () {
            const scope = yield* ActorScope
            yield* scope.defer(Effect.die(initialError))
            return { ...active(), count: 0 }
          }),
        })
        const actor = yield* Scope.provide(createActor(logic, {
          systemId: "terminal-overlap",
          devTools: () => Effect.uninterruptible(Effect.gen(function* () {
            yield* Deferred.done(adapterEntered, Exit.void)
            yield* Deferred.await(release)
            callbackFinished = true
            if (defective) return yield* Effect.die(adapterDefect)
          })),
        }), owner)
        yield* listenForErrors(actor)
        const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
        const reachedAdapter = yield* waitForStartupLatch(adapterEntered)
        const closing = yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
        yield* settle
        const ownerClaimed = owner.state._tag === "Closed"
        const stopping = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
        yield* settle
        const closeWaits = closing.pollUnsafe() === undefined
        const startWaits = starting.pollUnsafe() === undefined
        const stopWaits = stopping.pollUnsafe() === undefined
        const adapterWaits = !callbackFinished
        yield* Deferred.done(release, Exit.void)
        const startExit = yield* Fiber.await(starting)
        const closeExit = yield* Fiber.await(closing)
        const stopExit = yield* Fiber.await(stopping)
        const snapshot = yield* actor.getSnapshot
        const registered = yield* actor.system.get("terminal-overlap")
        yield* Scope.close(observers, Exit.void)

        assert.isTrue(reachedAdapter)
        assert.isTrue(ownerClaimed)
        assert.isTrue(closeWaits)
        assert.isTrue(startWaits)
        assert.isTrue(stopWaits)
        assert.isTrue(adapterWaits)
        assert.isTrue(callbackFinished)
        assert.isTrue(Exit.isSuccess(closeExit))
        assert.isTrue(Exit.isSuccess(stopExit))
        if (defective) {
          assert.isTrue(Exit.isFailure(startExit) && Cause.squash(startExit.cause) === adapterDefect)
        } else {
          assert.isTrue(Exit.isSuccess(startExit))
        }
        assert.strictEqual(snapshot.status, "error")
        assert.strictEqual(Option.getOrUndefined(snapshot.error), initialError)
        assert.isTrue(Option.isNone(registered))
      }), { discard: true }), { discard: true })
  )

  it.effect("[COV-1] [P0] terminal callback and finalizer stop re-entry do not wait for themselves", () =>
    Effect.forEach(["callback", "callback-finalizer", "callback-finalizer-cleared", "owner-finalizer"] as const, (reentry) =>
      Effect.gen(function* () {
        const owner = yield* Scope.make()
        const observers = yield* Scope.make()
        const entered = yield* Deferred.make<void>()
        const reentered = yield* Deferred.make<void>()
        const initialError = new Error("terminal entry failure")
        const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
          ...counterMembers,
          getInitialSnapshot: () => Effect.gen(function* () {
            const scope = yield* ActorScope
            yield* scope.defer(Effect.die(initialError))
            return { ...active(), count: 0 }
          }),
        })
        const actor = yield* Scope.provide(createActor(logic, {
          devTools: (self) => {
            const signal = Deferred.done(reentered, Exit.void)
            if (reentry === "callback") {
              return Effect.andThen(Deferred.done(entered, Exit.void), Effect.andThen(self.stop, signal))
            }
            const pending = Effect.andThen(Deferred.done(entered, Exit.void), Effect.never)
            const reentrantStop = Effect.andThen(self.stop, signal)
            if (reentry === "callback-finalizer-cleared") {
              return Effect.ensuring(pending, Effect.updateContext(reentrantStop, () => Context.empty()))
            }
            return reentry === "callback-finalizer" ? Effect.ensuring(pending, reentrantStop) : pending
          },
        }), owner)
        yield* listenForErrors(actor)
        if (reentry === "owner-finalizer") {
          yield* Scope.addFinalizer(owner, Effect.andThen(actor.stop, Deferred.done(reentered, Exit.void)))
        }
        const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
        const reached = yield* waitForStartupLatch(entered)
        const closing = reentry === "callback"
          ? Option.none()
          : Option.some(yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true }))
        const returned = yield* eventually(Effect.sync(() =>
          starting.pollUnsafe() !== undefined && Option.match(closing, {
            onNone: () => true,
            onSome: (fiber) => fiber.pollUnsafe() !== undefined,
          })))
        const callbackReturned = yield* Deferred.isDone(reentered)
        const startExit = starting.pollUnsafe()
        const closeExit = Option.flatMap(closing, (fiber) => Option.fromNullishOr(fiber.pollUnsafe()))
        if (returned) {
          yield* Scope.close(owner, Exit.void)
          yield* Scope.close(observers, Exit.void)
        }

        assert.isTrue(reached, reentry)
        assert.isTrue(callbackReturned, reentry)
        assert.isTrue(returned, reentry)
        assert.isTrue(startExit !== undefined && Exit.isSuccess(startExit), reentry)
        assert.isTrue(Option.isNone(closing) || Option.exists(closeExit, Exit.isSuccess), reentry)
      }), { discard: true })
  )

  it.effect("[COV-1] [P0] an external stop waits while a terminal callback finalizer re-enters", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const adapterEntered = yield* Deferred.make<void>()
      const reentered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const initialError = new Error("terminal entry failure")
      const actor = yield* Scope.provide(createActor(createMachine({
        entry: () => { throw initialError },
      }), {
        devTools: (self) => Effect.onInterrupt(
          Effect.andThen(Deferred.done(adapterEntered, Exit.void), Effect.never),
          () => Effect.updateContext(Effect.gen(function* () {
            yield* self.stop
            yield* Deferred.done(reentered, Exit.void)
            yield* Deferred.await(release)
          }), () => Context.empty())
        ),
      }), owner)
      yield* listenForErrors(actor)
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      const entered = yield* waitForStartupLatch(adapterEntered)
      const closing = yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
      const callbackReturned = yield* waitForStartupLatch(reentered)
      const stopping = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
      yield* settle
      const waiting = [starting, closing, stopping].every((fiber) => fiber.pollUnsafe() === undefined)
      yield* Deferred.done(release, Exit.void)
      const returned = yield* eventually(Effect.sync(() =>
        [starting, closing, stopping].every((fiber) => fiber.pollUnsafe() !== undefined)))
      const exits = [starting.pollUnsafe(), closing.pollUnsafe(), stopping.pollUnsafe()]
      if (returned) yield* Scope.close(observers, Exit.void)

      assert.isTrue(entered)
      assert.isTrue(callbackReturned)
      assert.isTrue(waiting)
      assert.isTrue(returned)
      assert.isTrue(exits.every((exit) => exit !== undefined && Exit.isSuccess(exit)))
    })
  )

  it.effect("[COV-1] [P0] terminal devTools runs after cleanup and not after a cleanup defect", () =>
    Effect.gen(function* () {
      for (const defectiveCleanup of [false, true]) {
        const owner = yield* Scope.make()
        const order: Array<string> = []
        const cleanupDefect = new Error("terminal cleanup defect")
        const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
          ...counterMembers,
          getInitialSnapshot: () => Effect.gen(function* () {
            const scope = yield* ActorScope
            yield* scope.defer(Effect.die("initial deferred failure"))
            return { ...active(), count: 0 }
          }),
          start: () => Effect.addFinalizer(() => Effect.andThen(
            Effect.sync(() => { order.push("cleanup") }),
            defectiveCleanup ? Effect.die(cleanupDefect) : Effect.void
          )),
        })
        const actor = yield* Scope.provide(createActor(logic, {
          devTools: () => Effect.sync(() => { order.push("devTools") }),
        }), owner)
        yield* listenForErrors(actor)
        const exit = yield* Effect.exit(actor.start)
        const snapshot = yield* actor.getSnapshot
        yield* Effect.exit(Scope.close(owner, Exit.void))

        assert.deepStrictEqual(order, defectiveCleanup ? ["cleanup"] : ["cleanup", "devTools"])
        assert.strictEqual(snapshot.status, "error")
        if (defectiveCleanup) {
          assert.isTrue(Exit.isFailure(exit) && Cause.squash(exit.cause) === cleanupDefect)
        } else {
          assert.isTrue(Exit.isSuccess(exit))
        }
      }
    })
  )

  it.effect("[COV-1] [P0] stop during terminal inspection prevents a later devTools callback", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const inspecting = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const adapterEntered = yield* Deferred.make<void>()
      const initialError = new Error("initial entry failure")
      const actor = yield* Scope.provide(createActor(createMachine({
        entry: () => { throw initialError },
      }), {
        inspect: (event) => event.type === "@xstate.snapshot" && event.event.type === "xstate.init"
          ? Effect.andThen(Deferred.succeed(inspecting, undefined), Deferred.await(release))
          : Effect.void,
        devTools: () => Effect.andThen(Deferred.succeed(adapterEntered, undefined), Effect.never),
      }), owner)
      yield* listenForErrors(actor)
      const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const reachedInspection = yield* waitForStartupLatch(inspecting)
      const stopping = yield* Effect.forkChild(actor.stop, { startImmediately: true })
      yield* settle
      yield* Deferred.succeed(release, undefined)
      const bothReturned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && stopping.pollUnsafe() !== undefined))
      const callbackRan = yield* Deferred.isDone(adapterEntered)
      const snapshot = yield* actor.getSnapshot
      yield* Scope.close(owner, Exit.void)
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(stopping)

      assert.isTrue(reachedInspection)
      assert.isTrue(bothReturned, "stop and startup both return")
      assert.isFalse(callbackRan, "the stopped actor does not start its adapter")
      assert.strictEqual(snapshot.status, "error")
      assert.strictEqual(Option.getOrUndefined(snapshot.error), initialError)
    })
  )

  it.effect("[COV-1] [P0] a terminal devTools callback stops when it closes its owner", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const rescue = yield* Deferred.make<void>()
      const activity = { afterClose: false }
      const initialError = new Error("initial entry failure")
      const actor = yield* Scope.provide(createActor(createMachine({
        entry: () => { throw initialError },
      }), {
        devTools: () => Effect.gen(function* () {
          yield* Deferred.succeed(entered, undefined)
          yield* Effect.yieldNow
          yield* Scope.close(owner, Exit.void)
          activity.afterClose = true
          yield* Deferred.await(rescue)
        }),
      }), owner)
      yield* listenForErrors(actor)
      const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const reachedAdapter = yield* waitForStartupLatch(entered)
      const returned = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined))
      const ownerClosed = owner.state._tag === "Closed"
      const afterClose = activity.afterClose
      const snapshot = yield* actor.getSnapshot
      yield* Deferred.succeed(rescue, undefined)
      yield* Fiber.interrupt(starting)
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(reachedAdapter)
      assert.isTrue(ownerClosed)
      assert.isFalse(afterClose, "the callback cannot continue after it closes the owner")
      assert.isTrue(returned, "owner closure releases startup")
      assert.strictEqual(snapshot.status, "error")
      assert.strictEqual(Option.getOrUndefined(snapshot.error), initialError)
    })
  )

  it.effect("[COV-1] [P0] owner closure releases startup after terminal finish is claimed", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const finishing = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const calls = { unregister: 0 }
      const actor = yield* Scope.provide(createActor(createMachine({
        initial: "done",
        states: { done: { type: "final" } },
      })), owner)
      const unregister = actor.system.unregister
      Object.defineProperty(actor.system, "unregister", {
        configurable: true,
        value: (...args: Parameters<typeof unregister>) => Effect.gen(function* () {
          yield* unregister(...args)
          calls.unregister += 1
          if (calls.unregister === 2) {
            yield* Deferred.succeed(finishing, undefined)
            yield* Deferred.await(release)
          }
        }),
      })
      const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const reachedFinish = yield* waitForStartupLatch(finishing)
      const closing = yield* Effect.forkChild(Scope.close(owner, Exit.void), { startImmediately: true })
      yield* settle
      const closingWaited = closing.pollUnsafe() === undefined
      yield* Deferred.succeed(release, undefined)
      const bothReturned = yield* eventually(Effect.sync(() =>
        starting.pollUnsafe() !== undefined && closing.pollUnsafe() !== undefined))
      const ownerClosed = owner.state._tag === "Closed"
      const snapshot = yield* actor.getSnapshot
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(closing)

      assert.isTrue(reachedFinish)
      assert.isTrue(closingWaited)
      assert.isTrue(bothReturned, "owner closure releases startup after cleanup")
      assert.isTrue(ownerClosed)
      assert.strictEqual(snapshot.status, "done")
    })
  )

  it.effect("[COV-1] [P0] a delayed terminal devTools callback completes while its owner is open", () =>
    Effect.gen(function* () {
      for (const defective of [false, true]) {
        const owner = yield* Scope.make()
        const entered = yield* Deferred.make<void>()
        const release = yield* Deferred.make<void>()
        const defect = new Error("delayed terminal adapter defect")
        const cancelled = { value: false }
        const actor = yield* Scope.provide(createActor(createMachine({
          entry: () => { throw new Error("initial entry failure") },
        }), {
          devTools: () => Effect.onInterrupt(
            Effect.andThen(
              Deferred.succeed(entered, undefined),
              Effect.andThen(Deferred.await(release), defective ? Effect.die(defect) : Effect.void)
            ),
            () => Effect.sync(() => { cancelled.value = true })
          ),
        }), owner)
        yield* listenForErrors(actor)
        const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
        const reachedAdapter = yield* waitForStartupLatch(entered)
        const returnedBeforeRelease = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined))
        const cancelledBeforeRelease = cancelled.value
        yield* Deferred.succeed(release, undefined)
        const exit = yield* Fiber.await(starting)
        const snapshot = yield* actor.getSnapshot
        yield* Scope.close(owner, Exit.void)

        assert.isTrue(reachedAdapter)
        assert.isFalse(returnedBeforeRelease)
        assert.isFalse(cancelledBeforeRelease)
        assert.isFalse(cancelled.value)
        assert.strictEqual(snapshot.status, "error")
        if (defective) {
          assert.isTrue(Exit.isFailure(exit) && Cause.squash(exit.cause) === defect)
        } else {
          assert.isTrue(Exit.isSuccess(exit))
        }
      }
    })
  )

  it.effect("[COV-1] [P0] stop or owner closure interrupts a pending terminal devTools callback", () =>
    Effect.gen(function* () {
      for (const termination of ["stop", "owner"] as const) {
        const owner = yield* Scope.make()
        const entered = yield* Deferred.make<void>()
        const release = yield* Deferred.make<void>()
        const finalized = { count: 0 }
        const actor = yield* Scope.provide(createActor(createMachine({
          entry: () => { throw new Error("initial entry failure") },
        }), {
          devTools: () => Effect.ensuring(
            Effect.andThen(Deferred.succeed(entered, undefined), Deferred.await(release)),
            Effect.sync(() => { finalized.count += 1 })
          ),
        }), owner)
        yield* listenForErrors(actor)
        const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
        const reachedAdapter = yield* waitForStartupLatch(entered)
        const returnedBeforeTermination = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined))
        const finalizedBeforeTermination = finalized.count
        if (termination === "stop") {
          yield* actor.stop
        } else {
          yield* Scope.close(owner, Exit.void)
        }
        const returnedAfterTermination = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined))
        const finalizedAfterTermination = finalized.count
        const snapshot = yield* actor.getSnapshot
        yield* Deferred.succeed(release, undefined)
        yield* Fiber.interrupt(starting)
        yield* Scope.close(owner, Exit.void)

        assert.isTrue(reachedAdapter)
        assert.isFalse(returnedBeforeTermination, "startup waits while the owner remains open")
        assert.strictEqual(finalizedBeforeTermination, 0)
        assert.isTrue(returnedAfterTermination, "termination releases startup")
        assert.strictEqual(finalizedAfterTermination, 1, "termination interrupts the owned callback")
        assert.strictEqual(snapshot.status, "error")
      }
    })
  )

  it.effect("[COV-1] [P0] a devTools callback can stop its own actor without stranding startup", () =>
    Effect.gen(function* () {
      const actor = yield* createActor(createMachine({ id: "startup-devtools-stop" }), {
        systemId: "startup-devtools-stop",
        devTools: (self) => self.stop,
      })
      const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const returned = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined))
      const registered = yield* actor.system.get("startup-devtools-stop")
      const snapshot = yield* actor.getSnapshot
      yield* Fiber.interrupt(starting)

      assert.isTrue(returned, "the start returns after the callback stops the actor")
      assert.isTrue(Option.isNone(registered), "the stopped actor unregisters")
      assert.strictEqual(snapshot.status, "stopped")
    })
  )

  it.effect("[COV-1] [P0] direct scope finalizers can re-enter start while callers wait for cleanup", () =>
    Effect.gen(function* () {
      for (const termination of ["stop", "owner"]) {
        const owner = yield* Scope.make()
        const entered = yield* Deferred.make<void>()
        const finalizerEntered = yield* Deferred.make<void>()
        const cleanupRelease = yield* Deferred.make<void>()
        const rescue = yield* Deferred.make<void>()
        let restart: Effect.Effect<void> = Effect.void
        let reentered = false
        const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
          ...counterMembers,
          transition: (snapshot, event: EventObject) => {
            const stopped: CountSnapshot = { ...snapshot, status: "stopped" }
            return Effect.succeed(event.type === "xstate.stop" ? stopped : snapshot)
          },
          start: () => Effect.gen(function* () {
            const lifetime = yield* Scope.Scope
            yield* Scope.addFinalizer(lifetime, Effect.gen(function* () {
              yield* Deferred.succeed(finalizerEntered, undefined)
              reentered = yield* Effect.raceFirst(
                Effect.as(Effect.interruptible(restart), true),
                Effect.as(Effect.interruptible(Deferred.await(rescue)), false)
              )
              yield* Deferred.await(cleanupRelease)
            }))
            yield* Deferred.succeed(entered, undefined)
            return yield* Effect.never
          }),
        })
        const actor = yield* Scope.provide(createActor(logic), owner)
        restart = actor.start
        const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
        const reachedStartup = yield* waitForStartupLatch(entered)
        const sending = yield* Effect.forkChild(actor.send({ type: "INC" }), { startImmediately: true })
        const ending = yield* Effect.forkChild(
          termination === "stop" ? actor.stop : Scope.close(owner, Exit.void),
          { startImmediately: true }
        )
        const reachedFinalizer = yield* waitForStartupLatch(finalizerEntered)
        const finalizerReturned = yield* eventually(Effect.sync(() => reentered))
        const callersWaited = starting.pollUnsafe() === undefined && sending.pollUnsafe() === undefined &&
          ending.pollUnsafe() === undefined
        yield* Deferred.succeed(rescue, undefined)
        yield* Deferred.succeed(cleanupRelease, undefined)
        yield* Fiber.await(ending)
        yield* Fiber.await(starting)
        yield* Fiber.await(sending)
        const snapshot = yield* actor.getSnapshot
        yield* Scope.close(owner, Exit.void)

        assert.isTrue(reachedStartup, termination)
        assert.isTrue(reachedFinalizer, termination)
        assert.isTrue(finalizerReturned, termination + " finalizer re-enters without rescue")
        assert.isTrue(callersWaited, termination + " callers wait for cleanup")
        assert.strictEqual(snapshot.status, "stopped")
      }
    })
  )

  it.effect("[COV-1] [P0] a finalizer can stop its actor while an external stop waits", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const entered = yield* Deferred.make<void>()
      const finalizerEntered = yield* Deferred.make<void>()
      const stopReturned = yield* Deferred.make<void>()
      const cleanupRelease = yield* Deferred.make<void>()
      let selfStop: Effect.Effect<void> = Effect.void
      let cleanups = 0
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        transition: (snapshot, event: EventObject) =>
          Effect.succeed(event.type === "xstate.stop" ? { ...snapshot, status: "stopped" } : snapshot),
        start: () => Effect.gen(function* () {
          const lifetime = yield* Scope.Scope
          yield* Scope.addFinalizer(lifetime, Effect.gen(function* () {
            yield* Deferred.succeed(finalizerEntered, undefined)
            yield* selfStop
            yield* Deferred.succeed(stopReturned, undefined)
            yield* Deferred.await(cleanupRelease)
            cleanups += 1
          }))
          yield* Deferred.succeed(entered, undefined)
          return yield* Effect.never
        }),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      selfStop = actor.stop
      const starting = yield* Effect.forkIn(actor.start, observers, { startImmediately: true })
      const reachedStartup = yield* waitForStartupLatch(entered)
      const sending = yield* Effect.forkIn(actor.send({ type: "INC" }), observers, { startImmediately: true })
      const closing = yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
      const reachedFinalizer = yield* waitForStartupLatch(finalizerEntered)
      const reentered = yield* eventually(Deferred.isDone(stopReturned))
      const external = yield* Effect.forkIn(actor.stop, observers, { startImmediately: true })
      yield* settle
      const waitedForCleanup = external.pollUnsafe() === undefined && closing.pollUnsafe() === undefined &&
        starting.pollUnsafe() === undefined && sending.pollUnsafe() === undefined
      yield* Deferred.succeed(cleanupRelease, undefined)
      const returned = yield* eventually(Effect.sync(() =>
        external.pollUnsafe() !== undefined && closing.pollUnsafe() !== undefined &&
        starting.pollUnsafe() !== undefined && sending.pollUnsafe() !== undefined))
      const snapshot = yield* actor.getSnapshot
      yield* Fiber.interrupt(external)
      yield* Fiber.interrupt(closing)
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(sending)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(reachedStartup)
      assert.isTrue(reachedFinalizer)
      assert.isTrue(reentered, "the finalizer does not await its own closure")
      assert.isTrue(waitedForCleanup, "the external stop and startup waiters await cleanup")
      assert.isTrue(returned, "all callers return after cleanup")
      assert.strictEqual(cleanups, 1)
      assert.strictEqual(snapshot.status, "stopped")
    })
  )

  it.effect("[COV-1] [P0] a finalizer starts another actor when global key writes fail", () =>
    Effect.scoped(Effect.gen(function* () {
      const original = Reflect.set
      const sequence = Symbol.for("@jambudipa/xstate-effect/Actor/ClosingActorSequence")
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          Reflect.set = (target: object, key: PropertyKey, value: unknown, receiver?: unknown) =>
            target === globalThis && key === sequence ? false : original(target, key, value, receiver)
        }),
        () => Effect.sync(() => { Reflect.set = original })
      )
      const ownerA = yield* Scope.make()
      const ownerB = yield* Scope.make()
      const nextStart = yield* Deferred.make<Effect.Effect<void>>()
      let startsB = 0
      const first = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.addFinalizer(() => Effect.flatMap(Deferred.await(nextStart), (start) => start)),
      })
      const second = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.sync(() => { startsB += 1 }),
      })
      const actorA = yield* Scope.provide(createActor(first), ownerA)
      const actorB = yield* Scope.provide(createActor(second), ownerB)
      yield* Deferred.succeed(nextStart, actorB.start)
      yield* actorA.start
      yield* Scope.close(ownerA, Exit.void)
      yield* Scope.close(ownerB, Exit.void)
      assert.strictEqual(startsB, 1)
    }))
  )

  it.effect("[COV-1] [P0] a captured finalizer re-enters its own actor during cleanup", () =>
    Effect.forEach([
      { mode: "direct", termination: "owner" },
      { mode: "direct", termination: "stop" },
      { mode: "race", termination: "owner" },
      { mode: "race", termination: "stop" },
    ], ({ mode, termination }) => Effect.gen(function* () {
      const owner = yield* Scope.make()
      const observers = yield* Scope.make()
      const unrelatedOwner = yield* Scope.make()
      const unrelatedEntered = yield* Deferred.make<void>()
      const unrelatedRelease = yield* Deferred.make<void>()
      const unrelatedContinued = yield* Deferred.make<void>()
      const nestedStarted = yield* Deferred.make<void>()
      const finalizerEntered = yield* Deferred.make<void>()
      const reentered = yield* Deferred.make<void>()
      const outerReentered = yield* Deferred.make<void>()
      const outerRestartReady = yield* Deferred.make<Effect.Effect<void>>()
      const raceRescue = yield* Deferred.make<void>()
      const independentStart = yield* Deferred.make<void>()
      const independentReady = yield* Deferred.make<Fiber.Fiber<void>>()
      const sameSessionIds = yield* Deferred.make<boolean>()
      const cleanupRelease = yield* Deferred.make<void>()
      const nestedClosed = yield* Deferred.make<void>()
      const nestedStartReady = yield* Deferred.make<Fiber.Fiber<void>>()
      const nestedSendReady = yield* Deferred.make<Fiber.Fiber<void>>()
      const restartReady = yield* Deferred.make<Effect.Effect<void>>()
      const messages: Array<string> = []
      const observed = { finalizers: 0 }
      const unrelatedLogic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.andThen(Deferred.succeed(unrelatedEntered, undefined), Deferred.await(unrelatedRelease)),
      })
      const unrelated = yield* Scope.provide(createActor(unrelatedLogic), unrelatedOwner)
      const unrelatedStarting = yield* Effect.forkIn(unrelated.start, observers, { startImmediately: true })
      const unrelatedReached = yield* waitForStartupLatch(unrelatedEntered)
      const outerLogic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          const outerLifetime = yield* Scope.Scope
          yield* Scope.addFinalizer(outerLifetime, Effect.gen(function* () {
            const nestedOwner = yield* Scope.make()
            const nestedLogic = makeActorLogic<CountSnapshot, Inc, unknown, EventObject, Mailbox | Scope.Scope>({
              ...counterMembers,
              getInitialSnapshot: () => Effect.gen(function* () {
                yield* Effect.addFinalizer(() => Effect.gen(function* () {
                  observed.finalizers += 1
                  const mailbox = yield* Mailbox
                  mailbox.sent.push("captured service")
                  yield* Deferred.succeed(finalizerEntered, undefined)
                  const restartOuter = yield* Deferred.await(outerRestartReady)
                  const outerReturned = mode === "race"
                    ? yield* Effect.raceFirst(
                      Effect.as(Effect.interruptible(restartOuter), true),
                      Effect.as(Effect.interruptible(Deferred.await(raceRescue)), false)
                    )
                    : yield* Effect.as(Effect.interruptible(restartOuter), true)
                  if (outerReturned) {
                    yield* Deferred.succeed(outerReentered, undefined)
                  }
                  yield* unrelated.start
                  yield* Deferred.succeed(unrelatedContinued, undefined)
                  const restart = yield* Deferred.await(restartReady)
                  const returned = mode === "race"
                    ? yield* Effect.raceFirst(
                      Effect.as(Effect.interruptible(restart), true),
                      Effect.as(Effect.interruptible(Deferred.await(raceRescue)), false)
                    )
                    : yield* Effect.as(Effect.interruptible(restart), true)
                  if (returned) {
                    yield* Deferred.succeed(reentered, undefined)
                  }
                  yield* Deferred.await(cleanupRelease)
                }))
                const independent = yield* Effect.forkIn(
                  Effect.andThen(
                    Deferred.await(independentStart),
                    Effect.flatMap(Deferred.await(restartReady), (restart) => Effect.interruptible(restart))
                  ),
                  observers,
                  { startImmediately: true }
                )
                yield* Deferred.succeed(independentReady, independent)
                return yield* counterMembers.getInitialSnapshot(undefined)
              }),
              start: () => Effect.andThen(Deferred.succeed(nestedStarted, undefined), Effect.never),
            })
            const nested = yield* Scope.provide(
              Effect.provideService(createActor(nestedLogic), Mailbox, { sent: messages }),
              nestedOwner
            )
            yield* Deferred.succeed(sameSessionIds, nested.sessionId === unrelated.sessionId)
            yield* Deferred.succeed(restartReady, nested.start)
            const starting = yield* Effect.forkIn(nested.start, observers, { startImmediately: true })
            yield* Deferred.succeed(nestedStartReady, starting)
            yield* Deferred.await(nestedStarted)
            const sending = yield* Effect.forkIn(nested.send({ type: "INC" }), observers, { startImmediately: true })
            yield* Deferred.succeed(nestedSendReady, sending)
            yield* (termination === "owner" ? Scope.close(nestedOwner, Exit.void) : nested.stop)
            yield* Scope.close(nestedOwner, Exit.void)
            yield* Deferred.succeed(nestedClosed, undefined)
          }))
        }),
      })
      const outer = yield* Scope.provide(createActor(outerLogic), owner)
      yield* Deferred.succeed(outerRestartReady, outer.start)
      yield* outer.start
      const closing = yield* Effect.forkIn(Scope.close(owner, Exit.void), observers, { startImmediately: true })
      const reachedFinalizer = yield* waitForStartupLatch(finalizerEntered)
      yield* settle
      const unrelatedWaited = !(yield* Deferred.isDone(unrelatedContinued)) && unrelatedStarting.pollUnsafe() === undefined
      yield* Deferred.succeed(unrelatedRelease, undefined)
      yield* Deferred.succeed(independentStart, undefined)
      const restarted = yield* eventually(Deferred.isDone(reentered))
      const independent = yield* Deferred.await(independentReady)
      const restart = yield* Deferred.await(restartReady)
      const external = yield* Effect.forkIn(restart, observers, { startImmediately: true })
      yield* settle
      const starting = yield* Deferred.await(nestedStartReady)
      const sending = yield* Deferred.await(nestedSendReady)
      const waitedForCleanup = closing.pollUnsafe() === undefined && starting.pollUnsafe() === undefined &&
        sending.pollUnsafe() === undefined && external.pollUnsafe() === undefined && independent.pollUnsafe() === undefined
      yield* Deferred.succeed(raceRescue, undefined)
      yield* Deferred.succeed(cleanupRelease, undefined)
      if (!restarted && mode === "direct") {
        yield* Fiber.interrupt(closing)
      }
      const allReturned = yield* eventually(Effect.sync(() =>
        closing.pollUnsafe() !== undefined && starting.pollUnsafe() !== undefined &&
        sending.pollUnsafe() !== undefined && external.pollUnsafe() !== undefined && independent.pollUnsafe() !== undefined))
      const nestedOwnerClosed = yield* Deferred.isDone(nestedClosed)
      yield* Fiber.interrupt(closing)
      yield* Fiber.interrupt(starting)
      yield* Fiber.interrupt(sending)
      yield* Fiber.interrupt(external)
      yield* Fiber.interrupt(independent)
      yield* Fiber.interrupt(unrelatedStarting)
      yield* Scope.close(unrelatedOwner, Exit.void)
      yield* Scope.close(observers, Exit.void)

      assert.isTrue(unrelatedReached)
      assert.isTrue(reachedFinalizer)
      assert.isTrue(yield* Deferred.isDone(outerReentered), "the outer actor's closing marker survives")
      assert.isTrue(yield* Deferred.await(sameSessionIds), "separate root systems reuse the session ID")
      assert.isTrue(unrelatedWaited, "an unrelated actor still waits for startup")
      assert.isTrue(restarted, "the captured finalizer re-enters its actor")
      assert.isTrue(waitedForCleanup, "external callers wait for the held cleanup")
      assert.isTrue(allReturned)
      assert.isTrue(nestedOwnerClosed)
      assert.strictEqual(observed.finalizers, 1)
      assert.deepStrictEqual(messages, ["captured service"])
    }), { discard: true })
  )

  it.effect("[COV-1] [P0] interruption during a done actor's initial inspection finishes startup", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      let inspections = 0
      let unregisters = 0
      const machine = createMachine({
        id: "done-startup-inspection",
        initial: "done",
        states: { done: { type: "final" } },
      })
      const actor = yield* Scope.provide(createActor(machine, {
        systemId: "done-startup-inspection",
        inspect: (event) => event.type === "@xstate.snapshot" && event.event.type === "xstate.init"
          ? Effect.andThen(Effect.sync(() => { inspections += 1 }), Effect.interrupt)
          : Effect.void,
      }), owner)
      const unregister = actor.system.unregister
      Object.defineProperty(actor.system, "unregister", {
        configurable: true,
        value: (...args: Parameters<typeof unregister>) =>
          Effect.tap(unregister(...args), () => Effect.sync(() => { unregisters += 1 })),
      })
      const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const returned = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined))
      const startExit = starting.pollUnsafe()
      const cleanedBeforeOwnerClose = unregisters
      const registered = yield* actor.system.get("done-startup-inspection")
      const snapshot = yield* actor.getSnapshot
      yield* Scope.close(owner, Exit.void)
      yield* Fiber.await(starting)

      assert.strictEqual(inspections, 1)
      assert.isTrue(returned, "the interrupted terminal startup does not wait for owner closure")
      assert.isTrue(startExit !== undefined && Exit.isFailure(startExit) && Cause.hasInterruptsOnly(startExit.cause))
      assert.isAtLeast(cleanedBeforeOwnerClose, 1, "the terminal actor unregisters")
      assert.isTrue(Option.isNone(registered))
      assert.strictEqual(snapshot.status, "done")
    })
  )

  it.effect("[COV-1] [P0] startup cannot continue after its worker closes the owner", () =>
    Effect.gen(function* () {
      const tasks: Array<() => void> = []
      let callerId: number | undefined
      const scheduler: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: (fiber) => {
          callerId ??= fiber.id
          return fiber.id === callerId
        },
        makeDispatcher: () => ({
          scheduleTask: (task) => { tasks.push(task) },
          flush: () => {
            for (let step = 0; step < 1000; step++) {
              const task = tasks.shift()
              if (task === undefined) {
                return
              }
              task()
            }
          },
        }),
      }
      const owner = yield* Scope.make()
      const release = yield* Deferred.make<void>()
      const work = { entered: 0, afterClose: 0 }
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          work.entered += 1
          yield* Scope.close(owner, Exit.void)
          work.afterClose += 1
          yield* Deferred.await(release)
        }),
      })
      const actor = yield* Scope.provide(createActor(logic, { systemId: "startup-inline-owner" }), owner)
      const starting = yield* Effect.forkChild(
        Effect.provideService(actor.start, Scheduler.Scheduler, scheduler),
        { startImmediately: true }
      )
      for (let step = 0; step < 1000; step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const returned = starting.pollUnsafe() !== undefined
      const snapshot = yield* actor.getSnapshot
      const registered = yield* actor.system.get("startup-inline-owner")
      yield* Deferred.succeed(release, undefined)
      const interrupting = yield* Effect.forkChild(Fiber.interrupt(starting), { startImmediately: true })
      for (let step = 0; step < 1000 && interrupting.pollUnsafe() === undefined; step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }

      assert.isTrue(returned)
      assert.strictEqual(work.entered, 1)
      assert.strictEqual(work.afterClose, 0, "startup cannot continue after owner closure")
      assert.strictEqual(snapshot.status, "stopped")
      assert.isTrue(Option.isNone(registered))
    })
  )

  it.effect("[COV-1] [P0] self-interruption waits for the stop transition and cleanup", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const interrupted = yield* Deferred.make<void>()
      const workerRelease = yield* Deferred.make<void>()
      const stopEntered = yield* Deferred.make<void>()
      const stopRelease = yield* Deferred.make<void>()
      const tasks: Array<() => void> = []
      const cleanup = { count: 0 }
      let callerId: number | undefined
      const scheduler: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: (fiber) => {
          callerId ??= fiber.id
          return fiber.id === callerId
        },
        makeDispatcher: () => ({
          scheduleTask: (task) => { tasks.push(task) },
          flush: () => {
            for (let step = 0; step < 1000; step++) {
              const task = tasks.shift()
              if (task === undefined) return
              task()
            }
          },
        }),
      }
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        transition: (snapshot, event: EventObject) => {
          const stopped: CountSnapshot = { ...snapshot, status: "stopped" }
          return event.type === "xstate.stop"
            ? Effect.as(Effect.andThen(Deferred.succeed(stopEntered, undefined), Deferred.await(stopRelease)), stopped)
            : Effect.succeed(snapshot)
        },
        start: () => Effect.andThen(
          Effect.addFinalizer(() => Effect.sync(() => { cleanup.count += 1 })),
          Effect.onExit(Effect.interrupt, () =>
            Effect.andThen(Deferred.succeed(interrupted, undefined), Deferred.await(workerRelease)))
        ),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      const starting = yield* Effect.forkIn(
        Effect.provideService(actor.start, Scheduler.Scheduler, scheduler),
        owner,
        { startImmediately: true }
      )
      for (let step = 0; step < 1000 && !(yield* Deferred.isDone(interrupted)); step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const selfInterrupted = yield* Deferred.isDone(interrupted)
      const stopping = yield* Effect.forkChild(actor.stop, { startImmediately: true })
      yield* settle
      const stopBeforeWorkerRelease = yield* Deferred.isDone(stopEntered)
      yield* Deferred.succeed(workerRelease, undefined)
      for (let step = 0; step < 1000 && !(yield* Deferred.isDone(stopEntered)); step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const reachedStop = yield* Deferred.isDone(stopEntered)
      for (let step = 0; step < 1000 && starting.pollUnsafe() === undefined; step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const waitedForStop = starting.pollUnsafe() === undefined && stopping.pollUnsafe() === undefined
      const cleanupBeforeRelease = cleanup.count
      yield* Deferred.succeed(stopRelease, undefined)
      for (let step = 0; step < 1000 && (starting.pollUnsafe() === undefined || stopping.pollUnsafe() === undefined); step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const startExit = starting.pollUnsafe()
      const stopReturned = stopping.pollUnsafe() !== undefined
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(selfInterrupted)
      assert.isFalse(stopBeforeWorkerRelease, "stop waits for the startup finalizer")
      assert.isTrue(reachedStop)
      assert.isTrue(waitedForStop, "startup does not publish while stop is held")
      assert.strictEqual(cleanupBeforeRelease, 0)
      assert.isTrue(stopReturned)
      assert.strictEqual(cleanup.count, 1)
      assert.isTrue(startExit !== undefined && Exit.isFailure(startExit) && Cause.hasInterruptsOnly(startExit.cause))
    })
  )

  it.effect("[COV-1] [P0] startup self-interruption wins a later stop after cleanup", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const interrupted = yield* Deferred.make<void>()
      const cleanupEntered = yield* Deferred.make<void>()
      const cleanupRelease = yield* Deferred.make<void>()
      const tasks: Array<() => void> = []
      let callerId: number | undefined
      const scheduler: Scheduler.Scheduler = {
        executionMode: "async",
        shouldYield: (fiber) => {
          callerId ??= fiber.id
          return fiber.id !== callerId
        },
        makeDispatcher: () => ({
          scheduleTask: (task) => { tasks.push(task) },
          flush: () => {
            for (let step = 0; step < 1000; step++) {
              const task = tasks.shift()
              if (task === undefined) {
                return
              }
              task()
            }
          },
        }),
      }
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.andThen(
          Effect.addFinalizer(() =>
            Effect.andThen(Deferred.succeed(cleanupEntered, undefined), Deferred.await(cleanupRelease))),
          Effect.onExit(Effect.interrupt, () => Deferred.succeed(interrupted, undefined))
        ),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      const starting = yield* Effect.forkIn(
        Effect.provideService(actor.start, Scheduler.Scheduler, scheduler),
        owner,
        { startImmediately: true }
      )
      for (let step = 0; step < 1000 && !(yield* Deferred.isDone(interrupted)); step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const interruptedBeforeStop = yield* Deferred.isDone(interrupted)
      const stopping = yield* Effect.forkChild(actor.stop, { startImmediately: true })
      for (let step = 0; step < 1000 && !(yield* Deferred.isDone(cleanupEntered)); step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const reachedCleanup = yield* Deferred.isDone(cleanupEntered)
      const waitedForCleanup = starting.pollUnsafe() === undefined && stopping.pollUnsafe() === undefined
      yield* Deferred.succeed(cleanupRelease, undefined)
      for (let step = 0; step < 2000 && (starting.pollUnsafe() === undefined || stopping.pollUnsafe() === undefined); step++) {
        tasks.shift()?.()
        yield* Effect.yieldNow
      }
      const startExit = starting.pollUnsafe()
      const stopReturned = stopping.pollUnsafe() !== undefined
      yield* Scope.close(owner, Exit.void)

      assert.isTrue(interruptedBeforeStop)
      assert.isTrue(reachedCleanup)
      assert.isTrue(waitedForCleanup, "the startup caller waits for termination cleanup")
      assert.isTrue(stopReturned)
      assert.isTrue(
        startExit !== undefined && Exit.isFailure(startExit) && Cause.hasInterruptsOnly(startExit.cause),
        "the earlier self-interruption remains the startup result"
      )
    })
  )

  it.effect("[COV-1] [P0] self-interrupted startup releases its caller when cleanup defects", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.andThen(
          Effect.addFinalizer(() => Effect.die("startup cleanup defect")),
          Effect.interrupt
        ),
      })
      const actor = yield* Scope.provide(createActor(logic), owner)
      const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const returned = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined))
      const exit = starting.pollUnsafe()
      yield* Fiber.interrupt(starting)
      yield* Effect.exit(Scope.close(owner, Exit.void))

      assert.isTrue(returned, "cleanup defects do not strand the startup caller")
      assert.isTrue(exit !== undefined && Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause))
    })
  )

  it.effect("[COV-1] [P0] self-interruption survives closing the owner from startup", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.andThen(Scope.close(owner, Exit.void), Effect.interrupt),
      })
      const actor = yield* Scope.provide(createActor(logic, { systemId: "startup-self-close" }), owner)
      const exit = yield* Effect.exit(actor.start)
      const snapshot = yield* actor.getSnapshot
      const registered = yield* actor.system.get("startup-self-close")

      assert.isTrue(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause), "the original interruption reaches the caller")
      assert.strictEqual(snapshot.status, "stopped")
      assert.isTrue(Option.isNone(registered), "the closed owner unregisters the actor")
    })
  )

  it.effect("[COV-1] [P0] closing the owner from startup cancels later startup work", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      const release = yield* Deferred.make<void>()
      const work = { afterClose: 0 }
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.gen(function* () {
          yield* Scope.close(owner, Exit.void)
          work.afterClose += 1
          yield* Deferred.await(release)
        }),
      })
      const actor = yield* Scope.provide(createActor(logic, { systemId: "startup-self-close-wait" }), owner)
      const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const returned = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined))
      const registered = yield* actor.system.get("startup-self-close-wait")
      yield* Deferred.succeed(release, undefined)
      const exit = yield* Fiber.await(starting)

      assert.isTrue(returned, "owner closure interrupts startup without waiting for its later work")
      assert.isTrue(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause))
      assert.strictEqual(work.afterClose, 0)
      assert.isTrue(Option.isNone(registered))
    })
  )

  it.effect("[COV-1] [P0] a self-stopping startup can close its owner without leaving a registration", () =>
    Effect.gen(function* () {
      const owner = yield* Scope.make()
      let stopSelf: Effect.Effect<void> = Effect.void
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => Effect.andThen(stopSelf, Scope.close(owner, Exit.void)),
      })
      const actor = yield* Scope.provide(createActor(logic, { systemId: "startup-stop-close" }), owner)
      stopSelf = actor.stop
      const exit = yield* Effect.exit(actor.start)
      const registered = yield* actor.system.get("startup-stop-close")
      const snapshot = yield* actor.getSnapshot

      assert.isTrue(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause))
      assert.strictEqual(snapshot.status, "stopped")
      assert.isTrue(Option.isNone(registered))
    })
  )

  it.effect("[COV-1] [P0] a custom start that stops itself performs no later initial update", () =>
    Effect.gen(function* () {
      const seen = { updates: 0, adapters: 0 }
      let stopSelf: Effect.Effect<void> = Effect.void
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        start: () => stopSelf,
      })
      const actor = yield* createActor(logic, {
        systemId: "startup-self-stop",
        devTools: () => Effect.sync(() => { seen.adapters += 1 }),
        inspect: (event) => Effect.sync(() => {
          if (event.type === "@xstate.snapshot" && event.event.type === "xstate.init") {
            seen.updates += 1
          }
        }),
      })
      stopSelf = actor.stop
      yield* actor.start
      const registered = yield* actor.system.get("startup-self-stop")

      assert.deepStrictEqual(seen, { updates: 0, adapters: 0 })
      assert.isTrue(Option.isNone(registered))
    })
  )

  it.effect("[COV-1] [P1] AC-5 a re-entrant self start does not block the startup mailbox", () =>
    Effect.gen(function* () {
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>(counterMembers)
      const actor = yield* createActor(logic, { devTools: (self) => self.start })
      yield* actor.send({ type: "INC" })
      const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const completed = yield* eventually(Effect.sync(() => starting.pollUnsafe() !== undefined))
      const count = (yield* actor.getSnapshot).count
      yield* actor.stop
      yield* Fiber.interrupt(starting)

      assert.isTrue(completed, "the outer start returns")
      assert.strictEqual(count, 1, "the queued event reaches the mailbox")
    })
  )

  it.effect("[COV-1] [P0] AC-6 a self-interrupting startup releases later sends", () =>
    Effect.gen(function* () {
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({ ...counterMembers, start: () => Effect.interrupt })
      const actor = yield* createActor(logic)
      const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
      const startExit = yield* Fiber.await(starting)
      const laterStart = yield* Effect.exit(actor.start)
      const sending = yield* Effect.forkChild(actor.send({ type: "INC" }), { startImmediately: true })
      const sendReturned = yield* eventually(Effect.sync(() => sending.pollUnsafe() !== undefined))
      yield* actor.stop
      yield* Fiber.interrupt(sending)

      assert.isTrue(sendReturned, "a later send is released when startup interrupts itself")
      assert.isTrue(Exit.isFailure(startExit) && Cause.hasInterruptsOnly(startExit.cause))
      assert.isTrue(Exit.isSuccess(laterStart), "a later start does not repeat the interruption")
    })
  )

  it.effect("[COV-1] [P0] AC-7 caller interruption at inspection and devTools handoffs preserves startup", () =>
    Effect.gen(function* () {
      const delivered: Array<boolean> = []
      for (const point of ["inspection", "devTools"]) {
        const entered = yield* Deferred.make<void>()
        const release = yield* Deferred.make<void>()
        const gate = Effect.andThen(Deferred.succeed(entered, undefined), Deferred.await(release))
        const logic = makeActorLogic<CountSnapshot, Inc, unknown>(counterMembers)
        const actor = point === "inspection"
          ? yield* createActor(logic, {
            inspect: (event) => event.type === "@xstate.event" && event.event.type === "xstate.init" ? gate : Effect.void,
          })
          : yield* createActor(logic, { devTools: () => gate })
        yield* actor.send({ type: "INC" })
        const starting = yield* Effect.forkChild(actor.start, { startImmediately: true })
        assert.isTrue(yield* waitForStartupLatch(entered), point + " reached its latch")
        yield* Fiber.interrupt(starting)
        yield* Deferred.succeed(release, undefined)
        delivered.push(yield* eventually(Effect.map(actor.getSnapshot, (snapshot) => snapshot.count === 1)))
        yield* actor.stop
      }

      assert.deepStrictEqual(delivered, [true, true], "both handoffs retain the queued event")
    })
  )
})

describe("COV-1 src root modules: runtime, engine, persistence", () => {
  // ------------------------------------------------------------ persistence

  it.effect("[COV-1] a context with a symbol, a non-finite number or a circular reference fails to persist with a SerializationError that names the path", () =>
    Effect.gen(function* () {
      const loop: Record<string, unknown> = { name: "loop" }
      loop["self"] = loop
      const cases: ReadonlyArray<readonly [Record<string, unknown>, string]> = [
        [{ tag: Symbol("t") }, "context.tag is a symbol"],
        [{ list: [1, Number.POSITIVE_INFINITY] }, "context.list[1] is the non-finite number Infinity"],
        [{ ratio: Number.NaN }, "context.ratio is the non-finite number NaN"],
        [{ nested: loop }, "context.nested.self is a circular reference"],
      ]
      for (const [context, text] of cases) {
        const actor = yield* createActor(createMachine<Record<string, unknown>, EventObject>({ id: "cov1-persist", context }))

        const error = yield* Effect.flip(actor.getPersistedSnapshot)

        assert.strictEqual(error._tag, "SerializationError", text)
        assert.include(error.message, `${text}: a persisted context holds JSON values and actor references only`)
      }
    })
  )

  it.effect("[COV-1] a context that is itself a class instance, or an object whose prototype has no constructor, is named in the SerializationError", () =>
    Effect.gen(function* () {
      const asMap = yield* createActor(fromTransition((state: Map<string, number>, _event: EventObject) => state, new Map([["a", 1]])))
      const mapError = yield* Effect.flip(asMap.getPersistedSnapshot)
      assert.strictEqual(mapError._tag, "SerializationError")
      assert.include(mapError.message, "the context itself is an instance of Map")

      // A prototype chain that never meets `Object.prototype` and has no `constructor`
      const odd: object = Object.create(Object.create(Object.create(null)))
      const oddActor = yield* createActor(createMachine<Record<string, unknown>, EventObject>({ id: "cov1-odd", context: { odd } }))
      const oddError = yield* Effect.flip(oddActor.getPersistedSnapshot)
      assert.strictEqual(oddError._tag, "SerializationError")
      assert.include(oddError.message, "context.odd is an instance of Object")
    })
  )

  it.effect("[COV-1] a persisted machine snapshot without children fails to restore: decode gives RestoreError and the actor has status error with it", () =>
    Effect.gen(function* () {
      // The codec's issue text is the message: it names the missing key
      const decoded = yield* Effect.flip(Persistence.decodeMachineSnapshot({ status: "active", value: "idle" }))
      assert.strictEqual(decoded._tag, "RestoreError")
      assert.match(decoded.message, /^Missing key\s+at \["children"\]$/)
      const notAnObject = yield* Effect.flip(Persistence.decodeMachineSnapshot("idle"))
      assert.strictEqual(notAnObject._tag, "RestoreError")
      assert.include(notAnObject.message, "PersistedMachineSnapshot")

      const actor = yield* createActor(ticker, { snapshot: { status: "active", value: {}, context: { ticks: 3 } } })
      const snapshot = yield* actor.getSnapshot
      assert.strictEqual(snapshot.status, "error")
      const error = Option.getOrUndefined(snapshot.error)
      assert.instanceOf(error, Errors.RestoreError)
      assert.strictEqual(error.message, decoded.message)
    })
  )

  it.effect("[COV-1] a live snapshot restores its inline-spawned child from the child's logic, with that logic's initial snapshot", () =>
    Effect.gen(function* () {
      const tally = fromTransition((count: number, event: EventObject) => (event.type === "ADD" ? count + 1 : count), 0)
      const machine = createMachine({
        id: "cov1-live",
        entry: spawnChild(tally, { id: "tally" }),
        on: { ADD: { actions: sendTo("tally", { type: "ADD" }) } },
      })
      const first = yield* createActor(machine)
      yield* first.start
      yield* first.send({ type: "ADD" })
      const firstChild = (yield* first.getSnapshot).children["tally"]
      if (!isActorRef(firstChild)) {
        return assert.fail("no tally child")
      }
      assert.isTrue(yield* eventually(Effect.map(firstChild.getSnapshotUntyped, (snapshot) => contextOf(snapshot) === 1)))
      assert.strictEqual(firstChild.src, tally)

      const restored = yield* createActor(machine, { snapshot: yield* first.getSnapshot })
      const restoredChild = (yield* restored.getSnapshot).children["tally"]
      if (!isActorRef(restoredChild)) {
        return assert.fail("the restore left the inline child out")
      }
      assert.notStrictEqual(restoredChild, firstChild)
      assert.strictEqual(restoredChild.id, "tally")
      assert.strictEqual(restoredChild.src, tally)

      // An actor has no persisted snapshot field: the child starts from its logic's initial one
      yield* restored.start
      const childSnapshot = yield* restoredChild.getSnapshotUntyped
      assert.strictEqual(childSnapshot.status, "active")
      assert.strictEqual(contextOf(childSnapshot), 0)
      yield* restored.send({ type: "ADD" })
      assert.isTrue(yield* eventually(Effect.map(restoredChild.getSnapshotUntyped, (snapshot) => contextOf(snapshot) === 1)))
    })
  )

  it.effect("[COV-1] a restored delayed event to a child that is gone, to the parent of a root or to a systemId nobody holds is dropped at start; the others resume", () =>
    Effect.gen(function* () {
      const first = yield* createActor(ticker)
      yield* first.start
      const persisted = recordOf(throughJson(yield* first.getPersistedSnapshot))
      yield* first.stop
      const pending = (id: string, target: Persistence.PersistedEventTarget) => ({ id, event: { type: "TICK" }, delay: 100, startedAt: 0, target })
      const scheduledEvents = [
        pending("to-gone-child", { kind: "child", id: "gone" }),
        pending("to-no-parent", { kind: "parent" }),
        pending("to-nobody", { kind: "system", systemId: "nobody" }),
        pending("to-self", { kind: "self" }),
      ]

      const restored = yield* createActor(ticker, { snapshot: { ...persisted, scheduledEvents } })
      // Before start the restored events are kept, so a persist still holds every one
      assert.deepStrictEqual(recordOf(throughJson(yield* restored.getPersistedSnapshot))["scheduledEvents"], scheduledEvents)

      yield* restored.start
      assert.deepStrictEqual(Object.keys((yield* restored.system.getSnapshot)._scheduledEvents), [`${restored.sessionId}.to-self`])
      assert.deepStrictEqual(recordOf(throughJson(yield* restored.getPersistedSnapshot))["scheduledEvents"], [scheduledEvents[3]])

      yield* TestClock.adjust("100 millis")
      assert.isTrue(yield* eventually(Effect.map(restored.getSnapshot, (snapshot) => snapshot.context.ticks === 1)))
      yield* settle
      assert.strictEqual((yield* restored.getSnapshot).context.ticks, 1)
    })
  )

  it.effect("[COV-1] restore validation names any configuration that does not complete the machine: none at all, and a state value JSON cannot write", () =>
    Effect.gen(function* () {
      const machine = createMachine({ id: "cov1-validate", initial: "a", states: { a: {}, f: { type: "final" } } })
      const doneAt = (value: StateValue.StateValue) => snapshotAt(machine, value, "done", {})

      // A value that names no state lists no node, so it completes nothing
      const nowhere = doneAt("nowhere")
      assert.deepStrictEqual(nowhere._nodes, [])
      const error = yield* Effect.flip(Persistence.validateRestoredSnapshot({ status: "done", value: "nowhere" }, nowhere))
      assert.instanceOf(error, Errors.InvalidPersistedSnapshotError)
      assert.strictEqual(error.machineId, "cov1-validate")
      assert.strictEqual(error.stateValue, "nowhere")
      assert.strictEqual(error.status, "done")

      // A cyclic value has no JSON text: the error names it by its string form, and never throws
      const cyclic: { [key: string]: StateValue.StateValue } = {}
      cyclic["again"] = cyclic
      const cyclicError = yield* Effect.flip(Persistence.validateRestoredSnapshot({ status: "done" }, doneAt(cyclic)))
      assert.strictEqual(cyclicError.stateValue, String(cyclic))
      assert.include(cyclicError.message, `state '${String(cyclic)}' is not a final state`)

      // The same check passes a snapshot that is complete
      const complete = doneAt("f")
      assert.strictEqual(yield* Persistence.validateRestoredSnapshot({ status: "done", value: "f" }, complete), complete)
    })
  )

  it.effect("[COV-1] makeActorLogic keeps a given restoreSnapshot and config, and an actor restores through them", () =>
    Effect.gen(function* () {
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        restoreSnapshot: (persisted) => Effect.succeed({ ...active(), count: persistedCount(persisted) }),
        config: { name: "counter" },
      })
      assert.isTrue(Object.hasOwn(logic, "restoreSnapshot"))
      assert.deepStrictEqual(logic.config, { name: "counter" })
      assert.isFalse(Object.hasOwn(logic, "startupCleanupOrder"))
      const startupFirst = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        startupCleanupOrder: "startup-first",
      })
      assert.strictEqual(startupFirst.startupCleanupOrder, "startup-first")

      const actor = yield* createActor(logic, { snapshot: { count: 5 } })
      assert.strictEqual((yield* actor.getSnapshot).count, 5)
      yield* actor.start
      yield* actor.send({ type: "INC" })
      assert.strictEqual((yield* actor.getSnapshot).count, 6)
      assert.deepStrictEqual(yield* actor.getPersistedSnapshot, { count: 6 })
    })
  )

  it.effect("[COV-1] the actor runtime passes ordinary logic no capability on transition, start, restoreSnapshot and getPersistedSnapshot", () =>
    Effect.gen(function* () {
      // Ordinary logic must never hold the value: logic given to `createActor` could pass it to an agent's own methods
      const received = new Map<string, ReadonlyArray<unknown>>()
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({
        ...counterMembers,
        transition: (snapshot, event, ...capability: ReadonlyArray<unknown>) => {
          received.set("transition", capability)
          return counterMembers.transition(snapshot, event)
        },
        start: (_snapshot, ...capability: ReadonlyArray<unknown>) => {
          received.set("start", capability)
          return Effect.void
        },
        restoreSnapshot: (persisted, ...capability: ReadonlyArray<unknown>) => {
          received.set("restoreSnapshot", capability)
          return Effect.succeed({ ...active(), count: persistedCount(persisted) })
        },
        getPersistedSnapshot: (snapshot, ...capability: ReadonlyArray<unknown>) => {
          received.set("getPersistedSnapshot", capability)
          return counterMembers.getPersistedSnapshot(snapshot)
        },
      })

      const actor = yield* createActor(logic, { snapshot: { count: 5 } })
      yield* actor.start
      yield* actor.send({ type: "INC" })
      yield* actor.getPersistedSnapshot
      assert.deepStrictEqual([...received.keys()].sort(), ["getPersistedSnapshot", "restoreSnapshot", "start", "transition"])
      for (const capability of received.values()) assert.deepStrictEqual(capability, [])
    })
  )

  it.effect("[COV-1] an actor of a logic without restoreSnapshot takes the persisted snapshot as it is, as upstream", () =>
    Effect.gen(function* () {
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>(counterMembers)
      assert.isFalse("restoreSnapshot" in logic)
      assert.isFalse("config" in logic)

      const given: CountSnapshot = { ...active(), count: 9 }
      const actor = yield* createActor(logic, { snapshot: given })
      assert.strictEqual(yield* actor.getSnapshot, given)
      yield* actor.start
      yield* actor.send({ type: "INC" })
      assert.strictEqual((yield* actor.getSnapshot).count, 10)
    })
  )

  // ------------------------------------------------------------ runtime

  it.effect("[COV-1] without a clock option an actor's clock runs its timers on the Effect clock: a timer fires once after its timeout, a cleared one never, and an unknown id clears nothing", () =>
    Effect.gen(function* () {
      const actor = yield* createActor(ticker)
      const fired: Array<string> = []
      const kept = actor.clock.setTimeout(() => {
        fired.push("kept")
      }, 100)
      const cleared = actor.clock.setTimeout(() => {
        fired.push("cleared")
      }, 100)
      assert.notStrictEqual(kept, cleared)
      actor.clock.clearTimeout(cleared)
      actor.clock.clearTimeout("not a timer id")
      actor.clock.clearTimeout(12345)
      yield* settle

      yield* TestClock.adjust("99 millis")
      yield* settle
      assert.deepStrictEqual(fired, [])
      yield* TestClock.adjust("1 millis")
      assert.isTrue(yield* eventually(Effect.sync(() => fired.length > 0)))
      yield* TestClock.adjust("1 second")
      yield* settle
      assert.deepStrictEqual(fired, ["kept"])
    })
  )

  it.effect("[COV-1] a logic that throws on the stop event errors the actor with the thrown value and the snapshot it had, as upstream's _process catch", () =>
    Effect.gen(function* () {
      const refusal = new Error("no stopping")
      const stubborn = fromTransition((count: number, event: EventObject) => {
        if (event.type === "xstate.stop") {
          throw refusal
        }
        return count + 1
      }, 0)
      const actor = yield* createActor(stubborn)
      yield* listenForErrors(actor)
      yield* actor.start
      yield* actor.send({ type: "BUMP" })
      assert.strictEqual((yield* actor.getSnapshot).context, 1)

      yield* actor.stop
      const snapshot = yield* actor.getSnapshot
      assert.strictEqual(snapshot.status, "error")
      assert.strictEqual(Option.getOrUndefined(snapshot.error), refusal)
      assert.strictEqual(snapshot.context, 1)
    })
  )

  it.effect("[COV-1] a running child stopped twice in one macrostep stops once, and the parent goes on", () =>
    Effect.gen(function* () {
      const kid = createMachine({
        id: "cov1-kid",
        context: { pings: 0 },
        on: { PING: { actions: assign({ pings: ({ context }) => context.pings + 1 }) } },
      })
      const parent = createMachine<{ readonly kid: ActorRefModule.AnyActorRef; readonly halts: number }, EventObject>(
        {
          id: "cov1-parent",
          context: ({ spawn }) => ({ kid: spawn("kid", { id: "kid" }), halts: 0 }),
          on: {
            HALT: {
              actions: [
                stopChild(({ context }) => context.kid),
                stopChild(({ context }) => context.kid),
                assign({ halts: ({ context }) => context.halts + 1 }),
              ],
            },
          },
        },
        { actors: { kid } }
      )
      const actor = yield* createActor(parent)
      yield* actor.start
      const child = (yield* actor.getSnapshot).context.kid
      assert.strictEqual((yield* child.getSnapshotUntyped).status, "active")

      yield* actor.send({ type: "HALT" })
      assert.strictEqual((yield* child.getSnapshotUntyped).status, "stopped")
      const afterHalt = yield* actor.getSnapshot
      assert.strictEqual(afterHalt.status, "active")
      assert.strictEqual(afterHalt.context.halts, 1)
      assert.isFalse(Object.hasOwn(afterHalt.children, "kid"))

      // The parent goes on: a later stop of the stopped child changes nothing
      yield* actor.send({ type: "HALT" })
      const afterSecond = yield* actor.getSnapshot
      assert.strictEqual(afterSecond.status, "active")
      assert.strictEqual(afterSecond.context.halts, 2)
    })
  )

  it.effect("[COV-1] createSpawnFunction starts a child of the parent in the parent's system with the id, systemId and input given; only a child with syncSnapshot relays its snapshots", () =>
    Effect.gen(function* () {
      const host = yield* createActor(
        createMachine({
          id: "cov1-host",
          context: { synced: 0, plain: 0 },
          on: {
            "xstate.snapshot.synced": { actions: assign({ synced: ({ context }) => context.synced + 1 }) },
            "xstate.snapshot.plain": { actions: assign({ plain: ({ context }) => context.plain + 1 }) },
          },
        })
      )
      yield* host.start
      const spawn = createSpawnFunction(host.system, host)
      const echo = fromTransition(
        (state: { readonly seen: number; readonly input: unknown }, event: EventObject) =>
          event.type === "SEE" ? { ...state, seen: state.seen + 1 } : state,
        ({ input }) => ({ seen: 0, input })
      )

      const plain = yield* spawn(echo, { id: "plain", systemId: "plain-sys", input: "hello" })
      assert.strictEqual(plain.id, "plain")
      assert.isTrue(Option.exists(plain._parent, (parent) => parent === host))
      assert.isTrue(Option.exists(yield* host.system.get("plain-sys"), (registered) => registered === plain))
      // Started: an event sent now is processed
      yield* plain.send({ type: "SEE" })
      assert.deepStrictEqual(contextOf(yield* plain.getSnapshotUntyped), { seen: 1, input: "hello" })

      yield* spawn(echo, { id: "synced", syncSnapshot: true })
      assert.isTrue(yield* eventually(Effect.map(host.getSnapshot, (snapshot) => snapshot.context.synced >= 1)))
      yield* settle
      assert.strictEqual((yield* host.getSnapshot).context.plain, 0)
    })
  )

  it.effect("[COV-1] an assigner's spawn by a name of agent logic fails with AgentSpawnError before its input function runs", () =>
    Effect.gen(function* () {
      const runs = { input: 0, agent: 0 }
      const agent = markAgentLogic(fromEffect(() => Effect.sync(() => runs.agent++))) as unknown as ActorLogicModule.AnyActorLogic
      const machine = createMachine({
        id: "spawner",
        types: {} as { context: { ref?: unknown } },
        context: {},
        entry: assign(({ spawn }) => ({ ref: spawn("helper", { input: () => runs.input++ }) })),
      }).provide({ actors: { helper: agent } })
      const actor = yield* createActor(machine)
      yield* actor.start
      assert.instanceOf(Option.getOrUndefined((yield* actor.getSnapshot).error), Errors.AgentSpawnError)
      assert.deepStrictEqual(runs, { input: 0, agent: 0 })
    })
  )

  it.effect("[COV-1] createSpawnFunction of agent logic whose brand a cast hid dies with AgentSpawnError and no turn runs; a spread copy too", () =>
    Effect.gen(function* () {
      const host = yield* createActor(createMachine({ id: "cov1-agent-host" }))
      yield* host.start
      const runs = { count: 0 }
      const hidden = countedAgent(runs) as unknown as ActorLogicModule.AnyActorLogic
      const spawn = createSpawnFunction(host.system, host)
      for (const logic of [hidden, { ...hidden }]) {
        const exit = yield* Effect.exit(spawn(logic, { id: "agent" }))
        assert.isTrue(Exit.isFailure(exit))
        const error = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined
        assert.instanceOf(error, Errors.AgentSpawnError)
        assert.strictEqual(error.src, "inline logic")
        assert.strictEqual(error.machineId, host.id)
      }
      yield* settle
      assert.strictEqual(runs.count, 0)
      assert.deepStrictEqual((yield* host.getSnapshot).children, {})
    })
  )

  it.effect("[COV-1] the Actor statics buildChild and restoreChild refuse agent logic with AgentSpawnError", () =>
    Effect.gen(function* () {
      const host = yield* createActor(createMachine({ id: "cov1-static-host" }))
      const runs = { count: 0 }
      const hidden = countedAgent(runs) as unknown as ActorLogicModule.AnyActorLogic
      const spawnRequest = { logic: hidden, src: "named", id: Option.none(), systemId: Option.none(), input: 1, syncSnapshot: false }
      const restoreRequest = { logic: hidden, src: hidden, id: "agent", systemId: Option.none(), syncSnapshot: false, snapshot: Option.none() }
      for (const run of [buildChild(allocateChild(), spawnRequest, host), restoreChild(restoreRequest, host)]) {
        const exit = yield* Effect.exit(run)
        assert.instanceOf(Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined, Errors.AgentSpawnError)
      }
      assert.strictEqual(runs.count, 0)
    })
  )

  it.effect("[COV-1] a logic that reads ActorScope cannot start agent logic through spawnChild or restoreChild: it errors, and no turn runs", () =>
    Effect.gen(function* () {
      const runs = { count: 0 }
      const hidden = countedAgent(runs) as unknown as ActorLogicModule.AnyActorLogic
      const starting = (attempt: (scope: ActorLogicModule.ActorScopeService) => Effect.Effect<unknown>) => ({
        ...fromEffect(() => Effect.void),
        start: () => Effect.flatMap(ActorScope, attempt),
      })
      const attempts = [
        starting((scope) =>
          scope.spawnChild(scope.allocateChild(), {
            logic: hidden, src: hidden, id: Option.none(), systemId: Option.none(), input: 1, syncSnapshot: false,
          })
        ),
        starting((scope) =>
          Effect.flatMap(
            scope.restoreChild({ logic: hidden, src: hidden, id: "agent", systemId: Option.none(), syncSnapshot: false, snapshot: Option.none() }),
            scope.startChild
          )
        ),
      ]
      for (const logic of attempts) {
        const actor = yield* createActor(logic as unknown as ActorLogicModule.AnyActorLogic)
        yield* actor.start
        const snapshot = yield* actor.getSnapshotUntyped
        assert.strictEqual(snapshot.status, "error")
        assert.instanceOf(Option.getOrUndefined(snapshot.error), Errors.AgentSpawnError)
      }
      yield* settle
      assert.strictEqual(runs.count, 0)
    })
  )

  it.effect("[COV-1] ActorRef.send delivers a typed event to the actor", () =>
    Effect.gen(function* () {
      const actor = yield* createActor(ticker)
      yield* actor.start
      yield* ActorRefModule.send(actor, { type: "TICK" })
      assert.strictEqual((yield* actor.getSnapshot).context.ticks, 1)
    })
  )

  it.effect("[COV-1] an actor and a machine print as Actor(<id>) and StateMachine(<id>), inspect as their JSON forms and pipe; the Actor class exposes the child builders", () =>
    Effect.gen(function* () {
      const actor = yield* createActor(ticker, { id: "cov1-proto" })
      assert.strictEqual(String(actor), "Actor(cov1-proto)")
      assert.deepStrictEqual(actor[Inspectable.NodeInspectSymbol](), { xstate$$type: 1, id: "cov1-proto" })
      assert.strictEqual(
        actor.pipe((self) => self.id),
        "cov1-proto"
      )

      assert.strictEqual(String(ticker), "StateMachine(cov1-ticker)")
      assert.strictEqual(JSON.stringify(ticker[Inspectable.NodeInspectSymbol]()), JSON.stringify(ticker.definition))
      assert.strictEqual(
        ticker.pipe((self) => self.id),
        "cov1-ticker"
      )

      assert.strictEqual(ActorClass.makeStopRequest, makeStopRequest)
      assert.strictEqual(ActorClass.allocateChild, allocateChild)
      assert.strictEqual(ActorClass.buildChild, buildChild)
      assert.strictEqual(ActorClass.restoreChild, restoreChild)
    })
  )

  it.effect("[COV-1] an initial snapshot whose computation is interrupted interrupts createActor; it is not an actor error", () =>
    Effect.gen(function* () {
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({ ...counterMembers, getInitialSnapshot: () => Effect.interrupt })

      const exit = yield* Effect.exit(createActor(logic))

      assert.isTrue(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause), "the exit is an interruption only")
    })
  )

  it.effect("[COV-1] a logic start that is interrupted interrupts the actor's start", () =>
    Effect.gen(function* () {
      const logic = makeActorLogic<CountSnapshot, Inc, unknown>({ ...counterMembers, start: () => Effect.interrupt })
      const actor = yield* createActor(logic)

      const exit = yield* Effect.exit(actor.start)

      assert.isTrue(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause), "the exit is an interruption only")
    })
  )

  // ------------------------------------------------------------ engine

  it.effect("[COV-1] transitionNode fails with upstream's message when a value key names no child, atomic, compound and parallel, and selects the active child's transition first", () =>
    Effect.gen(function* () {
      const snapshot = selectionSnapshot("a")
      const ctx: StateUtils.EngineContext<object, EventObject> = {
        machine: selection,
        snapshot,
        event: { type: "GO" },
        actorScope: createInertActorScope(snapshot),
      }
      const sources = (definitions: ReadonlyArray<{ readonly source: string }> | undefined) =>
        (definitions ?? []).map((definition) => definition.source)
      // Upstream `getStateNode` throws; the port's selection dies with that message (S16)
      const failure = <A>(selection: Effect.Effect<A>) =>
        Effect.map(Effect.exit(selection), (exit) => (Exit.isFailure(exit) ? Option.some(String(Cause.squash(exit.cause))) : Option.none()))

      assert.deepStrictEqual(
        yield* failure(StateUtils.transitionNode(selection.root, "nowhere", ctx)),
        Option.some("MachineDefinitionError: Child state 'nowhere' does not exist on 'cov1-select'")
      )
      assert.deepStrictEqual(
        yield* failure(StateUtils.transitionNode(selection.root, { nowhere: "x" }, ctx)),
        Option.some("MachineDefinitionError: Child state 'nowhere' does not exist on 'cov1-select'")
      )
      const parallel = selection.states["p"]
      if (parallel === undefined) {
        return assert.fail("no parallel state p")
      }
      assert.deepStrictEqual(
        yield* failure(StateUtils.transitionNode(parallel, { r1: "x", nowhere: "y" }, ctx)),
        Option.some("MachineDefinitionError: Child state 'nowhere' does not exist on 'cov1-select.p'")
      )
      // A value that names the active child: that child's own transition first
      assert.deepStrictEqual(sources(yield* StateUtils.transitionNode(selection.root, "a", ctx)), ["cov1-select.a"])
    })
  )

  it.effect("[COV-1] a transition from a child to the root without reenter does not exit the root and enters the root's initial child again", () =>
    Effect.gen(function* () {
      const entries: Array<string> = []
      const track = (label: string) => () => {
        entries.push(label)
      }
      const rooted = createMachine({
        id: "cov1-root",
        initial: "a",
        exit: track("exit root"),
        states: {
          a: { entry: track("enter a"), exit: track("exit a"), on: { NEXT: "b" } },
          b: { entry: track("enter b"), exit: track("exit b"), on: { BACK: { target: "#cov1-root" } } },
        },
      })
      const actor = yield* createActor(rooted)
      yield* actor.start
      yield* actor.send({ type: "NEXT" })
      entries.length = 0

      yield* actor.send({ type: "BACK" })

      assert.strictEqual((yield* actor.getSnapshot).value, "a")
      assert.deepStrictEqual(entries, ["exit b", "enter a"])
    })
  )

  it.effect("[COV-1] a snapshot whose value names no state lists no node, and can, getTransitionData and microstep fail with upstream's message, as upstream walks the value", () =>
    Effect.gen(function* () {
      const lost = selectionSnapshot("nowhere")
      assert.deepStrictEqual(lost._nodes, [])

      const missing = Option.some("MachineDefinitionError: Child state 'nowhere' does not exist on 'cov1-select'")
      const failure = <A, E>(effect: Effect.Effect<A, E>) =>
        Effect.map(Effect.exit(effect), (exit) => (Exit.isFailure(exit) ? Option.some(String(Cause.squash(exit.cause))) : Option.none()))
      assert.deepStrictEqual(yield* failure(lost.can({ type: "GO" })), missing)
      assert.deepStrictEqual(yield* failure(selection.getTransitionData(lost, { type: "GO" })), missing)
      assert.deepStrictEqual(
        yield* failure(selection.microstep(lost, { type: "GO" }).pipe(Effect.provideService(ActorScope, createInertActorScope(lost)))),
        missing
      )
    })
  )

  it.effect("[COV-1] machine.microstep fails with the upstream TransitionError for an event of the wildcard type", () =>
    Effect.gen(function* () {
      const snapshot = selectionSnapshot("a")

      const error = yield* Effect.flip(
        selection.microstep(snapshot, { type: "*" }).pipe(Effect.provideService(ActorScope, createInertActorScope(snapshot)))
      )

      assert.strictEqual(error._tag, "TransitionError")
      assert.strictEqual(error.message, "An event cannot have the wildcard type ('*')")
    })
  )

  it.effect("[COV-1] a guard whose Effect is interrupted interrupts getTransitionData, where a guard that throws fails it with the guard-evaluation GuardError", () =>
    Effect.gen(function* () {
      const guarded = (guard: () => boolean | Effect.Effect<boolean>) => createMachine({ id: "cov1-guarded", on: { GO: { guard, actions: [] } } })
      const halting = guarded(() => Effect.interrupt)
      const haltingSnapshot = yield* getInitialSnapshot(halting)

      const halted = yield* Effect.exit(halting.getTransitionData(haltingSnapshot, { type: "GO" }))
      assert.isTrue(Exit.isFailure(halted) && Cause.hasInterruptsOnly(halted.cause), "the exit is an interruption only")

      const throwing = guarded(() => {
        throw new Error("no guard")
      })
      const thrown = yield* Effect.flip(throwing.getTransitionData(yield* getInitialSnapshot(throwing), { type: "GO" }))
      assert.strictEqual(thrown._tag, "GuardError")
      assert.strictEqual(thrown.message, guardEvaluationFailed("", "GO", "cov1-guarded", "no guard"))
    })
  )

  it.effect("[COV-1] an explicitly undefined maxIterations sets no limit, as the default Infinity", () =>
    Effect.gen(function* () {
      const unbounded = createMachine({
        id: "cov1-unbounded",
        options: { maxIterations: undefined },
        context: { n: 0 },
        always: { guard: ({ context }) => context.n < 50, actions: assign({ n: ({ context }) => context.n + 1 }) },
      })
      assert.isUndefined(unbounded.options.maxIterations)

      const actor = yield* createActor(unbounded)
      yield* actor.start
      const snapshot = yield* actor.getSnapshot
      assert.strictEqual(snapshot.status, "active")
      assert.strictEqual(snapshot.context.n, 50)
    })
  )

  it.effect("[COV-1] the machine logic's start starts each active child of an active snapshot, and nothing for a done snapshot", () =>
    Effect.gen(function* () {
      const kid = yield* createActor(ticker, { id: "kid" })
      const snapshotWith = (status: "active" | "done") => snapshotAt(selection, "a", status, { kid })
      const started: Array<string> = []
      const recording = (snapshot: SnapshotType): ActorScopeService => ({
        ...createInertActorScope(snapshot),
        startChild: (child) =>
          Effect.sync(() => {
            started.push(child.id)
          }),
      })

      const done = snapshotWith("done")
      yield* selection.start(done).pipe(Effect.provideService(ActorScope, recording(done)))
      assert.deepStrictEqual(started, [])

      const running = snapshotWith("active")
      yield* selection.start(running).pipe(Effect.provideService(ActorScope, recording(running)))
      assert.deepStrictEqual(started, ["kid"])
    })
  )

  it.effect("[COV-1] withContext and withId give new machines of the same config; the original is unchanged", () =>
    Effect.gen(function* () {
      const seeded = ticker.withContext({ ticks: 10 })
      const fromSeeded = yield* createActor(seeded)
      yield* fromSeeded.start
      yield* fromSeeded.send({ type: "TICK" })
      assert.strictEqual((yield* fromSeeded.getSnapshot).context.ticks, 11)

      const renamed = ticker.withId("cov1-renamed")
      assert.strictEqual(renamed.id, "cov1-renamed")
      assert.strictEqual(renamed.root.id, "cov1-renamed")
      const fromRenamed = yield* createActor(renamed)
      yield* fromRenamed.start
      yield* fromRenamed.send({ type: "TICK" })
      assert.strictEqual((yield* fromRenamed.getSnapshot).context.ticks, 1)

      assert.strictEqual(ticker.id, "cov1-ticker")
      const fromOriginal = yield* createActor(ticker)
      assert.strictEqual((yield* fromOriginal.getSnapshot).context.ticks, 0)
    })
  )

  it.effect("[COV-1] withContext takes a factory of { input, spawn, self }, which the machine calls for each actor as the config's context function", () =>
    Effect.gen(function* () {
      const startsAt = createMachine({
        types: {} as { context: { ticks: number }; input: { readonly from: number } },
        context: { ticks: 0 },
      }).withContext(({ input, self }) => ({ ticks: input.from + (typeof self.id === "string" ? 1 : 0) }))
      const actor = yield* createActor(startsAt, { input: { from: 41 } })

      assert.strictEqual((yield* actor.getSnapshot).context.ticks, 42)
    })
  )

  it.effect("[COV-1] a microstep into a history state without a record takes its default: none without a parent, and the upstream error for a target that names no child", () =>
    Effect.gen(function* () {
      // The history target names no child: the machine keeps that definition error, and its
      // nodes still exist for the pure helpers
      const remembering = createMachine({
        id: "cov1-history",
        initial: "a",
        states: {
          a: {},
          p: { initial: "x", states: { x: {}, hist: { type: "history", target: "nope" } } },
        },
      })
      const nodeOf = (id: string) => Option.getOrThrow(HashMap.get(remembering.idMap, id))
      const a = nodeOf("cov1-history.a")
      const definitionError = yield* Effect.flip(remembering.resolveState({ value: "a" }))

      const step = StateUtils.microstep(
        [{ source: a, target: [nodeOf("cov1-history.p.hist")], definition: Option.none(), reenter: false, actions: [] }],
        [remembering.root, a]
      )
      const stepError = Result.getOrThrow(Result.flip(step))
      assert.strictEqual(stepError.message, "Child state 'nope' does not exist on 'cov1-history.p'")
      assert.strictEqual(stepError.message, definitionError.message)

      // A history state with no parent has no default: the microstep enters nothing
      const orphan = StateNode.historyState<object, EventObject>("orphan", "", 0, "shallow", Option.none())
      const orphanStep = Result.getOrThrow(
        StateUtils.microstep([{ source: a, target: [orphan], definition: Option.none(), reenter: false, actions: [] }], [remembering.root, a])
      )
      assert.deepStrictEqual(orphanStep.entered, [])
      assert.deepStrictEqual(orphanStep.exited, [])
      assert.deepStrictEqual(orphanStep.configuration, [remembering.root, a])
    })
  )

  it("[COV-1] transitionMap keeps the position of a descriptor set twice and takes the later list (upstream Map.set)", () => {
    const listOf = (node: StateNode.StateNode<object, EventObject>) => node.on["GO"] ?? []
    const parallel = selection.states["p"]
    const a = selection.states["a"]
    if (parallel === undefined || a === undefined) {
      return assert.fail("missing states")
    }
    const map = StateUtils.transitionMap([
      ["GO", listOf(selection.root)],
      ["STAY", listOf(a)],
      ["GO", listOf(parallel)],
    ])
    assert.deepStrictEqual(
      map.map(([descriptor]) => descriptor),
      ["GO", "STAY"]
    )
    assert.strictEqual(map[0]?.[1], listOf(parallel))
    assert.strictEqual(map[1]?.[1], listOf(a))
  })

  it("[COV-1] getStateNodeByPath walks a path given as an array of keys, and fails with the upstream message for a key that names no child", () => {
    const found = StateUtils.getStateNodeByPath(selection, selection.root, ["p", "r1", "x"])
    assert.strictEqual(Result.getOrThrow(found).id, "cov1-select.p.r1.x")
    const missing = StateUtils.getStateNodeByPath(selection, selection.root, ["p", "nope"])
    assert.strictEqual(Result.getOrThrow(Result.flip(missing)), "Child state 'nope' does not exist on 'cov1-select.p'")
  })

  it("[COV-1] getAllStateNodes adds no child to a compound node that has no initial, and getStateValue gives {} for it and for no node at all", () => {
    const open = createMachine({ id: "cov1-open", states: { a: {}, b: {} } })
    assert.deepStrictEqual(StateUtils.getAllStateNodes([open.root]), [open.root])
    assert.deepStrictEqual(StateUtils.getStateValue(open.root, [open.root]), {})
    assert.deepStrictEqual(StateUtils.getStateValue(selection.root, []), {})
  })

  it("[COV-1] getCandidates gives the exact descriptor's transitions first, then each matching wildcard descriptor, longest first", () => {
    const wildcards = createMachine({
      id: "cov1-wild",
      on: { "*": { actions: [] }, "a.*": { actions: [] }, "a.b": { actions: [] }, c: { actions: [] } },
    })
    assert.deepStrictEqual(
      StateUtils.getCandidates(wildcards.root, "a.b").map((candidate) => candidate.eventType),
      ["a.b", "a.*", "*"]
    )
    assert.deepStrictEqual(
      StateUtils.getCandidates(wildcards.root, "c").map((candidate) => candidate.eventType),
      ["c", "*"]
    )
  })

  // ------------------------------------------------------------ state nodes, values, spawn, helpers

  it("[COV-1] the StateNode constructors build detached nodes of each type, and the predicates read the type", () => {
    const leaf = StateNode.atomic<object, EventObject>("leaf", "m", 0)
    const end = StateNode.final<object, EventObject>("end", "m", 1, Option.none())
    const regions = StateNode.parallel<object, EventObject>("regions", "m", 2, { leaf })
    const memory = StateNode.historyState<object, EventObject>("memory", "m", 3, "deep", Option.some("leaf"))

    assert.deepStrictEqual(
      [leaf, end, regions, memory].map((node) => [node.id, node.type]),
      [
        ["m.leaf", "atomic"],
        ["m.end", "final"],
        ["m.regions", "parallel"],
        ["m.memory", "history"],
      ]
    )
    assert.strictEqual(memory.history, "deep")
    assert.deepStrictEqual(memory.target, Option.some("leaf"))
    assert.strictEqual(regions.states["leaf"], leaf)

    assert.deepStrictEqual(
      [leaf, end, regions, memory, selection.root].map((node) => [
        StateNode.isAtomic(node),
        StateNode.isCompound(node),
        StateNode.isParallel(node),
        StateNode.isFinal(node),
        StateNode.isHistory(node),
        StateNode.isLeaf(node),
      ]),
      [
        [true, false, false, false, false, true],
        [false, false, false, true, false, true],
        [false, false, true, false, false, false],
        [false, false, false, false, true, false],
        [false, true, false, false, false, false],
      ]
    )
    assert.deepStrictEqual(StateNode.getInitialTarget(selection.root), Option.some(["a"]))
    assert.deepStrictEqual(StateNode.getInitialTarget(leaf), Option.none())
  })

  it("[COV-1] isAncestor and isDescendant read the node paths: a proper prefix only, and no relation between detached nodes", () => {
    const parallel = selection.states["p"]
    const region = parallel?.states["r1"]
    const a = selection.states["a"]
    if (parallel === undefined || region === undefined || a === undefined) {
      return assert.fail("missing states")
    }
    assert.isTrue(StateNode.isAncestor(selection.root, region))
    assert.isTrue(StateNode.isDescendant(region, parallel))
    assert.isFalse(StateNode.isAncestor(region, parallel))
    assert.isFalse(StateNode.isAncestor(parallel, parallel))
    assert.isFalse(StateNode.isDescendant(region, a))

    const leaf = StateNode.atomic<object, EventObject>("leaf", "m", 0)
    const regions = StateNode.parallel<object, EventObject>("regions", "m", 1, { leaf })
    assert.isFalse(StateNode.isAncestor(regions, leaf))
  })

  it("[COV-1] the with* transformations give a new node with one field replaced, and the tree keeps the original", () => {
    const a = selection.states["a"]
    const parallel = selection.states["p"]
    if (a === undefined || parallel === undefined) {
      return assert.fail("missing states")
    }
    const mark = () => undefined

    const entered = StateNode.withEntry(a, [mark])
    assert.deepStrictEqual(entered.entry, [mark])
    const exited = StateNode.withExit(a, [mark])
    assert.deepStrictEqual(exited.exit, [mark])
    const tagged = StateNode.withTags(a, ["busy"])
    assert.deepStrictEqual(tagged.tags, ["busy"])
    const moved = StateNode.withParent(a, parallel)
    assert.deepStrictEqual(moved.parent, Option.some(parallel))
    for (const changed of [entered, exited, tagged, moved]) {
      assert.notStrictEqual(changed, a)
      assert.strictEqual(changed.id, a.id)
      assert.deepStrictEqual(changed.path, a.path)
    }
    assert.deepStrictEqual(a.entry, [])
    assert.deepStrictEqual(a.tags, [])
    assert.deepStrictEqual(a.parent, Option.some(selection.root))
    assert.strictEqual(selection.states["a"], a)
  })

  it("[COV-1] withInvoke on a node whose config has no invoke lists each invocation in its definition with the src and id", () => {
    const invoking = createMachine(
      { id: "cov1-invoke", initial: "on", states: { on: { invoke: { id: "worker", src: "work" } }, off: {} } },
      { actors: { work: ticker } }
    )
    const on = invoking.states["on"]
    const off = invoking.states["off"]
    if (on === undefined || off === undefined) {
      return assert.fail("missing states")
    }
    const busy = StateNode.withInvoke(off, on.invoke)
    assert.strictEqual(busy.invoke, on.invoke)
    assert.deepStrictEqual(throughJson(busy.definition.invoke), [{ src: "work", type: "xstate.invoke", id: "worker" }])
    assert.deepStrictEqual(throughJson(busy.definition.invoke), throughJson(on.definition.invoke))
    assert.deepStrictEqual(off.invoke, [])
  })

  it("[COV-1] a state node is equal to itself only, prints as StateNode(<id>), inspects as its definition, and keeps its brand on the prototype", () => {
    const a = selection.states["a"]
    if (a === undefined) {
      return assert.fail("missing state a")
    }
    const twin = StateNode.make({ ...a })
    assert.isTrue(a[Equal.symbol](a))
    assert.isFalse(a[Equal.symbol](twin))
    assert.isFalse(Equal.equals(a, twin))

    assert.strictEqual(String(a), "StateNode(cov1-select.a)")
    assert.strictEqual(JSON.stringify(a[Inspectable.NodeInspectSymbol]()), JSON.stringify(a.definition))

    // The brand is a prototype getter: a spread does not copy it
    assert.isTrue(StateNode.isStateNode(a))
    assert.isFalse(StateNode.isStateNode({ ...a }))
    assert.isFalse(Object.hasOwn(a, StateNode.StateNodeTypeId))
    // Built on each read, not stored
    assert.notStrictEqual(a[StateNode.StateNodeTypeId], a[StateNode.StateNodeTypeId])
  })

  it("[COV-1] StateValue.matches is false for a compound source with several keys against an atomic target, and for a target key the source lacks", () => {
    assert.isTrue(StateValue.matches({ a: "x" }, "a"))
    assert.isFalse(StateValue.matches({ a: "x", b: "y" }, "a"))
    assert.isTrue(StateValue.matches({ a: "x", b: "y" }, { a: "x" }))
    assert.isFalse(StateValue.matches({ a: "x" }, { b: "y" }))
  })

  it("[COV-1] ActionResult.Log keeps a given label and level, and defaults to no label at level info", () => {
    const labelled = Types.ActionResult.Log("value", { label: Option.some("label"), level: "warning" })
    const plain = Types.ActionResult.Log("value")
    if (!(labelled instanceof Types.Log) || !(plain instanceof Types.Log)) {
      return assert.fail("not a Log result")
    }
    assert.deepStrictEqual([labelled.value, labelled.label, labelled.level], ["value", Option.some("label"), "warning"])
    assert.deepStrictEqual([plain.value, plain.label, plain.level], ["value", Option.none(), "info"])
  })

  it("[COV-1] resolveReferencedActor gives an implementation by name, and nothing for the invoke-source name of an invocation whose src is a name", () => {
    const invoking = createMachine({ id: "cov1-named", invoke: { src: "named" } }, { actors: { named: ticker } })
    assert.isTrue(Option.exists(resolveReferencedActor(invoking, "named"), (logic) => logic === ticker))
    assert.isTrue(Option.isNone(resolveReferencedActor(invoking, "xstate.invoke.0.cov1-named")))
    assert.isTrue(Option.isNone(resolveReferencedActor(invoking, "xstate.invoke.1.cov1-named")))
    assert.isTrue(Option.isNone(resolveReferencedActor(invoking, "unknown")))
  })

  it.effect("[COV-1] spawn with a named src calls a function input with the context, the event and self, as upstream createSpawner", () =>
    Effect.gen(function* () {
      const echo = fromTransition((state: unknown, _event: EventObject) => state, ({ input }) => input)
      const host = createMachine<{ readonly seed: number; readonly ref?: ActorRefModule.AnyActorRef }, EventObject>(
        {
          id: "cov1-spawn-input",
          context: { seed: 7 },
          entry: assign({
            ref: ({ spawn }) =>
              spawn("echo", {
                id: "echo",
                input: ({ context, event, self }: { readonly context: { readonly seed: number }; readonly event: EventObject; readonly self: ActorRefModule.ActorRefBase }) => ({
                  seed: context.seed,
                  event: event.type,
                  self: self.id,
                }),
              }),
          }),
        },
        { actors: { echo } }
      )
      const actor = yield* createActor(host, { id: "cov1-host" })
      yield* actor.start
      const ref = (yield* actor.getSnapshot).context.ref
      if (ref === undefined) {
        return assert.fail("no spawned child")
      }
      assert.deepStrictEqual(contextOf(yield* ref.getSnapshotUntyped), { seed: 7, event: "xstate.init", self: "cov1-host" })
    })
  )

  it.effect("[COV-1] createGuardContext gives the snapshot's context, the event, the scope's self and system, and the snapshot", () =>
    Effect.gen(function* () {
      const snapshot = selectionSnapshot("a")
      const scope = createInertActorScope(snapshot)
      const event: EventObject = { type: "GO" }

      const guardContext = createGuardContext(scope, snapshot, event)

      assert.strictEqual(guardContext.context, snapshot.context)
      assert.strictEqual(guardContext.event, event)
      assert.strictEqual(guardContext.self, scope.self)
      assert.strictEqual(guardContext.system, scope.system)
      assert.strictEqual(guardContext.snapshot, snapshot)
    })
  )

  it.effect("[COV-1] a subscriber attached after start runs before each send returns, as upstream calls observers synchronously; a select subscriber gives only changed values", () =>
    Effect.gen(function* () {
      const machine = createMachine({
        types: {} as { context: { count: number; parity: string }; events: { type: "INC" } | { type: "TOUCH" } },
        context: { count: 0, parity: "even" },
        on: {
          INC: { actions: assign(({ context }) => ({ count: context.count + 1, parity: context.count % 2 === 0 ? "odd" : "even" })) },
          TOUCH: { actions: assign(({ context }) => ({ ...context })) },
        },
      })
      const seen: Array<string> = []
      const actor = yield* createActor(machine)
      yield* actor.start
      yield* actor.subscribe((snapshot) => Effect.sync(() => seen.push(`next:${snapshot.context.count}`)))
      yield* actor.select(({ context }) => context.parity).subscribe((parity) => Effect.sync(() => seen.push(`parity:${parity}`)))

      yield* actor.send({ type: "INC" })
      seen.push("sent INC")
      yield* actor.send({ type: "TOUCH" })
      seen.push("sent TOUCH")

      assert.deepStrictEqual(seen, ["next:1", "parity:odd", "sent INC", "next:1", "sent TOUCH"])
    })
  )

  it.effect("[COV-1] an observer call that waits goes on in its own fiber: the actor processes the next event, and the observer's next call waits for the call before it", () =>
    Effect.gen(function* () {
      const machine = createMachine({
        types: {} as { context: { count: number }; events: { type: "INC" } },
        context: { count: 0 },
        on: { INC: { actions: assign(({ context }) => ({ count: context.count + 1 })) } },
      })
      const release = yield* Deferred.make<void>()
      const calls: Array<string> = []
      const actor = yield* createActor(machine)
      yield* actor.start
      yield* actor.subscribe((snapshot) =>
        Effect.gen(function* () {
          calls.push(`start:${snapshot.context.count}`)
          if (snapshot.context.count === 1) {
            yield* Deferred.await(release)
          }
          calls.push(`end:${snapshot.context.count}`)
        })
      )

      yield* actor.send({ type: "INC" })
      yield* actor.send({ type: "INC" })
      const whileWaiting = [...calls]
      const countWhileWaiting = (yield* actor.getSnapshot).context.count
      yield* Deferred.succeed(release, undefined)
      yield* Effect.yieldNow
      yield* Effect.yieldNow

      assert.deepStrictEqual(whileWaiting, ["start:1"])
      assert.strictEqual(countWhileWaiting, 2)
      assert.deepStrictEqual(calls, ["start:1", "end:1", "start:2", "end:2"])
    })
  )

  it.effect("[COV-1] a slow emissions reader drains its buffer on stop, done, and error", () =>
    Effect.forEach(["stop", "done", "error"], (outcome) => Effect.gen(function* () {
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const received: Array<string> = []
      const actor = yield* createActor(makeActorLogic<CountSnapshot, EventObject, unknown>({
        ...counterMembers,
        transition: (snapshot, event) => Effect.gen(function* () {
          if (event.type === "FAIL") return yield* Effect.die("actor error")
          if (event.type === "FINISH") return { ...snapshot, status: "done" }
          if (event.type === "FIRST" || event.type === "SECOND") {
            const { emit } = yield* ActorScope
            yield* emit(event)
          }
          return snapshot
        }),
      }))
      const draining = yield* Effect.forkChild(Stream.runForEach(actor.emissions, (event) => Effect.gen(function* () {
        received.push(event.type)
        if (event.type === "FIRST") {
          yield* Deferred.succeed(entered, undefined)
          yield* Deferred.await(release)
        }
      })), { startImmediately: true })

      yield* actor.start
      yield* actor.send({ type: "FIRST" })
      yield* Deferred.await(entered)
      yield* actor.send({ type: "SECOND" })
      if (outcome === "stop") {
        yield* actor.stop
      } else {
        yield* actor.send({ type: outcome === "done" ? "FINISH" : "FAIL" })
      }

      assert.deepStrictEqual(received, ["FIRST"])
      assert.deepStrictEqual(yield* Stream.runCollect(actor.emissions), [])
      yield* Deferred.succeed(release, undefined)
      yield* Fiber.join(draining)
      assert.deepStrictEqual(received, ["FIRST", "SECOND"])
    }), { discard: true })
  )

  it.effect("[COV-1] the emissions stream ends when the actor stops or is done, after the last event it gives; a stream run after the end ends at once", () =>
    Effect.gen(function* () {
      const machine = createMachine({
        types: {} as { events: { type: "PING" } | { type: "FINISH" }; emitted: { type: "pong"; n: number } },
        initial: "on",
        states: {
          on: { on: { PING: { actions: emit({ type: "pong", n: 1 }) }, FINISH: { target: "done", actions: emit({ type: "pong", n: 2 }) } } },
          done: { type: "final" },
        },
      })

      const stopped = yield* createActor(machine)
      const stoppedStream = yield* Effect.forkChild(Stream.runCollect(stopped.emissions), { startImmediately: true })
      yield* stopped.start
      yield* stopped.send({ type: "PING" })
      yield* stopped.stop
      const fromStopped = yield* Fiber.join(stoppedStream)

      const finished = yield* createActor(machine)
      const finishedStream = yield* Effect.forkChild(Stream.runCollect(finished.emissions), { startImmediately: true })
      yield* finished.start
      yield* finished.send({ type: "PING" })
      yield* finished.send({ type: "FINISH" })
      const fromFinished = yield* Fiber.join(finishedStream)
      const afterEnd = yield* Stream.runCollect(finished.emissions)

      assert.deepStrictEqual(Chunk.toReadonlyArray(Chunk.fromIterable(fromStopped)).map((event) => event.n), [1])
      assert.deepStrictEqual(Chunk.toReadonlyArray(Chunk.fromIterable(fromFinished)).map((event) => event.n), [1, 2])
      assert.strictEqual(Chunk.size(Chunk.fromIterable(afterEnd)), 0)
    })
  )

  it.effect("[COV-1] a SimulatedClock increment returns after the system settles: the parent takes its child's done event, and a timer that reaction starts within the increment fires in it", () =>
    Effect.gen(function* () {
      const child = createMachine({ initial: "waiting", states: { waiting: { after: { 3000: "done" } }, done: { type: "final" } } })
      const parent = createMachine({
        initial: "running",
        states: {
          running: { invoke: { src: child, onDone: "cooling" } },
          cooling: { after: { 500: "idle" } },
          idle: {},
        },
      })
      const clock = new SimulatedClock()
      const actor = yield* createActor(parent, { clock })
      yield* actor.start

      yield* clock.increment(3000)
      const afterChildDone = (yield* actor.getSnapshot).value
      yield* clock.increment(500)
      const afterCooling = (yield* actor.getSnapshot).value

      const again = yield* createActor(parent, { clock: new SimulatedClock() })
      yield* again.start
      const againClock = again.clock
      if (!(againClock instanceof SimulatedClock)) {
        return assert.fail("no SimulatedClock")
      }
      yield* againClock.increment(3500)

      assert.strictEqual(afterChildDone, "cooling")
      assert.strictEqual(afterCooling, "idle")
      assert.strictEqual((yield* again.getSnapshot).value, "idle")
    })
  )

  it.effect("[COV-1] a setupWithSchema machine checks each event, its context, its input and its output against the schemas' types; a mismatch fails as a throw of the SchemaError", () =>
    Effect.gen(function* () {
      const Counter = Schema.Struct({ count: Schema.Number.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0))) })
      const Events = Schema.Union([
        Schema.Struct({ type: Schema.Literal("ADD"), by: Schema.Number }),
        Schema.Struct({ type: Schema.Literal("FINISH") }),
      ])
      const counter = setupWithSchema({
        context: Counter,
        events: Events,
        input: Schema.Struct({ start: Schema.Number }),
        output: Schema.Struct({ total: Schema.Number.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(10))) }),
      })
      const machine = counter.createMachine({
        context: ({ input }) => ({ count: input.start }),
        initial: "counting",
        states: {
          counting: {
            after: { 1000: "counting" },
            on: {
              ADD: { actions: assign(({ context, event }) => ({ count: context.count + event.by })) },
              FINISH: "finished",
            },
          },
          finished: { type: "final" },
        },
        output: ({ context }) => ({ total: context.count }),
      })

      // A matching event and context go through
      const ok = yield* createActor(machine, { input: { start: 1 } })
      yield* ok.start
      yield* ok.send({ type: "ADD", by: 2 })
      assert.strictEqual((yield* ok.getSnapshot).context.count, 3)

      // An event that does not match its schema: the actor errors with the SchemaError and keeps its context
      const badEvent = yield* createActor(machine, { input: { start: 1 } })
      yield* badEvent.start
      const untyped: { type: "ADD"; by: number } = JSON.parse('{"type":"ADD","by":"2"}')
      yield* badEvent.send(untyped)
      const afterBadEvent = yield* badEvent.getSnapshot
      assert.strictEqual(afterBadEvent.status, "error")
      assert.isTrue(Option.exists(afterBadEvent.error, Schema.isSchemaError))
      assert.strictEqual(afterBadEvent.context.count, 1)

      // A transition that gives a context its schema rejects errors the actor
      const badContext = yield* createActor(machine, { input: { start: 1 } })
      yield* badContext.start
      yield* badContext.send({ type: "ADD", by: -5 })
      const afterBadContext = yield* badContext.getSnapshot
      assert.strictEqual(afterBadContext.status, "error")
      assert.isTrue(Option.exists(afterBadContext.error, Schema.isSchemaError))

      // A done snapshot whose output its schema rejects errors the actor
      const badOutput = yield* createActor(machine, { input: { start: 1 } })
      yield* badOutput.start
      yield* badOutput.send({ type: "FINISH" })
      const afterBadOutput = yield* badOutput.getSnapshot
      assert.strictEqual(afterBadOutput.status, "error")
      assert.isTrue(Option.exists(afterBadOutput.error, Schema.isSchemaError))

      // An input its schema rejects gives an initial snapshot with status error
      const badInput: { start: number } = JSON.parse('{"start":"one"}')
      const rejected = yield* createActor(machine, { input: badInput })
      const initial = yield* rejected.getSnapshot
      assert.strictEqual(initial.status, "error")
      assert.isTrue(Option.exists(initial.error, Schema.isSchemaError))

      // A restored snapshot is checked too: a context its schema rejects fails the restore
      const persisted = yield* ok.getPersistedSnapshot
      const tampered = Predicate.isObject(persisted) ? { ...persisted, context: { count: -3 } } : persisted
      const restoredActor = yield* createActor(machine, { snapshot: tampered, input: { start: 1 } })
      const afterRestore = yield* restoredActor.getSnapshot
      assert.strictEqual(afterRestore.status, "error")
      assert.isTrue(
        Option.exists(afterRestore.error, (error) => error instanceof Errors.RestoreError && Schema.isSchemaError(error.cause))
      )
      const intact = yield* createActor(machine, { snapshot: persisted, input: { start: 1 } })
      assert.strictEqual((yield* intact.getSnapshot).context.count, 3)

      // The built-in events are not checked, and provide keeps the checks
      const provided = machine.provide({})
      const viaProvide = yield* createActor(provided, { input: { start: 4 } })
      yield* viaProvide.start
      yield* viaProvide.send(untyped)
      assert.strictEqual((yield* viaProvide.getSnapshot).status, "error")
      const finished = yield* createActor(machine, { input: { start: 12 } })
      yield* finished.start
      yield* finished.send({ type: "FINISH" })
      assert.deepStrictEqual((yield* finished.getSnapshot).output, Option.some({ total: 12 }))
    })
  )

  it.effect("[COV-1] a setup machine requires the services of its inline actions, and provide adds the services of the given implementations", () =>
    Effect.gen(function* () {
      const machine = setup({
        types: {} as { events: { type: "SEND" } },
        actions: { record: () => {} },
      }).createMachine({
        initial: "idle",
        states: {
          idle: {
            on: {
              SEND: {
                target: "sent",
                actions: [
                  "record",
                  () => Effect.gen(function* () { (yield* Mailbox).sent.push("hello") }),
                ],
              },
            },
          },
          sent: {},
        },
      })
      const audited = machine.provide({
        actions: { record: () => Effect.gen(function* () { (yield* Audit).lines.push("record") }) },
      })
      typeHolds<[ServicesOf<typeof machine>] extends [Mailbox] ? ([Mailbox] extends [ServicesOf<typeof machine>] ? true : false) : false>(true)
      typeHolds<[ServicesOf<typeof audited>] extends [Mailbox | Audit] ? ([Mailbox | Audit] extends [ServicesOf<typeof audited>] ? true : false) : false>(true)
      // The actions of an initial object and of a route count too
      const routed = setup({ types: {} as { events: { type: "GO" } } }).createMachine({
        initial: { target: "idle", actions: () => Effect.gen(function* () { (yield* Mailbox).sent.push("initial") }) },
        states: {
          idle: {},
          review: { id: "review", route: { actions: () => Effect.gen(function* () { (yield* Audit).lines.push("route") }) } },
        },
      })
      typeHolds<[Mailbox | Audit] extends [ServicesOf<typeof routed>] ? true : false>(true)

      const sent: Array<string> = []
      const lines: Array<string> = []
      yield* Effect.gen(function* () {
        const actor = yield* createActor(audited)
        yield* actor.start
        yield* actor.send({ type: "SEND" })
      }).pipe(Effect.provideService(Mailbox, { sent }), Effect.provideService(Audit, { lines }))

      const routedSent: Array<string> = []
      const routedLines: Array<string> = []
      yield* Effect.gen(function* () {
        const actor = yield* createActor(routed)
        yield* actor.start
        yield* actor.send({ type: "xstate.route", to: "#review" })
      }).pipe(Effect.provideService(Mailbox, { sent: routedSent }), Effect.provideService(Audit, { lines: routedLines }))

      assert.deepStrictEqual(sent, ["hello"])
      assert.deepStrictEqual(lines, ["record"])
      assert.deepStrictEqual(routedSent, ["initial"])
      assert.deepStrictEqual(routedLines, ["route"])
    })
  )

  it.effect("[COV-1] an inline and, or or not in a setup machine names only the setup's guards, each with params of its type", () =>
    Effect.gen(function* () {
      const guarded = setup({
        types: {} as { context: { open: boolean }; events: { type: "GO" } },
        guards: {
          isOpen: ({ context }) => context.open,
          isLocked: () => false,
          under: (_, params: { readonly max: number }) => params.max > 1,
        },
      })
      const machine = guarded.createMachine({
        context: { open: true },
        initial: "waiting",
        states: {
          waiting: {
            on: { GO: { target: "gone", guard: and(["isOpen", not("isLocked"), { type: "under", params: { max: 2 } }]) } },
          },
          gone: {},
        },
      })
      // Never called: each config is a type error, which the directive above it asserts
      const unknownNames = () => [
        guarded.createMachine({
          context: { open: true },
          // @ts-expect-error the setup has no guard named isClosed
          on: { GO: { guard: and(["isOpen", "isClosed"]) } },
        }),
        guarded.createMachine({
          context: { open: true },
          // @ts-expect-error the guard under needs its params
          on: { GO: { guard: or(["isOpen", "under"]) } },
        }),
        guarded.createMachine({
          context: { open: true },
          // @ts-expect-error the setup has no guard named isAjar
          on: { GO: { guard: not("isAjar") } },
        }),
      ]

      const actor = yield* createActor(machine)
      yield* actor.start
      yield* actor.send({ type: "GO" })

      assert.strictEqual((yield* actor.getSnapshot).value, "gone")
      assert.strictEqual(typeof unknownNames, "function")
    })
  )

  it.effect("[COV-1] makeActorLogic's start runs in the actor's scope: a fiber it forks with forkScoped adds no requirement and is interrupted when the actor stops", () =>
    Effect.gen(function* () {
      const events: Array<string> = []
      const ticking = makeActorLogic({
        transition: (snapshot: SnapshotType) => Effect.succeed(snapshot),
        getInitialSnapshot: () => Effect.succeed(active()),
        getPersistedSnapshot: (snapshot) => Effect.succeed(snapshot),
        start: () =>
          Effect.asVoid(
            Effect.forkScoped(
              Effect.never.pipe(Effect.onInterrupt(() => Effect.sync(() => events.push("interrupted"))))
            )
          ),
      })
      typeHolds<[ActorLogicModule.ActorLogic.RequirementsOf<typeof ticking>] extends [never] ? true : false>(true)

      const actor = yield* createActor(ticking)
      yield* actor.start
      yield* Effect.yieldNow
      const beforeStop = [...events]
      yield* actor.stop

      assert.deepStrictEqual(beforeStop, [])
      assert.deepStrictEqual(events, ["interrupted"])
    })
  )

  it.effect("[COV-1] the root's ActorLogic and ActorRef modules give the type helpers at their top level, the same as their namespaces", () =>
    Effect.gen(function* () {
      const counting = fromTransition((count: number, _event: { readonly type: "ADD" }) => count + 1, 0)
      type Logic = typeof counting
      typeHolds<Equals<RootActorLogic.SnapshotOf<Logic>, RootActorLogic.ActorLogic.SnapshotOf<Logic>>>(true)
      typeHolds<Equals<RootActorLogic.EventOf<Logic>, { readonly type: "ADD" }>>(true)
      typeHolds<Equals<RootActorLogic.InputOf<Logic>, RootActorLogic.ActorLogic.InputOf<Logic>>>(true)
      typeHolds<Equals<RootActorLogic.EmittedOf<Logic>, RootActorLogic.ActorLogic.EmittedOf<Logic>>>(true)
      typeHolds<Equals<RootActorLogic.RequirementsOf<Logic>, never>>(true)

      const actor = yield* createActor(counting)
      type Ref = typeof actor
      typeHolds<Equals<RootActorRef.SnapshotOf<Ref>, RootActorRef.ActorRef.SnapshotOf<Ref>>>(true)
      typeHolds<Equals<RootActorRef.EventOf<Ref>, RootActorRef.ActorRef.EventOf<Ref>>>(true)
      typeHolds<Equals<RootActorRef.EmittedOf<Ref>, RootActorRef.ActorRef.EmittedOf<Ref>>>(true)
      yield* actor.start
      yield* actor.send({ type: "ADD" })
      assert.strictEqual((yield* actor.getSnapshot).context, 1)
    })
  )

  it.effect("[COV-1] an assigner's spawn of agent logic whose brand a cast hid fails with AgentSpawnError before the agent runs", () =>
    Effect.gen(function* () {
      let runs = 0
      const hidden = markAgentLogic(fromEffect(() => Effect.sync(() => runs++))) as unknown as ActorLogicModule.AnyActorLogic
      const machine = createMachine({
        id: "parent",
        types: {} as { context: { ref?: unknown } },
        context: {},
        entry: assign(({ spawn }) => ({ ref: spawn(hidden) })),
      })
      const actor = yield* createActor(machine)
      yield* actor.start
      const snapshot = yield* actor.getSnapshot
      assert.strictEqual(snapshot.status, "error")
      const error = Option.getOrUndefined(snapshot.error)
      assert.instanceOf(error, Errors.AgentSpawnError)
      assert.strictEqual(error.machineId, "parent")
      assert.strictEqual(error._tag, "AgentSpawnError")
      assert.include(error.message, "settlement")
      assert.strictEqual(runs, 0)
    })
  )

  it.effect("[COV-1] an assigner's spawn by a name that provide gave agent logic fails with AgentSpawnError naming that src", () =>
    Effect.gen(function* () {
      const hidden = agentLogic as unknown as ActorLogicModule.AnyActorLogic
      const machine = createMachine({
        types: {} as { context: { ref?: unknown } },
        context: {},
        entry: assign(({ spawn }) => ({ ref: spawn("helper") })),
      }).provide({ actors: { helper: hidden } })
      const actor = yield* createActor(machine)
      yield* actor.start
      const error = Option.getOrUndefined((yield* actor.getSnapshot).error)
      assert.instanceOf(error, Errors.AgentSpawnError)
      assert.strictEqual(error.src, "helper")
    })
  )

  it.effect("[COV-1] when one of two agents in a state settles, the other stops and its onDone never runs", () =>
    Effect.gen(function* () {
      const machine = settlementSetup.createMachine({
        context: { settledBy: [] },
        initial: "waiting",
        states: {
          waiting: {
            invoke: [
              {
                src: "agent",
                onDone: { target: "stalled", actions: settlementSetup.assign(({ context }) => ({ settledBy: [...context.settledBy, "agent"] })) },
              },
              {
                src: "slow",
                onDone: { target: "stalled", actions: settlementSetup.assign(({ context }) => ({ settledBy: [...context.settledBy, "slow"] })) },
              },
            ],
            on: { PING: {} },
          },
          stalled: { type: "final" },
        },
      })
      const actor = yield* createActor(machine)
      yield* actor.start
      const snapshot = yield* waitFor(actor, (current) => current.status === "done")
      assert.strictEqual(snapshot.value, "stalled")
      assert.deepStrictEqual(snapshot.context.settledBy, ["agent"])
      assert.deepStrictEqual(Object.keys(snapshot.children), [])
    })
  )

  it.effect("[COV-1] ordinary logic still spawns through an assigner's spawn and a setup's spawnChild", () =>
    Effect.gen(function* () {
      const actor = yield* createActor(spawnsOrdinary)
      yield* actor.start
      const snapshot = yield* actor.getSnapshot
      assert.strictEqual(snapshot.status, "active")
      // Two spawns under their session ids; the two spawnChild actions without an id share the key "undefined"
      assert.strictEqual(Object.keys(snapshot.children).length, 3)
      assert.isDefined(snapshot.children["undefined"])
    })
  )
})

// ---------------------------------------------------------------- agent runs and provide (NEG-4, NEG-7, NEG-10)

/** Real agent logic, whose one tool is `GO`, and whose silent turn counts its runs in `runs`. */
const countedAgent = (runs: { count: number }) =>
  fromAgent({ budget: 1, deadline: 1000, tools: { GO: GoTool }, turn: (_input: number) => Effect.sync(() => runs.count++) })

/** The agent logic the type cases below refuse. */
const runAgent = countedAgent({ count: 0 })

/** Each standalone run entry point refuses agent logic by type (NEG-4); never called. */
export const refusesAgentRuns = (snapshot: AgentSnapshot<number>, spawn: ReturnType<typeof createSpawnFunction>) => [
  // @ts-expect-error createSpawnFunction refuses agent logic ([AgentBrand] is not never)
  spawn(runAgent, { input: 1 }),
  // @ts-expect-error agent logic is no root actor ([AgentBrand] is not never)
  createActor(runAgent, { input: 1 }),
  // @ts-expect-error nor through the Actor statics
  ActorClass.make(runAgent, { input: 1 }),
  // @ts-expect-error the pure transition helper refuses agent logic
  transition(runAgent, snapshot, { type: "GO" }),
  // @ts-expect-error the initial transition helper refuses agent logic
  initialTransition(runAgent, 1),
  // @ts-expect-error the initial snapshot helper refuses agent logic
  getInitialSnapshot(runAgent, 1),
  // @ts-expect-error the next snapshot helper refuses agent logic
  getNextSnapshot(runAgent, snapshot, { type: "GO" }),
]

/** A setup with the ordinary actor `work` and the agent actor `agent`, each invoked by one state. */
const workSetup = setup({ actors: { work: fromEffect((_: { input: number }) => Effect.succeed(1)), agent: runAgent } })

/** `working` invokes `work` at start; `THINK` moves to the agent's state. */
const workMachine = workSetup.createMachine({
  id: "work",
  initial: "working",
  states: {
    // The timed exit is the progress guarantee; the ordinary invocation alone is none (settlement proof)
    working: { invoke: { src: "work", input: 1 }, on: { THINK: "thinking" }, after: { 600000: "thinking" } },
    thinking: { invoke: { src: "agent", input: 1, onDone: "stalled" }, on: { GO: "stalled" } },
    stalled: { type: "final" },
  },
})

/** A machine with agent logic whose progress exit is the timed transition `patience`; `nudge` is targetless. */
const timedMachine = setup({ actors: { agent: runAgent }, delays: { patience: 5000, nudge: 100 } }).createMachine({
  id: "timed",
  initial: "thinking",
  states: {
    thinking: {
      invoke: { src: "agent", input: 1, onDone: "stalled" },
      on: { GO: "stalled" },
      after: { patience: "timedOut", nudge: { actions: () => undefined } },
      initial: "inner",
      states: { inner: { after: { patience: "#timed.thinking.other" } }, other: {} },
    },
    timedOut: { type: "final" },
    stalled: { type: "final" },
  },
})

/**
 * The NEG-7 machine without setup: `work` is ordinary logic, and its `provide` takes any logic by type, as a cast
 * would, so a hidden agent reaches the run-time check.
 */
const plainWorkMachine = createMachine(
  { id: "work", initial: "working", states: { working: { invoke: { src: "work", input: 1 } } } },
  { actors: { work: ordinaryLogic } }
)

/**
 * The NEG-10 machine without setup: it invokes hidden agent logic, so a progress delay its `provide` takes by type
 * reaches the run-time check.
 */
const plainTimedMachine = (agent: ActorLogicModule.AnyActorLogic) =>
  createMachine(
    {
      id: "timed",
      initial: "thinking",
      states: {
        thinking: {
          invoke: { src: "agent", input: 1, onDone: "stalled" },
          after: { patience: "timedOut", nudge: { actions: () => undefined } },
        },
        timedOut: { type: "final" },
        stalled: { type: "final" },
      },
    },
    { actors: { agent }, delays: { patience: 5000, nudge: 100 } }
  )

/** A child machine with a certificate, so a setup can declare it; it holds an agent no parent sees by type. */
const certifiedHolder = certified(
  setup({ actors: { agent: runAgent } }).createMachine({
    initial: "asking",
    states: { asking: { invoke: { src: "agent", input: 1, onDone: "finished" }, on: { GO: "finished" } }, finished: { type: "final" } },
  }),
  { states: ["asking", "finished"], edges: ["asking: invoke.0.onDone -> finished", "asking: on GO -> finished"], explored: 2, hash: "x", verdict: "proved" }
)

/** A setup machine that holds agents only through a certified child, with the progress exit `patience`. */
const holderOnlyMachine = setup({ actors: { child: certifiedHolder }, delays: { patience: 5000 } }).createMachine({
  id: "holder",
  initial: "waiting",
  states: {
    waiting: { invoke: { src: "child", onDone: "finished" }, after: { patience: "finished" } },
    finished: { type: "final" },
  },
})

/** A holder of agents takes a progress delay as an agent machine does; never called. */
export const refusesHolderDelays = (wide: number) => [
  // @ts-expect-error infinity for the progress delay of a machine that holds only a certified child (NEG-10)
  holderOnlyMachine.provide({ delays: { patience: Infinity } }),
  // @ts-expect-error a wide number for it
  holderOnlyMachine.provide({ delays: { patience: wide } }),
  // @ts-expect-error a function for it
  holderOnlyMachine.provide({ delays: { patience: () => 10 } }),
  holderOnlyMachine.provide({ delays: { patience: 10 } }),
]

/** A machine of no known types that takes any implementations, as a cast past `provide` would. */
type AnyProvidable = AnyStateMachine & { readonly provide: (implementations: object) => AnyProvidable }

/** A plain machine with the progress exit `patience`; `invoke` is what it invokes there. */
const plainDelayMachine = (invoke: object, implementations?: object) =>
  createMachine(
    {
      id: "plain",
      initial: "a",
      states: { a: { invoke, after: { patience: "b" } }, b: { type: "final" } },
    } as never,
    implementations as never
  ) as unknown as AnyProvidable

/** `provide` refuses agent logic for an ordinary actor, and a progress delay that is no positive integer literal; never called. */
export const refusesAgentProvide = (wide: number) => [
  // @ts-expect-error agent logic in place of the ordinary actor work (NEG-7)
  workMachine.provide({ actors: { work: runAgent } }),
  // @ts-expect-error a machine without setup takes no agent logic either
  createMachine({ invoke: { src: "work" } }).provide({ actors: { work: runAgent } }),
  // @ts-expect-error infinity for the progress delay patience (NEG-10)
  timedMachine.provide({ delays: { patience: Infinity } }),
  // @ts-expect-error a wide number for it
  timedMachine.provide({ delays: { patience: wide } }),
  // @ts-expect-error a function for it
  timedMachine.provide({ delays: { patience: () => 10 } }),
  // A positive integer literal for it, and a function for the targetless nudge, compile
  timedMachine.provide({ delays: { patience: 10, nudge: () => 10 } }),
  workMachine.provide({ actors: { agent: countedAgent({ count: 0 }) } }),
]

describe("COV-1 agent logic runs only as an invocation, and provide keeps it so (NEG-4, NEG-7, NEG-10)", () => {
  it("[COV-1] the root entry point gives no way to write or read the agent brand", () => {
    for (const name of ["markAgentLogic", "AgentBrand", "hasAgentBrand"]) {
      assert.notProperty(Root, name)
    }
  })

  it.effect("[COV-1] createActor and Actor.make of a cast agent die with AgentRunError before its first turn", () =>
    Effect.gen(function* () {
      const runs = { count: 0 }
      const hidden = countedAgent(runs) as unknown as ActorLogicModule.AnyActorLogic
      for (const create of [createActor, ActorClass.make]) {
        const exit = yield* Effect.exit(create(hidden, { input: 1 }))
        assert.isTrue(Exit.isFailure(exit))
        const defect = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined
        assert.instanceOf(defect, Errors.AgentRunError)
      }
      assert.strictEqual(runs.count, 0)
    })
  )

  it.effect("[COV-1] a cast agent provided for an ordinary actor errors the actor with AgentProvideError, through every later machine", () =>
    Effect.gen(function* () {
      const runs = { count: 0 }
      const hidden = countedAgent(runs) as unknown as ActorLogicModule.AnyActorLogic
      const refused = plainWorkMachine.provide({ actors: { work: hidden } })
      for (const machine of [refused, refused.provide({}), refused.withContext({}), refused.withId("again")]) {
        const actor = yield* createActor(machine)
        yield* actor.start
        const snapshot = yield* actor.getSnapshot
        assert.strictEqual(snapshot.status, "error")
        const error = Option.getOrUndefined(snapshot.error)
        assert.instanceOf(error, Errors.AgentProvideError)
        assert.strictEqual(error.actor, "work")
        assert.strictEqual(error.machineId, "work")
      }
      const restored = yield* createActor(refused, { snapshot: yield* plainWorkMachine.resolveState({ value: "working" }) })
      assert.instanceOf(Option.getOrUndefined((yield* restored.getSnapshot).error), Errors.AgentProvideError)
      assert.strictEqual(runs.count, 0)
    })
  )

  it.effect("[COV-1] agent logic for an agent actor, or for a name with no implementation, is not refused by provide", () =>
    Effect.gen(function* () {
      const replaced = yield* createActor(workMachine.provide({ actors: { agent: countedAgent({ count: 0 }) } }))
      yield* replaced.start
      assert.strictEqual((yield* replaced.getSnapshot).status, "active")
      const hidden = runAgent as unknown as ActorLogicModule.AnyActorLogic
      const added = yield* createActor(createMachine({ id: "added" }).provide({ actors: { helper: hidden } }))
      yield* added.start
      assert.strictEqual((yield* added.getSnapshot).status, "active")
    })
  )

  it.effect("[COV-1] infinity, NaN, a function or an infinite Duration for a progress delay errors the actor with ProgressDelayError", () =>
    Effect.gen(function* () {
      const hidden = runAgent as unknown as ActorLogicModule.AnyActorLogic
      for (const delay of [Infinity, NaN, () => 10, Duration.infinity]) {
        const actor = yield* createActor(plainTimedMachine(hidden).provide({ delays: { patience: delay } }))
        yield* actor.start
        const error = Option.getOrUndefined((yield* actor.getSnapshot).error)
        assert.instanceOf(error, Errors.ProgressDelayError)
        assert.strictEqual(error.delay, "patience")
        assert.strictEqual(error.machineId, "timed")
      }
    })
  )

  it.effect("[COV-1] a never-firing progress delay is refused by every route to the merged implementations (NEG-10)", () =>
    Effect.gen(function* () {
      const hidden = runAgent as unknown as ActorLogicModule.AnyActorLogic
      const child = certifiedHolder as unknown as ActorLogicModule.AnyActorLogic
      const named = { src: "agent", input: 1, onDone: "b" }
      const holder = { src: "child", onDone: "b" }
      const inline = { src: hidden, input: 1, onDone: "b" }
      const machines: ReadonlyArray<readonly [string, AnyStateMachine]> = [
        // The delay first, the agent after: no one call sees both
        ["delay, then agent", plainDelayMachine(named).provide({ delays: { patience: Infinity } }).provide({ actors: { agent: hidden } })],
        ["agent, then delay", plainDelayMachine(named).provide({ actors: { agent: hidden } }).provide({ delays: { patience: Infinity } })],
        // No provide at all
        ["createMachine's second argument", plainDelayMachine(named, { actors: { agent: hidden }, delays: { patience: Infinity } })],
        ["setup", setup({ actors: { agent: hidden }, delays: { patience: Infinity } }).createMachine({
          id: "plain", initial: "a", states: { a: { invoke: named, after: { patience: "b" } } as never, b: { type: "final" } },
        }) as unknown as AnyStateMachine],
        // A cast agent invoked inline is in no implementation record
        ["inline invocation, provide", plainDelayMachine(inline).provide({ delays: { patience: Infinity } })],
        ["inline invocation, second argument", plainDelayMachine(inline, { delays: { patience: () => 10 } })],
        // A machine holds agents only through a child
        ["certified child", holderOnlyMachine.provide({ delays: { patience: Infinity as 10 } })],
        ["child by name, without setup", plainDelayMachine(holder, { actors: { child } }).provide({ delays: { patience: NaN } })],
        ["child inline", plainDelayMachine({ src: child, onDone: "b" }, { delays: { patience: Infinity } })],
        ["grandchild", plainDelayMachine(holder, {
          actors: { child: plainDelayMachine({ src: child, onDone: "b" }, { delays: { patience: 10 } }) },
          delays: { patience: Infinity },
        })],
      ]
      for (const [route, machine] of machines) {
        const actor = yield* createActor(machine)
        yield* actor.start
        const error = Option.getOrUndefined((yield* actor.getSnapshot).error)
        assert.instanceOf(error, Errors.ProgressDelayError, route)
        assert.strictEqual(error.delay, "patience", route)
      }
    })
  )

  it.effect("[COV-1] a later provide of a finite delay cures a refused progress delay, and a held agent makes no other delay matter", () =>
    Effect.gen(function* () {
      const hidden = runAgent as unknown as ActorLogicModule.AnyActorLogic
      const refused = plainTimedMachine(hidden).provide({ delays: { patience: Infinity } })
      const machines: ReadonlyArray<AnyStateMachine> = [
        refused.provide({ delays: { patience: 10 } }),
        plainDelayMachine({ src: fromEffect(() => Effect.never), onDone: "b" }, { delays: { patience: Infinity } }),
      ]
      for (const machine of machines) {
        const actor = yield* createActor(machine)
        yield* actor.start
        assert.strictEqual((yield* actor.getSnapshot).status, "active")
      }
    })
  )

  it.effect("[COV-1] a finite progress delay, a function for a targetless delay, and a machine without agents still run", () =>
    Effect.gen(function* () {
      const plain = createMachine({ initial: "a", states: { a: { after: { patience: "b" } }, b: {} } })
      const hidden = runAgent as unknown as ActorLogicModule.AnyActorLogic
      const machines: ReadonlyArray<AnyStateMachine> = [
        timedMachine.provide({ delays: { patience: 10 } }),
        plainTimedMachine(hidden).provide({ delays: { patience: Duration.seconds(5) } }),
        plainTimedMachine(hidden).provide({ delays: { nudge: () => 10 } }),
        plain.provide({ delays: { patience: () => Infinity } }),
      ]
      for (const machine of machines) {
        const actor = yield* createActor(machine)
        yield* actor.start
        assert.strictEqual((yield* actor.getSnapshot).status, "active")
      }
    })
  )
})

// ---------------------------------------------------------------- finite delays (NEG-10, 0.4.1)

/** Agent logic whose one attempt never ends within a test, so only the timer leaves its state. */
const waitingAgent = fromAgent({ budget: 3, deadline: 86_400_000, tools: { GO: GoTool }, turn: (_input: number) => Effect.never })

/** `provide` takes a finiteDelay for a progress delay; a cast forgery passes the type too (the run time refuses it); never called. */
export const acceptsFiniteDelayProvide = () => [
  timedMachine.provide({ delays: { patience: finiteDelay(() => 10, { max: 100 }) } }),
  holderOnlyMachine.provide({ delays: { patience: finiteDelay(() => 10, { max: 100 }) } }),
  timedMachine.provide({ delays: { patience: (() => 10) as unknown as FiniteDelay<unknown, EventObject, 100> } }),
]

/** The brief's repro with finiteDelay: the delay reads the typed context, and the setup takes it. */
const timeboxMachine = setup({
  types: {} as { context: { deadline: number } },
  actors: { child: waitingAgent },
  delays: { timebox: finiteDelay(({ context }) => context.deadline, { max: 1000 }) },
}).createMachine({
  id: "timebox",
  context: { deadline: 1_000 },
  initial: "running",
  states: {
    running: { invoke: { src: "child", input: 1, onDone: "done" }, on: { GO: "done" }, after: { timebox: "done" } },
    done: { type: "final" },
  },
})

/** A machine without setup whose progress exit `patience` is `delay`; its context `value` is its input. */
const valueTimedMachine = (delay: unknown) =>
  createMachine(
    {
      id: "valued",
      initial: "thinking",
      context: ({ input }: { input: unknown }) => ({ value: input }),
      states: {
        thinking: { invoke: { src: "agent", input: 1, onDone: "stalled" }, after: { patience: "timedOut" } },
        timedOut: { type: "final" },
        stalled: { type: "final" },
      },
    } as never,
    { actors: { agent: waitingAgent }, delays: { patience: delay } } as never
  ) as unknown as AnyStateMachine

/** A finiteDelay of bound 1000 that gives the context's `value`, counting its calls in `calls`. */
const valueDelay = (calls: { count: number }) =>
  finiteDelay(({ context }: { context: { value: number } }) => {
    calls.count++
    return context.value
  }, { max: 1000 })

/** The delay of each event the actor's system has scheduled. */
const scheduledDelays = (actor: { readonly system: { readonly getSnapshot: Effect.Effect<{ readonly _scheduledEvents: Readonly<Record<string, { readonly delay: number }>> }> } }) =>
  Effect.map(actor.system.getSnapshot, (snapshot) => Object.values(snapshot._scheduledEvents).map((event) => event.delay))

describe("COV-1 a finiteDelay is a progress delay that fires within its bound (NEG-10, 0.4.1)", () => {
  it.effect("[COV-1] the brief's repro with finiteDelay starts, waits on its timer and leaves at the computed time", () =>
    Effect.gen(function* () {
      const actor = yield* createActor(timeboxMachine)
      yield* actor.start
      yield* settle
      assert.strictEqual((yield* actor.getSnapshot).status, "active")
      assert.deepStrictEqual(yield* scheduledDelays(actor), [1000])
      yield* TestClock.adjust("999 millis")
      yield* settle
      assert.strictEqual((yield* actor.getSnapshot).value, "running")
      yield* TestClock.adjust("1 millis")
      assert.isTrue(yield* eventually(Effect.map(actor.getSnapshot, (snapshot) => snapshot.status === "done")))
    })
  )

  it.effect("[COV-1] the brief's repro with finiteDelay passes proveSettlement, and certify proves it (B1)", () =>
    Effect.gen(function* () {
      yield* proveSettlement(timeboxMachine)
      const certificate = yield* certify(
        timeboxMachine,
        (machine) =>
          explore(machine, {
            catalogue: ["settle", "go", "timer"],
            inputs: {
              settle: () => [{ type: "xstate.done.actor.0.timebox.running", output: { reason: "silent", attempts: 3 } }],
              go: () => [{ type: "GO" }],
              timer: timerFirings,
            },
            abstraction: { deadline: (value) => Number(value) },
            timeout: "30 seconds",
          }),
        { modules: [{ path: "entry.ts", source: "" }] }
      )
      assert.strictEqual(certificate.verdict, "proved")
      assert.include(certificate.edges, "running: after timebox -> done")
    })
  )

  it.effect("[COV-1] under a TestClock each result fires at its stated time: clamped to [0, max], max for NaN and a non-number", () =>
    Effect.gen(function* () {
      const cases: ReadonlyArray<readonly [unknown, number]> = [
        [0, 0], [1, 1], [1000, 1000], [5000, 1000], [Infinity, 1000],
        [-5, 0], [-0, 0], [-Infinity, 0], [NaN, 1000], [Duration.seconds(2), 1000], ["soon", 1000],
      ]
      for (const [value, expected] of cases) {
        const calls = { count: 0 }
        const actor = yield* createActor(valueTimedMachine(valueDelay(calls)), { input: value })
        yield* actor.start
        yield* settle
        // A zero delay fires at once, so only a later one is still scheduled here
        assert.deepStrictEqual(yield* scheduledDelays(actor), expected > 0 ? [expected] : [], String(value))
        if (expected > 0) {
          yield* TestClock.adjust(Duration.millis(expected - 1))
          yield* settle
          assert.strictEqual((yield* actor.getSnapshot).value, "thinking", String(value))
        }
        yield* TestClock.adjust(Duration.millis(1))
        assert.isTrue(yield* eventually(Effect.map(actor.getSnapshot, (snapshot) => snapshot.value === "timedOut")), String(value))
        assert.strictEqual(calls.count, 1, String(value))
      }
    })
  )

  it.effect("[COV-1] a restored actor waits only the time left, and does not call the delay again", () =>
    Effect.gen(function* () {
      const calls = { count: 0 }
      const machine = valueTimedMachine(valueDelay(calls))
      const scope = yield* Scope.make()
      const first = yield* Scope.provide(createActor(machine, { input: 800 }), scope)
      yield* first.start
      yield* settle
      yield* TestClock.adjust("300 millis")
      yield* settle
      const persisted = yield* first.getPersistedSnapshot
      yield* Scope.close(scope, Exit.void)
      const restored = yield* createActor(machine, { snapshot: throughJson(persisted) })
      yield* restored.start
      yield* settle
      assert.strictEqual((yield* restored.getSnapshot).value, "thinking")
      yield* TestClock.adjust("499 millis")
      yield* settle
      assert.strictEqual((yield* restored.getSnapshot).value, "thinking")
      yield* TestClock.adjust("1 millis")
      assert.isTrue(yield* eventually(Effect.map(restored.getSnapshot, (snapshot) => snapshot.value === "timedOut")))
      assert.strictEqual(calls.count, 1)
    })
  )

  it.effect("[COV-1] a throw in the delay's function errors the actor with the thrown value; it does not hang", () =>
    Effect.gen(function* () {
      const boom = new Error("boom")
      const throwing = finiteDelay((): number => {
        throw boom
      }, { max: 1000 })
      const actor = yield* createActor(valueTimedMachine(throwing), { input: 1 })
      yield* actor.start
      assert.isTrue(yield* eventually(Effect.map(actor.getSnapshot, (snapshot) => snapshot.status === "error")))
      assert.strictEqual(Option.getOrUndefined((yield* actor.getSnapshot).error), boom)
    })
  )

  it.effect("[COV-1] a plain function stays refused in setup, createMachine and provide", () =>
    Effect.gen(function* () {
      const hidden = runAgent as unknown as ActorLogicModule.AnyActorLogic
      const named = { src: "agent", input: 1, onDone: "b" }
      const machines: ReadonlyArray<readonly [string, AnyStateMachine]> = [
        ["setup", setup({ actors: { agent: hidden }, delays: { patience: () => 10 } }).createMachine({
          id: "plain", initial: "a", states: { a: { invoke: named, after: { patience: "b" } } as never, b: { type: "final" } },
        }) as unknown as AnyStateMachine],
        ["createMachine", plainDelayMachine(named, { actors: { agent: hidden }, delays: { patience: () => 10 } })],
        ["provide", plainTimedMachine(hidden).provide({ delays: { patience: () => 10 } })],
      ]
      for (const [route, machine] of machines) {
        const actor = yield* createActor(machine)
        yield* actor.start
        const error = Option.getOrUndefined((yield* actor.getSnapshot).error)
        assert.instanceOf(error, Errors.ProgressDelayError, route)
        assert.include(error.message, "plain functions may never fire", route)
      }
    })
  )

  it.effect("[COV-1] a finiteDelay is taken in setup, createMachine and provide; a forged one is refused at run time", () =>
    Effect.gen(function* () {
      const hidden = runAgent as unknown as ActorLogicModule.AnyActorLogic
      const named = { src: "agent", input: 1, onDone: "b" }
      const real = finiteDelay(() => 10, { max: 100 })
      const accepted: ReadonlyArray<readonly [string, AnyStateMachine]> = [
        ["setup", setup({ actors: { agent: hidden }, delays: { patience: real } }).createMachine({
          id: "plain", initial: "a", states: { a: { invoke: named, after: { patience: "b" } } as never, b: { type: "final" } },
        }) as unknown as AnyStateMachine],
        ["createMachine", plainDelayMachine(named, { actors: { agent: hidden }, delays: { patience: real } })],
        ["provide", plainTimedMachine(hidden).provide({ delays: { patience: real } })],
        ["provide cures", plainTimedMachine(hidden).provide({ delays: { patience: () => 10 } }).provide({ delays: { patience: real } })],
      ]
      for (const [route, machine] of accepted) {
        const actor = yield* createActor(machine)
        yield* actor.start
        assert.strictEqual((yield* actor.getSnapshot).status, "active", route)
      }
      const forged: ReadonlyArray<readonly [string, Types.DelayConfig<Types.MachineContext, EventObject>]> = [
        ["cast", (() => 10) as unknown as FiniteDelay<unknown, EventObject, 100>],
        ["copied keys", Object.defineProperties(() => 10, Object.getOwnPropertyDescriptors(real))],
        ["bound", real.bind(undefined)],
        ["max 0", finiteDelay(() => 10, { max: 0 as 1 })],
        ["max -1", finiteDelay(() => 10, { max: -1 as 1 })],
        ["max 1.5", finiteDelay(() => 10, { max: 1.5 as 1 })],
        ["max NaN", finiteDelay(() => 10, { max: NaN as 1 })],
        ["max Infinity", finiteDelay(() => 10, { max: Infinity as 1 })],
      ]
      for (const [route, delay] of forged) {
        const actor = yield* createActor(plainTimedMachine(hidden).provide({ delays: { patience: delay } }))
        yield* actor.start
        const error = Option.getOrUndefined((yield* actor.getSnapshot).error)
        assert.instanceOf(error, Errors.ProgressDelayError, route)
      }
    })
  )

  it.effect("[COV-1] numeric progress delays keep their timing beside the new form", () =>
    Effect.gen(function* () {
      const actor = yield* createActor(valueTimedMachine(250), { input: 0 })
      yield* actor.start
      yield* settle
      assert.deepStrictEqual(yield* scheduledDelays(actor), [250])
    })
  )
})

describe("COV-1 optional actor diagnostics", () => {
  it.effect("[COV-1] diagnostics measure only the root that opts in and preserve the runtime trace", () =>
    Effect.gen(function* () {
      const run = Effect.fnUntraced(function* (diagnostics: boolean) {
        const clock = new SimulatedClock()
        const events: Array<string> = []
        const snapshots: Array<string> = []
        const inspection: Array<unknown> = []
        const cleanups: Array<string> = []
        const entered = yield* Deferred.make<void>()
        const release = yield* Deferred.make<void>()
        const child = makeActorLogic({
          ...counterMembers,
          start: () => Effect.addFinalizer(() => Effect.sync(() => { cleanups.push("worker") })),
        })
        const machine = createMachine({
          initial: "running",
          states: {
            running: {
              invoke: { id: "worker", src: child },
              entry: [
                raise({ type: "FIRST" }, { delay: 10, id: "first" }),
                raise({ type: "SECOND" }, { delay: 10, id: "second" }),
                raise({ type: "CANCELED" }, { delay: 20, id: "canceled" }),
              ],
              on: {
                "*": {
                  actions: ({ event }) => Effect.gen(function* () {
                    const first = events.length === 0
                    events.push("payload" in event ? String(event.payload) : event.type)
                    if (first) {
                      yield* Deferred.succeed(entered, undefined)
                      yield* Deferred.await(release)
                    }
                  }),
                },
              },
            },
          },
        })
        const actor = yield* createActor(machine, {
          clock,
          id: "observed-root",
          ...(diagnostics ? { diagnostics: true } : {}),
          inspect: (entry) => Effect.sync(() => {
            inspection.push([
              entry.type,
              entry.actorRef.id,
              "event" in entry ? entry.event.type : undefined,
              "snapshot" in entry ? entry.snapshot.status : undefined,
            ])
          }),
        })
        yield* actor.subscribe(({ status }) => Effect.sync(() => { snapshots.push(status) }))
        for (const payload of ["first payload", "second payload"]) {
          const work = { type: "WORK", payload }
          yield* actor.send(work)
        }
        const starting = yield* Effect.forkScoped(actor.start, { startImmediately: true })
        yield* Deferred.await(entered)
        yield* TestClock.adjust("5 millis")
        yield* Deferred.succeed(release, undefined)
        yield* Fiber.join(starting)
        yield* clock.increment(10)
        const persisted = yield* actor.getPersistedSnapshot

        if (diagnostics) {
          const before = yield* Metric.snapshot
          const other = yield* createActor(createMachine({}), { diagnostics: false })
          const otherChild = yield* createActor(makeActorLogic(counterMembers), { parent: other, diagnostics: true })
          yield* other.start
          yield* otherChild.start
          yield* otherChild.send({ type: "INC" })
          yield* other.stop
          assert.strictEqual((yield* otherChild.getSnapshot).status, "stopped")
          assert.deepStrictEqual(yield* Metric.snapshot, before)
        }

        yield* actor.stop
        yield* actor.stop
        yield* clock.increment(10)
        return { events, snapshots, inspection, cleanups, persisted, status: (yield* actor.getSnapshot).status }
      })

      const baseline = yield* run(false)
      assert.deepStrictEqual(yield* Metric.snapshot, [])
      const measured = yield* run(true)
      assert.deepStrictEqual(measured, baseline)
      assert.deepStrictEqual(measured.events, ["first payload", "second payload", "FIRST", "SECOND"])
      assert.deepStrictEqual(measured.cleanups, ["worker"])
      assert.strictEqual(measured.status, "stopped")

      const metrics = yield* Metric.snapshot
      const lifecycle = metrics.flatMap(({ id, type, attributes, state }) =>
        type === "Counter" && id === "xstate.actor.lifecycle" && "incremental" in state
          ? [[attributes, state.count]]
          : [])
      assert.deepStrictEqual(lifecycle, [
        [{ phase: "created" }, 2],
        [{ phase: "terminated" }, 2],
      ])
      const histograms = metrics.flatMap(({ id, type, attributes, state }) =>
        type === "Histogram" && "buckets" in state ? [{ id, attributes, state }] : [])
      const duration = histograms.find(({ id }) => id === "xstate.actor.macrostep_duration")
      const mailbox = histograms.find(({ id }) => id === "xstate.actor.mailbox_depth")
      const timers = histograms.find(({ id }) => id === "xstate.system.pending_timers")
      assert.deepStrictEqual(duration?.attributes, { time_unit: "milliseconds" })
      assert.strictEqual(duration?.state.count, 4)
      assert.strictEqual(duration?.state.max, 5)
      assert.deepStrictEqual(mailbox?.attributes ?? {}, {})
      assert.strictEqual(mailbox?.state.count, 4)
      assert.isAbove(mailbox?.state.max ?? 0, 0)
      assert.strictEqual(mailbox?.state.min, 0)
      assert.deepStrictEqual(timers?.attributes ?? {}, {})
      assert.strictEqual(timers?.state.count, 6)
      assert.strictEqual(timers?.state.max, 3)
      assert.strictEqual(timers?.state.min, 0)
    }).pipe(Effect.provide(Context.make(Metric.MetricRegistry, new Map()).pipe(
      Context.add(Metric.CurrentMetricAttributes, { actorId: "caller", sessionId: "private", detail: "payload" })
    )))
  )

  it.effect("[COV-1] diagnostics preserve the cleanup cause and terminal state if telemetry sinks defect", () =>
    Effect.forEach([false, true], (breakRegistry) => {
      const defect = { privateCleanupDetail: "sentinel" }
      const reports: Array<Cause.Cause<unknown>> = []
      const debug: Array<unknown> = []
      const registry: Metric.MetricRegistry = new Map()
      let registryAttempts = 0
      if (breakRegistry) {
        registry.get = () => {
          registryAttempts++
          throw new Error("metric registry defect")
        }
      }

      return Effect.gen(function* () {
        const clock = new SimulatedClock()
        const machine = createMachine({ initial: "waiting", states: { waiting: { after: { 10: "ready" } }, ready: {} } })
        const parent = yield* createActor(machine, { clock, diagnostics: true })
        const child = yield* createActor(makeActorLogic<CountSnapshot, Inc, unknown>({
          ...counterMembers,
          start: () => Effect.addFinalizer(() => Effect.die(defect)),
          transition: (snapshot) => Effect.succeed({ ...snapshot, status: "done" }),
        }), { id: "worker", parent, diagnostics: false })
        yield* parent.start
        yield* child.start
        yield* clock.increment(10)
        yield* child.send({ type: "INC" })
        assert.strictEqual((yield* parent.getSnapshot).value, "ready")
        assert.deepStrictEqual((yield* Stream.runCollect(child.changes)).map(({ status }) => status), ["done"])
        yield* parent.stop
        assert.strictEqual((yield* parent.getSnapshot).status, "stopped")
        assert.deepStrictEqual(reports.map(Cause.squash), [defect])
        assert.deepStrictEqual(debug, [{
          message: [{
            type: "xstate.diagnostics.cleanup",
            actorId: "worker",
            sessionId: child.sessionId,
            reasons: 1,
          }],
          reasons: [],
          annotations: {},
          spans: [],
        }])

        if (breakRegistry) {
          assert.isAbove(registryAttempts, 0)
        } else {
          const metrics = yield* Metric.snapshot
          const failure = metrics.find((metric) => metric.type === "Counter" && metric.id === "xstate.actor.cleanup_failures")
          assert.deepStrictEqual(failure?.attributes ?? {}, {})
          const state = failure?.state
          assert.strictEqual(state && "incremental" in state ? state.count : undefined, 1)
        }
      }).pipe(
        Effect.annotateLogs("cleanup", defect),
        Effect.withLogSpan("private span"),
        Effect.provide(Context.make(Metric.MetricRegistry, registry).pipe(
          Context.add(References.MinimumLogLevel, "Debug")
        )),
        Effect.provide(Logger.layer([Logger.make((entry) => {
          if (entry.logLevel === "Debug") {
            debug.push({
              message: entry.message,
              reasons: entry.cause.reasons,
              annotations: entry.fiber.getRef(References.CurrentLogAnnotations),
              spans: entry.fiber.getRef(References.CurrentLogSpans),
            })
            throw new Error("diagnostics logger defect")
          }
          if (entry.cause.reasons.some((reason) => Cause.isDieReason(reason) && reason.defect === defect)) {
            reports.push(entry.cause)
          }
        })])),
      )
    }, { discard: true })
  )
})

describe("COV-1 diagnostics ownership and sample points", () => {
  it.effect("[COV-1] a root stopped before startup records both lifecycle counters in its construction registry", () =>
    Effect.gen(function* () {
      const construction = new Map()
      const stopping = new Map()
      const actor = yield* Effect.provideService(
        createActor(createMachine({}), { diagnostics: true }),
        Metric.MetricRegistry,
        construction
      )
      yield* Effect.provideService(actor.stop, Metric.MetricRegistry, stopping)

      const metrics = yield* Effect.provideService(Metric.snapshot, Metric.MetricRegistry, construction)
      assert.deepStrictEqual(metrics.flatMap(({ id, attributes, state }) =>
        id === "xstate.actor.lifecycle" && "incremental" in state ? [[attributes, state.count]] : []), [
        [{ phase: "created" }, 1],
        [{ phase: "terminated" }, 1],
      ])
      assert.deepStrictEqual(yield* Effect.provideService(Metric.snapshot, Metric.MetricRegistry, stopping), [])
    })
  )

  it.effect("[COV-1] optional cleanup reports match the failed lifetime closes without changing their causes", () =>
    Effect.forEach(["propagated", "independent", "reused", "invoked"], (variant) => {
      const invoked = variant === "invoked"
      const reused = variant === "reused" || invoked
      const childDefect = new Error("child cleanup")
      const parentDefect = reused ? childDefect : new Error("independent parent cleanup")
      const siblingDefect = new Error("sibling cleanup")
      const childFailure = Effect.die(childDefect)
      const parentFailure = reused ? childFailure : Effect.die(parentDefect)
      const reports: Array<{ readonly actorId: unknown; readonly reasons: unknown }> = []
      const causes: Array<Cause.Cause<unknown>> = []

      return Effect.gen(function* () {
        const owner = yield* Scope.fork(yield* Effect.scope)
        const options = { id: "parent", diagnostics: true }
        const install = Effect.addFinalizer(() => childFailure)
        const parent = invoked
          ? yield* Scope.provide(createActor(createMachine({
            entry: () => install,
            invoke: { id: "worker", src: fromEffect(() => Effect.andThen(install, Effect.never)) },
          }), options), owner)
          : yield* Scope.provide(createActor(makeActorLogic({
            ...counterMembers,
            start: () => variant === "propagated" ? Effect.void : Effect.addFinalizer(() => parentFailure),
          }), options), owner)
        yield* parent.start
        const children = [{ id: invoked ? "worker" : "child", defect: childDefect, failure: childFailure }]
        if (variant === "independent") {
          children.push({ id: "sibling", defect: siblingDefect, failure: Effect.die(siblingDefect) })
        }
        if (!invoked) {
          for (const { id, failure } of children) {
            const child = yield* createActor(makeActorLogic({
              ...counterMembers,
              start: () => Effect.addFinalizer(() => failure),
            }), { id, parent })
            yield* child.start
          }
        }
        const closed = yield* Effect.exit(Scope.close(owner, Exit.void))
        if (!Exit.isFailure(closed)) return assert.fail("expected the original cleanup cause")
        const defects = children.map(({ defect }) => defect)
        if (variant !== "propagated") defects.push(parentDefect)
        const { reasons } = closed.cause
        assert.lengthOf(reasons, defects.length)
        assert.sameMembers(reasons.flatMap((reason) => Cause.isDieReason(reason) ? [reason.defect] : []), defects)
        if (reused) assert.strictEqual(reasons[0], reasons[1])
        assert.strictEqual((yield* parent.getSnapshot).status, "stopped")

        const metrics = yield* Metric.snapshot
        const cleanup = metrics.find(({ id }) => id === "xstate.actor.cleanup_failures")?.state
        assert.strictEqual(cleanup && "incremental" in cleanup ? cleanup.count : undefined, causes.length)
        assert.deepStrictEqual(reports.map(({ reasons }) => reasons), causes.map((cause) => cause.reasons.length))
        assert.sameDeepMembers(reports, [
          ...children.map(({ id }) => ({ actorId: id, reasons: 1 })),
          { actorId: "parent", reasons: invoked ? 1 : defects.length },
        ])
      }).pipe(
        Effect.provide(Context.make(Metric.MetricRegistry, new Map()).pipe(
          Context.add(References.MinimumLogLevel, "Debug")
        )),
        Effect.provide(Logger.layer([Logger.make(({ logLevel, message, cause }) => {
          if (logLevel === "Error" && cause.reasons.some(Cause.isDieReason)) causes.push(cause)
          if (logLevel !== "Debug" || !Array.isArray(message)) return
          for (const entry of message) {
            if (Predicate.hasProperty(entry, "actorId") && Predicate.hasProperty(entry, "reasons")) {
              reports.push({ actorId: entry.actorId, reasons: entry.reasons })
            }
          }
        })])),
      )
    }, { discard: true })
  )

  it.effect("[COV-1] a fired timer records removal before delivery schedules its replacement", () =>
    Effect.gen(function* () {
      const clock = new SimulatedClock()
      const actor = yield* createActor(createMachine({
        entry: raise({ type: "TICK" }, { delay: 25, id: "first" }),
        on: { TICK: { actions: raise({ type: "NEXT" }, { delay: 50, id: "second" }) } },
      }), { clock, diagnostics: true })
      yield* actor.start
      yield* clock.increment(25)

      const pending = (yield* Metric.snapshot).find(({ id }) => id === "xstate.system.pending_timers")
      if (!pending || !("buckets" in pending.state)) return assert.fail("expected the pending timer histogram")
      assert.include(pending.state, { count: 3, min: 0, sum: 2 })
      assert.deepStrictEqual(Object.values((yield* actor.system.getSnapshot)._scheduledEvents).map(({ id }) => id), ["second"])
    }).pipe(Effect.provideService(Metric.MetricRegistry, new Map()))
  )

  it.effect("[COV-1] an overdue restored timer records its direct delivery with no pending entry", () =>
    Effect.gen(function* () {
      const clock = new SimulatedClock()
      let deliveries = 0
      const machine = createMachine({
        entry: raise({ type: "TICK" }, { delay: 25, id: "first" }),
        on: { TICK: { actions: () => Effect.sync(() => { deliveries++ }) } },
      })
      const initial = yield* createActor(machine, { clock })
      yield* initial.start
      const snapshot = yield* initial.getPersistedSnapshot
      yield* initial.stop
      yield* clock.increment(26)
      const restored = yield* createActor(machine, { clock, snapshot, diagnostics: true })
      yield* restored.start

      assert.strictEqual(deliveries, 1)
      const pending = (yield* Metric.snapshot).find(({ id }) => id === "xstate.system.pending_timers")
      if (!pending || !("buckets" in pending.state)) return assert.fail("expected the pending timer histogram")
      assert.include(pending.state, { count: 1, min: 0, max: 0 })
      assert.deepStrictEqual((yield* restored.system.getSnapshot)._scheduledEvents, {})
    }).pipe(Effect.provideService(Metric.MetricRegistry, new Map()))
  )
})
