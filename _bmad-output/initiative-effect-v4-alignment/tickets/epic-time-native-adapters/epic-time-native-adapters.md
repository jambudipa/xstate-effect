---
type: epic
title: Time and native adapters
status: done
parent: initiative-effect-v4-alignment
covers: ["R27", "R28", "R29", "R30", "R31", "R36", "R37"]
sources: [_bmad-output/initiative-effect-v4-alignment/initiative-effect-v4-alignment.md]
companions: [_bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md, _bmad-output/initiative-effect-v4-alignment/requirements.md]
after: ["epic-emissions"]
refined: true
risk: high
---

# Time and native adapters

## Description

Timers, retries and native adapters preserve ordering and cleanup using the repaired actor and delivery contracts.

## Outcome

The package behavior and its checks meet the owned initiative requirements without changing documented compatibility.

## Requirements

- R27 (parent R27): Keep Effect Clock, scoped sleeping fibers, the XState clock adapter and the simulated delivery barrier. Verify: Test delay order and persisted timers with TestClock and SimulatedClock.
- R28 (parent R28): Audit timer registration and cancellation races. Verify: Test zero or short delays, dispatch versus cancellation, restore, source stop and duplicate IDs.
- R29 (parent R29): Preserve duplicate timer ID delivery and latest-ID cancellation semantics; use a unique physical token if a fiber collection tracks timer work. Verify: Run A4 and race tests; record any proposed contract departure first.
- R30 (parent R30): Keep safe retries and repeats in actor-scoped work; the statechart controls visible retry states, event IDs and delay cancellation. Verify: Check scheduling, cancellation and visible retry states.
- R31 (parent R31): Preserve waitFor race behavior, timeout text, cancellation and fast path. The agent deadline arbitrates with the delivery claim before interrupting the turn. Verify: Check timeout text, fast path, cancellation and deadline races.
- R36 (parent R36): Evaluate tryPromise signal simplification without changing factory timing, rejection values or abort behavior. Verify: Test synchronous throw, rejected Promise, factory timing and abort on stop.
- R37 (parent R37): Preserve native adapter, reducer and synchronous guard boundaries and ordering. Verify: Test callback and reducer re-entry, immediate effects, joins and guard results.

## Constraints

- Preserve the initiative's public API, persistence, XState and Effect peer-range constraints.
- Follow the adopted architecture decisions and the existing test policy.
- Check any new Effect API at the peer floor and development pin before closing its story.

## Done when

- Each owned requirement has an applied, retained or evaluated outcome with its source, evidence and verification result below.
- The package build includes the verified changes and the relevant coverage and XState conformance checks pass.
- The epic closure review traces each requirement to current implementation or experiment evidence.

## Boundaries

- Own the requirements listed above; neighboring epics own their distinct requirements.
- Preserve the scope, ordering, failure and compatibility rules in the shared architecture.

## References

- parent — _bmad-output/initiative-effect-v4-alignment/initiative-effect-v4-alignment.md, Requirements and Constraints.
- architecture — _bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md, Invariants & Rules.
- requirement ledger — _bmad-output/initiative-effect-v4-alignment/requirements.md.

## Requirement outcomes

| Requirement | Outcome | Evidence and verification |
| --- | --- | --- |
| R27 | Applied | Commit `55e212f6` gives system clock callbacks their own scheduler. The creator-scheduler probe passed on both Effect versions, and P4, P11, P11b and P11c preserved time, restore and delivery order. |
| R28 | Applied | Commits `c6fc4398` and `2d8cf5ea` verify early fire, early and late cancel, source stop, failed setup and callback ownership. The [timer plan](tickets/story-verify-timer-registration-and-cancellation-races-plan.md) records both peer checks. |
| R29 | Retained | A4 and the COV-1 timer cases verify duplicate delivery, latest cancellation before either callback and shared-key deletion. The [timer plan](tickets/story-verify-timer-registration-and-cancellation-races-plan.md) records the checked compatibility boundary. |
| R30 | Retained | C24 checks scoped retries and the statechart-owned timer, including the visible state, ID and exit cancellation. The [retry plan](tickets/story-verify-retries-and-deadlines-plan.md) records the peer checks. |
| R31 | Retained | P9 checks match and timeout at the same simulated deadline. COV-2 verifies exact-time refusal and accepted deliveries crossing the agent deadline. See the [retry plan](tickets/story-verify-retries-and-deadlines-plan.md). |
| R36 | Evaluated | The direct `tryPromise` signal candidate changes synchronous throw input. Retained the current adapter. Both peer probes verify timing, parent delivery, emission and abort. See the [adapter plan](tickets/story-verify-native-adapter-boundaries-plan.md). |
| R37 | Retained | C7, C8, C9, A7, A11, COV-2 and CONF-6 verify the boundary behaviors. The added COV-2 case checks joined reducer work, re-entry and stop. See the [adapter plan](tickets/story-verify-native-adapter-boundaries-plan.md). |

## Notes

- Closure review: All seven requirements have evidence. The package runtime at `99d9cdcdc` passed the package check, 4,062 coverage tests and both Effect builds. The later C24, P9 and COV-2 additions passed their focused suites and typecheck. The independent checker found matching compiled timer code at the peer floor. Story 4.3 owns the stream adapter experiment, and story 4.5 owns the generic outbox case.

- Evidence: 2026-11-20 — The compiled build at `0da9144f7e4e78ffbdeed32095d80fc0c995de34` delivered a zero-delay event before recording its handle. Both an immediate Effect dispatcher and a synchronous foreign clock left a stale record after delivery. A second probe canceled from inside the foreign clock before it returned the handle. The port restored the canceled record and later delivered the event. XState 5.33.2 records the logical event before starting the native timer, so its early cancellation removes that record even when the handle is unavailable. The [timer plan](tickets/story-verify-timer-registration-and-cancellation-races-plan.md) records the repairs and the matching peer cases. The creator-scheduler probe below still reproduced zero deliveries and a pending close on this build.

- Decision: 2026-11-17 — Verify timer registration and cancellation races is the tracer; retry and native boundary stories follow because they share scheduling and adapter behavior.
- Decision: 2026-11-17 — Test and compare callback boundaries here. Defer Callback or Observable refactors until the delivery epic prototypes Stream.callback.
- Evidence: 2026-11-18 — A controlled `waitFor` probe passed on Effect 4.0.0 and 4.1.4. An immediate match called the predicate once without installing an abort listener, even with a zero timeout. An already aborted signal returned its exact reason before the predicate ran. A later abort returned its exact reason and removed the listener once. A 100 ms `TestClock` timeout stayed pending at 99 ms and returned `Timeout of 100 ms exceeded` at 100 ms. A later match, interruption, and actor stop each released the wait; the match and interruption removed their listeners once. A later state change did not call the interrupted predicate. This probe does not establish simultaneous deadline arbitration or the separate agent delivery-claim contract. The `waitFor.ts`, P9, and `Actor.ts` blobs were `8c41a1497653ca54ac932ea9ef670ad66e784172`, `5c2edfb809530c04900dfe45dfb93a12fd2a16d4`, and `26d57ef816e4da6be8382829683631b74cd26bee`. P9 passed in the earlier 4,001-test coverage run. The temporary probe is `/tmp/effect-alignment-review-probes/waitfor-peer-smoke.mjs`; its floor copy is in `/tmp/effect-alignment-peer-floor.EIdZQw/`. Both copies have SHA-256 `8e7d4fbc3e51aea0d94de90e5330c582162068eace0eb99dd2bcbae80ba08e88`. The [retry and deadline plan](tickets/story-verify-retries-and-deadlines-plan.md) records the final deadline race checks.
- Evidence: 2026-11-18 — Compared the current Promise adapter with an isolated candidate that moves `promiseCreator` into `Effect.tryPromise((signal) => ...)` and passes that signal to the creator. On Effect 4.0.0 and 4.1.4, a synchronous creator throw kept the original error payload in both builds, but the current adapter retained the input while the candidate cleared it. The candidate therefore cannot replace the current adapter without changing the documented synchronous-throw behavior. The sampled rejected Promise kept its raw value in both builds; a pending Promise was aborted once on stop, and an already settled Promise was not aborted. The sampled factory ran between `before-start` and `after-start` in both builds. Keep the current adapter for this candidate. The [adapter plan](tickets/story-verify-native-adapter-boundaries-plan.md) records the final parent notification and synchronous emission checks. The `fromPromise.ts` and `Actor.ts` blobs were `01f28cca1104b3d4cf29a05b5d3d26400bfb13b2` and `26d57ef816e4da6be8382829683631b74cd26bee`. The probe is `/tmp/effect-alignment-review-probes/promise-signal-evaluation.mjs`; the candidate builds are `/var/folders/x_/mlr9mcxd5gq0csqytn1dlr1c0000gn/T/effect-promise-signal-candidate-gzkv340p` and `/var/folders/x_/mlr9mcxd5gq0csqytn1dlr1c0000gn/T/effect-promise-signal-candidate-2znh3o_d`. The probe SHA-256 was `17e4629d0b6949b2030086c9ed9a5cd3c41c3c7e70771e7070559a5f82b4e8cb`.
- Evidence: 2026-11-18 — A controlled `fromEffectRetry` probe passed on Effect 4.0.0 and 4.1.4 at source revision `a100fdda`. With `TestClock`, a two-retry schedule ran three attempts and returned `42`. A separate exhausted schedule kept the last failure object. Stopping during a retry delay prevented another attempt after ten seconds of simulated time. Stopping a running attempt interrupted it once. The expected failure was logged. C24 and COMPAT-2 passed in the earlier 4,001-test coverage run; the default test config includes both files and rejects skipped tests. The `fromEffect.ts` and `Actor.ts` blobs were `2de883f528b430a2bfe754596180f5fba8d75a68` and `26d57ef816e4da6be8382829683631b74cd26bee`; the C24 and COMPAT-2 blobs were `a1717606301ff5faf350be65416a8ccffc27e007` and `bf889a910d4bd2a94f6a153ad31b3875ac07a311`. The temporary probe is `/tmp/effect-alignment-review-probes/retry-peer-smoke.mjs`; its floor copy is in `/tmp/effect-alignment-peer-floor.EIdZQw/`. The [completed retry checks](tickets/story-verify-retries-and-deadlines-plan.md) cover statechart-visible outcomes.
- Triage: 2026-11-18 — A root system outbox captures its creator's scheduler. A controlled clock installed a timer after that scheduler closed, then made the scheduler yield before invoking the clock callback. The existing main build and the startup-repair build both started the actor and installed the timer, but delivered zero events and left owner closure pending. The [completed timer checks](tickets/story-verify-timer-registration-and-cancellation-races-plan.md) verify the callback under R27 and R28.
