---
title: Effect v4 feature alignment
doc-type: reference
---

# Effect v4 feature alignment

> **TL;DR:** Keep the scoped actor tree and the ordered mailbox. Fix the startup handoff and the
> termination signals first (P1). Then end emissions with `PubSub.end` and check timer ownership
> (P2). Do not start all children in parallel: that changes observable XState behaviour.

Keep the scoped actor tree and the ordered mailbox. Fix the startup and termination gaps
before changing how the port spawns actors. The port already runs sibling actor work
concurrently. Starting all children in parallel would change observable XState behaviour.

This audit covers the published core at commit `63d6492d` on 17 November 2026. It uses
XState 5.33.2, the port's development version of Effect 4.1.4, and its declared peer floor
of Effect 4.0.0. The feature reference covers the parts of Effect that can affect this
port, from the statechart engine to the integration boundaries. See the
[package manifest](../../package.json), [Effect v4 API index](https://effect.website/docs/v4/api/),
and [port differences](../explanation/differences-from-xstate.md).

| Priority | Recommendation | Acceptance condition |
| --- | --- | --- |
| P1 | Make the startup handoff atomic. | Interrupt a caller during startup. The actor must either finish starting and process a send or reach a terminal state and release the send. |
| P1 | Always complete the termination signals. | A defective finalizer cannot strand an observer, a waiting send, or a parent that stops a child. Report the cleanup cause. |
| P2 | Use `PubSub.end` for emissions. | An existing reader drains buffered events in order. A late reader ends immediately. A later publish fails to enqueue. |
| P2 | Check timer ownership and foreign callback boundaries. | Preserve XState timing, duplicate-ID delivery, callback order, and cleanup during races. |
| P3 | Measure queue growth and add optional diagnostics. | Keep existing API semantics. Use measurements to select each change. |

## Spawn, invoke, and concurrency

### Where the fibers are

| Entry point | What the port does | Recommended alignment |
| --- | --- | --- |
| `spawn` in initial context or `assign` | It returns a reference immediately and buffers the creation request. The flush builds children in request order. | Keep synchronous reference allocation and sequential build. Child IDs, input evaluation, and registry effects have an order. [Spawn session](../../src/spawn.ts#L301) |
| `spawnChild` | The action builds the child and records it in the parent's next snapshot. The parent queues `child.start` for the update, or for the parent's first start during initialization. | Keep the deferred start. A later action may address or stop the child in the same macrostep. [Action execution](../../src/stateUtils.ts#L2396), [deferred start](../../src/Actor.ts#L2015) |
| `invoke` | State entry builds a child through the same action path. State exit stops that invocation. An invocation gains a new actor lifetime on re-entry. | Keep state entry and exit as the lifecycle boundary. The invocation already gets an actor scope. A separate scope per active state needs a separate resource use case. [Invoke entry and exit](../../src/stateUtils.ts#L1462), [XState invoke](https://stately.ai/docs/xstate/v5/invoke) |
| `createActor(..., { parent })`, restore, and `Actor.createSpawnFunction` | A live parent owns the child's scope. The explicit spawn helper builds and starts immediately. Restore rebuilds children and defers their start to the machine. The low-level builder uses the caller's scope when a supplied parent has already closed. | Test these paths separately. Preserve inherited services, registry rules, validation, child start order, and the closed-parent fallback. [Scope ownership](../../src/Actor.ts#L1055), [restore](../../src/Actor.ts#L2025), [explicit helper](../../src/Actor.ts#L2337) |
| Work inside each actor | Each started actor forks one mailbox consumer into its lifetime. The Effect, Promise, and Stream adapters fork work into the actor scope. Scoped observers use the subscriber's scope. | Keep the distinction between the actor mailbox, the actor's work, and subscriptions. Use independent fibers inside actor logic when the work can overlap. [Mailbox fork](../../src/Actor.ts#L1796), [Effect adapter](../../src/actors/fromEffect.ts#L165), [subscriber fork](../../src/Actor.ts#L1466) |

A probe started two invoked `fromEffect` actors. Both reached their own latch before either
could finish. One state exit then ran both finalizers. Sequential calls to `child.start`
therefore preserve the observable start order while the child work overlaps. XState
also distinguishes the lifetime of a spawned actor from that of an invocation.
[XState spawn](https://stately.ai/docs/xstate/v5/spawn), [Effect fibers](https://effect.website/docs/v4/concurrency/fibers)

### Which fork to use

| Effect v4 feature | Use in this port |
| --- | --- |
| `Effect.forkChild` | Use for work that must end with the calling fiber. Use it in tests that interrupt the caller, or for bounded helper work inside an operation. An actor may outlive the fiber that calls `start`. |
| `Effect.forkIn` and `Effect.forkScoped` | Use `forkIn` when the owner scope is explicit. Use `forkScoped` when the current scope owns the work. The port uses these choices for the mailbox and adapter work. Preserve `startImmediately` where the synchronous prefix affects delivery order. |
| `Effect.forkDetach` | Reserve detached work for an application-level owner with an explicit shutdown policy. Actor, timer, and adapter work already have a scope. |
| `FiberHandle`, `FiberSet`, and `FiberMap` | Use a handle for one worker, a set for unnamed concurrent work, or a map for work addressed by key. Evaluate a handle for the mailbox after the startup fix. Evaluate a set for foreign callback fibers after proving equivalent re-entry. Keep actor references and persistence metadata in the actor registry. |
| `Effect.all`, `Effect.forEach`, and `Semaphore` | Put explicit, bounded concurrency around independent I/O inside actor logic. Use a shared permit limit when multiple actors use one constrained service. Keep the macrostep, deferred starts, guards, exit actions, and entry actions in document order. |

`FiberMap` replaces the existing fiber for a key by interrupting it. XState permits
two scheduled sends with the same ID to fire, and the existing suite checks that cancellation
can stop the latest one. The port also has separate actor and session identifiers.
Use a unique token if a fiber collection tracks physical timer work. Keep the logical timer
index and its compatibility rules separate. [FiberMap reference](https://effect.website/docs/v4/api/effect/FiberMap),
[pinned XState scheduler](https://github.com/statelyai/xstate/blob/xstate@5.33.2/packages/core/src/system.ts),
[duplicate-ID test](../../test/verify/verify-xstate-5-33-2-port-A4.spec.ts)

An XState parallel state selects transitions in multiple regions of one macrostep. The
actor still applies the selected actions in order and publishes at the macrostep boundary.
Apply concurrency inside independent invoked effects or streams. Preserve the order of
guard calls, raised events, registration, failure, and snapshot publication.
[Parallel region selection](../../src/stateUtils.ts#L1927),
[macrostep processing](../../src/stateUtils.ts#L2934),
[XState transitions](https://stately.ai/docs/xstate/v5/transitions)

## Lifecycle findings

### P1. Make startup safe under interruption

`start` changes the status to running before it registers the actor, runs user startup
logic, and forks the mailbox. The startup logic runs in the caller's fiber with the actor's
scope and captured services. If the caller interrupts during startup, a second `start`
can return without a mailbox to process events. The probe paused custom `logic.start` on
`Effect.never`, interrupted its caller after a latch, and called `start` again. The second
call returned, an external send timed out, and the snapshot context stayed at zero.
[Start claim](../../src/Actor.ts#L1675), [logic start](../../src/Actor.ts#L1738),
[mailbox handoff](../../src/Actor.ts#L1796)

Prefer a single actor-owned startup operation with a `Deferred` for its outcome. Use
`Effect.uninterruptibleMask` only for the claim, installation, and cleanup registration.
Keep custom startup and caller waits interruptible. When the owner closes, cancel the
startup work and release the waiters. Preserve the initial update, deferred child starts,
pre-start messages, and the external startup barrier. Keep the non-waiting path for calls
from actor processing. Use a `FiberHandle` only if it preserves this complete protocol.
[Effect interruption and resource APIs](https://effect.website/docs/v4/api/effect/Effect),
[existing concurrency tests](../../test/verify/verify-xstate-5-33-2-port-CONC-2.spec.ts)

Use latches to test interruption after the start claim, during custom startup, and during
the handoff to the mailbox. Race a second start, a send, an explicit stop, and owner-scope
closure at those points. Check that the actor starts at most once, that it unregisters
when terminal, and that its children release their resources.

### P1. Complete termination after cleanup defects

`finish` claims termination, cancels timers, unregisters the actor, and closes its
lifetime. It publishes the terminal stream items and releases the waiters after
`Scope.close` succeeds. A custom Effect finalizer can die during that close. In a probe,
`actor.stop` returned, but a late reader of `actor.changes` had no terminal item and timed
out. The skipped termination steps also release sends and signal child stop.
The callback and Observable adapters already isolate their own cleanup defects.
[Termination sequence](../../src/Actor.ts#L1386), [callback cleanup](../../src/actors/fromCallback.ts#L155),
[Observable cleanup](../../src/actors/fromObservable.ts#L237),
[Effect Scope](https://effect.website/docs/v4/api/effect/Scope)

Put terminal publication and waiter release on an `Effect.onExit` path that runs even if
cleanup fails. Keep the terminal snapshot and existing actor error payload. Preserve the
full cleanup `Cause` for reporting. Keep the order between cleanup and the terminal
notification. Delay reconstruction of the scope tree or changes to finalizer concurrency
until tests show a need.
[Failure model](../explanation/failure-model.md), [Effect Cause](https://effect.website/docs/v4/api/effect/Cause)

Cover root stop, state exit, completion, error, and scope closure. Include a child with a
defective finalizer, early and late stream readers, and a pending send. Verify finalizers
run once, all waiters return, and the original failure remains observable. A finalizer
that never returns needs a resource policy in its owning adapter. Preserve the external
stop contract that waits for cleanup.

## Effect v4 reference and recommendations

### Resources and shared state

| Feature | Current use and recommendation |
| --- | --- |
| `Scope.fork`, `Scope.close`, `acquireRelease`, `acquireUseRelease` | Actor ownership is a scope tree. Callback and Observable subscriptions use scoped acquisition. Abort listeners use bracketed acquisition. Keep sequential cleanup for statechart lifetimes. Use parallel finalizers only for independent resources with no ordering requirement. [Actor lifetime](../../src/Actor.ts#L1058), [abort listener](../../src/testing/waitFor.ts#L71), [Scope](https://effect.website/docs/v4/api/effect/Scope) |
| `Ref`, `MutableRef`, `SynchronizedRef` | Keep `Ref.modify` for registry updates and claims. `MutableRef` fits synchronous JavaScript callbacks that cannot yield. Consider `SynchronizedRef` only for a small effectful update that must serialize. Holding a lock across a send, listener, finalizer, or user action can deadlock re-entry. [Registry](../../src/ActorSystem.ts#L475), [outbox](../../src/internal/outbox.ts#L70), [SynchronizedRef](https://effect.website/docs/v4/api/effect/SynchronizedRef) |
| `Deferred`, `Latch`, `Fiber.await`, `Fiber.join` | Keep `Deferred` for one result or acknowledgement. Use test latches to control interleavings. Use `await` where the caller needs the full `Exit`, and `join` where it needs the success or failure of the worker. The port already uses these distinctions. [Send acknowledgement](../../src/Actor.ts#L1271), [reducer join](../../src/actors/fromTransition.ts#L247), [Deferred](https://effect.website/docs/v4/api/effect/Deferred) |
| `Effect.tx`, `TxRef`, `TxQueue`, `TxPubSub` | Keep the existing single-value registry and mailbox. Consider a transaction only if several independently owned cells must commit together. A transaction can repeat its work on conflict. Keep inspection, timer creation, actor starts, and other observable effects outside that work. [TxRef](https://effect.website/docs/v4/api/effect/TxRef), [TxQueue](https://effect.website/docs/v4/api/effect/TxQueue) |
| `ScopedRef`, `RcRef`, `RcMap`, and scoped caches | Use these in an application layer that shares or replaces resources such as clients. An actor lifetime still belongs to its parent or caller. Keep the root actor system private to each root. [Actor system creation](../../src/Actor.ts#L1081), [ScopedRef](https://effect.website/docs/v4/api/effect/ScopedRef), [RcMap](https://effect.website/docs/v4/api/effect/RcMap) |

### Mailboxes, snapshots, and streams

| Feature | Current use and recommendation |
| --- | --- |
| `Queue.unbounded`, `Queue.bounded`, dropping and sliding queues | Keep the default unbounded FIFO and one consumer per actor. An external send waits for its macrostep. Internal sends enqueue without waiting. A bounded blocking send can deadlock an actor cycle. Dropping or sliding can lose a required statechart event. If needed, design opt-in admission at an external producer and keep lifecycle delivery separate. [Send paths](../../src/Actor.ts#L1235), [mailbox loop](../../src/Actor.ts#L2219), [Queue](https://effect.website/docs/v4/api/effect/Queue) |
| `SubscriptionRef` and replay | Keep the held snapshot separate from the published stream item. The engine holds a snapshot before the deferred effects and publishes after them. `SubscriptionRef.changes` already emits the current value. Preserve the port's different contracts for a raw snapshot reference, `actor.changes`, and `subscribe`. [Hold and publish](../../src/Actor.ts#L1325), [ActorRef stream adapter](../../src/ActorRef.ts#L369), [SubscriptionRef](https://effect.website/docs/v4/api/effect/SubscriptionRef) |
| `PubSub.end` and `PubSub.shutdown` | Replace the emissions end flag plus terminal publish with `PubSub.end(bus, Option.none())`. Keep the consumer's sentinel check. `end` drains the buffer for current subscribers, supplies the terminal marker to later subscribers, and rejects later publishes. `shutdown` interrupts subscribers. A prototype checked the proposed sequence with Effect 4.0.0 and 4.1.4. [Current emissions](../../src/Actor.ts#L2130), [PubSub implementation at 4.1.4](https://github.com/Effect-TS/effect/blob/289a53f7b1fc40049219c6e69022db2fb859c356/packages/effect/src/PubSub.ts#L834) |
| `Stream.callback`, `Stream.fromQueue`, `Stream.fromPubSub` | Keep `fromStream` as the native adapter. Use `Stream.callback` when a new input source has a clear queue and release policy. Prototype before refactoring Observable or Callback compatibility. Preserve synchronous bursts during registration, terminal ordering, error values, re-entry, and release on stop. [Adapters](../../src/actors/fromObservable.ts#L237), [Stream](https://effect.website/docs/v4/api/effect/Stream) |
| `Channel`, `Sink`, and stream concurrency | Use `Stream.runForEach` for ordered input. Use explicit buffering or concurrency inside an application stream when its items can overlap. Keep lower-level `Channel` and `Sink` in stream adapters that need custom flow control or aggregation. [Stream runner](../../src/actors/fromObservable.ts#L400), [Channel](https://effect.website/docs/v4/api/effect/Channel), [Sink](https://effect.website/docs/v4/api/effect/Sink) |

Measure the mailbox, callback backlog, and slow readers independently. The send waiter
array copies on append and scans on removal. A set or a different ownership model may
help under high concurrency. Snapshot and emission backlogs depend on the slowest active
consumer. Measure send latency, pending entries, and retained memory with burst producers,
slow subscribers, and wide actor trees. Avoid adding a new concurrency primitive until
the benchmark identifies its role. [Send waiter tracking](../../src/Actor.ts#L1271),
[Stock PubSub policies](https://effect.website/docs/v4/api/effect/PubSub)

### Timers, retries, and cancellation

| Feature | Current use and recommendation |
| --- | --- |
| `Clock`, `Duration`, and `Effect.sleep` | Keep Effect Clock as the default time source. The scheduler uses scoped sleeping fibers. Keep the XState clock adapter and the deterministic `SimulatedClock` delivery barrier. Test delay ordering and persistence using both clocks. [Timer adapters](../../src/ActorSystem.ts#L179), [SimulatedClock](../../src/testing/SimulatedClock.ts#L341), [Clock](https://effect.website/docs/v4/api/effect/Clock) |
| `Fiber.interrupt` and `Scope` for cancel | Audit the interval between starting a timer and recording its cancellation handle. The timer callback removes metadata by logical key. Test a short or zero delay, callback dispatch racing cancellation, duplicate IDs, restore, and source stop. Decide any departure from upstream before using a generation check or changing which timer can fire. [Scheduler](../../src/ActorSystem.ts#L235), [restore tests](../../test/verify/verify-xstate-5-33-2-port-P4.spec.ts) |
| `Schedule`, `Effect.retry`, and `Effect.repeat` | Keep retry policy on the work through `fromEffectRetry`. Use `Schedule` to retry a safe operation, or repeat a heartbeat within the actor scope. The statechart still controls event IDs, delay cancellation, and retry states visible to the caller. [Effect retry adapter](../../src/actors/fromEffect.ts#L289), [Schedule](https://effect.website/docs/v4/api/effect/Schedule) |
| `Effect.raceFirst`, `timeoutOption`, and `timeoutOrElse` | Keep the explicit race in `waitFor` for its failure text, cancellation, and fast path. Keep the attempt deadline in `fromAgent`. It arbitrates with the delivery claim before interrupting the turn. A timeout around the whole send cannot enforce the same ordering. [waitFor](../../src/testing/waitFor.ts#L116), [agent deadline](../../src/actors/fromAgent.ts#L637), [Effect timeout APIs](https://effect.website/docs/v4/api/effect/Effect) |
| `uninterruptible` and `uninterruptibleMask` | Keep the commit and ownership handoffs protected. The current mailbox also protects the whole macrostep, including user effects. Show that this wait can delay stop when an action blocks. Put long, cancelable I/O in an invoked actor. Change the macrostep protection only after defining what partial action execution would mean. [Mailbox loop](../../src/Actor.ts#L2213), [run-to-completion](../explanation/event-processing.md) |

### Services, failures, and integration boundaries

| Feature | Current use and recommendation |
| --- | --- |
| `Effect<A, E, R>`, `Context.Service`, `Context.Reference`, `Layer` | Keep typed requirements and the captured context across starts and forks. The port uses services for `ActorScope`, `ActorSystem`, `Scheduler`, and `AgentTurn`. It uses references for fiber-local processing state. Build reusable application services once in a layer. Give each actor the correct scope and processing context. [Requirement inference](../../src/setup.ts#L233), [services explanation](../explanation/services-and-requirements.md), [Context](https://effect.website/docs/v4/api/effect/Context), [Layer](https://effect.website/docs/v4/api/effect/Layer) |
| `Effect.gen`, `Effect.fnUntraced`, and `Effect.fn` | Keep generators for ordered operations. Prefer `fnUntraced` when editing reusable hot-path handlers with generator bodies. Use named `fn` or a span at an operation boundary when it adds diagnostic value. Keep existing simple combinators. [Effect API](https://effect.website/docs/v4/api/effect/Effect) |
| `Exit`, `Cause`, `Result`, `Option`, and tagged errors | Keep typed validation errors and interrupt-only handling. Preserve the raw XState error payload when a failure reaches a snapshot or parent. Carry the full `Cause` until the reporting boundary. Investigate optional cause reporting for aggregate failures and defective finalizers. [Cause handling](../../src/Actor.ts#L2267), [internal reporting](../../src/internal/reportError.ts#L18), [Cause](https://effect.website/docs/v4/api/effect/Cause) |
| `Effect.tryPromise`, `Effect.callback`, and `AbortSignal` | Keep Promise, callback, and Observable bridges at their current boundaries. Evaluate using the `tryPromise` signal to simplify the Promise adapter. Preserve synchronous factory effects, raw rejection values, and stop-time abort before adopting it. Test a synchronous throw separately from a rejected Promise. [Promise adapter](../../src/actors/fromPromise.ts#L163), [callback adapter](../../src/actors/fromCallback.ts#L192), [Effect interop APIs](https://effect.website/docs/v4/api/effect/Effect) |
| `runForkWith`, `runSyncWith`, and `ManagedRuntime` | Audit the callback outbox and reducer bridges where native calls enter Effect. The reducer starts synchronous side effects immediately and joins their fibers before returning. `enqueueActions.check` requires a synchronous boolean. For the outbox, compare a scoped runner or queue against current re-entry and ordering before replacement. Use `ManagedRuntime` in an application host that owns and disposes its layers. [Outbox](../../src/internal/outbox.ts#L70), [reducer boundary](../../src/actors/fromTransition.ts#L201), [synchronous guard](../../src/actions/enqueueActions.ts#L275), [ManagedRuntime](https://effect.website/docs/v4/api/effect/ManagedRuntime) |

### Boundaries, diagnostics, and tests

| Feature | Current use and recommendation |
| --- | --- |
| `Schema` codecs and tagged errors | Keep `setupWithSchema` for event, context, input, and output checks. Keep wire codecs for persisted snapshots, child references, and scheduled events. Add golden restore fixtures when a format changes. Consider explicit format versions only when a migration needs them. Persist data and timer intent. Recreate the actor scopes and fibers on restore. [Schema setup](../../src/setup.ts#L1822), [persistence code](../../src/persistence.ts#L809), [Schema](https://effect.website/docs/v4/api/effect/Schema), [XState persistence](https://stately.ai/docs/xstate/v5/persistence) |
| `Logger`, `Metric`, spans, and `ErrorReporter` | Keep XState inspection as the compatibility surface. Offer optional Effect diagnostics for lifecycle, cleanup causes, queue pressure, and timer counts. Measure macrostep latency and use low-cardinality metric labels. Put actor or session IDs in logs or sampled spans. Avoid recording full event, context, or agent payloads by default. [Inspection dispatch](../../src/ActorSystem.ts#L399), [Metric](https://effect.website/docs/v4/api/effect/Metric), [ErrorReporter](https://effect.website/docs/v4/api/effect/ErrorReporter) |
| `@effect/vitest`, `TestClock`, `Deferred`, and `Arbitrary` | Keep real actor tests scoped and drive the default scheduler with `TestClock`. Use latches to guarantee an interleaving. Use `SimulatedClock` to test the XState clock contract. Extend existing seeded checks with generated lifecycle sequences when random coverage can find a distinct failure. Keep seed and trace for replay. [Test policy](../../../../docs/testing.md), [TestClock](https://effect.website/docs/v4/api/effect/testing/TestClock), [Arbitrary](https://effect.website/docs/v4/api/effect/Arbitrary) |
| Graph exploration and Effect tooling | Keep graph traversal in Effects with inert or scoped actor services. It already has a timeout and reads a defined projection of the snapshot. Benchmark before adding concurrency. Preserve path order, certificate hashes, and proof outcomes. Keep the strict Effect language-service gate and add peer-floor smoke checks if CI needs to enforce the range. [Explorer](../../src/graph/explore.ts#L344), [certificate](../../src/graph/settlement.ts#L863), [test and lint commands](../../../../docs/testing.md) |
| `Cache`, `RequestResolver`, and integration packages | Apply caching, request batching, transport, or storage in application services invoked by actors. Keep `effect/cluster`, workflow, SQL, HTTP, AI providers, and UI bindings outside the local core. A distributed or durable actor adapter needs its own ordering, delivery, and persistence contracts. [Effect package and module index](https://effect.website/docs/v4/api/) |

## Implementation and verification order

1. Add a startup interruption regression to the root coverage spec. Implement the actor-owned start handoff.
2. Add a defective finalizer regression in the same spec. Complete terminal publication and waiter release on every exit.
3. Replace the emissions termination flag with `PubSub.end`. Verify current and late readers, stop, done, and error.
4. Add timer and callback interleaving tests. Evaluate simpler ownership only where the tests identify a gap.
5. Measure queue pressure and stop latency. Use results to select performance work and optional instrumentation.

Use the existing COV specs for affected source folders. Run the corresponding actor,
spawn, invoke, clock, persistence, and ordering tests after a change. Run the package
check and coverage gate before shipping runtime changes. Verify a new API against both the
peer floor and the development version. Check the stability of each export against its
versioned source. [Test policy](../../../../docs/testing.md),
[Effect source at 4.0.0](https://github.com/Effect-TS/effect/tree/effect%404.0.0/packages/effect/src),
[Effect source at 4.1.4](https://github.com/Effect-TS/effect/tree/effect%404.1.4/packages/effect/src),
[Effect 4.1 release notes](https://effect.website/blog/releases/effect/41)

### Audit evidence

| Check | Result |
| --- | --- |
| `pnpm test` in the core package | 3,889 tests passed in 160 files with Effect 4.1.4. This includes the XState 5.33.2 rewrites, lifecycle checks, and agent settlement checks. |
| TypeScript build and peer floor | The source built with Effect 4.1.4. A temporary copy of the source passed the build type check with Effect 4.0.0. |
| Targeted runtime probes | Two invoked children overlapped before state exit. Interrupting custom startup stranded a later send. A defective finalizer left a late snapshot stream open. The probes gave the same results on both Effect versions. |
| `PubSub.end` prototype | Prior events drained in order. A late subscriber ended without an event. A later publish returned `false`. This passed on both Effect versions. |

The probes used the compiled source in temporary directories. Treat the scheduler and
outbox items as investigation targets. Performance recommendations depend on benchmarks.
