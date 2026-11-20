---
title: "Verify fork and macrostep ownership"
type: feature
ticket: 2
created: '2026-11-20'
status: done
baseline_revision: 6752e3c526cb0b972f41396dd7d85859427fe995
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/packages/core/AGENTS.md'
  - '{project-root}/docs/testing.md'
  - '{project-root}/_bmad-output/initiative-effect-v4-alignment/tickets/epic-actor-execution/epic-actor-execution.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** A macrostep from one loaded package copy can wait on a separately owned actor's startup in another copy. Stopping the caller cannot release that wait. Separate forks made during finalization can also inherit the current re-entry context.

**Approach:** Share only the caller's stop notification for the existing startup wait. Verify the owner and caller fork boundaries. Keep direct and joined re-entry. Use an independent supervisor or coordinator for decisions that must await cleanup.

## Boundaries & Constraints

**Always:** Preserve one mailbox consumer, bounded caller-owned helper fibers, explicit Scope ownership and inline callback prefixes. Preserve the independent target's lifetime and the current statechart macrostep commit boundary. Keep existing public APIs and Effect peer floor.

**Never:** Share the whole actor internals, bypass checks for an old copy, or clear all re-entry context in raw forks. A joined fork can require the inherited path. Leave separate caller and owner cleanup ordering intact.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected outcome | Failure handling |
| --- | --- | --- | --- |
| Cross-copy caller stop | Current actor A awaits startup of separately owned B in another updated copy | Stop releases A's macrostep and sender while B's startup stays held. B releases after its own latch opens. | The signal is validated. An older copy keeps its existing behavior. |
| Direct and joined re-entry | A finalizer calls its actor or waiting parent, directly or through a joined fork | The re-entry path returns and allows cleanup to proceed. | Observed old independent inherited forks remain explicitly documented. |
| Independent result | A pre-created coordinator receives a restart request, or a supervised stop worker accepts a request | Independent completion stays pending during cleanup and returns after release. | The finalizer waits for acceptance, when appropriate. It leaves completion outside the cleanup path. |
| Held action and invoked work | A statechart action is held, and an invoked Effect is interruptible | The action retains its existing protected macrostep. Invoked work interrupts under its owner. | Cleanup follows the recorded lifetime policy. |

</intent-contract>

## Code Map

- `packages/core/src/Actor.ts` — the scoped startup waiter races startup with the caller's private `stopping` Deferred. `ActorInternalsKey` is intentionally local. Add a narrow, validated shared symbol for the existing stop signal. Keep the internal stop ownership and public stop-request validation local. The isolated prototype is `/tmp/effect-shared-stop-candidate.VCU2Gc/packages/core/src/Actor.ts`.
- `packages/core/test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts` and `packages/core/test/verify/verify-xstate-5-33-2-port-COV-4.spec.ts` — use a literal module import after `vi.resetModules()`. Place the root runtime regression in COV-1. Reuse the other cross-copy and supervised-start/stop regressions.
- `packages/core/docs/reference/actors/custom-logic.md` — document raw inherited re-entry and supported independent completion. Link the existing supervisor requirements. Use a pre-created coordinator for an independent start from a finalizer.
- `packages/core/test/settlement/certificate.ts` — regenerate through the normal build and certify command.
- Reuse the compiled probes `/tmp/effect-stop-review.DCLhZq/cross-copy-start-stop.mjs`, `/tmp/effect-stop-review.DCLhZq/startup-fork-ownership.mjs` and `/tmp/effect-stop-review.DCLhZq/queued-child-fork-ownership.mjs`. The current matching copies strand stop until the independent target releases. The signal candidate passes on both 4.1.4 and 4.0.0. The paired raw-fork probes demonstrate the observable boundary. Preserve these probes in a reproducible artifact in this epic.

## Tasks & Acceptance

**Execution:**

- [x] In `packages/core/src/Actor.ts`, make the existing startup-wait stop notification available to matching copies.
- [x] In `packages/core/test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts`, reproduce and prove the cross-copy caller stop with independent target work.
- [x] In `packages/core/docs/reference/actors/custom-logic.md`, record the independent coordinator and stop request boundary.
- [x] Preserve the inputs and outputs of the compiled fork probes in the actor execution epic.
- [x] Regenerate `packages/core/test/settlement/certificate.ts` with the package build and certify CLI.

**Acceptance Criteria:**

- Given a caller and target in matching loaded copies, when the caller stops during a held target startup, then the caller's stop and queued send both finish. The target stays active after its own startup releases.
- Given raw re-entry and independent waiting work, when cleanup remains held, then the direct and joined calls return and the independently supervised caller waits for cleanup.
- Given a blocked macrostep and an independently invoked Effect, when stop is requested, then the measured macrostep contract and invocation interruption still apply.

## Implementation Notes

One copy already releases the startup wait on caller stop. Two unchanged copies reproduce the held caller send and stop. The shared notification candidate corrects both while preserving the target's independently owned startup. The raw inherited fork cases predate the current code. Their authority to join the cleanup path cannot be inferred from scope ownership alone, because a caller can await a fork it placed in another scope. Retain the approved supervisor APIs. A coordinator created before entering finalizer context gives the independent startup path without broad context stripping.

The [verification artifact](../fork-and-macrostep-verification.md) records the exact fork sites and the compiled comparisons. The unchanged source control and both mixed-copy directions kept the wait. The same-copy control and matching updated copies released the caller. Both Effect peers passed nine comparisons. A pre-created independent startup coordinator and the existing accepted stop request waited on held cleanup.

The full package gates passed. Focused testing passed 423 tests, and the upstream run passed 263. Build, certification, targeted lint, documentation audit and 532 documentation snippets passed.

## Plan Change Log

## Review Triage Log

### 2026-11-20 — Review pass

- Verdicts: four findings, all medium.
- `[medium] [patch]` The coordinator's scope of creation was unclear. The guide now places it in an application fiber outside processing and cleanup. The supervisor awaits that coordination before starting a replacement.
- `[medium] [patch]` The compiled startup probe ignored the independent result. It now requires success after cleanup releases.
- `[medium] [patch]` The compiled cross-copy probe checked initial target status before startup ended. The probe now waits for the real startup result first.
- `[medium] [patch]` The separate macrostep and invocation tests left their overlap unverified. Added one real statechart with a held parent action and held invocation cleanup. Stop waits across both gates.

All 257 COV-1 tests and strict diagnostics on that file passed. The revised comparisons passed nine cases per peer. The documentation audit passed.

## Verification

Run from `packages/core`:

```sh
pnpm exec vitest run --maxWorkers=2 test/verify/verify-xstate-5-33-2-port-{COV-1,COV-2,COV-4,CONC-2,CONC-3,C10,P14}.spec.ts
pnpm test:upstream --maxWorkers=2 test/upstream/{actor,invoke,actions}.test.ts
pnpm build
node dist/scripts/certify.js scripts/settlement.config.mjs
pnpm check
pnpm test:coverage --maxWorkers=2
```

Expect the ordinary lifecycle and conformance gates to pass. Compile source separately on Effect 4.0.0. Compare both peer results with the compiled baseline and candidate. Expect release of the cross-copy caller, retained independent target ownership, and pending independent completion until cleanup releases. Verify the runtime's fork sites and confirm no actor, timer or adapter uses an unsupervised detached fiber. Root runs the full package and peer gates after focused implementer verification.

## Auto Run Result

Matching copies share a read-only stop wait. Stopping a caller releases its send while the target startup remains held under its own scope. Either mixed-version direction retains the older wait until the target releases. Actor internals and scope ownership remain local.

Direct and joined finalizer calls keep their re-entry semantics. A raw fork can inherit that context and return early. An application coordinator created outside processing and cleanup keeps an independent startup wait. The supervised stop request keeps independent completion pending through cleanup.

The reviewed statechart case verified combined macrostep protection and invocation cleanup. The audit traced mailbox, startup, timer, observer and adapter fibers to their owners. Focused tests passed 423 cases and the upstream files passed 263. The reviewed COV-1 file passed 257 cases. Both peers passed all nine revised compiled comparisons. The documentation audit, settlement certificate and `pnpm check` passed. Full coverage loaded the reviewed tests and passed 4,078 cases in 160 files, with 98.42% lines and 95.41% branches.
