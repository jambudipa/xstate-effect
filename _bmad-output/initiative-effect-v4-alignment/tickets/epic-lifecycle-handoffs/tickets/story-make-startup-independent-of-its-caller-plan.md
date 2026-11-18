---
title: Make startup independent of its caller
type: bugfix
ticket: 1
created: '2026-11-17'
status: in-review
baseline_revision: cdf24d1f94ae08d807c452a25580247937a62644
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 25
review_loop_limit: 25
followup_review_recommended: true
context: [AGENTS.md, packages/core/AGENTS.md, _bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md, docs/testing.md]
warnings: [oversized]
deferred:
  - summary: >-
      A concurrent external stop can return before the first stop finishes cleanup.
    evidence: |-
      A cleanup latch held the first stop while a second stop returned. The main checkout's existing build showed the same behavior. Story 1.2 owns termination cleanup and R13.
    location: >-
      packages/core/src/Actor.ts:1695
    severity: high
  - summary: >-
      A child can deadlock when it stops a parent that waits for the child's termination.
    evidence: |-
      A controlled pre-start event left the parent send, child start and child cleanup pending. The main checkout's existing build showed the same behavior. Story 1.2 owns child termination and R13.
    location: >-
      packages/core/src/Actor.ts:2229
    severity: high
  - summary: >-
      A startup can stop its own actor and then wait forever, leaving it registered.
    evidence: |-
      A custom start called its actor's stop and then waited indefinitely. Start remained pending, a later stop returned and the actor remained registered. The main checkout's existing build showed the same behavior. Story 1.2 owns stop and scope termination.
    location: >-
      packages/core/src/Actor.ts:1743
    severity: high
  - summary: >-
      A forked internal start can be mistaken for a startup wait cycle.
    evidence: |-
      A forked call to B's start inherited A's actor context. B's call to A's start returned before A's startup finished. The existing main build behaved the same. The contract for independently forked internal starts is not clear; verify it with the independent-work requirements in story 5.2.
    location: >-
      packages/core/src/Actor.ts:1848
    severity: medium (unverified)
  - summary: >-
      Resolved for owner closure with held child cleanup: emissions finish before the child cleanup ends.
    evidence: |-
      An earlier held-child probe observed the reader pending while the existing main build completed it. After the seventh repair and again after the current repair, Effect 4.0.0 and 4.1.4 both returned {"readerExit":"Success","closeReturned":false}. A child finalizer that drains parent emissions also finished, and owner closure returned. This resolves that exact owner-close case; stories 1.2 and 2.1 still own the broader termination and emissions contracts.
    location: >-
      packages/core/src/Actor.ts:1527
    severity: medium (resolved for this case)
  - summary: >-
      An independent start forked from a finalizer can return before cleanup ends.
    evidence: |-
      The baseline and current builds both return that start while the finalizer is held. The public start contract says an already started or stopped actor is a no-op. Effect 4.0.0 and 4.1.4 expose no supported distinction between this fork and raced finalizer re-entry. Story 5.2 owns the broader fork-ownership review; reassess whether an independent owner can wait without deadlocking re-entry.
    location: >-
      packages/core/src/Actor.ts:1888
    severity: high
  - summary: >-
      Self-interrupted startup can wait on an actor-scope finalizer without initiating scope closure.
    evidence: |-
      The baseline and resource-first builds both leave startup pending when its interruption handler waits for an actor-scope finalizer. Put the dependent resource in a closeable child scope, then close that child inside the handler before waiting. This releases the resource, unregisters the actor and preserves the interruption-only result on Effect 4.0.0 and 4.1.4. Story 1.2 owns the remaining termination policy review.
    location: >-
      packages/core/src/Actor.ts:2049
    severity: high
  - summary: >-
      Default startup-first cleanup can deadlock when interruption cleanup waits for an actor resource.
    evidence: |-
      The default waits for startup interruption before closing resources. The baseline returned from stop while leaving startup pending; the new owned startup instead leaves both pending. The user delegated the cleanup design, and the documented resource-first opt-in resolves this dependency for affected logic. Story 1.2 must review the remaining default behavior.
    location: >-
      packages/core/src/Actor.ts:1893
    severity: high
  - summary: >-
      A defective actor-scope finalizer can leave a pending send blocked under startup-first cleanup.
    evidence: |-
      A held send remained pending after explicit stop encountered a defective resource finalizer on both the baseline and the current default path. The resource-first path released it and preserved the defect. Story 1.2 owns cleanup-defect publication.
    location: >-
      packages/core/src/Actor.ts:1653
    severity: high
  - summary: >-
      A macrostep can block stop while it starts a paused actor from another package copy.
    evidence: |-
      Two separately owned actors from different package copies left the first actor's send and stop pending until the second startup was released. The existing main build behaved the same with both one and two copies. The current build releases the same-copy case because the target can see the caller's stopping signal. Story 5.2 owns independent actor work and fork ownership; reassess this cross-copy case there unless the current shared-boundary repair also resolves it.
    location: >-
      packages/core/src/Actor.ts:2425
    severity: high
  - summary: >-
      A newer child can register after closure in a system from an older package copy.
    evidence: |-
      The mixed-copy construction probe held inspection before registration, closed the child's owner, and resumed inspection. A baseline parent system accepted the newer child while its initial snapshot remained held on Effect 4.0.0 and 4.1.4, under both cleanup policies. The baseline parent and child had the same leak; the newer child removes its registration when creation is interrupted. Matching updated copies prevent it. Story 5.1 owns direct parent creation and registry compatibility across package copies.
    location: >-
      packages/core/src/Actor.ts:3012
    severity: high
---

<intent-contract>

## Intent

**Problem:** A caller can interrupt custom startup after the actor claims running status but before its mailbox starts. Later starts return and sends can wait forever.

**Approach:** Give each actor one scope-owned startup operation and shared outcome. Coordinate termination and installation so interrupted callers cannot strand actor work or waiters.

## Boundaries & Constraints

**Always:** Preserve the scoped actor tree, captured services, one ordered mailbox, startup barrier, pre-start sends, deferred child start order, XState behavior and public API. Keep user startup and caller waits interruptible. A self-interrupting custom start keeps its interruption-only exit. Check any new Effect API against Effect 4.0.0 and 4.1.4.

**Never:** Change cleanup-defect behavior or emissions termination in this story. Do not detach actor work, parallelize child starts, weaken compatibility, add production test hooks or use real sleeps.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Interrupted caller | Startup pauses after claim; a message is queued | Caller interrupts; releasing startup gives a working mailbox and the message is processed once | Caller interruption does not cancel actor-owned startup |
| Concurrent starts | Two external callers overlap startup | Startup runs once; non-interrupted callers wait for its shared outcome and external delivery barrier | Terminal startup releases all callers |
| Explicit stop | Startup and send are pending | Stop cancels startup, waits for cleanup and releases starts and sends | No registration, update or mailbox installation follows terminal cleanup |
| Owner closure | The owner closes during installation or custom startup | Startup and child resources end, actor unregisters and waiters return | Even a worker interrupted before its body releases the shared outcome |
| Actor re-entry | Actor processing starts or addresses a child | Parent macrostep completes; deferred starts and initial updates keep their order | No startup operation waits on itself |
| Startup failure | Custom startup fails or interrupts itself | Failure reaches the existing error snapshot; interruption-only exit reaches the starting caller | Every waiter resolves without replacing the original error |

</intent-contract>

## Code Map

Use the worktree containing this plan as the project root. Resolve the paths below from that root. Follow `~/.agents/guidance/AGENTS.md` and its TypeScript Effect topic. Use Serena for code navigation and symbol edits, and inspect callers before changing symbols.

- `packages/core/src/Actor.ts` — `build` owns `processingStatus`, `lifetime`, `pendingSends`, `ended`, `stop`, `finish`, `members.start` and `processLoop`. The current start claim precedes custom `logic.start` and mailbox installation. Preserve the existing `ProcessingActors` re-entry marker, service context, initial update and mailbox barrier.
- `packages/core/test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts` — existing root coverage spec; reuse `CountSnapshot`, `Inc`, `counterMembers`, `makeActorLogic` and the self-interrupting-start regression near the existing lifecycle tests.
- `packages/core/test/verify/verify-xstate-5-33-2-port-CONC-2.spec.ts` — existing concurrency patterns and actor-cycle checks; use its deterministic coordination patterns.
- `packages/core/test/upstream/actor.test.ts`, `spawn.test.ts`, `spawnChild.test.ts`, `invoke.test.ts` — upstream conformance for affected lifecycle and ordering behavior.

## Tasks & Acceptance

**Execution:**
- [x] `packages/core/test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts` — add deterministic failing regressions for the matrix, including claim, custom startup, mailbox handoff, owner closure and interruption-only startup.
- [x] `packages/core/src/Actor.ts` — implement the actor-owned startup handoff and coordinate stop, scope closure and every startup outcome without changing public types.
- [x] `packages/core/test/verify/verify-xstate-5-33-2-port-CONC-2.spec.ts` — retain its existing concurrency regressions; the new cases fit COV-1.

**Acceptance Criteria:**
- Given a paused actor startup, when its caller is interrupted and startup resumes, then one mailbox consumes the queued message.
- Given concurrent starts, when one caller stops waiting, then the actor starts at most once and the other caller observes the startup barrier.
- Given startup races stop or owner closure, when termination wins, then all pending starts and sends return, child resources close and the actor unregisters.
- Given actor-processing re-entry, when child startup overlaps a macrostep, then the macrostep completes and child start order remains unchanged.
- Given custom startup fails or interrupts itself, when its outcome reaches callers, then the original error or interruption-only exit is preserved and no waiter is stranded.

## Implementation Notes

- The focused COV-1 red run on 2026-11-18 produced six expected startup failures and 76 passes. The existing self-re-entry test passes. The test-only type check passed before runtime changes.
- The first regression set does not yet prove child resource cleanup, parent/child macrostep order, or the narrow claim-to-worker-installation race. Add those checks before declaring the matrix complete.

- The package script passed a literal `--` to Vitest and selected the full suite. Use `CI=true pnpm exec vitest run <file>` for focused verification.

- The worktree setup commit adds the ignored root project instructions to future worktrees. It does not change actor behavior.

- After the first review repairs, COV-1 and P14 passed 120 tests, CONC-2 passed 8, and the affected upstream files passed 134. Type checks, targeted lint, Effect diagnostics, the docs audit, build and settlement validation passed. All five review probes passed on Effect 4.1.4 and 4.0.0. The second repair changed source after these results.
- Matrix audit: COV-1 covers interrupted callers, overlapping starts and the initial barrier, explicit stop, owner closure and child cleanup, re-entry and ordered child starts, and startup failure or self-interruption. The claim-to-worker and pre-handle closure cases use controlled schedulers. Each case ran in the passing COV-1 run.
- After the second repair, COV-1 passed 107 tests; the related actor, CONC-2 and P14 files passed 29; and the affected upstream files passed 134. Typecheck, build, targeted lint, docs audit and the settlement gate passed. All eight review probes passed on Effect 4.1.4 and 4.0.0; two peer-floor scheduler probes used an adapted dispatcher. The three new cases first failed in a run with 104 passes. Effect diagnostics remain for the final `pnpm check`.
- After the third repair, COV-1 passed 111 tests on the final test file. The related actor, CONC-2 and P14 files passed 29, and the affected upstream files passed 134. Typecheck, build, targeted lint, changed-file Effect diagnostics, docs audit and the settlement gate passed. All 12 review probes passed on Effect 4.1.4 and 4.0.0; four peer-floor scheduler probes used adapted dispatchers. The three new race tests first failed in a run with 107 passes. The full `pnpm check` remains for the final runtime gate.
- After the fourth repair, COV-1 passed 115 tests; the related actor, CONC-2 and P14 files passed 29; and the affected upstream files passed 134. Typecheck, build, targeted lint, changed-file Effect diagnostics, docs audit, peer-floor compilation and the settlement gate passed. The four new probes passed on Effect 4.1.4 and 4.0.0. The 16 startup probes were also run on the final Effect 4.0.0 build; scheduler-controlled probes used their peer-floor dispatchers. A child continuation can be interrupted when its owning scope closes; the separate re-entry test verifies that parent stop does not wait for the child.
- After the fifth repair, COV-1, COV-4 and P14 passed 152 tests; actor and CONC-2 passed 13; and the affected upstream files passed 156. Typecheck, build, targeted lint, Effect diagnostics, docs audit, peer-floor compilation and the settlement gate passed. The four new probes and 16 earlier probes passed on Effect 4.1.4 and 4.0.0; two new peer-floor probes used adapted dispatchers. The terminal devTools check preserves completed callback defects and cancels a callback still pending at actor closure.
- After the follow-up repair, COV-1 passed 124 tests, P14 passed 16, actor and CONC-2 passed 13, and the affected upstream files passed 134. Typecheck, build, targeted lint, changed-file Effect diagnostics, docs audit, peer-floor compilation and the settlement gate passed. The four new probes and 21 earlier probes passed on Effect 4.1.4 and 4.0.0. A terminal callback that is explicitly uninterruptible can delay owner closure until it finishes.
- After the second follow-up repair, COV-1 and P14 passed 142 tests; actor and CONC-2 passed 13; and the affected upstream files passed 134. Typecheck, build, lint, Effect diagnostics, docs audit, peer-floor compilation and the settlement gate passed. All 27 review probes passed on Effect 4.1.4 and 4.0.0. The failure-versus-stop probe used an adapted Effect 4.0.0 scheduler and preserved the original error at 25 sampled boundaries.
- After the third follow-up repair, COV-1 passed 129 tests, P14 passed 16, actor and CONC-2 passed 13, and the affected upstream files passed 134. Build, typecheck, targeted lint, Effect diagnostics, docs audit and the settlement gate passed. All 30 review probes passed on Effect 4.1.4 and 4.0.0.
- After the fourth follow-up repair, COV-1 and P14 passed 146 tests, actor and CONC-2 passed 13, and the affected upstream files passed 134. Typecheck, build, lint, Effect diagnostics, docs audit and the settlement gate passed. All 31 review probes passed on Effect 4.1.4 and 4.0.0; the stop-first floor probe used an adapted scheduler. The failure-first regression observes an error committed before stop, rather than a signal inside a user finalizer that has not completed.
- The final matrix audit maps interrupted callers to COV-1 AC-1; concurrent starts to AC-2 and the interrupted-overlap case; explicit stop to AC-3; owner closure to AC-4 and child-cleanup cases; re-entry to the ordered child-start case; and failure or interruption to the original-error and self-interruption cases. These cases were in the 157-test passing run. Changed-file Effect diagnostics also passed.

- After the fifth follow-up repair, COV-1, P14 and CONC-2 passed 157 tests, and the affected upstream files passed 134. Typecheck, build, targeted lint, docs audit and the settlement gate passed. The new publication and stop-first probes passed on Effect 4.1.4 and 4.0.0; the two scheduler-controlled floor probes used adapted dispatchers. The adapter probe returned success in windows 0–2 and preserved the original defect in windows 3–24. A flag inside its finalizer does not by itself establish that the callback Effect exit has been observed.
- After the sixth follow-up repair, COV-1, P14 and CONC-2 passed 158 tests, and the affected upstream files passed 134. Typecheck, build, targeted lint, Effect diagnostics, docs audit and the settlement gate passed. The cleanup defect and overlapping-caller probes passed on Effect 4.1.4 and 4.0.0. The baseline and repaired build both return the cleanup defect through owner closure when that owner closes first. The initial regression run failed one new test and passed 133. The final COV-1 run also covered a stop during defective cleanup.
- After the seventh follow-up repair, COV-1, P14 and CONC-2 passed 161 tests, and the affected upstream files passed 134. Typecheck, build, targeted lint, Effect diagnostics, docs audit and the settlement gate passed. Both Effect versions passed the inspection, emissions, error-reader and cleanup-defect probes. The direct owner-close and explicit-stop emissions orders match the baseline. A separate stop-first cycle after startup was recorded in story 1.2; the additional handoff for that case was reverted to preserve emissions timing.
- After the captured-finalizer repair, COV-1, P14 and CONC-2 passed 162 tests. Typecheck, build, targeted lint, docs audit, peer-floor compilation and the settlement gate passed. Direct and raced re-entry probes passed on Effect 4.1.4 and 4.0.0. The regression covers owner closure and stop, application services, outer re-entry, matching session IDs across root systems, and an independent caller that waits for cleanup.

## Plan Change Log

### 2026-11-18 — Close construction registration races

The quick review found that construction registers a system ID before it installs the actor stop finalizer. If owner closure occurs while the initial snapshot is held, the registry retains the actor after closure. If inspection is held before registration, the resumed constructor can register after closure. If the creator is interrupted during the snapshot, that entry persists even after the owner closes. The previous creation test releases the snapshot before checking the registry, so it cannot establish the required ordering.

On Effect 4.0.0 and 4.1.4, `/tmp/effect-alignment-review-probes/construction-registry-close.mjs` (SHA-256 `9b35d0e82342e3b5ea9595fc3c519b415b7f55d805c08d062ede1d1d171e3b9a`) reproduced both closure orders under both cleanup policies. In the inspection case registration appeared after close and remained after creator interruption. In the snapshot case registration remained throughout. `/tmp/effect-alignment-review-probes/construction-registry-interrupt-open.mjs` (SHA-256 `381414a5194c56af9f68de965c261b63ae2ea1997993c03bd4a8e24d2b3d7277`) interrupted creation while the owner remained open; the registration still existed after the owner subsequently closed on both peers. The unchanged baseline exhibited the closure race too, but the existing plan explicitly requires creation to prevent later registration after owner closure.

- Revoke and remove the actor registration when its owner closes during construction, without waiting for the held snapshot or inspection callback. Prevent registration after closure, including when inspection resumes later. Remove the registration when construction is interrupted before returning the actor, even if the owner is still open; preserve the original interruption. Ensure that a later close cannot remove a replacement actor using the same system ID.
- Preserve registration before the initial snapshot while the owner is open, so initial actions can find the actor. Preserve duplicate-ID behavior, child ownership, captured services, both cleanup policies, synchronous creation, and the existing owner-close ordering. Do not run a finalizer that relies on an uninitialised snapshot. Preserve the existing contract for creation that resumes after its owner closes.
- Add deterministic COV-1 regressions for closure during held inspection, closure during a held snapshot, and interruption during a held snapshot with an open owner. Check the registry before releasing held work and after interruption. Cover both cleanup policies and reuse of the same system ID. Run the affected checks, both Effect peer probes, the documented certificate regeneration, and the package gates invalidated by source changes. Retain every passing repair and its tests.

**Implementation:** Test commit `165d702d` adds the held-inspection, held-snapshot and interrupted-creation cases, including replacement actors that reuse the ID. The red COV-1 run failed the two new tests and passed the prior 222. Source commit `8477fb94` installs a construction-only registration finalizer on the enclosing scope and removes registration if construction exits with a failure. Registry writes also check whether either actor scope has closed. Normal stop finalization remains responsible after installation; cleanup checks actor identity before removing a system ID. Certificate commit `bbffce40` records the output of the documented build and certificate generator.

**Peer evidence:** The Effect 4.0.0 source build in `/tmp/effect-construction-peer.4Diicn` passed. The original `construction-registry-close.mjs` and `construction-registry-interrupt-open.mjs` probes exited 0 on Effect 4.0.0 and 4.1.4. Their results show no registration after owner closure or creator interruption, under both cleanup policies. The additional `/tmp/effect-construction-reuse-probe.mjs` (SHA-256 `fbc3b32e643e1d8f89ebda7c39b76e8d90e83c597afdb2e2e1c31dd3c32281f2`) exited 0 on both peers for held inspection, held snapshot and creator interruption. Each of the six policy and phase combinations reused the ID and retained the replacement. Run each probe with `node --input-type=module < /tmp/effect-construction-reuse-probe.mjs` from the respective package directory.

**Verification:** COV-1 passed 224 tests, CONC-2 and P14 passed 24, and the affected upstream files passed 134. Typecheck, targeted ESLint, the documentation audit and `pnpm check` passed; Effect diagnostics checked 349 files without findings, the settlement gate passed, and all 14 bin tests passed. A coverage run with an explicit reporter was stopped because it could replace the configured guard reporters. The required `pnpm test:coverage --maxWorkers=2` run then passed all 4,040 tests in 160 files with 98.37% line coverage and 95.30% branch coverage. The existing no-skip and pending-rewrite reporters remained enabled.


**Shared-guard verification:** On source commit `10f99157`, `pnpm build` and `node dist/scripts/certify.js scripts/settlement.config.mjs` passed; certificate commit `cc003eb1` records the result. `pnpm check` passed, including Effect diagnostics on 349 files, both TypeScript checks, the settlement gate and 14 bin tests. `pnpm test:coverage --maxWorkers=2` passed all 4,041 tests in 160 files with 98.37% line and 95.30% branch coverage, with the configured reporters enabled. The isolated Effect 4.0.0 source build passed, and the cross-copy probe passed on both peers with matching updated copies.

The repository's `bmad-testarch-automate` preflight has no classification for this Vitest-only TypeScript library. Its supported stack categories are mobile, frontend, backend and fullstack, and its preflight requires a matching framework. The repair used the existing COV-1 regressions and package gates. Keep the story in progress for independent review; the previously recorded termination and independent-work deferrals remain unchanged.

### 2026-11-18 — Preserve error delivery and independent close ownership

The follow-up review found that interrupting a held inspection can drop a child's committed startup error before it reaches a still-running parent. On Effect 4.0.0 and 4.1.4, `/tmp/effect-alignment-review-probes/child-error-inspection-parent-survives.mjs` (SHA-256 `1878008ecf185345a3e4414566ad3844f74c88e4be0e2c36f55c8efc4b492f30`) started the parent and child independently, held inspection of the child's error event, and let the parent stop the child. Both starts and the parent send returned; inspection was interrupted; the child retained its error; the active parent never received it. Without the child stop, the parent received the same error after inspection was released. The unchanged baseline also delivered the error after release in the stop case.

- Preserve the parent error relay once the child error has committed, even if termination interrupts user inspection. The inspection must remain cancellable so existing termination checks do not hang. Deliver the original error exactly once when the parent remains able to receive it; preserve normal inspection order, interruption identity, and behavior when the parent itself stops. Do not detach the relay or hide an inspection defect.

A separate local probe found that an actor-owned owner-close worker can pass its inherited closing marker to an independent fork. On both peers, `/tmp/effect-alignment-review-probes/owner-close-owned-fork-public-scope.mjs` (SHA-256 `63d1922108562d291bc14b88238a8132524f81f95b5fadf45c9b6184f3d1dace`) used a caller-created closeable child scope for the actor. The worker's owner finalizer forked an independent close of that scope. While the actor finalizer remained held, the independent close returned success because it inherited the actor's closing identity. Clearing that identity for the independent fork kept it pending until release. `/tmp/effect-alignment-review-probes/owner-close-owned-fork-cleared-constructor.mjs` (SHA-256 `803fe676a7e7a9c033122608a91ec9f8f096609f67e1c06663cbd587bb1801ec`) also kept the independent close pending when the helper constructor had no inherited actor markers; the actual actor-owned worker still completed and the external stop waited for cleanup.

- Prevent an independent fork from borrowing an owner-close worker's actor-closing exemption. Preserve direct actor-owned re-entry by using actual worker identity and ownership, not inherited ancestry alone. Keep the witnessed older-copy boundary explicit; do not claim that an old actor understands the new worker identity. Preserve nested witnesses, application services, synchronous execution, supervisor closure, and both cleanup policies.
- Clarify in the `makeStopRequest` JSDoc and reference that the worker invokes `actor.stop`. A request for a child can be accepted, but the worker exit contains the existing non-root stop defect and the child continues. Keep that existing behavior and its regression.
- Add deterministic coverage for the live-parent error relay and the actual actor-owned worker's independent fork. Test interruption before and after relay commitment where relevant, both Effect peers, and the existing held-inspection and owner-close re-entry cases. Run the checks invalidated by source changes, regenerate the settlement certificate, and complete the package gates before another independent review.

**Implementation:** Commit `e8ab5dda` keeps error inspection interruptible, then delivers the committed child error under an interruption mask. Its regression covers held inspection, stop after delivery, and the normal path. Commit `8a73b815` checks interruption immediately after enqueue and asserts inspection order and successful startup; `6c9f9f40` adds a parent mailbox barrier before checking for duplicates. Commit `89685945` removes updated actors' inherited closing markers from the owner-close worker; the actor identifies that worker by its actual fiber and supervisor scope. Its regression forks an independent scope close from that worker and holds actor cleanup. `89408284` clarifies the child stop-request defect. `ad19575e` documents the older-copy boundary: a witnessed older actor cannot identify the worker fiber, so an independent fork can inherit its retained marker and needs separate coordination.

**Peer evidence:** After `pnpm build`, the generated `dist` was copied to `/tmp/effect-alignment-peer-floor.EIdZQw/dist`. From `packages/core` on Effect 4.1.4 and the isolated peer directory on Effect 4.0.0, `node --input-type=module < /tmp/effect-alignment-review-probes/<name>.mjs` exited 0 for `child-error-inspection-parent-survives`, `child-error-after-enqueue-interrupt`, `owner-close-owned-fork-public-scope`, `owner-close-owned-fork-cleared-constructor`, and `owner-close-actor-owned-during-stop`. On both peers the interrupted inspection left the parent active and delivered the original error; the un-interrupted control delivered it after release. In the after-enqueue probe, inspection reached its latch with zero received events and startup pending; interrupting the startup worker immediately after enqueue produced exactly one event with the original error, and startup returned success. The independent close stayed pending while actor cleanup was held and succeeded after release. The actor-owned worker succeeded while the external stop waited, for both cleanup policies.

The after-enqueue probe's SHA-256 is `9954da2b57e302f904950ced4933d52593849bb60172d0ab400360ee40e389ed`. It temporarily wraps the parent's `sendUntyped` to request interruption immediately after the underlying enqueue; the COV-1 regression uses the same controlled boundary.

After copying the final `Actor.ts` and `OwnerClose.ts` into the isolated Effect 4.0.0 directory, `./node_modules/.bin/tsc -p tsconfig.build.json` exited 0. The child error, after-enqueue and independent-close probes also passed against that build. On both peers, the inherited-context and sibling-supervisor probes passed. The mixed-copy and nested-witness probes also exited 0 with `OWNER_OTHER_DIST` set to the corresponding 4.1.4 or 4.0.0 `dist2/index.js` path recorded in the earlier scope-evidence entry. For resource-first cleanup, independent worker completion waited for the held actor finalizer; the nested witness preserved that wait and then both actors completed.

**Verification:** On final source revision `89685945`, `pnpm check` exited 0. ESLint passed, Effect diagnostics checked 349 files with zero errors or warnings, both TypeScript checks and the build passed, the settlement gate reported `{"passed":true,"failures":[]}`, and all 14 bin tests passed. The later commits `8a73b815` and `6c9f9f40` changed only the COV-1 test. After the final edit, `CI=true pnpm exec vitest run test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts --maxWorkers=2` passed all 222 tests; `pnpm exec tsc -p tsconfig.test.green.json --noEmit` and `pnpm exec eslint test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts --max-warnings=0` exited 0. `pnpm run docs:audit` exited 0 with no documentation gaps. Certificate commit `7411c07e` used the documented `packages/core/test/settlement/README.md` procedure: `pnpm build`, then `node dist/scripts/certify.js scripts/settlement.config.mjs`; the generator exited 0 with `{"passed":true,"failures":[]}`.

An initial `pnpm test -- <file> --maxWorkers=2` passed the literal `--` to Vitest and began a wider run; it was stopped and is not a verification result. A later coverage run was stopped before completion when the duplicate-check test gained its mailbox barrier; it is also not a verification result.

After confirming no earlier Vitest, TypeScript or Effect diagnostics process remained, `pnpm test:coverage --maxWorkers=2` ran alone on test revision `6c9f9f40` and exited 0. All 4,038 tests in 160 files passed. Coverage was 98.37% lines and 95.29% branches; no test or threshold was changed. Keep the story in progress for independent review.

### 2026-11-18 — Correct the scope-witness capture instructions

The reference currently says that a caller may capture `Effect.scope` inside an actor finalizer as the actor lifetime. That is not always true. On Effect 4.0.0 and 4.1.4, `/tmp/effect-alignment-review-probes/owner-close-witness-nested-finalizer-scope.mjs` (SHA-256 `4c1c26aa07d4333679e9ea806ecd320e2f5586ca4da88f7a7baa42df87d62c38`) registered a finalizer in a child scope of an older marker-bearing actor. The finalizer's `Effect.scope` was that child, not the actor lifetime. Passing it as the witness left stop and the worker pending. Capturing the actor lifetime in its startup before entering the child scope let both complete.

Correct the public reference and the `OwnerCloseScopeWitness.scope` JSDoc to require the actual actor lifetime. Show how a caller captures it during actor startup before entering a child scope or providing a supervisor. Explain that a finalizer can inherit a different scope; do not promise that its current `Effect.scope` is the actor lifetime. Keep the worker implementation and existing witness contract unchanged.

Run the affected documentation audit and snippet check. A source JSDoc edit also requires the documented settlement certificate regeneration and settlement gate. The previous runtime coverage and package results remain valid if the only source change is JSDoc and the emitted runtime behavior is unchanged; do not rerun unaffected suites solely for this wording fix.

**Implementation:** Commit `04276872` corrects the witness field's JSDoc and the custom-logic reference. The example captures `ActorScope.self` and the actor lifetime during startup, before it enters a child scope and supplies the worker's supervisor. It explains that a finalizer can instead inherit that child scope.

**Verification:** From `packages/core`, `pnpm run docs:audit` exited 0. `pnpm check-docs` exited 0: all 530 TypeScript blocks in 116 Markdown files passed type checking and lint. `pnpm build` and `node dist/scripts/certify.js scripts/settlement.config.mjs` exited 0; the generator reported `{"passed":true,"failures":[]}` and did not change the certificate. `pnpm check:settlement` exited 0, the settlement gate passed, and all 14 bin tests passed. The SHA-256 of `dist/OwnerClose.js` remained `72bd8f981226e4a3e8dac8c730d3a5df753b4f892dbbf5494fe120ad784cb15c` before and after the build. Earlier runtime coverage and `pnpm check` results therefore remain applicable. Keep the story in progress for independent review.

### 2026-11-18 — Preserve scope evidence across package copies

The user authorized explicit owner-close opt-in and delegated the architecture. A sibling supervisor can be inside the owner yet independent of the closing actor; `/tmp/effect-alignment-review-probes/owner-close-sibling-supervisor.mjs` returns a claimed success before resource-first cleanup on both peers, while `owner-close-sibling-cleared.mjs` waits through cleanup. Conversely, `owner-close-finalizer-owned-supervisor.mjs` shows that blindly clearing all actor markers deadlocks an actor-owned supervisor. `owner-close-actor-owned-during-stop.mjs` also exposes an existing resource-first overlap between an actor-owned worker and a concurrent stop. Preserve those scope relationships rather than choosing by the owner's ancestry alone.

For matching updated package copies, expose each actor lifetime through a non-enumerable, immutable `Symbol.for` property, following the existing shared startup-wait protocol. Resolve each inherited processing or closing actor to that scope, and preserve its marker only when the scope owns the worker's supervisor. Retain application services and support nested actors. If a worker was created before closing began, ensure the updated actor can recognize a supervisor owned by its lifetime without confusing an independent sibling. Do not rely on scheduler timing or foreign private symbol inspection.

An intermediate story build has closing markers but lacks the shared lifetime key; the task baseline has no closing markers. `/tmp/effect-alignment-review-probes/owner-close-nested-witness.mjs` shows why guessing is unsafe: with two closing actors, retaining both markers returns early, clearing both deadlocks, and retaining only the supervisor-owning actor waits and completes. Add an optional typed third argument to `makeOwnerCloseRequest`: a readonly list of actor-and-lifetime-scope witnesses. The caller must supply the actual lifetime scope for each unknown closing actor. Keep the first two arguments and calls without ambiguous closing markers unchanged. Reject missing unknown closing actors, duplicate witnesses, and witnesses conflicting with known metadata before starting the worker; allow unused witnesses because nesting can vary. Report missing actor identities through the existing helper error. Preserve an unknown processing marker when no witness is supplied, for baseline compatibility; a supplied witness classifies it by scope. Document that a false witness can reintroduce early completion or a cycle.

Add focused tests for independent, sibling and actor-owned supervisors; direct and raced requests; nested known and unknown markers; missing, duplicate, conflicting and unused witnesses; application services; and matching updated copies plus the earlier marker-bearing copy. Check both Effect peers. Record any limitation that remains for an older actor which does not understand the new worker ownership marker; do not present a worker exit as a competing scope's completion. Preserve the baseline path and the user's existing opt-ins.

**Implementation:** Source commit `123e380e` shares the lifetime and closure keys through `src/internal/actorOwnership.ts`. A close worker retains only actor markers whose lifetimes contain its supervisor. Its own supervisor and fiber identity allow the same worker to re-enter an actor lifetime; a fork with a different fiber identity cannot use that exemption. Unknown closing actors require typed witnesses. Duplicate witnesses, conflicts with known lifetimes and missing closing witnesses fail before worker installation; extra witnesses are allowed. Unknown processing-only markers keep the prior behavior without a witness. Test commit `8727f6b0` covers these rules, the two owned-worker cases and application services. Documentation commit `651a4346` records the witness contract. Certificate commit `a5aa255d` follows `packages/core/test/settlement/README.md`: `pnpm build`, then `node dist/scripts/certify.js scripts/settlement.config.mjs`; both exited 0 and the generator reported `{"passed":true,"failures":[]}`.

**Peer evidence:** From `packages/core` on Effect 4.1.4 and `/tmp/effect-alignment-peer-floor.EIdZQw` on Effect 4.0.0, `node --input-type=module < /tmp/effect-alignment-review-probes/<name>.mjs` exited 0 for `owner-close-inherited-finalizer-context`, `owner-close-sibling-supervisor`, `owner-close-actor-owned-during-stop`, and `owner-close-worker-fiber-context`. For the two mixed-version scripts `owner-close-cross-copy-with-witness` and `owner-close-nested-with-witness`, use the same command with `OWNER_OTHER_DIST` set to `/var/folders/x_/mlr9mcxd5gq0csqytn1dlr1c0000gn/T/effect-alignment-two-copies-giv0iwx8/dist2/index.js` on 4.1.4 or `/var/folders/x_/mlr9mcxd5gq0csqytn1dlr1c0000gn/T/effect-alignment-two-copies-floor-dazlo1qn/dist2/index.js` on 4.0.0. Both exited 0 and checked the missing-witness error. The 4.0.0 build also exited 0 with `./node_modules/.bin/tsc -p tsconfig.build.json` after copying the changed source and internal module into that isolated peer directory.

On both peers, the independent and sibling resource-first workers stayed pending while the stopped actor's finalizer was held; after release, stop and completion succeeded. The startup-first workers returned before that held finalizer, the earlier story 1.2 boundary. For an actor-owned worker created during startup, both policies reported the worker's success while external stop waited; after release, stop succeeded. The nested witness probe held actor B and used the older actor A's scope: completion stayed pending until B was released, then stop and worker exited successfully. Two updated copies also passed the cross-copy and nested probes without a witness. The independent-fork probe returned `stop: pending, close: pending, differentFiber: true` before release and two successes afterward. An isolated build with only the worker-fiber comparison removed returned `close: Success` before release.

**Older-copy limit:** `/tmp/effect-alignment-review-probes/owner-close-foreign-worker-during-stop.mjs`, run with the same `OWNER_OTHER_DIST` values on both peers, showed that a resource-first actor from the intermediate build still waits after its held finalizer is released when its own worker was created during startup. The worker cannot make the older actor read the new fiber marker. `owner-close-foreign-injected-fork.mjs` tested an alternative: with no injected closing marker the independent fork stayed pending until release; injecting the marker made that fork return before release on both peers. The implementation keeps the old-copy limitation rather than treating that independent fork as re-entry. The task baseline has no closing markers. On 4.1.4, `owner-close-baseline-startup-context.mjs` left baseline startup pending with either processing-marker choice; retaining it also left send pending and registration present, while clearing it released send and registration. The no-witness path retains the earlier processing marker.

**Verification:** `CI=true pnpm exec vitest run test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts test/verify/verify-xstate-5-33-2-port-COV-4.spec.ts` passed 237 tests. `pnpm exec tsc -p tsconfig.test.green.json --noEmit`, targeted ESLint and `pnpm run docs:audit` exited 0. Before the internal-key move, P14 and CONC-2 passed 24 tests and the four affected upstream files passed 134; the final coverage run also passed those rewrites. A filtered COV-1 run passed its three selected assertions but exited 1 because the no-skip guard rejected the filter. The first full coverage run exited 1 with two 60-second TypeScript-test timeouts while several package checks ran concurrently; 4,033 tests passed. A second default-worker run exited 1 with the same TypeScript timeouts plus a HARNESS-2 subprocess timeout; 4,033 of 4,036 tests passed. Both TypeScript tests build their programs inside their Vitest worker. Host load exceeded 100. After confirming the earlier test processes had exited, the review directed `pnpm test:coverage --maxWorkers=2`; it exited 0 with 4,036 tests passed in 160 files, 98.37% line coverage and 95.32% branch coverage. It retained every test and threshold. The final `pnpm check` exited 0: lint and typecheck passed, Effect diagnostics found no errors or warnings in 349 files, the settlement gate reported `{"passed":true,"failures":[]}`, and all 14 bin tests passed. A fresh independent review remains required.

### 2026-11-18 — Isolate independent owner-close workers

The independent review found that a close request created inside an actor finalizer can inherit the actor's closing identity. With `resource-first` cleanup, the independently supervised worker can then be mistaken for a re-entrant closer. On Effect 4.0.0 and 4.1.4, an explicit stop held the actor finalizer; the finalizer created the helper, and an outside observer requested the owner close. Before release, the request reported `accepted`, `claimed: true` and a successful worker exit while stop remained pending and the finalizer had not returned. The probe is `/tmp/effect-alignment-review-probes/owner-close-inherited-finalizer-context.mjs`, SHA-256 `403e81983f30e65de322f48ab113c93d53ed1dce7237ea5b2524d0b013685783`.

The comparison `/tmp/effect-alignment-review-probes/owner-close-external-constructor.mjs`, SHA-256 `edfa302dd4dc53c3329641e57ad47014ce7065b800ba2419a0ca4c40ddf68a85`, creates the same request before the actor finalizer. With `resource-first`, its worker remains pending until that finalizer is released on both peers. Clearing the private actor context only around the helper's construction produces the same held result: `/tmp/effect-alignment-review-probes/owner-close-cleared-finalizer-context.mjs`, SHA-256 `4054c0a45a835196c872d6438d0175b4fa2ae369d3c0daa66c67e9ff9724b0b7`. On `startup-first`, both the inherited and clean-context controls return the owner-close worker early; story 1.2 retains that broader concurrent termination boundary.

- Ensure an independently supervised owner-close request does not treat inherited actor processing or closing ancestry as proof that its worker is a re-entrant closer. Keep application services and the worker's actual exit intact. Do not add timing heuristics or detached work.
- Preserve the documented, sequential actor-owned owner-close request, which can legitimately share the owner's lifetime. Do not blindly clear context if that causes the worker to wait for its own closure. Preserve the stop-request behavior, both cleanup policies, captured services, synchronous execution, scope safety checks and the existing order and defect regressions.
- Add deterministic COV-1 coverage for the inherited-finalizer case and its external-constructor control. Verify the `resource-first` barrier before and after releasing cleanup. Include the actor-owned sequential request, concurrent owner and supervisor closure, both Effect peers and any new internal-folder coverage required by `docs/testing.md`. Record the distinct `startup-first` boundary without claiming it is repaired here.
- Run the checks invalidated by the source change. Regenerate the settlement certificate and run the package gates before a fresh independent review. Keep the user's explicit owner-close and stop-request opt-ins unchanged.

### 2026-11-18 — Preserve the Actor namespace for stop requests

The independent review found that the new module function is missing from the root `Actor` class and that its type is missing from the root `Actor` namespace. The `Actor` class documents that its static members expose this module's functions; DEV-56 records the same compatibility contract. A runtime check on the reviewed build reported `makeStopRequest` as a function and `Actor.makeStopRequest` as `undefined`.

- Add the existing `makeStopRequest` function to `ActorStatics` and the `Actor` class as the same function. Expose `Actor.StopRequest` as an alias of the root `StopRequest` type in the root namespace. Keep the existing root exports and do not duplicate the worker implementation.
- Add runtime and TypeScript checks in the appropriate existing coverage and compatibility specs. Verify that the static function is identical to the root function and that the namespace type matches the root type. Document the namespace where the public actor entry point is described.
- Preserve the supervised request, acceptance and completion semantics, all existing startup and termination behavior, the user's opt-in boundaries, and the recorded story 1.2 and 5.2 deferrals. Do not revert passing work. Check the affected TypeScript, coverage, compatibility and Effect peer-floor behavior. Refresh the settlement certificate and run package gates invalidated by source changes.

Source commit `04d80c29` adds the static getter and the root namespace type alias. The getter returns the existing `makeStopRequest` function. Test commit `86cb4792` checks function identity and exact type equivalence in COV-1 and API-1. Before the repair, API-1 failed one test with 13 passing, COV-1 failed one with 213 passing, and the test TypeScript check reported the missing static and namespace. After the repair, `CI=true pnpm exec vitest run test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts test/verify/verify-xstate-5-33-2-port-API-1.spec.ts` passed all 228 tests. `pnpm exec tsc -p tsconfig.test.green.json --noEmit`, targeted ESLint and `pnpm run docs:audit` exited 0. Documentation commit `3401dc5d` records both namespace members in the Actor reference.

The Effect 4.0.0 peer build in `/tmp/effect-alignment-peer-floor.EIdZQw` compiled with `./node_modules/.bin/tsc -p tsconfig.build.json` after copying the final `Actor.ts` and `index.ts`. From each package root, `node --input-type=module < /tmp/effect-alignment-review-probes/stop-request-static.mjs` exited 0 on Effect 4.0.0 and 4.1.4, with `{"sameFunction":true,"accepted":"accepted","worker":"Success"}`. The peer-floor namespace check also exited 0 with `./node_modules/.bin/tsc --ignoreConfig --strict --noEmit --skipLibCheck --target ES2022 --module NodeNext --moduleResolution NodeNext stop-request-static-types.ts`. The first form omitted `--ignoreConfig` and exited 1 with TypeScript 6's TS5112; the corrected command checks the intended file.

The documented procedure in `packages/core/test/settlement/README.md` ran `pnpm build` and `node dist/scripts/certify.js scripts/settlement.config.mjs`; the generator returned `{"passed":true,"failures":[]}`. Certificate commit `843a07ba` records the output. `pnpm test:coverage` exited 0: 160 files and 4,029 tests passed, with 98.36% lines and 95.27% branches. `pnpm check` exited 0: strict Effect diagnostics checked 348 files without errors or warnings, TypeScript and the settlement gate passed, and all 14 binary tests passed. The story remains in progress for independent review.

### 2026-11-18 — Add an opt-in stop request

The owner selected: “Add an opt-in stop request; change cyclic callers.” Preserve the normal external stop cleanup barrier. A finalizer whose stop would depend on that finalizer must opt in and wait only for request acceptance; it must not await stop completion from the same dependency cycle. Existing unmarked raced stop calls remain outside this opt-in boundary. Record the limitation without presenting the request acknowledgement as completed cleanup.

- Design and implement a scoped, explicitly supervised stop request with distinct acceptance and completion observations. The completion observation must report the worker's actual final exit, including cleanup defects and interruption. Do not claim that it describes a competing stop or a stronger general stop guarantee than the actor provides.
- Keep the worker owned by a scope that can outlive the cyclic finalizer. Do not detach it. Document the required supervisor relationship, the meaning of acceptance and unavailability, and the prohibition on awaiting completion inside the cycle. Reject an unsafe supervisor when it can be identified reliably; do not infer wait dependencies from inherited context or scheduler timing.
- Keep repeated requests and observations well-defined. Preserve the existing `stop` behavior for independent callers and existing error unions. Do not alter unrelated public contracts or the opted-in owner-close helper.
- Add deterministic coverage in the existing COV-1 spec for the terminal finalizer using the opt-in request, the independent stop barrier, repeated requests, supervisor closure, and worker exit or defect publication. Cover a cleared finalizer context. Preserve the existing direct re-entry checks. Check the new API on Effect 4.0.0 and 4.1.4, and run the affected package gates and settlement certificate after source changes.
- Update the public entry-point and usage documentation. Record the user decision, the exact scope of the opt-in, and any remaining unsupported unmarked cycle. A fresh independent review must examine the new request and terminal callback handoff.

The user also asked for five more iterations. The review limit is extended from 20 to 25 for that request. Do not use the old limit to end this repair.

**Implementation:** Architecture commit `7a22f325` records the boundary. Source commit `cc499da8` adds `makeStopRequest` and `StopRequest`: a supervisor-owned worker acknowledges one request and publishes its actual fiber exit after child cleanup. The worker clears private processing and closing markers while retaining application services. It rejects a supervisor inside the actor's enclosing scope and rejects actors whose ownership belongs to another package copy. `Errors.StopRequestSupervisorError` is a separate helper error; `XStateError` remains unchanged. Test commit `fa3753a0` covers direct and raced terminal-finalizer requests with cleared context, both cleanup policies and both owner strategies, independent stop waiting, repeated requests and observations, captured services, unsafe supervisors, synchronous execution, actual worker defects, held child cleanup and supervisor interruption. The unmarked raced stop remains unsupported.

The first COV-1 run timed out in a new test for a defective actor finalizer after startup had completed. The worker had not exited; its completion was not lost. On Effect 4.0.0 and 4.1.4, `/tmp/effect-alignment-review-probes/stop-direct-defect-phase.mjs` showed the same direct-stop behavior: with startup-first, `{"stop":"pending","sameDefect":false,"ownerClose":"Success","ran":true}`; with resource-first, `{"stop":"Success","sameDefect":false,"ownerClose":"Success","ran":true}`. The exact earlier `7458ba63` actor source produced the same results on Effect 4.0.0. The corresponding `stop-request-defect-phase.mjs` and `stop-request-resource-defect-phase.mjs` probes show respectively a pending worker and a successful worker on both peers. Story 1.2 owns the completed-start cleanup-defect boundary; the request cannot report an exit that `actor.stop` did not produce.

The cleanup-defect regression retains its exact defect assertion for a different boundary: startup is still pending when stop begins. On both peers and both cleanup policies, `stop-request-pending-defect.mjs` returned `accepted: "accepted"`, `start: "Success"`, `completion: "Success"`, `workerExit: "Failure"`, `sameDefect: true`, and `ran: true`. Here `completion: "Success"` is the observation effect's success; its value is the failed worker exit. This does not claim a fix for the completed-start case.

For each peer, run `node --input-type=module < /tmp/effect-alignment-review-probes/<name>.mjs` from `packages/core` for Effect 4.1.4 or `/tmp/effect-alignment-peer-floor.EIdZQw` for Effect 4.0.0. `stop-request-peer`, `stop-request-child-cleanup`, `stop-request-sync`, `stop-request-scope-and-service`, `stop-request-pending-defect` and the earlier `terminal-adapter-owner-stop-overlap` exited 0 on both. The terminal probe kept start, completion and independent stop pending until finalizer release, then all succeeded. A supervisor interrupted during held cleanup waited for release and the actual worker exit reported interruption. A closed supervisor returned unavailable on repeated requests. The worker-child probe kept completion pending until child cleanup ended. Both peers rejected a supervisor inside the actor lifetime and retained the captured application service.

`stop-request-cross-copy.mjs` rejected a foreign actor with `StopRequestSupervisorError` on both peers; it did not bypass the scope check. Run it with the same command and set `STOP_REQUEST_OTHER_DIST` to `/var/folders/x_/mlr9mcxd5gq0csqytn1dlr1c0000gn/T/effect-alignment-two-copies-giv0iwx8/dist2/index.js` for 4.1.4, or `/var/folders/x_/mlr9mcxd5gq0csqytn1dlr1c0000gn/T/effect-alignment-two-copies-floor-dazlo1qn/dist2/index.js` for 4.0.0. Both commands exited 0 with the message `The actor's scope is not available in this package copy`.

`stop-request-owner-supervisor.mjs` used the actor's owner as the supervisor. Closing that owner before the cyclic finalizer requested stop returned `unavailable` on both peers and both sequential and parallel owners; start and close succeeded. The application must choose a supervisor that stays alive through the request. Scope ancestry cannot reveal every application-created dependency.

The final COV-1 run passed 214 tests. P14 and CONC-2 passed 24 tests; the affected upstream actor, spawn, spawnChild and invoke files passed 134. The test TypeScript check, targeted ESLint, documentation audit and `pnpm check-docs` passed. Reference commits `708566a8` and `0b97d616` describe the request, its error, unavailability and the existing defect boundary. The documented settlement procedure in `packages/core/test/settlement/README.md` ran `pnpm build` and `node dist/scripts/certify.js scripts/settlement.config.mjs`; the generator returned `{"passed":true,"failures":[]}`. Certificate commit `9138feec` records the generated output. `pnpm test:coverage` exited 0: 160 files and 4,029 tests passed, with 98.36% lines and 95.27% branches. `pnpm check` exited 0: strict Effect diagnostics checked 348 files with no errors or warnings, TypeScript and the settlement gate passed, and all 14 binary tests passed.

### 2026-11-18 — Preserve raced finalizer stop re-entry

The terminal stop barrier introduced a further re-entry regression. A terminal callback interruption finalizer can replace its Effect context and await `Effect.raceFirst(self.stop, Effect.never)`. On Effect 4.0.0 and 4.1.4, startup then remains pending and the finalizer does not return. An isolated build with the exact prior `Actor.ts` from `7458ba63` returned both successfully. The probe is `/tmp/effect-alignment-review-probes/terminal-finalizer-cleared-context-race.mjs` (SHA-256 `6e5a03a774db1a6c2116e393194290970565af0f595aff41bdf84f9112eff3d8`).

A paired finalizer clears the same context, forks `self.stop` into an independent observer scope, and holds cleanup. On both peers the independent stop correctly stays pending until cleanup is released; the earlier source returned it early. The paired probe is `/tmp/effect-alignment-review-probes/terminal-finalizer-cleared-independent-stop.mjs` (SHA-256 `cb148a87b7540077f521e37c1933ead1c0da31b22190120eba8c72e192cfacfa`). The outer owner close returned while that finalizer was held on both the current and earlier source; do not treat it as proof of callback completion.

- Seek a design that preserves both the raced re-entry and the independent stop barrier. Do not infer a dependency from inherited context alone, add scheduler timing heuristics, detach work, or weaken existing cleanup assertions. Preserve the opted-in owner-close request and all other completed repairs.
- Add deterministic coverage and verify both Effect peers if a safe design is found. If the public Effect APIs cannot distinguish the cases without another contract change, record the exact conflict and report it; do not silently extend the user's owner-close marker decision to stop.

**Investigation:** The actor source remains `89f556e4`. Run each probe as `node --input-type=module < /tmp/effect-alignment-review-probes/<name>.mjs` from `packages/core` for Effect 4.1.4, or `/tmp/effect-alignment-peer-floor.EIdZQw` for Effect 4.0.0. Both commands for `terminal-finalizer-cleared-context-race` exited 0 and reported `{"start":"pending","close":"Success","finalizerEntered":true,"finalizerReturned":false}`. Both commands for `terminal-finalizer-cleared-independent-stop` exited 0 and reported `{"before":{"reached":true,"start":"pending","close":"Success","stop":"pending","finalizerReturned":false},"after":{"returned":true,"start":"Success","close":"Success","stop":"Success","finalizerReturned":true}}`. The successful close does not establish callback completion. The raced pending result is a failure, not a passing startup outcome.

The later-choice probe forks the same `self.stop` in an independently owned scope after clearing the finalizer context. Only after the stop has begun does an external signal tell the finalizer to await either that fiber or a separate release. `/tmp/effect-alignment-review-probes/terminal-finalizer-later-choice.mjs` has SHA-256 `b99fac6e6889d89aedbd52237d26e9d45450f776e3cf49c2f818a8604d40db3f`. On both peers, both choices had the same before and during result: `{"start":"pending","stop":"pending","close":"Success","finalizerReturned":false}`. After the separate release, the independent choice reported `{"allReturned":true,"start":"Success","stop":"Success","close":"Success","finalizerReturned":true}`; the dependent choice reported `{"allReturned":false,"start":"pending","stop":"pending","close":"Success","finalizerReturned":false}`. Each probe command exited 0 because its assertions establish these observed states; the dependent case remains unresolved.

The observation-only copy `/tmp/effect-alignment-review-probes/terminal-finalizer-later-choice-observe.mjs` has SHA-256 `c6026b156cce8f1d45a8eadcb2d0dc9aab6856d3853ed60281b972564576f8b9`. On the isolated Effect 4.0.0 build at `/tmp/effect-terminal-prior-check`, its `Actor.ts` matched commit `7458ba63`. Before the choice, both cases reported `{"start":"pending","stop":"Success","close":"Success","finalizerReturned":false}`. After the choice, the dependent case completed start and the finalizer; the independent case still held start and the finalizer even though stop had returned. After release, both completed. The command exited 0. This confirms the earlier implementation avoids the cycle by releasing the independent stop before cleanup.

The public `Fiber` interfaces in both peers expose no parent, observer list or wait graph. `/tmp/effect-alignment-review-probes/race-fork-context.mjs` (SHA-256 `78071798ebc89bc522c799867c108a03a3beefcac6207bf13172c1f55f5bc4ec`) exited 0 on both peers. Its raced and independent children both shared the marker, context and cache and exposed no parent. No supported signal found by this investigation tells the actor whether a finalizer will later wait for the forked stop. Returning that stop early breaks the independent barrier; waiting for startup leaves the dependent finalizer waiting for itself. A context marker or a scheduler delay cannot safely resolve the later choice.

An application can avoid this sampled cycle cooperatively: fork stop into a separately owned supervisor scope, return from the finalizer without awaiting stop, and observe the stop fiber from outside the finalizer. `/tmp/effect-alignment-review-probes/terminal-finalizer-owned-stop-request.mjs` (SHA-256 `f357dec5fbddf42cc9daa1480bdd1bac80be28e4138acf53a02785fc505213c0`) exited 0 on both peers and reported `{"allReturned":true,"start":"Success","stop":"Success","close":"Success","finalizerReturned":true}`. The supervisor must outlive the finalizer and must not itself be awaited by that finalizer. This is an application-side workaround, not a repair for existing raced calls.

The remaining choices require an explicit contract decision: preserve the external stop barrier and require cooperative finalizer requests; introduce a separately designed opt-in stop request with owned completion; or restore the earlier early-return behavior and weaken the independent barrier. The existing owner-close request does not authorize a new stop API. No source or test change was made, and the previous package checks remain valid. The story remains in progress with the raced finalizer regression open.


### 2026-11-18 — Wait for the overlapping terminal callback

The follow-up review found a terminal startup handoff that still returns too early. If an owner close has already claimed the enclosing scope while an uninterruptible terminal devTools callback is held, a concurrent external stop calls `Scope.close` on the closed scope and returns while the callback and startup caller are still pending. The existing main build also returned from stop early, but the current startup contract owns this callback and requires stop to wait for the terminal handoff. On Effect 4.0.0 and 4.1.4, the controlled probe returned stop success before release; after release, it preserved the callback defect on the startup caller. The probe is `/tmp/effect-alignment-review-probes/terminal-adapter-owner-stop-overlap.mjs` (SHA-256 `d2925a1b05f6df70fb0c743c412d962f5378f9eab3ef0596339295a4b6e7ddda`).

- Keep an external stop pending until the already-closing terminal callback and its startup handoff finish. Preserve the callback's defect for the startup caller and the existing stop and owner-close outcomes. Cover both a successful callback and a defective callback.
- Preserve direct callback and finalizer re-entry without a self-wait, independent closer behavior, synchronous operation, scope ownership, both cleanup orders, and all opted-in owner-close request tests. Do not weaken an existing cleanup assertion or detach work.
- Add deterministic held-callback regressions. Verify both Effect peers, the affected actor and devTools checks, and the package gates after the source change. Refresh the settlement certificate when required.

Source commit `89f556e4` waits for the shared startup outcome after the stop requests scope closure. This covers a scope another closer already claimed. Stop does not inherit the callback defect; the startup caller still receives it. The callback fiber records its identity so a direct callback or its finalizer can call stop without waiting for itself, even after replacing its Effect context. An independent stop still waits. Test commit `70ddd50a` covers both cleanup policies, successful and defective callbacks, direct and finalizer re-entry, and an independent stop during held finalizer cleanup.

The initial wait-only repair exposed a second self-deadlock when a callback finalizer replaced its context before calling stop. On both peers, `/tmp/effect-alignment-review-probes/terminal-finalizer-cleared-context.mjs` then reported `start: pending`, `close: Success`, `finalizerEntered: true`, and `finalizerReturned: false`; the earlier build returned both successfully. The final repair reports `start: Success`, `close: Success`, `finalizerEntered: true`, and `finalizerReturned: true` on both peers. The overlap probe now reports close, start and stop pending before release. After release, close and stop succeed; start succeeds for a successful callback and fails with the same defect for a defective callback.

On the final source, `CI=true pnpm exec vitest run test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts` passed all 205 tests. The combined P14 and CONC-2 files passed 24 tests. `CI=true pnpm exec vitest run --config vitest.upstream.config.ts test/upstream/actor.test.ts test/upstream/spawn.test.ts test/upstream/spawnChild.test.ts test/upstream/invoke.test.ts` passed 134 tests. `pnpm exec tsc -p tsconfig.test.green.json --noEmit`, targeted ESLint, `pnpm run docs:audit`, and `pnpm build` exited 0. The isolated Effect 4.0.0 build used `./node_modules/.bin/tsc -p tsconfig.build.json` after copying the final `Actor.ts`; it exited 0. The main build used Effect 4.1.4.

For each peer, the terminal overlap, cleared-context finalizer and owner-close completion probes exited 0 when run with `node --input-type=module < /tmp/effect-alignment-review-probes/<name>.mjs` from the package root. The six unaffected asserted owner-close probes also exited 0 on both peers. The original `owner-close-independent-supervisor.mjs` exited 1 on both peers because it expected the worker's earlier published success after supervisor interruption. The corrected `owner-close-independent-supervisor-final-exit.mjs` exited 0 on both: the supervisor stayed pending during held cleanup and the completed worker exit reported interruption. This matches the later worker-exit repair.

The documented procedure in `packages/core/test/settlement/README.md` regenerated the certificate with `pnpm build` and `node dist/scripts/certify.js scripts/settlement.config.mjs`. The generator returned `{"passed":true,"failures":[]}`. Certificate commit `14c9fecd` records the result. On these source and test commits, `pnpm test:coverage` exited 0: 160 files and 4,020 tests passed, with 98.35% lines and 95.3% branches. `pnpm check` exited 0: strict Effect diagnostics checked 348 files, TypeScript and the settlement gate passed, and all 14 binary tests passed. The story remains in progress for independent review.


### 2026-11-18 — Implement the opted-in owner-close request

Source commit `80b05cf9` adds `makeOwnerCloseRequest`. The current Effect scope owns its worker. `request` acknowledges acceptance without waiting for owner cleanup. `completion` reports this worker's exit and whether it claimed the owner scope. A losing worker does not claim the result of a concurrent close. A closed supervisor reports an unavailable request. The worker uses an independent scheduler with the creator's execution mode and preserves captured finalizer services. It does not change unmarked `Scope.close` calls; the known raced self-close remains outside this opt-in contract.

The constructor rejects a supervisor inside an owner when their ancestry contains a parallel scope. It returns `Errors.OwnerCloseSupervisorError` before starting the worker. This applies on both peer versions for a consistent API. A parent or separately owned supervisor can close a parallel owner. A sequential owner can supervise the sampled actor-owned worker. The application must avoid adding a separate dependency cycle between owner cleanup and supervisor closure. The reference page and architecture AD-12 record this public boundary.

The restriction follows two controlled findings. On Effect 4.0.0, a worker owned directly by a parallel owner left its completion pending, although actor cleanup and unregistering finished. Effect 4.1.4 completed the same case. A separate lease prototype used an inherited close marker to avoid that wait, but an independent supervisor close then returned before held owner cleanup. That prototype was rejected. With the implemented worker and an independent supervisor, the latter close remained pending until cleanup was released on both peers. The probes are `/tmp/effect-alignment-review-probes/owner-close-parallel-owner.mjs`, `owner-close-lease-independent-race.mjs`, and `owner-close-independent-supervisor.mjs`.

Effect 4.0.0 could also close the supervisor between the two installation checks inside `forkIn`, leaving the worker alive. The implementation rechecks the supervisor after installation and interrupts the worker before returning it. `/tmp/effect-alignment-review-probes/owner-close-worker-installation.mjs` now reports `unavailable`, `claimed: false`, and an interruption on both peers. `/tmp/effect-alignment-review-probes/owner-close-parallel-safe.mjs` confirms both cleanup policies with an independent supervisor and rejects owner, child and parallel-child unsafe ancestry on both peers. The parent-link probe confirms a parallel owner remains linked to its parallel parent, and both policies release start and send. The synchronous-call probe succeeds for direct and raced requests after asynchronous actor creation on both peers.

For each peer, run `node --input-type=module < /tmp/effect-alignment-review-probes/<name>.mjs` from that peer's package root. The final asserted probe names are `owner-close-worker-installation`, `owner-close-parallel-safe`, `owner-close-parallel-parent`, `owner-close-actor-owned-worker`, `owner-close-independent-supervisor`, `owner-close-async-actor-sync-call`, and `owner-close-peer-exit`. All seven exited 0 on both Effect 4.1.4 and the isolated 4.0.0 peer. The last probe confirmed that the original supplied exit reaches the owner finalizer. The floor build used `./node_modules/.bin/tsc -p tsconfig.build.json` in `/tmp/effect-alignment-peer-floor.EIdZQw` after copying the three changed source files; it exited 0.

The COV-1 suite passed 199 tests after test commit `59256419`. It covers direct and raced requests, both cleanup orders, held interruption and resource cleanup, actor-owned and independent workers, competing closure, interruption, cleanup defects, closed scopes, installation, supplied close exits, creator scheduler closure and synchronous operation. The upstream export suite passed 24 tests. Targeted ESLint, `tsc -p tsconfig.test.green.json --noEmit`, and `pnpm run docs:audit` passed. `pnpm test:coverage` passed 160 files and 4,014 tests, with 98.35% lines and 95.29% branches. The filtered COV-1 command initially exited 1 because the no-skip guard rejected its 187 filtered-out tests; the complete COV-1 run passed.

After the assertion-only test commit `23a1218e`, COV-1 again passed 199 tests and the test TypeScript check passed. The actor source and coverage inputs did not change. The affected upstream actor, spawn, spawnChild and invoke files passed 134 tests with the upstream Vitest configuration.

The documented procedure in `packages/core/test/settlement/README.md` regenerated the certificate: `pnpm build`, then `node dist/scripts/certify.js scripts/settlement.config.mjs`. The generator returned `{"passed":true,"failures":[]}`. Certificate commit `c2e082ac` records the output. `pnpm check` exited 0 on the same source and test commits. It passed Effect diagnostics for 348 files, TypeScript, the settlement gate, and all 14 binary tests. Keep the story in progress for independent review.

### 2026-11-18 — Add the opted-in owner-close marker

The user chose: “Add an explicit close marker; callers opt in.” Implement that choice without changing the intent contract. The user also chose to keep both cleanup orders and asked for full fidelity and the cleanest architecture. Treat the marker as an explicit request to close the owner, rather than claiming that an awaited scope close has completed. A startup or its raced child must be able to make that request without waiting for the close that interrupts startup. The close work must remain owned; it must not be detached. Preserve the startup-first and resource-first rules for their existing users.

- Provide and document a clear opt-in operation for custom startup that needs to close its owner. Preserve existing APIs and normal unmarked behavior. The known unmarked `Scope.close` race remains outside the opted-in contract; do not describe it as fixed. A request acknowledgement must not be presented as completion of all owner cleanup. An independently running close can win, and Effect can return from a second `Scope.close` before the first finishes.
- Add deterministic regressions for direct and raced opted-in requests under both cleanup orders. Hold startup interruption cleanup and actor resources to prove the selected order, release starts and sends, and unregister the actor. Preserve original failure and cleanup-defect reporting. Test an independently forked closer, an overlapping external owner close, caller interruption, an already closed owner, and the worker installation race. Do not claim a shared owner-close result unless the implementation proves it for the actual closing operation.
- Keep synchronous actor operation, actor and scope ownership, captured services, existing startup and child ordering, and the no-detached-work boundary. Evaluate the probes and prototype limits already recorded below; do not adopt an experiment that breaks parent scope links, parallel closure, closed-parent creation, or other existing contracts. Test new Effect APIs on 4.0.0 and 4.1.4. Run the affected package checks and update the settlement certificate if source changes require it.


### 2026-11-18 — Repair default owner interruption and child stop waits

The user asked to unblock the startup story and to keep both cleanup rules. Repair the two verified cycles incrementally. Preserve the resource-first opt-in, the default cleanup order, actor-owned work, original interruption and defect outcomes, synchronous execution, terminal publication, and all prior child-order and mailbox regressions. Do not change the intent contract.

- Under the default startup-first policy, owner closure must interrupt startup before it runs actor-resource finalizers. If a resource finalizer waits for the startup interruption handler, owner close, startup, pending sends and unregistering must complete without a manual signal. Keep the resource open until the startup interruption finalizer ends; preserve the separate resource-first behavior for logic that opts in. The opposite default dependency, where startup interruption cleanup waits for an actor resource, remains recorded for story 1.2.
- A parent can queue a stop for an installed child while that child's macrostep waits on an independently owned actor's already-pending startup. If the parent then stops externally, release the child wait, finish the parent macrostep and child cleanup, and complete the parent send and stop without releasing or stopping the independent actor. When the parent does not stop, retain the queued child-stop order and let the child's macrostep finish first.
- Add deterministic regressions for both cases. Verify the default and resource-first cleanup orders, both Effect peer versions, previously passing stop-first and owner-first races, synchronous workflows, child stop transitions, cross-copy startup and emissions timing. Run the affected package checks and full coverage after the source change; refresh the settlement certificate as required.

**Implementation status:** Source revision `a100fdda` claims the default lifetime close, interrupts startup and waits for its interruption cleanup, then runs actor-resource finalizers. The resource-first policy retains its separate ordering. An installed child's queued stop now propagates a stopping signal when the parent stops, releasing the child's wait for independently owned startup while still waiting for the child stop transition and cleanup. The no-parent-stop path preserves the normal queued order. COV-1 passed 186 tests, including held default cleanup and an independently forked owner close. The affected upstream files passed 134 tests. Typecheck, targeted ESLint and the documentation audit passed. `pnpm test:coverage` passed 4,001 tests across 160 files, with 98.34% lines and 95.27% branches. After that run, the tests were strengthened to join the same observed fibers and require successful exits; the actor source did not change. The strengthened COV-1 and typecheck passed. `pnpm check` passed, including the settlement gate and 14 bin tests. Its full Effect diagnostic started before the assertion-only change. A subsequent diagnostic with the final test file and test project checked all 347 files and reported zero errors, warnings and messages.

Effect 4.0.0 compiled with `./node_modules/.bin/tsc -p tsconfig.build.json` in `/tmp/effect-alignment-peer-floor.EIdZQw`. Both peer versions passed the default-owner and parent-stop probes, both child-stop orders, and the existing stop-first, owner-publication, child transition, synchronous workflow, child-order, emissions and cross-copy startup probes. The floor stop-first and owner-publication probes used their previously recorded adapted fixtures. In both child-stop orders the observed sequence was `wait-enter`, `wait-exit`, `stop`, `cleanup`; the independent actor stayed registered and active. The certificate generator returned `{"passed":true,"failures":[]}` using the procedure in `packages/core/test/settlement/README.md`.

**Unresolved raced self-close regression:** A custom startup registers a resource finalizer and runs `Effect.raceFirst(Scope.close(owner, Exit.void), Effect.never)`. The closing race child waits for the startup worker to interrupt; the startup worker waits for that same race child to exit. On source `a100fdda`, Effect 4.0.0 and 4.1.4 both returned `{"default":{"start":"pending","send":"pending","cleaned":false,"registered":true},"resourceFirst":{"start":"pending","send":"pending","cleaned":true,"registered":false}}`. On prior source `fe6fac7e`, both peers returned the same result except `default.cleaned` was `true`. The existing main build returned `start` and `send` as `Success` with `cleaned:true` and `registered:true` under both policy labels. Run `node --input-type=module < /tmp/effect-alignment-review-probes/default-startup-raced-owner-close.mjs` from the relevant package root. The preserved prior builds are `/tmp/effect-alignment-prior-4.0-tqUy7R` and `/tmp/effect-alignment-prior-4.1-8omPzj`; the main comparison is `/var/folders/x_/mlr9mcxd5gq0csqytn1dlr1c0000gn/T/effect-alignment-creator-baseline-ga5w2kv9`. Each observed command exited 0, but the pending results are failures, not passes.

The default repair therefore adds a cleanup regression to an existing startup-wait cycle. A raced close and an independently forked close can inherit the same actor context and expose no supported parent link. A closing child can receive an interruption from the startup worker, but startup can also interrupt an independent closer without waiting for it. That signal alone does not prove a dependency. Returning from close before cleanup, closing resources before the interruption handler ends, or requiring an explicit dependency signal changes a contract. The user chose to keep both cleanup rules; no context-based shortcut was applied. Keep this story in progress until the raced self-close has an accepted design.

**Additional cooperative-close evidence:** A supervisor in a separately owned scope can wait on a `Deferred` close request and then close the actor owner. Startup signals that request without awaiting the close. With startup interruption cleanup held, both Effect 4.0.0 and 4.1.4 kept the default resource open and kept start, send, and the supervisor's close pending. After the hold was released, all three returned successfully, the actor unregistered, and the order was `interrupt-enter`, `interrupt-exit`, `resource`. The resource-first policy instead ran the resource before the interruption handler ended, as documented. The controlled probe is `/tmp/effect-alignment-review-probes/supervised-owner-close-held.mjs`; its Effect 4.0.0 copy is in `/tmp/effect-alignment-peer-floor.EIdZQw/`. The application must own the supervisor scope and must not await its close from startup. This is a cooperative workaround, not a repair for existing unmarked self-close races.

The COV-1 regression `[COV-1] [P0] a supervised owner close preserves the selected cleanup order` now covers that pattern for both policies. COV-1 passed 187 tests after it was added. Package typecheck and targeted ESLint also passed. The actor source and its previous coverage and peer-floor results are unchanged; the self-close decision remains pending.

**Supervisor ownership and failure evidence:** On Effect 4.0.0 and 4.1.4, closing the separate supervisor before startup requested closure interrupted its waiting closer. The later request had no consumer: start and send stayed pending, the actor remained registered, and its resource stayed open. An independent owner close then completed cleanup and released both waiters. A cooperative design therefore needs a live supervisor and a way to detect an unhandled request.

When the supervisor closed while owner cleanup was held, both versions kept supervisor closure pending until the resource finalizer ended. The closer's exit then contained interruption, while supervisor closure succeeded. If the held resource finalizer also defected, the closer retained the identical defect and supervisor closure still succeeded. The closer's cause also contained interruption on Effect 4.1.4, but not on 4.0.0. A cooperative design must observe the closer's outcome; supervisor closure alone does not report its defect. These observations apply to both cleanup policies and do not resolve the unmarked self-close cycle. The actor source blob was `26d57ef816e4da6be8382829683631b74cd26bee`. The probes are `/tmp/effect-alignment-review-probes/supervised-close-owner-ended.mjs`, `supervised-close-ownership.mjs`, and `supervised-close-cancel-defect.mjs`; matching copies are in `/tmp/effect-alignment-peer-floor.EIdZQw/`. Their SHA-256 values are respectively `9b40ed16b71cad7d4243b57b2c5420b10d1af978ec441f8b4bfab793fc0be39b`, `cc6f0a98df197ee2e14028fa1c5b5d26c36c819235723a9541812fd291b8b1b9`, and `02da94fe36efa55f3ae16306981d83342aef917268b9635dcc561150b43a15ae`.

**Acknowledged request prototype:** A temporary application-owned supervisor accepted a close request separately from its completion. With both cleanup policies and both Effect versions, its startup request released start and send after cleanup, and its completion retained the original resource defect. Closing the supervisor before the request produced an unavailable result; closing it during held cleanup waited for cleanup and preserved its completion result. A repeated request after completion remained acknowledged. The first prototype relied only on the worker's exit finalizer: with an already closed supervisor, Effect 4.1.4 interrupted the worker before that finalizer ran and left the request pending, while 4.0.0 returned unavailable. Adding a fiber observer as a completion fallback made both peers return unavailable in that case. The final probe `/tmp/effect-alignment-review-probes/acknowledged-close-request.mjs` and its floor copy have SHA-256 `4db2bac4268e8ec627b42e306e88e21e6dfadf49dd981df1d17d051aa859cd60`. This is a candidate protocol, not a production API: it uses an explicitly owned close worker and requires a changed caller, does not fix existing unmarked closes, and has not received a full race or compatibility review. The user's self-close decision remains pending.

**Concurrent-close review of the prototype:** The separately owned scope is not necessary in the sampled self-request cases. On Effect 4.0.0 and 4.1.4, the acknowledged worker also completed when it was owned by the actor owner or its child scope. The owner case worked when the worker was registered before or after the actor; both cleanup policies preserved their sampled order and defect outcome. This does not prove all ownership races safe. The probe is `/tmp/effect-alignment-review-probes/acknowledged-close-request-owned.mjs` (SHA-256 `b9d44b7e7ec5e659f9742a1aa2d97079e550357059e346999a70d6ff0c05fa56`); its peer-floor copy matched.

The prototype cannot yet represent shared owner cleanup completion. When an external close already held an actor resource finalizer, a later request returned success and its completion was `Success` before the resource closed. If that resource then defected, the external close retained the defect while the request completion remained successful. This occurred with either cleanup policy, with both owner-scoped and independently scoped workers, and on both Effect versions. `Scope.close` on the already-closing owner returned for the later call; that call's exit was not the first close's outcome. The candidate must not claim a shared cleanup result without coordination of the actual closing operation. The probe is `/tmp/effect-alignment-review-probes/acknowledged-close-actor-external-race.mjs` (SHA-256 `d75bf4b68fb69b15cde13c5496fed92aefc72edbab26a7d8638b3d09f16f6686`); its peer-floor copy matched. The unmarked self-close decision remains pending.

**Managed close prototype:** A second temporary prototype routes explicit close requests and parent finalization through one worker and one completion result. On Effect 4.0.0 and 4.1.4, controlled startup-first and resource-first cases kept external close and parent close pending through held cleanup. Both received the original resource defect, and interruption of another waiter did not cancel cleanup. A parent-first close shared that same result, and the first requested exit reached the resource finalizer. The `/tmp/effect-alignment-review-probes/managed-close-shared-result.mjs` probe has SHA-256 `8f594555386faac3f9544a1aeef1167a350dde15a3d560eb7931c919a8c933a1`; a matching floor copy is in `/tmp/effect-alignment-peer-floor.EIdZQw/`. This prototype creates the owner with `Scope.make`, so the owner has no Effect parent link even though a parent finalizer closes it.

A variant using `Scope.fork(parent)` preserved the parent link and passed those sampled checks. It also introduced the scope's original parent finalizer alongside the managed finalizer. With a parallel parent and an injected yield before the managed finalizer, the original finalizer won: the managed external close returned success before held actor cleanup, and it missed the later defect. The variant also failed construction with `close worker unavailable` when the parent was already closed or closed during a controlled setup pause. The probes `managed-close-child-scope.mjs`, `managed-close-child-parallel-yield.mjs`, and `managed-close-child-construction.mjs` under `/tmp/effect-alignment-review-probes/` have SHA-256 values `186c4999e5c7acbf17cfe893a191970c4b7c0e58930063c723de3e014779debc`, `186881f688eef8ed09111e407f35aeca3bfa2a22be704d2e821e8341ee207f6a`, and `0f9024a95637d92ee51676c26d3ae776bbab615d95fab410a6339eb20758d41b`; matching floor copies produced the same observations. The yield is a test perturbation, not a result from the unmodified variant.

Neither variant fixes an unmarked `Scope.close` raced inside startup. On both peer versions, a raced close of either the parent or managed owner left start and send pending. Startup-first also left the resource open and actor registered; resource-first closed and unregistered them. The probe is `/tmp/effect-alignment-review-probes/managed-close-unmarked-race.mjs` (SHA-256 `ee64f65532357e35f92eac2bc9b43e2204124e0d89b4cc321db3302bf48a2791`) with a matching floor copy. The managed design remains an experiment, not an accepted production contract.

### 2026-11-18 — Repair owner-first closure and synchronous execution

The user requested an unblocked startup story and delegated the architecture choice. Continue the repair incrementally. Preserve the cleanup policies, user interruption outcomes, earlier owner and stop arbitration, actor-owned scheduler behavior, child ordering, captured services, and all passing regressions. Do not change the intent contract.

- In resource-first cleanup, an owner can claim lifetime closure before an explicit stop claims `finish`. If startup interruption waits for a held resource finalizer, release that finalizer and then complete owner close, stop, startup and pending sends. Do not let the `finish` operation wait for its own `ended` publication. Independent owners and external waiters must still wait for cleanup and terminal publication.
- Resource-first actor creation must complete when its supplied owner is already closed, or closes while `getInitialSnapshot` is paused. The existing main build returns after snapshot creation resumes. Avoid waiting for a terminal signal that cannot be published before creation registers its stop finalizer. Preserve the closed-scope guards and prevent later registration or startup after closure.
- Preserve `Effect.runSync` for a fully synchronous actor. The main build can create, start, send, observe the result, stop, and close the scope synchronously. Keep the actor-owned scheduler independent of a creator or caller that closes, preserve requested synchronous mode and the scheduler-fault protections, and do not turn asynchronous user work into synchronous work.
- Add deterministic regressions for both resource-first owner orders and the synchronous workflow. Verify the existing stop-first, owner-publication, held-cleanup, caller-interruption, scheduler-defect, child-order and emissions-order cases. Check Effect 4.0.0 and 4.1.4. Re-run the affected package checks and full coverage after source changes; refresh settlement certificates as required.

**Implementation status:** Source revision `fe6fac7e` distinguishes the finish publisher from independent owner closers. The publisher waits for scope cleanup without waiting for its own terminal signal. Creation does not wait for a stop finalizer that it has not installed. If owner cleanup is held while the initial snapshot resumes, creation returns as on the baseline; an external start still waits for cleanup.

A synchronous caller can help flush ready actor-owned dispatchers only while it waits. The actor's own scheduler remains the fallback if that caller or its scheduler disappears. Pending dispatcher references leave when their tasks run or scheduling fails; caller references leave when their waits end. Stop claims termination and shuts the mailbox before it requests a flush. Completed starts and re-entrant, pre-start, stopped and invalid sends do not flush unrelated work. Synchronous create, start, send, snapshot, stop and scope closure work with `Effect.runSync`; a startup held on a `Deferred` still reports `AsyncFiberError`.

**Verification:** COV-1 passed 183 tests, and the four affected upstream files passed 134. The final `pnpm test:coverage` passed 3,998 tests across 160 files, with 98.34% lines and 95.25% branches. The documentation audit found no gaps. The certificate was regenerated by `packages/core/test/settlement/README.md` using `pnpm build` and `node dist/scripts/certify.js scripts/settlement.config.mjs`; generation returned `{"passed":true,"failures":[]}`. The final `pnpm check` passed, including zero Effect diagnostics across 347 files, the settlement gate and all 14 bin tests.

Effect 4.0.0 compiled with `./node_modules/.bin/tsc -p tsconfig.build.json` in `/tmp/effect-alignment-peer-floor.EIdZQw`. Both 4.0.0 and 4.1.4 passed the owner-first stop, closed-owner creation, owner closure during a snapshot, held creation cleanup, three synchronous workflow, repeated-start ordering, immediate-stop ordering, closed caller and creator scheduler, mailbox scheduler defect and held startup-fork defect probes. Each used `node --input-type=module < /tmp/effect-alignment-review-probes/<name>.mjs` from the relevant package root. Both versions also passed the stop-first, owner-publication, child-order, emissions and cross-copy startup probes. A synchronous startup containing `Effect.yieldNow` matched the baseline, and a synchronous actor-scheduler defect retained its original error and ran cleanup once. The known cross-copy stop case remains deferred to story 5.2.

The unadapted Effect 4.0.0 `stop-first-start-fails`, `start-before-stop-cleanup` and `owner-close-publication-race` probes did not reach their intended scheduler boundaries. Their `-floor` fixtures did: stop claimed first and both calls succeeded; the event entered while start and stop waited, and both returned after cleanup; and owner closure waited for resource release while start and send completed before the owner returned. The floor owner fixture also completed stop afterward. These are the floor results; the unadapted outcomes are not counted as passes.

### 2026-11-18 — Restore child compatibility and scheduler mode

The user asked to unblock the startup story and delegated the design. Continue the repair beyond the earlier iteration limit. Preserve the existing cleanup policies, startup barriers, interruption outcomes, owned work, captured application services, and passing mailbox and re-entry regressions. Do not change the intent contract or weaken existing assertions.

- An initial action of a child spawned during a parent macrostep can call its own `start`. Ensure that the child sees its own processing identity during its initial update, even when creation captured the parent's context. The child's start and the parent's send must complete once. Keep cross-copy cycle detection, child order, independent waits, and finalizer re-entry intact.
- Preserve Effect's requested synchronous scheduler mode while keeping the actor's scheduler independent of creator and caller lifetimes. Effect documents this mode as the remedy for request-owned scheduler timers on Cloudflare Workers. Do not let internal installation or recovery silently reintroduce an asynchronous timer dependency. Keep the asynchronous mode where the application requested it, and update the proposed scheduler decision and constructor documentation to match the chosen boundary.
- Restore the upstream stop transition for an already-started child. When the parent stops normally, a `fromTransition` child must receive `xstate.stop` and retain its active snapshot, including after restoration. The current parent-stopping race can release the parent before the child processes its queued stop. Preserve prompt cancellation for blocked startup, accepted-event ordering, cleanup barriers, and deadlock avoidance.
- Replace the new variable-based dynamic import in the cross-copy test with a loader form that the existing test walk can follow. The COV-4 fixture already uses `vi.resetModules()` with literal imports. Keep the two-module cycle assertion and do not add scanner exemptions or modify enforcement programs.
- Re-run the failed C16, P3, HARNESS-2 and CONF-8 checks after their inputs change. Re-run COV-1 and the affected compatibility and peer-floor checks. Run package coverage again after the final source and test changes, and refresh the settlement certificate when required.

**Implementation status:** Source revision `d4294533` omits the private processing marker from captured services, so a child initial action sees its own actor context. The actor and its installation and recovery schedulers retain the creator's synchronous or asynchronous execution mode with independent scheduler instances. An installed child processes its queued stop before its parent closes it. A wait edge preserves child-to-parent re-entry; a child still in startup retains the parent's termination escape. The cross-copy regression now resets modules and uses a literal import. Architecture AD-2 and the constructor documentation record the scheduler boundary.

**Verification:** COV-1 passed 173 tests, C16 and P3 passed 28, P14, CONC-2 and actor tests passed 29, and the affected upstream files passed 134. HARNESS-2 and CONF-8 passed 97 tests after the import repair. The final package coverage run passed 3,988 tests across 160 files, with 98.34% lines and 95.36% branches; it also passed C16, P3, HARNESS-2 and CONF-8 on the final source. Typecheck, build, targeted ESLint, the docs audit and `pnpm check` passed. The full Effect diagnostic reported zero errors and warnings across 347 files; the check also passed all 14 bin tests. The settlement certificate was regenerated by its documented command, and the gate passed.

Effect 4.0.0 and 4.1.4 both passed the new child self-start, synchronous scheduler and transition-child stop probes. The synchronous fault-recovery probe passed all six held-cleanup, interruption and cleanup-defect cases without scheduling an asynchronous callback. Both versions also passed the earlier startup, cross-copy, stop-first, self-interruption, child-order, accepted-event, mailbox, finalizer and emissions probes. The carried cross-copy stop and timer-outbox limitations remain assigned to their owning epics. Keep this story in progress for independent review.

### 2026-11-18 — Repair scheduler lifetime and cross-copy startup

The user requested an unblocked startup story and full fidelity. The next review found four regressions and one pre-existing cross-copy stop case. Repair the regressions incrementally. Preserve the two cleanup policies, all successful startup and termination checks, captured application services, mailbox order, terminal publication, and the prior re-entry repairs. Do not change the intent contract or add production test hooks.

- A creation scope can provide an actor's longer-lived owner scope while its own scheduler closes. Startup and sends must still complete once after that scheduler closes. A caller's independently scoped scheduler must also remain irrelevant after that caller is interrupted. This supersedes the earlier instruction to rely on the creator's captured scheduler as the actor's owner scheduler; a scope does not establish that scheduler's lifetime. Retain supported scheduler semantics and captured application services.
- If mailbox-worker installation defects after custom startup, terminate the actor and release pending and later starts and sends after cleanup. Preserve the original scheduler defect and prevent an unowned queued worker. Do not rely on a scheduler that just failed to perform recovery. Keep the earlier worker-installation, stop-first, interruption and cleanup-defect assertions where their fault remains applicable.
- Actors from two loaded copies of the package can start concurrently and await each other. Detect the combined wait cycle without a module-local blind spot. Keep unrelated independent starts waiting and preserve actor identity across root systems. The separately owned cross-copy stop case is pre-existing and remains tracked for story 5.2 unless this repair also resolves it.
- Actor closing markers must remain distinct when `globalThis` is non-extensible before actor creation. A finalizer that starts a different actor must start it once. Preserve captured-context re-entry and avoid depending on a successful write to the global object.
- Add deterministic regressions for each changed behavior. Verify both Effect 4.0.0 and 4.1.4. Re-run checks invalidated by changed source and refresh the settlement certificate when required. Retain the earlier scheduler, accepted-mailbox-event and emissions-order regressions.

**Implementation status:** Source revision `8e1a120b` gives startup, the mailbox worker and the mailbox queue an actor-owned scheduler. Startup wait edges live on their actor, so separate package copies can detect a shared cycle. Closing context uses actor identity and preserves captured ancestry without writing to `globalThis`. A failed mailbox installation attaches the worker before scheduling, then uses actor-owned recovery to retain the defect and complete cleanup. Application services remain captured. Initial snapshot creation still sees the creator scheduler; startup and mailbox transitions see the actor scheduler. Custom creator and caller schedulers no longer control those fibers. Architecture AD-2 records this compatibility change.

COV-1 passed 169 tests; P14, CONC-2 and actor tests passed 29; the affected upstream files passed 134. Typecheck, build, targeted ESLint and the docs audit passed. The documented certificate generation and settlement gate both passed. Effect 4.0.0 compiled and, with Effect 4.1.4, passed the closed-creator, closed-caller, yielded startup and later-send, frozen-global, captured-finalizer, cross-copy cycle, stop-first, held-cleanup, accepted-event and emissions-order probes. Both versions passed direct, queued and synchronous mailbox scheduling defects under both cleanup policies. The held-cleanup probe needed its scheduler injection moved from the caller to the actor; its original interruption and cleanup-defect assertions stayed intact. The old mailbox probe no longer injects a fault because its creator scheduler no longer owns the worker.

The separate cross-copy stop probe still waits until the other startup is released, as on the earlier build; story 5.2 retains that case. A closed creator scheduler can also strand a later system outbox timer callback and owner closure. The existing main build shows the same result. The time-and-adapters epic records that case under R27 and R28.

### 2026-11-18 — Repair startup scheduling and child stop ordering

The user requested an unblocked startup story and full fidelity. Repair the three verified findings incrementally. Preserve the two cleanup policies, scope ownership, interruption and defect outcomes, captured services, terminal barriers, earlier re-entry repairs and all unaffected passing tests.

- Schedule the actor-owned startup worker on the actor owner's captured scheduler, not the first caller's scheduler. If interruption closes a caller-owned scheduler after it queues work, actor startup must still run once and deliver the pending send. Check both cleanup policies and both Effect versions.
- Protect startup installation when a scheduler runs the queued task and then throws. The worker must not run user startup before its handle and ownership are installed. Preserve the scheduling defect for overlapping callers and clean up once. Check a scheduler captured by the actor owner as well as a caller-specific scheduler. Do not rely on a failing scheduler to execute its own recovery.
- Update the earlier scheduler-defect regression to fault the scheduler actually used for actor-owned startup. A faulty caller-only scheduler must no longer fault an actor-owned worker whose owner scheduler is healthy. Keep the original cleanup, interruption, stop-first and defect assertions rather than dropping them.
- Preserve the baseline child mailbox order when a send is accepted after the empty check but before deferred stop claims termination. The accepted event must not be dropped by that check-to-stop race. Also retain immediate cancellation when no earlier queued event needs processing. Do not hold a lock across user work.
- Add deterministic regressions for the scheduler and mailbox interleavings. Verify the stop and owner paths on Effect 4.0.0 and 4.1.4. Refresh settlement certificates when source changes invalidate them.

**Implementation status:** Actor-owned startup uses the owner's scheduler. Its worker waits until its scope owns its handle and the scheduler accepts the work. A separate scheduler runs cleanup after a scheduling defect. Deferred child stop claims an empty mailbox atomically with event acceptance, while the queued-stop wait remains interruptible.

COV-1 passed 165 tests, P14 and CONC-2 passed 24, and the affected upstream files passed 134. Typecheck, build, targeted lint, documentation audit and the regenerated settlement gate passed. Effect 4.0.0 and 4.1.4 passed the scheduler, held-cleanup, interruption, cleanup-defect, stop, owner and mailbox probes. The Effect 4.0.0 mailbox sweep reproduced the dropped event on the prior source and passed with this repair. Both versions completed the held-child emissions reader before owner closure and completed the child-finalizer emissions cycle. Earlier triage entries remain below as history.

### 2026-11-18 — Repair startup installation and terminal publication

The user requested an unblocked startup story and full fidelity. Continue the verified repairs without discarding passing work. Keep the documented startup-first default, resource-first opt-in, cooperative child-scope boundary and the termination-story deferrals.

- If the scheduler defects while the actor-owned startup fiber is being installed, do not leave the actor running without a worker. Preserve the original defect, unregister the actor and release overlapping starts and pending sends after cleanup. Cover both cleanup policies, including a held actor resource and a second start.
- When a separate owner closes an already-claimed resource-first lifetime, do not return from owner closure before startup and terminal waiter signals are completed. Keep self-close and finalizer re-entry non-waiting, and preserve the previously tested transition and resource cleanup order.
- Add deterministic regressions for both cases. Verify Effect 4.0.0 and 4.1.4, the held-cleanup barrier, interruption-only results and cleanup defects. Refresh settlement certificates when source changes invalidate them.

**Implementation status:** A failed startup fork now starts actor-scoped recovery and retains the scheduler defect for overlapping callers. Recovery waits for held resources, releases pending sends, unregisters the actor and reports a cleanup defect. A stop claimed first keeps its outcome. A separate resource-first owner close waits for both startup and terminal publication; re-entrant closure remains non-waiting.

COV-1 passed 162 tests, P14 and CONC-2 passed 24, and the affected upstream files passed 134. Typecheck, build, targeted lint and the regenerated settlement gate passed. Effect 4.0.0 and 4.1.4 passed the held-resource, caller-interruption and cleanup-defect probes under both policies. The adapted Effect 4.0.0 owner-publication probe reproduced the early return on the prior source and passed with the repair. The existing termination and finalizer-context deferrals remain unchanged.

### 2026-11-18 — Repair startup termination races and cleanup reporting

The user requested full fidelity and authorized the cleanest architecture. Repair the verified findings incrementally. Preserve the startup-first default, the explicit resource-first policy, completed scope and re-entry repairs, captured services, interruption identity, cleanup-defect behavior, peer-floor support and all unaffected passing tests.

- Arbitrate owner closure against startup failure at the actual claim. A failure observed only after lifetime closure must not publish an error snapshot. A failure observed before closure must retain its original outcome. Cover both orders.
- In resource-first logic, permit actor-resource cleanup to proceed while a stop transition waits for startup interruption cleanup. Keep terminal publication and external waiters behind the transition and both cleanup paths. Document that opted-in stop transitions must tolerate resources closing while they run. Preserve completed macrostep order.
- Preserve and report defects from a startup interruption finalizer when stop or owner closure wins. Do not replace the original actor error or discard the cleanup cause. Release waiters after cleanup and isolate any reporting failure.
- When a send registers its waiter before the mailbox shuts down, do not release it before actor cleanup finishes if the offer later fails. Keep genuinely later stopped-actor sends and re-entrant sends on their existing paths.
- A defective scheduler can fail the resource-first interruption helper before it signals startup, while a resource finalizer waits for that signal. Ensure a helper failure cannot strand the claimed finalizers or hide its cause. Do not detach actor work.
- Add deterministic regressions for each verified finding. Check relevant stop, owner, failure and defect orders on Effect 4.0.0 and 4.1.4. Refresh settlement certificates when source changes invalidate them. Keep the explicitly documented cooperative self-interruption boundary and the carried self-stop deferral below.

**Implementation status:** Lifetime closure now participates in startup-failure arbitration. A registered send whose mailbox offer loses to shutdown waits for terminal cleanup. Startup interruption defects are reported with their full cause, and reporter defects are isolated. Resource-first stop transitions can overlap resource finalizers; a lifetime gate keeps terminal waiters and separate owner closure behind the transition. The gate also completes when its transition worker defects before starting. The interruption request no longer needs a scheduled helper.

COV-1 passed 160 tests, P14 and CONC-2 passed 24, and the affected upstream files passed 134. Typecheck, targeted lint, changed-file Effect diagnostics, docs audit, both Effect builds and the settlement gate passed. Both Effect versions passed the owner/failure orders, transition-worker defect and interruption-defect probes. An adapted Effect 4.0.0 scheduler probe reproduced the old helper failure and completed with the repair. An isolated peer-floor comparison showed the registered send waiting through cleanup after the repair. The cooperative self-interruption, self-stop and independent finalizer-fork boundaries remain deferred.

### 2026-11-18 — Repair resource-first owner closure

The user directed, "Unblock the startup story," and then, "Full fidelity. do whatever is best for the cleanest architecture." Continue the repair and review loop without discarding passing work.

- When owner closure begins for resource-first startup, request startup interruption before running actor resource finalizers. A resource finalizer may wait for the interruption handler while that handler waits for the finalizer to start. Keep startup, send and closure waiters pending until both finish. Handle owner closure invoked by the startup fiber without making it await itself.
- Preserve the startup-first default, cleanup-defect reporting, terminal outcomes, captured services, macrostep order, actor ownership and the Effect 4.0.0 peer floor. Add deterministic tests for the resource/interruption handshake on owner closure and explicit stop.
- A self-interruption handler that waits for resource cleanup must initiate closure of a closeable child resource scope before waiting. The provided actor scope has type `Scope.Scope`, so do not cast it to `Scope.Closeable` or close the wider owner as a shortcut. Document this cooperative boundary for resource-first logic and test it on both Effect versions, including the interruption-only exit. Without that signal the same cycle exists on the baseline and is deferred to story 1.2; do not claim the policy detects it automatically.

**Implementation status:** Resource-first owner closure claims the lifetime close before it requests startup interruption. Claimed finalizers run even if interruption-helper setup defects. Nested closure does not create another helper, and the startup worker does not interrupt itself when it closes its owner. The closer remains the interruptor.

COV-1 passed 151 tests, P14 and CONC-2 passed 24, and the affected upstream files passed 134. Typecheck, both Effect builds, targeted lint, changed-file Effect diagnostics, the docs audit and the settlement gate passed. Effect 4.0.0 and 4.1.4 probes passed for the owner/stop handshake, cooperative self-interruption, captured services, child termination, cleanup defects and default order. The self-interruption and independent finalizer-fork boundaries remain deferred to stories 1.2 and 5.2 respectively.

### 2026-11-18 — Add an opt-in startup cleanup policy

After the cleanup-order conflict was explained, the user directed, "Full fidelity. do whatever is best for the cleanest architecture." Choose an explicit opt-in policy rather than guessing a finalizer's dependencies. This records the proposed additive public contract change before implementation.

Add an optional startup-stop cleanup policy to custom actor logic. The default preserves the existing startup-finalizer, stop-transition and resource-finalizer order. The resource-first opt-in lets actor-scope resources close while interrupted startup cleanup waits for them. Put the policy on the logic rather than only on root actor creation, so spawned and invoked actors can use it. Document that callers must opt in when startup cleanup depends on an actor-scope resource; without it, that dependency can deadlock.

The opt-in can also close resources while uninterruptible startup work is still running. Its documentation must state this consequence and require the logic to tolerate it. Check that termination and external waiters still wait until both startup and resource cleanup finish.

Update the existing resource-only regression to opt in, and keep the external-release and self-interruption order regressions on the default. Add coverage for root and child use, owner closure and explicit stop, cleanup defects and interruption causes. Verify that terminal signals and external callers wait for both resource and startup cleanup. Preserve macrostep order, captured services, actor ownership, emissions behavior and the Effect 4.0.0 peer floor. Do not detach actor work or use scheduler timeouts.

**Implementation status:** The optional `startupCleanupOrder` logic property now selects the existing `startup-first` default or an explicit `resource-first` policy. The resource-first worker belongs to an actor-owned child scope that is registered before actor resources. Stop requests interruption before closing resources, then waits for startup cleanup. The same handoff covers an actor already marked stopped. The policy documentation warns that resource finalizers can run while uninterruptible startup still uses those resources.

COV-1 passed 149 tests, P14 and CONC-2 passed 24, and the affected upstream files passed 134. Typecheck, targeted lint, build, docs audit, Effect 4.0.0 compilation and the settlement gate passed. Effect 4.0.0 and 4.1.4 probes passed for initial-snapshot resources, child termination, uninterruptible startup, cleanup defects and the default cleanup order. The existing finalizer-context boundary remains deferred to story 5.2.

### 2026-11-18 — Preserve both startup cleanup rules

The user chose, "Keep both rules and continue the design." Preserve the existing cleanup order for ordinary startup interruption while allowing a finalizer that depends on actor-resource cleanup to finish. Reuse the committed red regression, the passing subscriber repair and all unaffected verification results. Do not weaken either behavior silently or use a scheduler timeout as a dependency signal.

An additional COV-1 regression preserves ordinary ordering when an external fiber releases the same `Deferred` that the actor resource could release. It passes; the resource-only regression remains red. Controlled probes on Effect 4.0.0 and 4.1.4 show the same actor state before either release: the interruption finalizer is waiting, the `Deferred` is incomplete, and start and stop are pending. An external release preserves interruption, stop-transition and resource-finalizer order. Without that release, the current actor stays blocked. A finite decision to close the resource cannot distinguish a resource-only wait from an external release that occurs later, using the available state. No implementation change was made.

### 2026-11-18 — Repair subscriber closure and startup cleanup cycles

The fourth extended review found two reproducible startup and cleanup races. Repair the existing implementation incrementally. Preserve all earlier passing startup, cleanup-defect, emissions-order, finalizer re-entry, captured-service and peer-floor checks. Keep the documented finalizer-context compatibility boundary below.

- When an initial snapshot subscriber closes the actor owner from its callback, complete the actor's terminal handoff. Unregister the actor and release pending sends and starts after cleanup. The subscriber runs in its own scope while retaining the actor-processing marker; do not require it to be the startup fiber.
- When explicit stop interrupts custom startup, let a startup interruption finalizer wait for a resource finalizer registered in the actor's lifetime without deadlock. Complete both finalizers before releasing external waiters. Preserve the existing cleanup-cause behavior, external startup barrier, interruptibility and mailbox ordering.
- Add deterministic COV-1 regressions for both cases. Verify the owner-close and explicit-stop paths on Effect 4.0.0 and 4.1.4. Re-run affected checks and refresh settlement certificates only when source changes invalidate them.

The user authorized five extended iterations; this is iteration 10. The previous implementation results remain valid until their inputs change. Do not revert unaffected commits or edit the intent contract.

**Implementation status:** The subscriber owner-close repair passes its COV-1 regression and the Effect 4.0.0 and 4.1.4 probes. COV-1 passed 141 tests before the stop-cycle regression was added. P14 and CONC-2 passed 24 tests; the affected upstream files passed 134. Typecheck, build, targeted lint, peer-floor compilation and the settlement gate passed.

**Open stop-cycle repair:** The new COV-1 regression remains red: explicit stop waits for startup interruption before the actor resource can close. A concurrent interruption candidate resolved that cycle but started the stop transition before an earlier self-interruption finalizer finished. It also changed the normal cleanup order. The earlier self-interruption regression failed, so the candidate was removed. The public Fiber API does not expose the pending interruption cause while user cleanup is blocked. No safe distinction was found. The current source retains the earlier cleanup order; the new regression remains committed and failing.

### 2026-11-18 — Retain the finalizer-context compatibility boundary

The user requested, "Unblock the startup story." The original review treated a start forked from a finalizer as a new failure of this change. The same start returns before cleanup on the baseline build, and the public `Actor.start` contract says an already started or stopped actor is a no-op. The requested startup repair does not introduce that timing.

Retain the baseline non-waiting behavior for calls that inherit the actor's finalizer context, including a fork into a separate owner. Such a fork can return before cleanup. Keep unrelated external callers behind the shared startup and cleanup barrier. Keep direct and raced finalizer re-entry non-blocking. Reassess the independent-fork contract in story 5.2 with R6 and R47. This explicitly supersedes the independent-fork wait requirement in the older repair entry below; it does not change the intent contract or claim the stronger guarantee is implemented.

Effect 4.0.0 and 4.1.4 expose the same marker, context, cache, scope service, pending state and operation count for the raced and independent fibers, even after suspension. No supported parent or owner is exposed. Do not add a timing heuristic, detach actor work, or weaken unrelated startup barriers.

### 2026-11-18 — Resume the startup repair

The user requested, "Unblock the startup story." Resume iteration 9 from the independent-fork conflict below. Seek a design that preserves both cleanup guarantees. Keep the completed repairs and their valid verification results.

### 2026-11-18 — Error waiters and finalizer re-entry repair

The third extended review found three startup and cleanup failures. Repair the current implementation incrementally. Preserve the earlier cleanup-defect, interruptible inspection, emissions-order, captured-service, actor-key and peer-floor checks.

- When owner closure interrupts error inspection after a child startup failure, complete the child's terminal handoff. Release a send already waiting on that child and both current and late `emissions` readers after cleanup. Preserve the original actor error and keep the explicit-stop path working. Do not make user inspection uninterruptible.
- When a scope finalizer calls its own actor's `stop` during owner closure, do not let it wait for the closure that runs it. Keep an unrelated external stop waiting for cleanup and release startup and send waiters after the finalizer returns.
- An independent start forked into a separate owner from a finalizer must wait for cleanup, even though its context inherited the finalizer marker. Keep direct and raced finalizer re-entry non-blocking and preserve captured application services. Do not equate an inherited marker alone with a dependency on the finalizer.
- Add deterministic regressions for the three cases, including held cleanup and current and late readers. Re-run affected checks and peer-floor probes; refresh settlement certificates when source changes invalidate them. If the finalizer and independent-fork cases cannot be distinguished without changing an accepted contract, report the precise unresolved conflict; do not weaken either case silently.

**Implementation status:** The error-waiter and direct-finalizer-stop repairs pass their COV-1 regressions. COV-1 passed 140 tests, P14 and CONC-2 passed 24, and the affected upstream files passed 134. Typecheck, build, targeted lint, Effect 4.0.0 compilation and the settlement gate passed. The corresponding owner, stop and re-entry probes passed on Effect 4.0.0 and 4.1.4.

**Unresolved independent-fork conflict:** A finalizer can fork an independent `actor.start` into another owner. That start currently returns while cleanup is held. The existing direct and raced finalizer starts must return to avoid waiting for their own closure. On Effect 4.0.0 and 4.1.4, `raceFirst` and `forkIn` with immediate start give their new fibers the same captured context and cache, with no public parent. The current marker alone therefore cannot distinguish those cases. No safe distinction using the public fiber API was found. The independent-fork probe remains the failing regression; it was not added to the passing COV-1 suite. The raced re-entry behavior remains unchanged.

The user authorized five additional repair iterations, numbered 6 through 10. Iterations 6 through 8 are complete. Iteration 9 has two passing repairs and one unresolved case. Iteration 10 has not started. Do not revert unaffected commits or edit the intent contract.

### 2026-11-18 — Captured finalizer re-entry repair

The second extended review found a cleanup cycle when an actor is created inside another actor's finalizer. Repair the current implementation incrementally. Keep the existing startup, cleanup-defect, inspection cancellation, emissions timing, child order and peer-floor checks.

- A finalizer registered through `Effect.addFinalizer` can capture an earlier actor's closing context. When that finalizer re-enters its own actor's `start` during cleanup, it must not wait for the closure that runs it. Preserve the captured application services and protect unrelated actors from stale closing markers.
- Add a deterministic regression that creates a separately owned actor in another actor's direct finalizer, registers its own re-entrant finalizer during initial snapshot creation, starts it with pending custom work, then closes its owner. Verify both owners close, the nested startup and send waiters return, and the finalizer runs once. Cover explicit stop or owner closure where relevant.
- Keep an external start waiting until cleanup finishes. Do not make every start on a closed scope return early, add public test hooks, or change emission termination. Re-run affected checks and peer-floor probes; refresh settlement certificates when source changes invalidate them.

The user authorized five additional repair iterations, numbered 6 through 10. This is iteration 8. Do not revert unaffected commits or edit the intent contract.

### 2026-11-18 — Interruptible error reporting and owner closure repair

The first extended review found two owner-closure failures. Repair the current implementation incrementally. Keep the cleanup-defect result, original actor error, stop-first arbitration, shared startup result, mailbox barrier, child order and previous regressions.

- Keep user inspection callbacks interruptible during both an initial action failure and a custom-start failure. When parent stop or owner closure occurs while inspection is held, cancel the owned callback, release startup and stop callers, close child resources and unregister the actors. Preserve the original actor error and normal error relay order when termination does not interrupt it. Protect only the error-publication handoff needed to keep current and late `changes` readers from being stranded.
- Restore the previous emissions termination behavior for owner closure. A child finalizer that drains its parent's `emissions` must finish, so owner closure and startup waiters can return. Keep the existing ordering observed on the baseline, while preserving the startup and cleanup guarantees owned by this story. The emissions API simplification remains in story 2.1.
- Add deterministic regressions for both failure paths, both external stop and owner closure, and the child finalizer that awaits parent emissions. Re-run the affected checks, peer-floor probes and settlement gate. Refresh the certificate only when source changes invalidate it.

The user authorized five additional repair iterations, numbered 6 through 10. This is iteration 7. Do not revert unaffected commits or change the intent contract.

### 2026-11-18 — Cleanup defect outcome repair

The sixth follow-up review found that custom startup can return success after its scope finalizer defects. The same controlled probe returns the cleanup defect on the baseline. The user said, "Please continue to iterate, 5 more times"; this permits five additional repair iterations, numbered 6 through 10, without resetting the recorded count. Stop again if a further bad-plan repair would exceed that limit.

- Preserve a completed cleanup defect for all overlapping startup callers when custom startup fails and cleanup defects. Keep the original actor error in the snapshot, run each finalizer once, and release callers without hanging.
- Add a deterministic regression for the baseline failure. Cover overlapping callers and retain the existing successful cleanup, stop-first, devTools and self-interruption behavior. Compare the relevant exit and snapshot against the baseline.
- Preserve the passing actor-owned startup, mailbox, ordered child starts, owner-closure and peer-floor behavior. Re-run only the affected checks and peer-floor probes; refresh settlement certificates if a source change invalidates them.

The user requires incremental repair of passing work. Do not revert unaffected implementation commits or rewrite the intent contract.

### 2026-11-18 — Startup defect publication repair

The fifth follow-up review exposed two failure-publication races. Repair the existing implementation incrementally and preserve the stop-first and failure-first tests.

- If an active devTools callback completes with a defect before stop wins, preserve that defect for overlapping startup callers. A stop that wins before the callback completes keeps the stop outcome.
- If an initial action has committed its error snapshot, a concurrent stop must not strand current or later `changes` readers. Complete the original actor error outcome and release startup and stop callers after cleanup.

Add deterministic tests for both orders and the error-snapshot-to-report handoff. Preserve DEV-52, actor error identity, the startup barrier and peer-floor behavior. Re-run affected checks and peer-floor probes; refresh settlement certificates when source changes invalidate them.

### 2026-11-18 — Stop-first outcome repair

The fourth follow-up review exposed a race between the stop claim and a later custom-start failure. Repair the existing implementation incrementally. Preserve the earlier failure-first behavior, interruption causes, scope ownership and passing regressions.

- Coordinate the stop claim and startup failure outcome so the first observed winner is stable. If stop claims termination before custom startup fails, keep the stop outcome and do not report that later failure as the actor error. If the startup failure wins first, preserve its original error through cleanup.
- Add deterministic tests for both orders, including the interval before the stop interrupts the startup fiber. Re-run affected checks and peer-floor probes; refresh settlement certificates when source changes invalidate them.

### 2026-11-18 — Terminal startup closure repair

The third follow-up review exposed three races in terminal startup and scope closure. Repair the existing implementation incrementally and preserve the earlier passing tests.

- An external stop must cancel pending terminal startup even after the actor status becomes stopped but before a terminal devTools callback is installed. It must not allow a callback to begin after stop wins.
- A terminal devTools callback that closes its own owner must not continue running beyond owner closure or strand the startup caller.
- Owner closure that races a claimed terminal finish must always release the shared startup outcome after cleanup, including when the worker cannot finish the claim itself.

Add deterministic regressions for the inspection-to-adapter gap, self-closing callback and finish-to-owner-close gap. Preserve delayed adapter completion while the owner remains open, DEV-52, startup error payloads and the shared barrier. Re-run affected checks and peer-floor probes; refresh settlement certificates when source changes invalidate them.

### 2026-11-18 — Owned adapter and failed-start handoff repair

The second follow-up review exposed two startup failures. Repair the current implementation incrementally and preserve the earlier compatibility fixes and regressions.

- A terminal devTools callback that waits and later completes must be allowed to complete while its owner remains open. Preserve its original defect, preserve cleanup-before-callback order, and keep the callback owned so owner closure or an explicit stop can interrupt it. Do not cancel a healthy asynchronous callback merely because it did not finish in its first scheduler turn.
- If custom startup has already failed when a concurrent stop claims termination, preserve the original actor error and release every startup caller after the winning cleanup. A stop that cancels work before it fails retains the existing stop outcome.
- Correct the newly added test that required an otherwise healthy terminal callback to be cancelled immediately. Test normal delayed completion, a delayed defect, owner closure and explicit stop with deterministic latches.

Add deterministic regressions for the failure-before-stop handoff and callback ownership. Preserve DEV-52, the startup barrier and child ordering. Re-run affected checks and peer-floor probes; refresh settlement certificates when source changes invalidate them. The independently forked internal-start question and emissions timing remain assigned to their owning stories.

### 2026-11-18 — Terminal devTools compatibility repair

The follow-up review exposed three regressions in terminal devTools handling. Repair the current implementation incrementally and preserve all passing startup and peer-floor checks.

- After an initial action fails, run a completed devTools callback after actor cleanup, as before. A pending callback must not escape its owner or strand startup. Preserve a completed callback defect even when it occurs while callback cancellation or scope closure is in progress.
- If an active actor's devTools callback defects, keep the mailbox and pending sends until the actor stops. This is the existing DEV-52 and DEV-23 contract; do not warn that the active actor has stopped.
- Correct the regression test that required a pending send to return after an active devTools defect. Its expectation conflicts with the existing conformance record and the main build.

Add deterministic tests for cleanup order, defects across closure, pending callback cancellation and the documented send behavior. Preserve the recorded startup outcome and child ordering. Re-run affected checks and peer-floor probes; refresh settlement certificates when source changes invalidate them. The pre-existing self-stop wait remains an explicit input to the termination story.

### 2026-11-18 — Terminal and mailbox handoff repair

The fifth review exposed four startup and mailbox races. Repair the current implementation incrementally. Preserve the earlier fixes and their regression tests; do not revert passing work.

- A self-interrupted startup must not publish its failure before a concurrent stop completes cleanup, including when the worker runs before its handle is stored.
- A child whose system ID was released by `stopChild` must not reclaim that ID during its in-flight startup. A replacement may reuse the ID in the same parent macrostep, and later cleanup of the old child must not remove the replacement.
- An initial action failure must not leave startup work running indefinitely after the actor's scope closes. Preserve the documented devTools compatibility behavior for a callback that completes, and ensure terminal callers cannot be stranded by a pending callback.
- A mailbox worker that has taken an event but whose handle is not stored must still prevent the child's stop transition from running concurrently. The event commits before the deferred stop, and it cannot overwrite a stopped snapshot afterward.

Add deterministic regressions for these interleavings. Recheck the full startup matrix, the prior review cases, the affected upstream tests and both Effect peer versions. Refresh settlement certificates if the source change invalidates them.

### 2026-11-18 — Re-entry and registration repair

The fourth review exposed four startup handoff failures. Repair the existing implementation incrementally and preserve all earlier passing regressions. Prefer a coherent lifecycle handoff over isolated guards when the same state controls multiple races.

- A finalizer added directly to the actor's scope can call the actor's `start`. Do not let that re-entry wait for the scope closure that is running the finalizer. External waiters must still wait for cleanup.
- A child startup can stop a parent that is waiting for the child and then remain pending. Release the parent's wait so it can close the child and complete cleanup.
- Coordinate registration with stop, including when the startup worker runs before its fiber handle is installed. A stopped actor must not register after removal, and neither its session nor system ID may remain registered.
- An interruption during the initial snapshot of an already-done actor must finish cleanup and release the startup caller with its interruption-only result. Handle any equivalent terminal startup exit, not only the example callback.

Add deterministic regressions for all four interleavings. Preserve the startup outcome and barrier, queued child ordering during normal operation, existing cleanup behavior and both Effect peer versions. Re-run affected checks and peer-floor probes, and refresh settlement certificates when the source change invalidates them.

### 2026-11-18 — Startup termination race repair

The third review exposed three startup handoff failures. Repair the current implementation incrementally; preserve the prior repairs and their passing regressions.

- When an external parent stop reaches a macrostep that waits for a child stop during paused startup, release the wait and complete child cleanup. Keep queued child delivery before a normal child stop when startup proceeds.
- A start that already waits for the initial mailbox barrier must not return before an intervening stop completes its macrostep and cleanup.
- Preserve a startup's interruption-only result when its own interruption occurs before a concurrent stop. Publish that result after the required termination cleanup.

Add deterministic regressions for these three interleavings. Re-run the affected suites and peer-floor probes. Refresh the settlement certificates if the source change invalidates them. Keep the pre-existing concurrent-stop cleanup defect in the immediately following termination story, which owns R13.

### 2026-11-18 — Parent-stop and shared-outcome repair

The second review exposed two parent/child stop deadlocks and an overlapping-start outcome race. Repair the current implementation incrementally. The first two symptoms also occur in the main checkout's existing build, but the goal explicitly requires interruptible startup, safe actor re-entry and stop cleanup. Address them in this startup handoff instead of leaving the acceptance criteria unmet.

- Let an external parent stop cancel a child startup that blocks the parent macrostep. Preserve committed macrostep order, child cleanup, and queued child delivery where it applies.
- Let a child startup stop its waiting parent without creating a wait cycle. Preserve non-waiting actor re-entry and the existing parent/child ordering tests.
- Decide whether a start overlaps startup at the claim boundary. An overlapping caller must receive the shared startup failure even if it resumes after startup ends. A genuinely later start remains a no-op.

Add deterministic regressions for all three cases. Preserve the first review's five repairs, the Effect peer-floor guards, the shared startup barrier, the devTools defect contract and the existing regressions. Re-run affected tests and peer-floor probes; refresh settlement certificates only when the source change invalidates them.

### 2026-11-18 — Startup review repair

The first review exposed five lifecycle races. Repair the existing implementation incrementally; do not revert passing work. Preserve the peer-floor guards, shared startup barrier, later-start no-op, devTools defect contract and existing regressions.

- After a devTools callback stops its own actor, finish the actor and release startup waiters before returning from the mailbox handoff.
- Make startup-fiber identity available before the worker can close its owner, including the interval before `forkIn` returns its handle. Preserve the Effect 4.0.0 closed-scope guard.
- Complete the original startup outcome if cleanup defects during self-interruption. Do not broaden the remaining cleanup-defect refactor in this story.
- Distinguish actual re-entry cycles from a parent starting an independently starting child. Preserve sequential child-start order without deadlocking a true cycle.
- Preserve events sent to a running child before its deferred stop, including while startup has claimed the child but has not installed its mailbox. Also retain cancellation when no queued work needs delivery.

Add deterministic regressions for each finding. Re-run only the affected checks, the peer-floor probes and the documented settlement regeneration after source changes. The full coverage gate follows the review.

## Review Triage Log

### 2026-11-18 — Mixed-version construction check

- verdicts: 1 finding — high 1, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[defer]` A baseline parent system can register a newer child after the child's owner closes — the cross-copy probe above reproduced this on both Effect peers and both cleanup policies when its parent used the unchanged baseline build. The baseline parent and child also leaked; the newer child removes its entry on interruption. The old system cannot read the new registration guard. Story 5.1 owns the direct-parent registry compatibility review.

### 2026-11-18 — Cross-copy construction review

- verdicts: 1 finding — high 1, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[patch]` A parent system can register a closed child from another package copy — `/tmp/effect-alignment-review-probes/cross-copy-construction-registration.mjs` (SHA-256 `9c6c1dc8a0038f8a55d92bc54f8af14d89d4e4fcc47bd1aa4441b73b74c1a2ee`) reproduced registration after owner closure on Effect 4.0.0 and 4.1.4 with both cleanup policies. The same-copy control did not register after its actual owner closed. Commit `10f99157` shares the private registration symbol across matching copies; `30b76de0` adds the COV-4 regression. After rebuilding the actual source on both peers, the probe kept registration absent in every case; COV-4 passed 18 tests. The marker-bearing copies must both contain the shared symbol for this cross-copy guard.

### 2026-11-18 — Construction registration review

- verdicts: 1 finding — high 1, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` Actor construction can leave a system ID registered after owner closure or creator interruption — the two controlled probes above reproduce the registry leak on both Effect peers and both cleanup policies. The baseline also has the leak, but this plan already requires creation to prevent registration after closure. The amended plan adds cleanup and registration guards at construction, while preserving open-owner registration and prior repairs.

### 2026-11-18 — Owner scope follow-up review

- verdicts: 2 findings — high 1, medium 1, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` Interrupting inspection can drop a committed child startup error before a live parent receives it — the paired peer probe above delivered the error in its control and lost it after the parent stopped the child; the baseline delivered it after inspection resumed. The plan now requires an exactly-once relay after cancellable inspection.
  - `[medium]` `[patch]` `makeStopRequest` does not state the existing non-root stop restriction — the worker calls the child's public `stop`, whose defect is already covered by the request test. The plan requires the reference and JSDoc to explain acceptance and the failed worker exit for a child.

### 2026-11-18 — Owner scope local verification

- verdicts: 1 finding — high 1, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` An independent fork can inherit an actor-owned close worker's closing identity and return before actor cleanup — both Effect peers reproduced the early result using a caller-created closeable scope, and the cleared-context control waited for release. The plan now requires the actual worker identity to bound the exemption.

### 2026-11-18 — Stop namespace follow-up review

- verdicts: 2 findings — high 1, medium 0, low 0, false 1, maybe-false 0
- findings:
  - `[false]` `[reject]` A resource-first stop deadlocks after startup's result is complete but a startup child is still cleaning up — `/tmp/effect-alignment-review-probes/resource-first-child-after-start.mjs` (SHA-256 `26d8c9d4eb6339467a147f0c8e92ead18e81958a3031be89d2a7291ea58902e1`) reproduced the stated precondition on both peers: both starts succeeded while the captured startup fiber and its child cleanup were pending. The later stop completed, closed the resource, and then let child cleanup return, without an external release.
  - `[high]` `[bad_plan]` An independently supervised owner-close worker inherits a finalizer's closing identity and can report a successful claimed close before held actor cleanup — the inherited, external-constructor and cleared-context probes above reproduced and isolated the resource-first failure on both peers. The plan now requires correct worker classification while preserving actor-owned sequential requests.

### 2026-11-18 — Supervised stop request review

- verdicts: 2 findings — high 1, medium 1, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[defer]` Carried: default startup-first cleanup can deadlock when an interruption handler waits for an actor resource — the prior triage records the same dependency and the resource-first opt-in. Story 1.2 owns the remaining default termination policy.
  - `[medium]` `[bad_plan]` The root `Actor` class and namespace omit the new stop request — the Actor static contract and DEV-56 require module functions on the class, while the reviewed runtime reports `Actor.makeStopRequest` as `undefined`. The root namespace also omits `Actor.StopRequest`. The plan now requires matching value and type exports with compatibility coverage.

### 2026-11-18 — Raced terminal finalizer verification

- verdicts: 1 finding — high 1, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` A context-cleared terminal finalizer can deadlock when it races a stop — the current source stranded startup on both peers, while the exact preceding source completed. A paired independently forked stop must still wait for held cleanup. The plan now requires a design that preserves both.

### 2026-11-18 — Opted-in owner-close follow-up review

- verdicts: 3 findings — high 3, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` A concurrent stop can return while an owner close still waits for a terminal devTools callback — both Effect peers reproduced the early stop while startup and owner close remained pending. The main build also returned stop early, but the new owned terminal handoff must satisfy this story's cleanup barrier. The plan now requires the overlapping close order.
  - `[high]` `[defer]` Carried: startup-first cleanup can deadlock when its interruption handler waits for an actor resource — the existing triage records the same dependency and the resource-first opt-in. Story 1.2 owns the remaining termination-policy review.
  - `[high]` `[reject]` An unmarked raced owner close can still deadlock — the user explicitly chose an opt-in close marker after the conflict was explained. The documented unmarked case remains outside that selected boundary; the marker has its own direct and raced regressions.

### 2026-11-18 — Opted-in owner-close review

- verdicts: 4 findings — high 2, medium 1, low 1, false 0, maybe-false 0
- findings:
  - `[high]` `[defer]` Carried: default startup-first cleanup can deadlock when its interruption handler waits for an actor resource — the prior triage records the same dependency and the user's chosen resource-first opt-in. Story 1.2 retains the default termination-policy review.
  - `[high]` `[patch]` Owner-close completion was published before the worker and its children finished — a held-child probe returned completion while supervisor closure still waited, and a pending supervisor interruption was missing from the published exit on both Effect peers. Commit `f40e02fd` publishes from the fiber observer; `49a0fe99` adds both regressions. The probe is `/tmp/effect-alignment-review-probes/owner-close-completion-review.mjs` (SHA-256 `f291e511a82ab111035d0c9d36961b4dc9bb5a1164787057e9335240bc6f662a`).
  - `[low]` `[patch]` The new public function, interfaces and setup error lacked required JSDoc tags — commit `f40e02fd` adds `@since` and `@category`.
  - `[medium]` `[patch]` The entry-point reference omitted the new function, types and error — commit `6d0cb962` lists them and links the owner-close reference.

### 2026-11-18 — Owner-close compatibility audit

- verdicts: 1 finding — high 1, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[patch]` Adding the setup error to `XStateError` broke an existing exhaustive TypeScript caller — the same isolated type check passed on the prior build and failed on the changed build. Commit `c53ecae1` restores the old union, `3eb83e1d` adds a compile-time regression, and `a889931f` documents the separate helper error. The isolated check passed after the fix.

### 2026-11-18 — Owner interruption and child-stop review

- verdicts: 2 findings — high 2, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` Default owner closure can run a resource finalizer before interrupting startup — on Effect 4.0.0 and 4.1.4, a resource finalizer waiting for the interruption handler left owner close, start and send pending and the actor registered. The resource-first policy completed the same controlled case. The main build also stalled, but the intent requires owner closure to interrupt startup and release waiters, and the user requires the default cleanup order to remain intact.
  - `[high]` `[bad_plan]` An installed child can block its parent's external stop while waiting for another startup — with the other actor already starting, both Effect versions left the parent send, parent stop and child send pending until that independent startup was released. The main build completed the parent and child operations before release. The plan now requires this stop chain to finish while preserving normal queued delivery.

### 2026-11-18 — Owner-first and synchronous execution review

- verdicts: 4 findings — high 4, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` Owner-first resource cleanup can make `finish` wait for its own terminal signal — on both Effect versions, owner close and startup completed after the resource release, while stop and a pending send remained blocked. The baseline released stop and send. The repair must distinguish the publisher from independent closure waiters.
  - `[high]` `[bad_plan]` Resource-first creation waits forever when the owner is closed — on both Effect versions, creation remained pending for an already-closed owner and after an owner closed during a held initial snapshot. The default policy and the main build returned. The repair must cover finalizer registration on a closed scope and owner closure during creation.
  - `[high]` `[bad_plan]` `Effect.runSync` rejects synchronous actor startup — on both Effect versions the branch returned `AsyncFiberError` before startup, while the main build completed a synchronous create, start, send, snapshot, stop and scope close. The repair must preserve the synchronous workflow without detaching actor work.
  - `[high]` `[defer]` Carried: default startup-first cleanup can deadlock when an interruption handler waits for an actor resource — the previous triage records this case and the documented resource-first opt-in. Story 1.2 owns the remaining default policy.

### 2026-11-18 — Actor identity and scheduler mode review

- verdicts: 4 findings — high 4, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` A spawned child's initial action can wait on its own startup — on Effect 4.0.0 and 4.1.4, the parent send remained pending after the child entry called its own start. The existing main build completed the entry and send. The plan now requires the target child's processing identity during its initial update.
  - `[high]` `[defer]` Carried: default startup-first cleanup can deadlock when an interruption handler waits for an actor resource — the existing triage records the same claim and the documented resource-first opt-in. Story 1.2 owns the remaining default termination policy.
  - `[high]` `[defer]` Carried: a self-stopping startup can remain registered and strand callers — the existing triage records the same claim and the baseline reproduction. Story 1.2 owns this termination policy.
  - `[high]` `[bad_plan]` Forced asynchronous scheduling defeats Effect's synchronous runtime mode — with request-like timer callbacks discarded, start and send remained pending on both Effect versions; the main build using a synchronous scheduler completed both. The plan now requires the actor-owned scheduler to preserve the requested execution mode.

### 2026-11-18 — Package coverage verification

- verdicts: 2 findings — high 2, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` Parent stop closes a transition child before its queued stop — C16 has two failures and P3 has one. The child snapshot changes to `stopped` without its reducer seeing `xstate.stop`; the main build keeps it `active` after the stop event. An isolated generated-code experiment that waits for the running child restored the expected result, but the repair must also retain blocked-startup cancellation.
  - `[high]` `[bad_plan]` The cross-copy test adds an unreadable dynamic import to the test walk — HARNESS-2 and two CONF-8 assertions fail on `import(path)`. The plan requires a literal import that remains visible to the scanner.

The package coverage run failed 6 tests in 4 files and passed 3,978 tests. Focused C16 and P3 runs reproduced the three child snapshot failures.

### 2026-11-18 — Scheduler lifetime and cross-copy review

- verdicts: 5 findings — high 5, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` The creator's closed scheduler can strand startup — controlled probes on Effect 4.0.0 and 4.1.4 left the actor registered with start and send pending; the existing main build started once and delivered the event. The new plan requires a scheduler lifetime independent of both creator and caller.
  - `[high]` `[bad_plan]` A mailbox fork defect leaves a running actor without a consumer — on both Effect versions, the first start observed failure, a later start returned, and a send remained pending until owner closure. Effect schedules the child before `forkIn` registers its finalizer, so a queued task followed by a throw can also escape scope registration. The new plan requires owned recovery and the original defect.
  - `[high]` `[bad_plan]` Two package copies hide a startup wait cycle — with two copies, both starts remained pending on both Effect versions; one copy completed both, and the main build completed both copies. The new plan requires cross-copy cycle detection.
  - `[high]` `[defer]` A cross-copy macrostep can block an external stop — the two-copy probe left the send and stop pending until the other startup was released. The existing main build did the same with one or two copies. The deferred list assigns the separate independent-actor case to story 5.2.
  - `[high]` `[bad_plan]` Non-extensible `globalThis` makes closing keys collide — on both Effect versions, an actor finalizer returned without starting a different actor; the main build started it once. The new plan requires distinct markers without a successful global write.

### 2026-11-18 — Startup installation repair review

- verdicts: 3 findings — high 3, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` A scheduler can run the startup task and then throw, losing its defect — on Effect 4.0.0 and 4.1.4, the default policy ran user startup and returned success after a synchronous scheduler threw. Resource-first retained the defect because its worker waits for installation. Protect ownership and the scheduling outcome under both policies.
  - `[high]` `[bad_plan]` Startup can remain queued on the first caller's scheduler after that caller is interrupted — on both Effect versions, closing the caller-owned scheduler discarded the queued worker. Later start and send calls remained pending while the actor stayed registered. Schedule actor work on its owner's captured scheduler.
  - `[high]` `[bad_plan]` An accepted child event can be dropped between an empty-mailbox check and deferred stop — a controlled isolated build accepted `PING` before the stop claim, then processed only `xstate.stop`. The baseline processed `PING` before `xstate.stop` under the same ordering. Preserve the mailbox handoff without waiting across user work.

### 2026-11-18 — Startup termination repair review

- verdicts: 5 findings — high 5, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` A scheduler defect during startup fork leaves later starts and sends pending — on Effect 4.0.0 and 4.1.4, the first start returned the scheduler defect while the second start and send stayed pending and the actor stayed registered. Owner closure later released them. Complete the failed installation and cleanup without requiring owner closure.
  - `[high]` `[defer]` Default startup-first cleanup can deadlock when an interruption handler waits for an actor resource — the baseline stop returned while leaving startup pending, and the new default leaves both pending. The user delegated the design; the documented resource-first opt-in handles this dependency for affected logic. Story 1.2 must review the remaining default behavior.
  - `[high]` `[defer]` Carried: a startup that stops itself and then waits can remain registered and strand callers — the baseline also reproduces this case. Story 1.2 owns its termination policy.
  - `[high]` `[defer]` Carried: a self-interruption handler can wait for actor resource cleanup without initiating a close — the baseline also reproduces this case. A closeable child resource scope provides the documented cooperative path; story 1.2 owns the broader policy.
  - `[high]` `[defer]` A defective actor-scope finalizer can strand a pending send under startup-first cleanup — the baseline and current default both left the send pending after stop returned its defect. Resource-first released the send. Story 1.2 owns cleanup-defect publication.

### 2026-11-18 — Additional owner publication verification

- verdicts: 1 finding — high 1, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` A separate owner close can return before terminal waiters are released — an isolated traced build showed owner closure succeeding while the startup and ended Deferreds were both incomplete. The startup, send and stop callers returned only after the original closer resumed. Keep the separate owner behind terminal publication.

### 2026-11-18 — Resource-first owner repair review

- verdicts: 5 findings — high 5, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[defer]` Carried: a startup that stops itself and then waits can remain registered and strand callers — the same claim and route were recorded in the earlier review. The baseline also reproduces it; story 1.2 owns the remaining self-stop termination policy.
  - `[high]` `[bad_plan]` Owner closure can publish a later startup failure — on Effect 4.0.0 and 4.1.4, an uninterruptible startup failed only after the lifetime entered closure, while resource cleanup was held. The actor published that error before closure finished. Preserve a failure observed before closure, but prevent later updates after closure wins.
  - `[high]` `[bad_plan]` A resource-first stop transition can wait for startup cleanup that waits for actor resources — on both Effect versions, transition, startup and stop remained pending until the resource signal was released manually. Permit resource cleanup to progress while the opted-in transition is pending.
  - `[high]` `[bad_plan]` A defective startup interruption finalizer can lose its defect — on both Effect versions and both cleanup policies, stop and startup returned without the defect, the snapshot did not contain it and the captured logger received no report. Preserve and report the cleanup cause.
  - `[high]` `[bad_plan]` A registered send can return before cleanup when its mailbox offer loses to shutdown — an isolated instrumented build confirmed the waiter was registered before stop. The send then returned while the resource finalizer and stop remained pending. Preserve its cleanup barrier.

### 2026-11-18 — Additional interruption-helper verification

- verdicts: 1 finding — high 1, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` A scheduler defect in the resource-first interruption helper can strand scope closure — on Effect 4.1.4 the helper faulted before interrupting startup, while a resource finalizer waited for that interruption. Startup and owner closure remained pending until the signal was supplied manually. The initial Effect 4.0.0 scheduler probe did not reach the same interleaving; adapt its scheduler for the peer-floor check.

### 2026-11-18 — Startup cleanup policy review

- verdicts: 2 findings — high 2, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` A resource-first owner close can wait for a resource that waits for startup interruption — the owner-close probe left resource cleanup, startup and closure pending. The same handshake completed under explicit stop on Effect 4.0.0 and 4.1.4. Request interruption before resource finalizers on owner closure.
  - `[high]` `[defer]` A self-interruption handler can wait for actor resource cleanup without initiating scope closure — the baseline and opt-in builds both remain pending. Closing a closeable child resource scope inside the handler completed cleanup, unregistered the actor and retained an interruption-only start result on Effect 4.0.0 and 4.1.4. Document and test the cooperative boundary; story 1.2 owns the broader termination policy.

### 2026-11-18 — Fourth extended review pass

- verdicts: 2 findings — high 2, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` An initial snapshot subscriber can close the owner and leave a send pending and the actor registered — a controlled subscriber probe closed its owner while the send remained pending and the actor remained registered. The baseline also stranded them, but the startup intent explicitly requires owner closure to release waiters and unregister the actor. The repair must finish that terminal handoff.
  - `[high]` `[bad_plan]` Explicit stop can deadlock when a startup interruption finalizer waits for an actor-scope resource finalizer — the current build left stop, startup and send pending until the resource latch was released manually. The baseline closed the resource and returned stop and send. The repair must allow both finalizers to complete before releasing waiters.

### 2026-11-18 — Correction for the independent finalizer fork

- verdicts: 1 finding — high 1, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[defer]` An independent start forked from a finalizer can return before cleanup — the baseline probe and the public repeated-start contract show that the timing predates this change. This corrects the earlier `bad_plan` route. Story 5.2 must assess the independent-owner case; this story keeps the known limitation visible.

### 2026-11-18 — Third extended review pass

- verdicts: 4 findings — high 3, medium 0, low 0, false 1, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` Owner closure can strand a pending child send and current and late emissions readers after interrupting error inspection — the controlled custom-start probe returned owner closure while all three waiters remained pending, even after releasing inspection. The baseline released them after inspection resumed. The explicit-stop variant released them before inspection resumed. The repair must complete the owner-close handoff.
  - `[high]` `[bad_plan]` A finalizer that calls its own actor's stop can wait for itself — with startup and a send pending, the finalizer entered but the finalizer, owner close and both waiters stayed pending. The baseline finalizer and owner close returned. The repair must distinguish re-entry from external stops.
  - `[high]` `[bad_plan]` An independent start forked from a finalizer can return before cleanup — the controlled probe forked `start` into a separate observer scope without awaiting it. That start returned success while the finalizer, original start and owner close were still held. The new per-actor marker alone cannot distinguish that independent fork from a dependent re-entry.
  - `[false]` `[reject]` External interruption of initial inspection is changed into self-interruption — direct `isolateCallback` probes on Effect 4.0.0 and 4.1.4 retained the external caller's fiber ID. Actor probes for stop and owner close returned success to both starts while inspection was interrupted. The claimed cause replacement did not occur on the reported path.

### 2026-11-18 — Second extended review pass

- verdicts: 1 finding — high 1, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` A finalizer with a captured closing context can deadlock its actor's startup and owner closure — a controlled probe created actor B inside actor A's finalizer and registered B's re-entrant `Effect.addFinalizer` during initial snapshot creation. On the worktree, B's finalizer entered but both owner closure and B's startup and send stayed pending. On the baseline, the outer owner closure and B's send returned; B's original caller-owned startup remained pending. The repair must recognize re-entry without weakening external cleanup waits.

### 2026-11-18 — First extended review pass

- verdicts: 2 findings — high 2, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` A blocked inspection callback can prevent owner closure or parent stop after a child startup error — controlled probes covered custom-start failure and an initial action failure. Before releasing inspection, the worktree left stop or closure pending; the baseline returned. The repair must keep user callbacks interruptible and complete the protected error handoff.
  - `[high]` `[bad_plan]` A child finalizer that drains its parent's emissions can deadlock owner closure — the child finalizer entered but did not finish on the worktree, while the baseline finished the child and owner close. The earlier review deferred the timing difference; this newly verified wait cycle violates the startup story's owner-closure contract and requires a repair here.

### 2026-11-18 — Sixth follow-up review pass

- verdicts: 2 findings — high 1, medium 1, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` A custom startup failure with a defective finalizer returns success instead of the cleanup defect — the same controlled probe returned `Success` on this branch and `Failure` with `cleanup defect` on the baseline; both ran the finalizer once and retained the original actor error snapshot. The intent forbids changing cleanup-defect behavior. This sixth loopback exceeds the review limit, so the build stops before another repair.
  - `[medium]` `[defer]` Owner closure delays emissions completion until child cleanup — carried: the earlier latch probe established the changed timing and assigned its contract to stories 1.2 and 2.1. Emissions termination is outside this story.

### 2026-11-18 — Fifth follow-up review pass

- verdicts: 3 findings — high 2, medium 1, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` A concurrent stop can hide an active devTools defect — a controlled scheduler observed the callback finalizer finish before stop, then start returned success instead of its defect. The repair must preserve the completed callback outcome.
  - `[high]` `[bad_plan]` Stop can interrupt initial error publication after its snapshot is held — a controlled scheduler observed the original error snapshot and successful stop while both early and late `changes` readers remained pending. The repair must complete the error outcome.
  - `[medium]` `[defer]` Owner closure delays emissions completion until child cleanup — carried: the earlier latch probe established the changed timing and assigned its contract to stories 1.2 and 2.1. Emissions termination is outside this story.

The user requires incremental repair of passing work, so no implementation commits are reverted.

### 2026-11-18 — Fourth follow-up review pass

- verdicts: 2 findings — high 1, medium 1, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` A startup failure can replace a winning stop — a controlled scheduler observed stop claim `Stopped`, then released the failing startup; the final snapshot held that later error. The repair must preserve the first outcome.
  - `[medium]` `[defer]` Owner closure delays emissions completion until child cleanup — carried: the prior latch probe established the changed timing and assigned its contract to stories 1.2 and 2.1. Emissions termination is outside this story.

The user requires incremental repair of passing work, so no implementation commits are reverted.

### 2026-11-18 — Third follow-up review pass

- verdicts: 3 findings — high 3, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` A stop can miss terminal startup before the adapter is installed — a held init inspection let stop return, then the adapter began and start remained pending. The repair must cover the complete terminal handoff.
  - `[high]` `[bad_plan]` A terminal adapter can continue after closing its own owner — a controlled callback closed its owner, continued afterward and left start pending. The repair must cancel self-closing work and release the caller.
  - `[high]` `[bad_plan]` Owner closure can leave startup incomplete after terminal finish is claimed — a controlled unregister latch let owner closure finish while the start caller remained pending. The repair must make the final outcome independent of which closer wins.

The user requires incremental repair of passing work, so no implementation commits are reverted.

### 2026-11-18 — Second follow-up review pass

- verdicts: 4 findings — high 2, medium 1, low 0, false 0, maybe-false 1
- findings:
  - `[high]` `[bad_plan]` A delayed terminal devTools defect is cancelled before it can reach start — the new build cancelled the callback and returned success; the existing main build waited and returned its defect. The repair must keep the callback owned and await it while its owner is open.
  - `[high]` `[bad_plan]` A custom startup failure can be lost during concurrent stop — a controlled scheduler observed the original failure before stop, then stop returned with a stopped snapshot while startup remained pending. The repair must coordinate the failed outcome with the winning cleanup.
  - `[maybe-false]` `[defer]` A forked internal start can be mistaken for a wait cycle — both the new and existing main builds let B continue before A finished. The remaining question is whether the internal-start contract requires B to wait in this independent fork; story 5.2 will settle it against independent-work and compatibility checks. If wrong, severity is medium.
  - `[medium]` `[defer]` Owner closure delays emissions completion until child cleanup, unlike the existing main build — a latch probe confirmed both orders. Emissions termination is excluded from this story. Stories 1.2 and 2.1 will verify the user-requested cleanup and emissions contract.

The user requires incremental repair of passing work, so no implementation commits are reverted.

### 2026-11-18 — Follow-up review pass

- verdicts: 4 findings — high 4, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[defer]` A self-stopping startup can leave its actor registered and start pending — the controlled probe and the existing main build both reproduced it. Story 1.2 owns stop and scope termination.
  - `[high]` `[bad_plan]` A terminal devTools callback can defect during closure without its defect reaching start — an uninterruptible callback failed after the scope entered closure, but start returned success. The repair must preserve completed callback defects across closure.
  - `[high]` `[bad_plan]` An initial action failure now calls devTools before cleanup — probes showed `devTools, cleanup` here and `cleanup, devTools` in the main build; a defective cleanup also prevented the callback in the main build. The repair must restore the existing order.
  - `[high]` `[patch]` An active devTools defect releases sends before stop — the current build returned a pending send and warned, while the main build kept it waiting until stop. DEV-52 requires the latter. The re-derivation must preserve that contract and correct the contradictory new test.

The user requires incremental repair of passing work, so no implementation commits are reverted. The patch finding remains part of the re-derived compatibility behavior.

### 2026-11-18 — Sixth review pass

- verdicts: 3 findings — high 3, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[defer]` A child can deadlock when its parent waits for the child's termination — the controlled probe left the parent send, child start and cleanup pending. The main checkout's existing build showed the same behavior. Story 1.2 owns child termination and R13.
  - `[high]` `[patch]` A terminal devTools defect can finish after its first poll and be discarded — a controlled probe produced a successful start after the callback had died. The patch records exits before scope closure; the regression and peer-floor probe now preserve the defect.
  - `[high]` `[patch]` An invalid sibling stop can permanently revoke a live sibling's registration — the sibling remained absent after it started, while the existing main build registered it again. The patch retains the immediate unregister without revoking a non-child; the regression and peer-floor probe pass.

### 2026-11-18 — Fifth review pass

- verdicts: 4 findings — high 4, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` Self-interrupted startup can publish failure before concurrent stop cleanup — a pre-handle scheduler probe observed the start fail while the stop transition and cleanup remained pending. The repair must wait for the completed cleanup before publishing that outcome.
  - `[high]` `[bad_plan]` A starting child can reclaim a system ID released by `stopChild` — a controlled registry probe caused the replacement to fail with the duplicate-ID error. The repair must keep the ID available for the replacement and protect it from old-child cleanup.
  - `[high]` `[bad_plan]` A pending devTools callback can strand an actor after an initial action failure — a probe observed an error snapshot, returned stop and pending start. The repair must retain compatible callback behavior without leaving work outside its scope.
  - `[high]` `[bad_plan]` A mailbox event can run concurrently with child stop before the worker handle is stored — a controlled scheduler observed `event-enter, stop, event-exit` and a final active snapshot. The repair must preserve event-before-stop order through worker installation.

The registry probe used temporary wrappers around existing registry operations. The other probes used controlled schedulers and latches. The user requires incremental repair, so no passing implementation commits are reverted.

### 2026-11-18 — Fourth review pass

- verdicts: 4 findings — high 4, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` A scope finalizer that calls `actor.start` can deadlock termination — a direct `Scope.addFinalizer` probe entered the finalizer but left the finalizer, start, stop and send pending. The repair must distinguish cleanup re-entry from external startup waiters.
  - `[high]` `[bad_plan]` A child can stop its waiting parent and then strand it — a probe observed the child return from parent stop while the parent send remained pending. The repair must release the parent wait and close the pending child.
  - `[high]` `[bad_plan]` A worker can register after stop removes the actor — a controlled pre-handle interleaving paused registration and scope closure; the system ID remained registered after stop returned. The repair must coordinate registration and terminal cleanup.
  - `[high]` `[bad_plan]` Interruption during the initial snapshot of a done actor can strand startup — an inspector interrupted the init snapshot; start remained pending while stop returned. The repair must finish the terminal path and preserve the interruption.

The first finalizer probe used `Effect.addFinalizer` and did not reproduce the failure because it retained the actor context. A direct scope finalizer reproduced it without that context. The registration probe used temporary wrappers to hold the existing registry operations; it did not modify production code. The user requires incremental repair, so no passing implementation commits are reverted.

### 2026-11-18 — Third review pass

- verdicts: 4 findings — high 4, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` Parent stop can hang while a queued child event precedes a child stop during startup — a latch probe left parent stop, parent send and child startup pending until release. The repair must release this wait on external parent termination while preserving normal queued delivery.
  - `[high]` `[bad_plan]` A start can return before a stopped actor finishes its macrostep and cleanup — a controlled scheduler observed the start return while stop remained pending and cleanup had not begun. The repair must retain the termination barrier.
  - `[high]` `[bad_plan]` A concurrent stop can hide an earlier self-interruption — a controlled scheduler observed the startup's interruption before stop, then the start returned success. The repair must preserve the interruption-only exit through cleanup.
  - `[high]` `[defer]` A second external stop returns before cleanup — the first stop waited on a cleanup latch while the second returned. The main checkout's existing build showed the same behavior. Story 1.2 owns R13 and will fix and verify this pre-existing termination defect.

The user requires incremental repair of passing work, so no implementation commits are reverted. The deferred termination defect remains an explicit input to the next story.

### 2026-11-18 — Second review pass

- verdicts: 3 findings — high 3, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` A parent stop can wait forever for a child startup inside its macrostep — a controlled latch left stop and send pending and child cleanup unrun until release. The main checkout's existing build showed the same symptom. The repair must cancel the owned child startup without losing macrostep ordering.
  - `[high]` `[bad_plan]` A child startup that stops its waiting parent deadlocks — a controlled probe left the parent send and child stop pending. The main checkout's existing build showed the same symptom. The repair must recognize the re-entry cycle.
  - `[high]` `[bad_plan]` An overlapping start can return success after the shared startup interrupts — a controlled scheduler entered the second start before release, then the first returned failure and the second returned success. The repair must classify overlap before the shared outcome can change.

The first two failures predate this change in the existing main build. They remain in this repair because the user's startup and re-entry acceptance requirements cover them. The user requires incremental repair of passing work, so no implementation commits are reverted.

### 2026-11-18 — Review pass

- verdicts: 5 findings — high 5, medium 0, low 0, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` A devTools callback that stops its actor strands startup and registration — a controlled probe returned `{returned:false, registered:true}`. The repair adds a terminal handoff after that callback.
  - `[high]` `[bad_plan]` The worker can close its owner before its handle is stored — a controlled scheduler produced `{afterClose:1, registered:true, state:"active"}`. The repair makes worker identity available before its work.
  - `[high]` `[bad_plan]` A defective finalizer can strand a self-interrupting startup — a controlled probe observed `{returned:false}`. The repair completes the startup result even when its cleanup defects.
  - `[high]` `[bad_plan]` An independently starting first child can be overtaken — the probe observed `a-enter, b-start, a-exit`. The repair distinguishes true re-entry cycles from independent starts.
  - `[high]` `[bad_plan]` A queued child event is dropped when stop occurs during startup — the probe observed only `stop`, not the earlier `ping`. The repair retains queued delivery before the deferred stop.

The user requires preserving completed work and fixing the smallest affected step. The repair amends this plan and the current implementation without reverting passing changes.

## Design Notes

Protect only the claim, worker installation and cleanup registration with an interruption mask. Keep the owned startup body and caller waits interruptible. The completion path must cover an owner scope that closes before a forked worker executes. Avoid waiting for startup from its own processing context or waiting on a scope finalizer from itself. An Effect 4.1.4 probe showed that `forkIn` on an already closed scope can skip both the worker body and its `onExit`; register an independent owner-scope fallback for the shared outcome. Effect 4.0.0 can run an immediate worker prefix even when the scope is closed, so guard the worker before its first registration or update. The existing `closed` Deferred can signal completed scope closure. The public init inspection callback and `devTools` adapter provide latch points after the claim and before mailbox installation without production test hooks. A `devTools` callback that calls the same actor's `start` exercises startup re-entry without a private seam. Use distinct event payloads to prove queued-message order. Preserve the separate child startup handoff and external mailbox barrier; `stopAfterQueued` must also handle a child whose mailbox is not installed. Custom startup can stop its actor re-entrantly; check terminal status before a later update or mailbox installation. Complete a self-interruption outcome before a closed-scope fallback can obscure it. Scope closure marks the scope closed before finalizers finish, so do not publish terminal signals before cleanup completes. Preserve the documented `devTools` defect as a defect to the caller; do not convert it into an actor error.

## Verification

**Commands:**
- From `packages/core`: `CI=true pnpm exec vitest run test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts` — all root coverage regressions pass.
- From `packages/core`: `CI=true pnpm exec vitest run test/verify/verify-xstate-5-33-2-port-CONC-2.spec.ts` — concurrency and actor-cycle checks pass.
- From `packages/core`: `pnpm test:upstream test/upstream/actor.test.ts test/upstream/spawn.test.ts test/upstream/spawnChild.test.ts test/upstream/invoke.test.ts` — affected upstream rewrites pass.
- From `packages/core`: `CI=true pnpm exec vitest run test/verify/verify-xstate-5-33-2-port-P14.spec.ts` — devTools compatibility checks pass.
- From `packages/core`: `pnpm typecheck` and `pnpm run docs:audit` — source, tests and documentation checks pass.
- In an isolated Effect 4.0.0 installation: source type check and focused startup runtime probe — the new APIs compile and preserve the handoff.

## Auto Run Result

**In progress:** The owner chose an opt-in stop request for cyclic finalizers. The implementation and verification are recorded above. A fresh independent review remains required. Existing unmarked raced stop calls remain outside the opt-in contract.

**Earlier blocked:** An owner decision is pending on cyclic stop requests. A context-cleared finalizer can await its own raced stop and leave startup pending. Independent stops must also wait for terminal callback cleanup. On both Effect peers, the same stop can begin before the finalizer decides which dependency to await. Supported fiber APIs do not expose that later decision. The actor source remains unchanged while the decision is pending. The terminal callback repair still needs an independent review.

**Earlier in progress:** The terminal callback overlap repair requires independent review. The opted-in owner-close request implements the user-selected boundary. An unmarked raced `Scope.close` remains unsupported. The startup-first resource dependency, defective-finalizer send and cooperative self-interruption boundaries remain assigned to story 1.2. The independent finalizer fork and cross-copy stop remain assigned to story 5.2. The earlier built result below describes the first pass and is not the current status.

The actor owns one startup operation and shares its result with overlapping callers. Startup, stop, scope closure, child re-entry and mailbox installation coordinate through the actor's lifetime. The registration guard protects system-ID reuse during delayed child startup.

Changed files:
- `packages/core/src/Actor.ts` — startup, scope and mailbox handoffs.
- `packages/core/src/ActorSystem.ts` and `packages/core/src/internal/delivery.ts` — private registration guard and safe removal.
- `packages/core/test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts` and `packages/core/test/verify/verify-xstate-5-33-2-port-COV-4.spec.ts` — deterministic lifecycle and guard regressions.
- `packages/core/test/settlement/certificate.ts` — regenerated settlement certificates.
- The startup ATDD checklist and this plan — test and review records.
- `.worktreeinclude` — copies the root project instructions into future worktrees.

The sixth review patched two high findings and deferred one high pre-existing finding. The plan also carries one earlier high pre-existing finding. No finding in this pass was rejected. Both deferred findings are inputs to story 1.2.

Follow-up review is recommended: true. This pass patched two high findings, zero medium findings and zero low findings. A fresh review should check terminal adapter completion during scope closure and registration after invalid sibling stops. The lifecycle epic review will also check both deferred termination defects after story 1.2.

Verification after the final patches: COV-1 passed 122 tests; the affected actor, CONC-2, COV-4 and P14 files passed 45; and the affected upstream files passed 156. Typecheck, build, targeted lint, docs audit and the settlement gate passed. An isolated Effect 4.0.0 source build and six affected runtime probes passed. The full `pnpm check` and `pnpm test:coverage` remain the final gates after the runtime stories.

Residual risks: the two deferred termination defects remain until story 1.2, and the final two patches have not received a fresh independent review.
