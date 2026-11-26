---
type: initiative
title: Effect v4 alignment
parent: none
sources: [effect-alignment.md, packages/core/docs/reference/effect-v4-feature-alignment.md]
companions: [_bmad-output/initiative-effect-v4-alignment/requirements.md, _bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md]
risk: high
status: done
---

# Effect v4 alignment

## Description

Apply and verify every recommendation in the Effect v4 alignment audit across the published core. The source establishes the lifecycle-first order and the required verification.

## Outcome

Library users retain the documented XState behavior while actor lifetimes and Effect integration meet the verified audit recommendations.

## Requirements

- R1 (audit lines 33; ledger L01): Allocate spawn references synchronously and build children in request order. Verify: Check spawn ID, input, registry and same-macrostep ordering.
- R2 (audit lines 34; ledger L02): Keep spawnChild startup deferred until the parent update. Verify: Check later actions can address or stop the child in the same macrostep.
- R3 (audit lines 35; ledger L03): Bind each invocation to state entry, exit and re-entry without adding unnecessary state scopes. Verify: Check invocation re-entry and resource cleanup.
- R4 (audit lines 36; ledger L04): Preserve the distinct ownership, service, registry, validation and start rules of direct parent creation, restore and explicit spawn. Verify: Test each path, including restore order and the closed-parent fallback.
- R5 (audit lines 37-42; ledger L05): Keep mailbox, actor work and subscriber ownership separate while independent child work overlaps. Verify: Use two invoked children and latches; check state exit releases both and subscriber-scope closure ends observation while the actor stays alive.
- R6 (audit lines 49-51; ledger L06): Use caller-owned child forks only for bounded work that ends with the calling fiber. Verify: Inspect fork ownership and test caller interruption.
- R7 (audit lines 52,84-89; ledger L07): Evaluate a FiberHandle for the mailbox after the startup fix. Verify: Compare interruption, owner closure and ordering against the complete protocol.
- R8 (audit lines 52; ledger L08): Evaluate a FiberSet for foreign callback fibers and retain actor metadata in the registry. Verify: Compare burst, re-entry, stop and registry behavior before deciding.
- R9 (audit lines 53,63-69; ledger L09): Allow bounded concurrency for independent work, with a shared permit limit for a constrained service used by multiple actors, while retaining macrostep and publication order. Verify: Check child overlap, shared limits and upstream parallel-region ordering.
- R10 (audit lines 21,73-96,185; ledger L10): Provide one actor-owned startup operation and shared outcome with interruptible custom work and waits. Verify: Use latches around claim, custom startup and mailbox handoff; interrupt each caller.
- R11 (audit lines 84-96; ledger L11): Preserve initial updates, deferred starts, pre-start messages, startup barriers and non-waiting actor-processing calls. Verify: Race a second start, send, stop and owner close; check one start, unregister and child cleanup.
- R12 (audit lines 22,98-121,186; ledger L12): Complete terminal publication and release waiters after cleanup defects while preserving the actor error and reporting the full cleanup cause. Verify: Test root stop, exit, done, error, scope closure, defective children, readers and pending sends; check each finalizer runs once.
- R13 (audit lines 110-121; ledger L13): Preserve cleanup-before-notification and external stop waiting for cleanup. Verify: Control cleanup with a latch and a defect; check order and original failure.
- R14 (audit lines 129; ledger L14): Keep statechart cleanup sequential and bracket adapter and abort resources; allow parallel finalizers only for independent unordered resources. Verify: Check cleanup order and callback, Observable and abort-listener release.
- R15 (audit lines 161,189; ledger L15): Measure stop latency for blocked macrosteps before changing run-to-completion semantics. Verify: Measure a latch-blocked action and record the invoked-actor alternative.
- R16 (audit lines 130; ledger S01): Use atomic registry and claim updates and avoid effectful locks across re-entrant user work. Verify: Inspect update paths and test callback and action re-entry.
- R17 (audit lines 131; ledger S02): Keep Deferred acknowledgements and use fiber await or join according to the required outcome. Verify: Check acknowledgements, interruption and worker failure paths.
- R18 (audit lines 132; ledger S03): Retain single-cell registry and mailbox updates unless a multi-cell transaction is required. Verify: Review shared-state updates and keep observable work outside retrying transactions.
- R19 (audit lines 133; ledger S04): Keep shared resources in application layers and root actor systems private to their owners. Verify: Check root isolation and scoped service inheritance.
- R20 (audit lines 139; ledger D01): Keep an unbounded FIFO mailbox and one consumer without dropping required events while the actor is running. Verify: Test FIFO, recursive sends, actor cycles, lifecycle delivery and termination drops.
- R21 (audit lines 139,145-150; ledger D02): Running external sends wait for their macrostep or release when termination drops their event; pre-start sends enqueue and return, and internal sends do not wait. Verify: Latch a macrostep and check acknowledgement, stop races and actor-cycle progress.
- R22 (audit lines 140; ledger D03): Keep held snapshots separate from published items and preserve each observation contract. Verify: Check deferred work, initial replay and subscription timing.
- R23 (audit lines 23,141,187; ledger D04): Replace the emissions end flag with PubSub.end and retain the terminal sentinel check. Verify: Check buffered and late readers, later publish, stop, done and error on both Effect versions.
- R24 (audit lines 142; ledger D05): Keep the native stream adapter and prototype Stream.callback before changing callback compatibility. Verify: Compare synchronous bursts, terminal order, errors, re-entry and cleanup.
- R25 (audit lines 143; ledger D06): Keep stream inputs ordered and place custom flow control at appropriate boundaries. Verify: Check stream order and back pressure and inspect adapter boundaries.
- R26 (audit lines 25,145-150,189; ledger D07): Measure mailbox, waiter, callback and subscriber pressure plus send and macrostep latency before selecting performance changes. Verify: Record reproducible burst, slow-reader and wide-tree results for latency, entries and memory.
- R27 (audit lines 157; ledger T01): Keep Effect Clock, scoped sleeping fibers, the XState clock adapter and the simulated delivery barrier. Verify: Test delay order and persisted timers with TestClock and SimulatedClock.
- R28 (audit lines 24,158,188; ledger T02): Audit timer registration and cancellation races. Verify: Test zero or short delays, dispatch versus cancellation, restore, source stop and duplicate IDs.
- R29 (audit lines 55-61,158; ledger T03): Preserve duplicate timer ID delivery and latest-ID cancellation semantics; use a unique physical token if a fiber collection tracks timer work. Verify: Run A4 and race tests; record any proposed contract departure first.
- R30 (audit lines 159; ledger T04): Keep safe retries and repeats in actor-scoped work; the statechart controls visible retry states, event IDs and delay cancellation. Verify: Check scheduling, cancellation and visible retry states.
- R31 (audit lines 160; ledger T05): Preserve waitFor race behavior, timeout text, cancellation and fast path. The agent deadline arbitrates with the delivery claim before interrupting the turn. Verify: Check timeout text, fast path, cancellation and deadline races.
- R32 (audit lines 161; ledger T06): Protect ownership and commit handoffs without silently changing partial macrostep semantics. Verify: Test blocked action and invoked-effect interruption; record proposed contract changes first.
- R33 (audit lines 167; ledger B01): Preserve typed Effect requirements and the captured services and processing context across actor starts and forks. Verify: Run inference and parent-child service propagation tests.
- R34 (audit lines 168; ledger B02): Keep ordered generators, prefer fnUntraced for edited reusable hot-path handlers, and use named tracing where it adds value. Verify: Review changed handlers and run strict Effect diagnostics.
- R35 (audit lines 169; ledger B03): Preserve typed validation, interruption behavior, raw actor errors and full causes through reporting. Verify: Test validation, interruption, aggregate failures and defective finalizers; record the reporting decision.
- R36 (audit lines 170; ledger B04): Evaluate tryPromise signal simplification without changing factory timing, rejection values or abort behavior. Verify: Test synchronous throw, rejected Promise, factory timing and abort on stop.
- R37 (audit lines 170-171; ledger B05): Preserve native adapter, reducer and synchronous guard boundaries and ordering. Verify: Test callback and reducer re-entry, immediate effects, joins and guard results.
- R38 (audit lines 171; ledger B06): Compare a scoped runner or queue with the callback outbox and reserve ManagedRuntime for application hosts. Verify: Compare nested enqueue, synchronous prefix, ordering and cleanup.
- R39 (audit lines 177; ledger B07): Preserve Schema checks for events, context, input and output, plus codecs for persisted snapshots, child references and scheduled events. Restore persisted data and timer intent into new scopes; add format versions only when a migration needs them. Verify: Test each schema boundary and child-reference and scheduled-event codec round trip; run persistence and restore tests and add golden fixtures if the format changes.
- R40 (audit lines 181; ledger B08): Keep application integration packages outside the local actor core; any distributed or durable adapter needs separate ordering, delivery and persistence contracts. Verify: Review dependencies, public boundary and any adapter contract.
- R41 (audit lines 178,189; ledger O01): Offer optional Effect diagnostics for lifecycle, cleanup causes, queue pressure and timer counts based on measurements. Verify: Test enabled and disabled diagnostics against actor behavior and benchmark results.
- R42 (audit lines 178; ledger O02): Use low-cardinality metric labels, put actor or session IDs in logs or sampled spans, and omit event, context and agent payloads by default. Verify: Inspect emitted labels, logs and spans with sample payloads.
- R43 (audit lines 179; ledger O03): Use scoped actor tests and deterministic clocks and latches; add generated lifecycle checks when useful and retain each failure seed and trace. Verify: Run deterministic interleavings and replay any generated failure.
- R44 (audit lines 180; ledger O04): Preserve Effect graph traversal with inert or scoped actor services, timeout, snapshot projection, path order, certificate hashes and proof outcomes; benchmark before adding concurrency. Verify: Run graph and settlement checks and record any concurrency benchmark.
- R45 (audit lines 180,193-198; ledger O05): Keep strict Effect diagnostics and check each new API and export stability at the peer floor and development version. Evaluate whether CI needs a peer-floor smoke check. Verify: Run isolated 4.0.0 source typecheck and runtime probes, inspect stability, and run development pnpm check.
- R46 (audit lines 185-194; ledger O06): Verify changed folders and relevant XState conformance paths and run final package gates. Verify: Record focused COV and conformance commands, pnpm check and pnpm test:coverage.

- R47 (audit lines 50; ledger L06b): Use forkIn for explicit owners and forkScoped for the current owner; preserve immediate execution prefixes where ordering depends on them. Verify: Inspect scoped fork ownership and test interruption and delivery order.
- R48 (audit lines 51; ledger L06c): Reserve detached fibers for application owners with an explicit shutdown policy. Verify: Inspect actor, timer and adapter work for detached fibers.

## Constraints

- Preserve the scoped actor tree, one mailbox consumer, deferred child start order and XState 5.33.2 behavior; see effect-alignment.md section 3.
- Preserve the public API, persisted data compatibility and documented XState differences; record a proposed contract change before implementation.
- Keep the Effect 4.1.4 development pin and support the declared ^4.0.0 peer range unless a separate change is justified.
- Use existing coverage specs, deterministic clocks and latches, repository test policy and settlement evidence.
- Check every new Effect API on the peer floor and development pin before its story closes.

## Done when

- Every requirement has an applied, retained or evaluated outcome with current evidence in the ticket record.
- Interrupted startup and defective cleanup cannot strand actors, sends, readers or parent termination.
- The emissions, timer, adapter, service, data and diagnostic outcomes pass their targeted checks and compatibility checks.
- New Effect APIs pass source type checking and runtime probes on the peer floor and development pin.
- `pnpm check` and `pnpm test:coverage` pass in `packages/core`, including settlement and conformance gates.
- The implementation and ticket record are committed and every epic has a completed coverage review.

## Boundaries

- The published core, its adapters, tests and documentation are in scope.
- Distributed actors and application-specific transport, storage, UI and integrations remain outside the local core.
- The opening tracer follows one actor from interrupted startup through mailbox delivery and owner cleanup.
- Touch point: pinned XState semantics and rewritten upstream tests; owner: lifecycle, delivery and timer epics for their respective paths.
- Touch point: Effect peer APIs and package tooling; owner: diagnostics and verification epic.

## References

- source — effect-alignment.md, sections 1–4.
- source — packages/core/docs/reference/effect-v4-feature-alignment.md, all sections.
- requirement ledger — _bmad-output/initiative-effect-v4-alignment/requirements.md.
- architecture — _bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md.

## Notes

- Decision: 2026-11-17 — The user selected the full audit, autonomous execution, Fast-path architecture and lifecycle-first order.
- Decision: 2026-11-17 — The existing package and test baseline are the platform baseline; no separate scaffold epic is needed.
- Decision: 2026-11-17 — Delivery owns the queue and stop-latency measurements before performance-motivated changes.
- Decision: 2026-11-17 — Separate lifecycle handoffs from actor execution so startup, termination and emissions are the first three stories.
- Decision: 2026-11-17 — Run timer and callback interleaving checks after emissions and before pressure measurements, as the audit orders.
- Evidence: 2026-11-18 — A `fromCallback` actor stored its `emit` function. Its `notice` listener closed the actor's owner scope, then awaited a latch. The actor's disposer ran, but the listener and an earlier owner finalizer remained pending after 1,000 scheduler yields and after the latch was released. The same result occurred on the original checkout and the worktree with Effect 4.1.4, and on the isolated Effect 4.0.0 build. A separate direct `Outbox.make` probe posted an Effect that closed its owner, awaited a latch and set a flag; the flag ran after closure when the latch was released. These probes expose a re-entrant outbox ownership risk. `packages/core/scripts/repro-outbox-close.mjs` preserves both probes. Story 1.2 verified owner-closure progress. The [story 4.5 comparison](tickets/epic-delivery-observation/tickets/story-evaluate-the-callback-outbox-plan.md#auto-run-result) records the supported supervised request and the raw-close limits. The outbox source blob was `9088616f6dfd3e07715a1392de656ab7003af0ce`.
- Evidence: 2026-11-18 — A second direct outbox probe yielded before closing its owner, so `post` had time to store the delivery fiber. The delivery entered, but its scope close, exit handler and an earlier owner finalizer remained pending after 1,000 yields on Effect 4.0.0 and 4.1.4. The outbox finalizer interrupts the stored fiber, which is also the fiber closing the scope. The same committed probe preserves this interleaving.


## Closure

The independent review verified all 48 requirement traces. The seven epics close all 20 stories. The final [verification plan](tickets/epic-diagnostics-verification/tickets/story-run-peer-floor-and-final-package-gates-plan.md#auto-run-result) records the package checks, Effect 4.0.0 and 4.1.4 probes, 272 affected upstream cases, and 4,184 coverage tests.

The [termination plan](tickets/epic-lifecycle-handoffs/tickets/story-complete-termination-after-cleanup-defects-plan.md#auto-run-result) records the selected initial-done behavior. The actor exposes the done snapshot immediately. Its actor-driven `changes` completion waits for cleanup. The architecture and public reference record the scope boundaries of the supervised opt-ins.
