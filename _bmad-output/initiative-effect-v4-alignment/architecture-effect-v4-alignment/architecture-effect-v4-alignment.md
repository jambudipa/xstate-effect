---
name: Effect v4 alignment
type: architecture-spine
purpose: build-substrate
altitude: initiative
paradigm: scoped actor model
scope: Published core actor lifecycles, delivery, adapters, services and verification
status: final
created: 2026-11-17
updated: 2026-11-20
binds: [R1-R48]
sources: [_bmad-output/initiative-effect-v4-alignment/initiative-effect-v4-alignment.md, packages/core/docs/reference/effect-v4-feature-alignment.md, packages/core/docs/explanation/differences-from-xstate.md, packages/core/package.json]
---

# Architecture Spine — Effect v4 alignment

## Design Paradigm

The core implements a scoped actor model. An actor serializes its statechart work through one mailbox. Effect scopes own actors and their resources.

```mermaid
flowchart TD
  App[Application services and owner scope] --> Root[Root actor and private system]
  Root --> Child[Child actor scope]
  Root --> Mailbox[Ordered mailbox]
  Child --> Adapter[Scoped adapter work]
  Subscriber[Subscriber scope] --> Observer[Observation fiber]
  Observer --> Root
```

## Invariants & Rules

### AD-1 — Scope ownership [ADOPTED]

- **Binds:** actor lifecycles, invocation, restore, adapters and observation.
- **Prevents:** actor work escaping its owner or a subscription being owned by the actor.
- **Rule:** A live parent owns each child scope; otherwise the creating caller scope owns the actor. Each actor owns its mailbox and adapter work. The root system scope owns default timer fibers; the scheduler indexes cancellation by source actor. The subscriber scope owns observation fibers. Preserve the documented closed-parent fallback.

### AD-2 — Startup handoff [ADOPTED]

- **Binds:** actor startup, stop, send, restore and child starts.
- **Prevents:** a running actor without a mailbox or startup waiters stranded by owner closure.
- **Rule:** One actor-owned startup operation shares one outcome. Protect claim, installation and cleanup registration; keep user startup and caller waits interruptible. If stop or owner closure claims termination before handoff, cancel startup, release its waiters and prevent later registration, update or mailbox installation. If handoff wins, termination stops the installed worker. Preserve the external startup barrier, pre-start messages and non-waiting re-entrant actor-processing path.
- **Scheduler decision:** Each actor uses its own Effect scheduler for startup and mailbox event processing. Its execution mode matches the scheduler present at actor creation. This keeps synchronous runtimes free from asynchronous scheduler timers while allowing actor work to outlive a creator or caller scheduler that stops accepting tasks. Internal installation and recovery retain the actor's mode with independent scheduler instances. A custom scheduler supplied at creation or start does not control those fibers. Initial snapshot creation still runs in the creator context, and an explicit stop transition can run in the stopping context. Capture application services from creation for later actor work. The actor system's clock still controls delayed events.

### AD-3 — Termination signals [ADOPTED]

- **Binds:** actor stop, completion, error, scope closure and child stop.
- **Prevents:** cleanup defects stranding readers, sends or parents, or replacing the original actor error.
- **Rule:** Claim termination once. Complete cleanup before terminal publication and waiter release, including when cleanup defects. Report the full cleanup cause through the existing Effect error-reporting boundary even when optional diagnostics are disabled. Isolate reporter defects so they cannot prevent signals. Streams and parent notification observe the same terminal outcome. External stop waits for cleanup and termination; finalizer re-entry must not await itself.
- **Initial done snapshot:** A reader of `changes` can see an actor's initial done snapshot before cleanup, even before startup. Only actor-driven completion of that stream waits for cleanup. The owner selected this timing on 20 November 2026 in the [handover](../handover.md).
- **Stream waits in finalizers:** A finalizer must return independently of stream termination when that termination waits for the finalizer. Read the needed snapshot directly, or collect the needed events outside that cleanup dependency. Keep the same cleanup barrier for external readers.
- **Stop waits in finalizers:** The runtime recognizes a tracked cleanup fiber, including a child cleanup that its parent waits for. A parallel application scope can run finalizers in separate fibers. Use a supervised `makeStopRequest` in a finalizer that cannot join stop safely. Await request acceptance only.

### AD-4 — Macrostep and child order [ADOPTED]

- **Binds:** spawn, invoke, action execution and parallel regions.
- **Prevents:** observable reordering of registration, actions, guards, raised events and snapshots.
- **Rule:** One consumer protects each macrostep from interruption and applies it in document order. On success, it holds the next snapshot, runs deferred work, publishes and then acknowledges external delivery. On failed computation, it discards deferred work and follows the actor failure path without publishing a success snapshot. Allocate spawn references synchronously; build children and run deferred child starts in request order. Independent actor work may overlap after its ordered start.

### AD-5 — Delivery and observation [ADOPTED]

- **Binds:** mailboxes, acknowledgements, snapshots, subscriptions and emissions.
- **Prevents:** actor-cycle deadlocks, lost required events and replay drift.
- **Rule:** Keep an unbounded FIFO for required actor events. An external send to a running actor waits until its macrostep commits or termination drops its event and releases its waiter; an internal send enqueues without waiting. Pre-start sends enqueue and return. A send discarded after termination returns without waiting. Preserve the held-snapshot, changes, subscribe and emissions contracts: changes completes on stop or done and fails with the actor error; emissions drains buffered items and completes on stop, done or error, including for late readers.

### AD-6 — Timer identity [ADOPTED]

- **Binds:** scheduling, cancellation, restoration and clock adapters.
- **Prevents:** replacement of a logical timer discarding an earlier permitted delivery.
- **Rule:** The default timer fiber belongs to the root system scope, and scheduler cancellation is indexed by the source actor. Keep logical timer IDs and physical timer handles distinct when necessary. Preserve duplicate-ID delivery, latest-ID cancellation, clock order and the simulated delivery barrier. Change physical ownership only after the timer race checks justify it.

### AD-7 — Core and application boundaries [ADOPTED]

- **Binds:** services, adapters, failures, persistence and application integrations.
- **Prevents:** lost service requirements, rewritten XState error payloads and persistence drift.
- **Rule:** Carry typed requirements and captured services through actor work. Preserve raw actor error payloads and existing schema codecs. Keep transport, storage, distributed execution and application runtime ownership outside this local core unless a separate contract defines them.

### AD-8 — Compatibility [ADOPTED]

- **Binds:** all epics and public behavior.
- **Prevents:** an undocumented API, persistence, XState or Effect peer-range change.
- **Rule:** Preserve the public API, persisted snapshots and documented XState differences. Record a proposed contract change before implementation. Check each new Effect API against 4.0.0 and 4.1.4; keep the development pin and lockfile unless a separate change is justified.

### AD-9 — Diagnostics and performance [ADOPTED]

- **Binds:** logging, inspection, metrics, queue pressure and latency.
- **Prevents:** changed execution semantics, high-cardinality metrics and payload disclosure by default.
- **Rule:** Preserve XState inspection. Make Effect diagnostics optional and behavior-preserving. Use low-cardinality metric labels and omit event, context and agent payloads by default. Optional diagnostics must not add a required Effect service or change behavior when disabled. One diagnostics story chooses the shared activation boundary before optional instrumentation is added; record any proposed public contract change first. Measure queue pressure and stop latency before choosing performance changes.

### AD-10 — Verification [ADOPTED]

- **Binds:** implementation and epic closure.
- **Prevents:** a focused test standing in for the full compatibility and settlement gates.
- **Rule:** Put regressions in the existing coverage spec for each changed source folder. Control interleavings with clocks and latches. Run relevant XState conformance checks, isolated peer-floor checks, `pnpm check` and `pnpm test:coverage` before completion.

### AD-11 — Opt-in startup cleanup order [PROPOSED]

- **Binds:** custom actor logic and actor startup termination.
- **Reason:** A startup interruption finalizer can depend on an actor-scope resource finalizer. Effect does not reveal whether an external release will arrive, so the actor cannot infer when to change the order safely.
- **Proposed contract:** Add an optional resource-first policy to actor logic. The default retains the existing startup-finalizer, stop-transition and resource-finalizer order. Logic that opts in can close actor resources before startup interruption cleanup finishes. External waiters still wait for both. The option must work for spawned and invoked actors, preserve existing APIs by default, and retain scope ownership and failure reporting.
- **Transition boundary:** An opted-in stop transition must tolerate its actor resources closing while it runs. This allows resource cleanup to unblock startup cleanup that the transition awaits. The actor still completes any earlier macrostep before the stop transition.
- **Self-interruption boundary:** A self-interruption handler that waits for resource cleanup must close a closeable child resource scope before it waits. The provided actor scope is not itself publicly closeable. The actor cannot observe the dependency through the supported Effect API while the handler is pending.
- **Source:** The user directed, "Full fidelity. do whatever is best for the cleanest architecture," after the cleanup trade-off was presented. This is an additive public API change; the startup plan records the tests and remaining limitation.

### AD-12 — Opt-in owner close request [PROPOSED]

- **Binds:** custom startup that must request closure of its actor's owner scope.
- **Rule:** `makeOwnerCloseRequest` creates a worker in an explicitly owned supervisor scope. Startup can request the close without joining it. The acknowledgement confirms acceptance; the worker's completion reports its own close attempt and says whether it claimed the owner. An independently winning close retains its own outcome. Existing unmarked closes keep their behavior.
- **Ownership boundary:** If the supervisor is the owner or its descendant, every scope between them must use sequential closure. The constructor rejects a parallel path with `Errors.OwnerCloseSupervisorError`. Effect 4.0.0 can otherwise make the close worker wait for itself. A parallel owner can use its parent or another independently owned supervisor. The application must not add a separate cycle in which owner cleanup waits for that supervisor to close.
- **Scheduler boundary:** The worker uses an independent Effect scheduler with the supervisor creator's execution mode. It preserves application services captured by scope finalizers and remains owned when its creator's scheduler stops.
- **Actor context boundary:** A worker keeps inherited actor identities only when that actor's lifetime contains its supervisor. Updated copies share that lifetime through a non-enumerable registered symbol. A worker identifies its own fiber and supervisor to the actor, so an independent fork cannot claim that ownership. An older marker-bearing copy needs a caller-supplied actor and lifetime witness when its closing identity is present. The constructor rejects missing, duplicate and conflicting witnesses. Unknown processing-only identities keep the earlier behavior unless a witness identifies their scope.
- **Mixed-version limit:** An older actor cannot read the worker's new fiber and supervisor identity. If that actor owns a worker created before an overlapping stop, the resource-first close can still wait for itself. Adding an inherited closing marker would let an independent fork return early; the startup plan records both probes. The witness must name the actual actor lifetime; a false witness can change the result or cause a cycle.
- **Source:** The user chose, "Add an explicit close marker; callers opt in." The startup plan records the peer tests, the parallel-scope trade-off and the remaining unmarked race.

### AD-13 — Opt-in actor stop request [PROPOSED]

- **Binds:** actor finalizers that must request their actor's stop without waiting for their own cleanup.
- **Rule:** `makeStopRequest` starts one worker in the caller's supervisor scope. Its request reports acceptance or unavailability. Its completion reports the worker's actual exit after its children finish; it does not report a competing stop's outcome. A cyclic finalizer may await acceptance but must not await completion. Unmarked `actor.stop` retains its existing behavior.
- **Ownership boundary:** The supervisor must outlive the cyclic finalizer and must not wait for that finalizer while closing. Reject a supervisor within the actor's own enclosing scope. Reject an actor whose scope cannot be inspected because it comes from another package copy. An application must also avoid dependencies that the scope ancestry does not reveal.
- **Context boundary:** The worker uses its own scheduler in the creator's execution mode. It clears private actor-processing and closing markers so an independent request cannot inherit a false re-entry classification. It retains application services. The worker remains owned by the supervisor.
- **Compatibility:** The separate `StopRequestSupervisorError` reports construction failures and does not extend `XStateError`. Existing cleanup, actor stop, owner-close request and error union contracts remain unchanged.
- **Source:** The owner chose, "Add an opt-in stop request; change cyclic callers." The startup plan records the unresolved unmarked race and the required peer and lifecycle checks.

## Consistency Conventions

| Concern | Convention |
| --- | --- |
| Requirements | Keep stable initiative IDs and record the outcome, evidence and check in the owning epic. |
| Errors | Keep the actor error payload separate from the full cleanup cause. |
| Time | Use Effect Clock or the XState clock adapter; deterministic tests use TestClock and SimulatedClock. |
| State | Use the existing atomic claims and registry; do not hold effectful locks across user work or re-entrant sends. |

## Stack

| Name | Version |
| --- | --- |
| Effect development dependency | 4.1.4 |
| Effect peer floor | 4.0.0 |
| XState behavioral target | 5.33.2 |
| TypeScript | 6.0.3 |

## Operational Envelope

The deliverable is an ESM library package. The manifest declares Node 20 or newer; documented development and CI checks use Node 22 and 24. Applications own deployment, infrastructure, providers and runtime shutdown outside the library's scope. The package's CI and local checks verify the supported library boundary.

## Capability → Architecture Map

| Capability / Area | Lives in | Governed by |
| --- | --- | --- |
| Lifecycle and execution: R1–R6, R9–R14, R32, R47–R48 | Actor, spawn, machine and adapters | AD-1–AD-4, AD-8, AD-10 |
| Delivery and observation: R7–R8, R15–R18, R20–R26, R38 | Actor, ActorRef and outbox | AD-1, AD-3–AD-5, AD-8–AD-10 |
| Time and native adapters: R27–R31, R36–R37 | ActorSystem, testing clocks and actors | AD-1, AD-4, AD-6–AD-10 |
| Services and data: R19, R33–R35, R39–R40 | setup, persistence and actor services | AD-1, AD-7, AD-8, AD-10 |
| Diagnostics and verification: R41–R46 | inspection, graph, tests and tooling | AD-3, AD-8–AD-10 |

The detailed requirements in the initiative remain binding, including deadline races, native boundaries, persistence and settlement behavior.

## Delivery decisions

The [scoped fiber evaluation](../tickets/epic-delivery-observation/scoped-fiber-evaluation.md) keeps the explicit mailbox handoff and foreign callback runner. The handle prototype stranded child startup callers. The set prototype changed interruption before registration.

The [mailbox measurements](../tickets/epic-delivery-observation/tickets/story-verify-mailbox-and-snapshot-contracts-plan.md#implementation-notes) support an actor-local map for send acknowledgements. The [outbox measurements](../tickets/epic-delivery-observation/tickets/story-evaluate-the-callback-outbox-plan.md#implementation-notes) support a mutable FIFO for waiting callbacks. The supported owner-close path uses the existing supervised request.

## Deferred
- Admission control, timer ownership changes and graph concurrency remain deferred until the relevant measurements or race tests justify them.
- Application deployment and external integration design remain with the application that owns those resources.
