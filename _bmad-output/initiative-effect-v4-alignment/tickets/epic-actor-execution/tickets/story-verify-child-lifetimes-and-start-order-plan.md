---
title: "Verify child lifetimes and start order"
type: feature
ticket: 1
created: '2026-11-20'
status: done
baseline_revision: 9147eb91a08a7334282812773bfc01bacbb0b58c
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

**Problem:** A child that uses an older parent's actor system can register after its owner closes. The older registry does not read the newer child's atomic registration guard. The audit also needs direct evidence for distinct child paths and bounded independent work.

**Approach:** Verify each child creation path and its ownership. Guard the construction write on the child side, and remove its own late entry before snapshot initialization when a write already in progress crosses closure. Preserve matching-copy atomic checks and normal build order.

## Boundaries & Constraints

**Always:** Preserve actor and session identity, parent registry selection, scoped ownership, current-snapshot initialization, service inheritance, the existing closed-parent fallback and the documented Effect peer range. Preserve the XState order of spawn, invoke, restore and same-macrostep actions.

**Never:** Patch the older runtime, reuse a closed or revoked write, or introduce an Effect lock around inspection or custom snapshot initialization. Keep the actor's old start and stop behavior and the existing wire format.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected outcome | Failure handling |
| --- | --- | --- | --- |
| Revocation during inspection | A child using an uncooperative parent waits in inspection, then its actual owner closes | No construction write to the parent registry. The same owner's closure still permits the prior snapshot outcome. | The replacement actor may reuse the key. |
| Revocation during write | A parent starts a write, suspends, then resumes after owner closure | Any stale write by that child is removed before custom snapshot work proceeds. | Rollback removes that child by identity. |
| Live parent and restore | Live parent, preset and restored children, explicit spawn | Child services and lifetime ownership remain intact. Deferred starts preserve their requested order. | State exit and stop finish resources once. |
| Independent and bounded work | Two invoked Effects share a state, with and without a shared permit | Both enter independently with no permit. A one-permit service lets one enter at a time. State exit releases both resources. | Interruption leaves no permit or resource in use. |

</intent-contract>

## Code Map

- `packages/core/src/Actor.ts` — `build` chooses the actor lifetime and registers a system ID between inspection and snapshot acquisition. The `RegistrationAllowedKey` closure reads the actor-local revocation and both live scopes. Reuse it at the actual call boundary. The current system checks that same marker during its atomic write. Keep a rollback check after the foreign write, using `system.unregister(actor)` to remove only that actor.
- `packages/core/src/ActorSystem.ts` — `removeActor` checks the current keyed actor's identity. Keep the atomic registry, the matching-copy symbol, and the startup registration already paired with an ensuring. This file needs no change for the candidate.
- `packages/core/test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts` — existing construction registration suite and helpers. Add one latch-controlled regression with an uncooperative parent registry double and both startup policies. Hold inspection or the write to expose the two cases. Check both existing owners and the closed-parent fallback through the already present COV-1 cases. Add a narrow real two-invocation permit test if needed to preserve a runnable record.
- `packages/core/test/verify/verify-xstate-5-33-2-port-COV-4.spec.ts` — existing matching-copy registration test. Keep it. Its module resets and literal imports comply with the conformance test walk.
- `packages/core/test/settlement/certificate.ts` — regenerate using the existing package build and certify CLI.
- Reuse the isolated guard candidate at `/tmp/effect-old-parent-guard.GN6T7x/packages/core/src/Actor.ts` and the strict replay `/tmp/effect-stop-review.DCLhZq/parent-registry-interleavings.mjs`. The synthetic registry proof in `/tmp/effect-parent-write-shim.k1Qefv` passed on the candidate and exposes both baseline gaps. `/tmp/effect-stop-review.DCLhZq/invoked-scope-permits.mjs` verified peaks of two and one and the two releases.

## Tasks & Acceptance

**Execution:**

- [x] In `packages/core/src/Actor.ts`, protect construction from an older registry without changing the scope or ordering of snapshot acquisition.
- [x] In `packages/core/test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts`, prove the two revocation paths and preserve the overlap and shared permit case.
- [x] Regenerate `packages/core/test/settlement/certificate.ts` from the new source.
- [x] Preserve a runnable reproduction of the mixed-version case and record invocation, restoration, subscription and sequential cleanup checks.

**Acceptance Criteria:**

- Given a closed owner and held legacy registry work, when child initialization resumes, then the child is absent from the registry before its snapshot runs.
- Given a live parent and an active child, when the parent starts, exits a state or stops, then the existing child order and resource outcomes match the conformance tests.
- Given two invoked children and an optional shared permit, when both are active or waiting for capacity, then their concurrency reaches exactly the configured limit. State exit releases the resources.

## Implementation Notes

The temporary guard compiled on Effect 4.1.4 and 4.0.0. The pinned older parent is `30b76de071dc246db6b0a99cab047c2503d74bbc`. Both peers reproduced visibility in the blocked snapshot for the old parent and current child. The candidate skipped the post-inspection write entirely. It compensated the in-flight write before snapshot initialization. A legacy registry controls visibility during its own write. The child removes its own entry before snapshot initialization. Matching versions prevent the write atomically.

The root exact-source floor check passed. Both peers produced four empty registry observations with write counts zero and one, and both permit observations. Documentation audit reported zero gaps. The independent package gates passed before the test-only review changes.

## Plan Change Log

## Review Triage Log

- Add COV-1 checks for two-child restoration and state exit while a child waits for a held permit. Add the held-permit case to the compiled probe.
- Use C2 for direct evidence of state exit, child cleanup and delivery of the done snapshot. See [the verification record](../child-lifetime-verification.md#conformance-checks).

## Verification

Run from `packages/core`:

```sh
pnpm exec vitest run --maxWorkers=2 test/verify/verify-xstate-5-33-2-port-{COV-1,COV-4,A9,A10,C3,C4,C7,C8,C13,C17,P3,P4,P9,S10,S10b,S13,TD-1,TD-2}.spec.ts
pnpm test:upstream --maxWorkers=2 test/upstream/{actor,spawn,spawnChild,invoke,rehydration,parallel}.test.ts
pnpm build
node dist/scripts/certify.js scripts/settlement.config.mjs
pnpm check
pnpm test:coverage --maxWorkers=2
```

Expect all targeted and upstream cases to pass. Confirm package checks and both thresholds. Build the exact source on Effect 4.0.0 and run the compiled older-parent and shared-permit probes on both peers. Expect no registration before the held snapshot, concurrency peaks of two and one, and both resources released. The root agent runs the full package and peer gates after focused implementer verification.

The original focused run passed 417 tests. The original upstream run passed 180 tests.

### Review follow-up

Run the two affected specs from `packages/core`:

```sh
pnpm exec vitest run --maxWorkers=2 test/verify/verify-xstate-5-33-2-port-{COV-1,C2}.spec.ts
```

COV-1 checks the fresh and restored two-child start trace. It also checks that state exit interrupts the waiting child before its work starts and makes the permit available again. C2 records `exit a`, `child cleanup`, and `observer done` in that order.

COV-1 passed 255 tests. C2 passed 22 tests. Strict Effect diagnostics checked the COV-1 file and reported zero warnings or errors. The [compiled permit probe](../child-lifetime-verification.md#compiled-probe) passed all three cases on Effect 4.1.4.

## Auto Run Result

Guarded the construction write and its rollback. The compiled probes reproduced the four stale child entries with the older registry and earlier child. Both Effect peers verified the fixed child before custom snapshot work. The legacy implementation can still expose an entry inside its own in-progress write. Matching runtimes keep the atomic check.

The focused run passed 417 tests and six upstream files passed 180. The reviewed COV-1 file passed 255 tests, and C2 passed 22. The new checks cover restoration order for two children, clean release after waiting at a shared permit, and the state exit and observer sequence. Both peers verified three permit cases. The documentation audit reported zero gaps.

The exact runtime passed `pnpm check` and full coverage before the test-only review edits. The full run passed 4,074 tests in 160 files, with 98.42% lines and 95.44% branches. The updated tests passed focused checks and strict Effect diagnostics.
