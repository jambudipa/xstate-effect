---
title: "Verify timer registration and cancellation races"
type: bugfix
ticket: 1
created: '2026-11-20'
status: done
baseline_revision: 13331d480f43e87cac71a6d9ae51154c7e4f47fa
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 1
followup_review_recommended: false
context:
  - _bmad-output/initiative-effect-v4-alignment/tickets/epic-time-native-adapters/tickets/story-verify-timer-registration-and-cancellation-races.md
  - _bmad-output/initiative-effect-v4-alignment/tickets/epic-time-native-adapters/epic-time-native-adapters.md
  - _bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** Immediate dispatch and re-entrant cancellation can happen before timer registration, leaving stale records. The root system callback bridge can also strand delivery and closure on the actor creator's retired scheduler.

**Approach:** Register logical metadata before starting the timer. Protect handle installation and remove failed attempts. Give system clock callbacks a scheduler that stays available for their owned lifetime.

## Boundaries & Constraints

**Always:** Observe the refined story. Keep the native callback's synchronous prefix, captured services, logical timer identity, persisted fields, Effect peer range and source ownership.

**Never:** Add a physical generation condition that changes the pinned duplicate-ID outcome. Leave generic adapter outbox experiments to R38.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Immediate fire | A zero-delay Effect timer or native clock invokes the callback during installation | One delivery and no logical record afterward | No stale entry for persistence to replay |
| Early cancel | Native `setTimeout` calls cancel before returning the handle | The record stays absent. A later actual callback still delivers once, as upstream | Retain ordinary cancellation once the handle exists |
| Identity and restore | Equal deadlines, duplicate IDs, source stop, persisted timer | Preserve order, latest cancellation before first delivery, shared key deletion on older delivery, and one resume | A stopped source's recorded timer cannot deliver to a live sibling |
| Failed setup | A native clock throws before returning a new handle | The unsuccessful attempt leaves no new record and preserves an earlier unaffected record | Preserve the original defect |
| Creator scheduler retirement | Custom clock callback yields while the creator dispatcher stays closed | Target gets the event, captured service remains available, owner closure completes. Idle callbacks retain their synchronous prefix | Scoped callback work remains owned |

</intent-contract>

## Code Map

- `packages/core/src/ActorSystem.ts`, `makeScheduler/startPending` — record one logical entry with an initially unavailable physical handle. Store the handle in the existing entry's cell; avoid inserting it again after dispatch or cancel. Preserve `scheduledEventId`, order allocation, and the shared deletion by logical key. Keep earlier metadata if a failed replacement still owns the slot. A failed registration must never overwrite intervening updates.
- `packages/core/src/ActorSystem.ts`, `makeSystemOutbox` and its callers — keep the existing outbox and system scope. Supply an independent Effect scheduler only to the system clock bridge. Preserve services and the inline prefix. Read the existing actor and owner-close scheduler patterns before choosing the execution mode. Verify both supported peers.
- `packages/core/test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts` — use controlled dispatchers and clocks. Reuse existing fixtures and retain upstream A4 and both restore/clock suites. Add explicit rollback, late ID cancellation and stopped-source checks where the existing suite lacks them.
- The time epic Notes preserve the red probes. Reuse `/tmp/effect-stop-review.DCLhZq/timer-registration.mjs`, `timer-registration-cancel.mjs` beside it, and `/tmp/effect-alignment-review-probes/creator-scheduler-timer.mjs`. They are observational probes; judge their output against the matrix.

## Tasks & Acceptance

**Execution:**

- [x] `packages/core/test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts` — pin timer registration, callback ownership, restoration of an earlier record after setup failure and the stop/cancel behavior from the story.
- [x] `packages/core/src/ActorSystem.ts` — fix the registration protocol and capture an independent scheduler for the system callback bridge.
- [x] `packages/core/test/settlement/certificate.ts` — regenerate after the source changes and verify the compiled probe on both Effect versions.

**Acceptance Criteria:**

- Given each case in the refined story, when the clock or actor performs the stated operation, then the target behavior and scheduler snapshot satisfy the recorded order.
- Given a clock that throws during registration, when the caller observes the result, then it sees the same defect and no stale logical entry.
- Given an independent actor owner and a closed creator scheduler, when a clock callback yields, then the target still receives the event and the owner can close the system.

## Implementation Notes

The source and tests exceed the oneshot route. Keep the timer changes local to the system bridge and scheduler. The parent will run the package and coverage gates after the focused implementation returns.

SimulatedClock orders equal deadlines by physical clock registration. With the default Effect clock, an application dispatcher can hold one sleeping fiber while another starts. The original runtime and repaired runtime both listed the first logical record first and delivered the already armed second timer first in this case. The probe at `/tmp/effect-stop-review.DCLhZq/effect-timer-physical-order.mjs` verified that behavior in both builds. This story retains the Effect clock's existing scheduling boundary.

## Plan Change Log

- 2026-11-20 — A controlled overlap showed that a failed registration could restore a second failed registration. Rollback now follows failed entries to the last valid predecessor. COV-1 pins this order.
- 2026-11-20 — Review found a registration gap on either side of the clock call. Make logical registration, the native clock call, and native handle publication one synchronous operation. A clock can still re-enter before returning its handle, per the pinned rule. For the Effect clock, keep the existing scoped worker and verify cancellation hands off safely. Do not hold a lock over a clock callback.
- Keep the earlier successful rollback, ordering, owner closure, captured services, synchronous prefix and peer-floor results. Guard callbacks from a failed attempt once the failure is known. Already committed deliveries and successful duplicates retain their existing semantics.
- 2026-11-20 — Native registration now publishes its record and its handle in one synchronous operation. Failed setup rolls back in that operation. The Effect worker retains its scope and accepts cancellation before its handle arrives. The overlap test now exercises the Effect path, where two registrations can still suspend.

## Review Triage Log

### 2026-11-20 — First review

- verdicts: 4 findings — high 3, medium 0, low 1, false 0, maybe-false 0
- findings:
  - `[high]` `[bad_plan]` A timer can survive cancellation after the clock returns its handle. A controlled dispatcher paused the scheduling fiber at this point. Cancellation failed to clear the handle, and the target received `TICK`. Publish the native handle in the clock call.
  - `[high]` `[bad_plan]` A yielded registration separated snapshot order from physical order. The SimulatedClock probe observed pending `[FIRST, SECOND]` and delivery `[SECOND, FIRST]`. Reserve the record in the same operation that starts the clock.
  - `[high]` `[patch]` A callback from a failed replacement can erase the restored timer. The probe observed `[FIRST]` after rollback and an empty record after invoking the failed callback. Ignore callbacks whose setup has already failed.
  - `[low]` `[patch]` The ownership test can leave a detached scope open on assertion failure. Fork its owner from the outer test scope.

### 2026-11-20 — Follow-up review

- verdicts: 0 findings — high 0, medium 0, low 0, false 0, maybe-false 0
- The review checked native registration, default cancellation handoff, failed callbacks and scope ownership.

## Verification

Run from `packages/core`:

- `CI=true pnpm exec vitest run test/verify/verify-xstate-5-33-2-port-{COV-1,A4,P4,P11,P11b,P11c}.spec.ts` — all focused cases pass without filtering tests by title.
- `CI=true pnpm exec vitest run --config vitest.upstream.config.ts test/upstream/{after,clock,order,rehydration,system}.test.ts` — all selected upstream tests pass.
- `pnpm build && node dist/scripts/certify.js scripts/settlement.config.mjs` — the build and settlement proofs succeed.
- `pnpm check` and `pnpm test:coverage --maxWorkers=2` — package and coverage gates pass. The parent runs these commands after focused verification.

Copy the source and build configuration into an isolated package with Effect 4.0.0 and compile with `./node_modules/.bin/tsc -p tsconfig.build.json`. Run the three probes in the Code Map on both compiled packages. Expect empty `pending` records after both immediate fires and after early native cancel; expect one delivery in each case and `{"closed":true,"started":"Success","timerInstalled":true,"events":1,"close":"Success"}` for the creator-scheduler case. Run the existing compiled termination probe on both versions.

### Focused results on 2026-11-20

- `CI=true pnpm exec vitest run test/verify/verify-xstate-5-33-2-port-{COV-1,A4,P4,P11,P11b,P11c}.spec.ts` passed all 271 tests across six files.
- `CI=true pnpm exec vitest run --config vitest.upstream.config.ts test/upstream/{after,clock,order,rehydration,system}.test.ts` passed all 51 tests across five files.
- `pnpm exec eslint src/ActorSystem.ts test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts --max-warnings=0` passed. `pnpm build && node dist/scripts/certify.js scripts/settlement.config.mjs` passed and regenerated all three proofs.

Effect 4.0.0 compiled with `./node_modules/.bin/tsc -p tsconfig.build.json` in `/tmp/effect-timer-peer-floor.GQ6W6Z`. The following commands gave the same outputs from the 4.0.0 and 4.1.4 package roots.

- `node --input-type=module < /tmp/effect-stop-review.DCLhZq/timer-registration.mjs` reported one `TICK` and an empty `pending` array for each clock.
- `node --input-type=module < /tmp/effect-stop-review.DCLhZq/timer-registration-cancel.mjs` returned `{"pending":[],"delivered":1,"cleared":false}`.
- `node --input-type=module < /tmp/effect-alignment-review-probes/creator-scheduler-timer.mjs` returned `{"closed":true,"started":"Success","timerInstalled":true,"events":1,"close":"Success"}`.
- `node --input-type=module < scripts/probe-termination-peer-floor.mjs` reported `Termination peer probe passed`. The 4.0.0 run read the script from the 4.1.4 package.

### Final results

- The repaired COV-1 and clock suites passed 275 tests. The upstream subset passed 51 tests.
- Both Effect versions passed the four initial probes and the two review probes. `timer-handle-gaps.mjs` verified actual handle cancellation and consistent SimulatedClock order. On 4.0.0, the controlled dispatcher yielded once because its one-operation budget livelocks. `failed-timer-callback.mjs` verified the older record and original defect survive a failed replacement callback.
- At `99d9cdcdc32f94ee57537fccf5367cd4c0885a92`, `pnpm check` passed diagnostics, typecheck, build, all settlement proofs and 14 bin tests. The documentation audit found zero gaps.
- `pnpm test:coverage --maxWorkers=2` passed 4,062 tests in 160 files. Lines reached 98.41% and branches reached 95.40%.

## Auto Run Result

The scheduler registers the logical event before delivery and publishes the native clock handle with the registration. It rolls back failed attempts without reviving a stale entry. The clock bridge keeps its own scheduler and its captured services. The review preserved the synchronous prefix, cancellation behavior and duplicate-ID rules. The root owns clock work and the default Effect clock retains its existing dispatcher behavior.

### First review repair verification on 2026-11-20

- `CI=true pnpm exec vitest run test/verify/verify-xstate-5-33-2-port-{COV-1,A4,P4,P11,P11b,P11c}.spec.ts` passed all 275 tests. After strengthening the Effect handoff test, `CI=true pnpm exec vitest run test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts` passed all 245 COV-1 tests. `CI=true pnpm exec vitest run --config vitest.upstream.config.ts test/upstream/{after,clock,order,rehydration,system}.test.ts` passed all 51 upstream tests.
- `pnpm exec eslint src/ActorSystem.ts test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts --max-warnings=0` passed. Strict Effect diagnostics reported zero errors and warnings for both changed files.
- `pnpm build && node dist/scripts/certify.js scripts/settlement.config.mjs` passed and regenerated all three proofs. `./node_modules/.bin/tsc -p tsconfig.build.json` compiled the updated source in `/tmp/effect-timer-peer-floor.GQ6W6Z` with Effect 4.0.0.
- `node --input-type=module < /tmp/effect-stop-review.DCLhZq/timer-handle-gaps.mjs` passed on Effect 4.1.4. Effect 4.0.0 resumed into another yield under the probe's one-operation budget. `node --input-type=module < /tmp/effect-stop-review.DCLhZq/timer-handle-gaps-peer-floor.mjs` used a one-shot yield at the suspected gap and gave the same result. Cancellation cleared the returned handle, and equal-deadline delivery and records both followed `[FIRST, SECOND]`.
- `node --input-type=module < /tmp/effect-stop-review.DCLhZq/failed-timer-callback.mjs` preserved the original defect and `[FIRST]` before and after the failed callback on both peers. The earlier timer alone delivered. The four earlier compiled probes also passed on both peers.
