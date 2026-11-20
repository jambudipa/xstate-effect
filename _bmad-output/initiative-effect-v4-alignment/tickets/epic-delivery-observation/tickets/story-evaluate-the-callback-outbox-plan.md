---
title: "Evaluate the callback outbox"
type: feature
ticket: 5
created: '2026-11-20'
status: done
baseline_revision: ac8752413f1b8f0965c90d4680d1ad49242231e0
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-effect-v4-alignment/tickets/epic-delivery-observation/tickets/story-evaluate-the-callback-outbox.md'
  - '{project-root}/AGENTS.md'
  - '{project-root}/packages/core/AGENTS.md'
  - '{project-root}/docs/testing.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** The callback outbox copies the whole delivery array under sustained pressure. A raw owner close from its delivery can wait for its own interruption.

**Approach:** Use the measured FIFO queue improvement. Preserve inline and nested callback timing. Route listener-initiated closure through the approved independently supervised request and verify the ownership outcome.

## Boundaries & Constraints

**Always:** Preserve the published actor, stop, owner-close and adapter APIs. Keep the synchronous native callback prefix, depth-first nested entry, FIFO for external posts and error isolation. Keep ManagedRuntime at the application host.

**Never:** Install a FiberSet, Stream.callback or an unconditional scope-close bypass for these foreign callback fibers. Do not support caller behavior that depends on running a delivery after the independent close completes. The approved close request owns its worker in the supervisor scope.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected outcome | Failure handling |
| --- | --- | --- | --- |
| Drain | First delivery held with an external burst | The prefix starts inline, the burst waits, and values drain in order | The scope owns a waiting runner |
| Drop | A main and nested delivery are active with queued work | An independent close interrupts both and drops queued and late posts | The close waits for their cleanup |
| Re-entry | A delivery posts a nested callback which defects | The nested prefix runs inline and subsequent queued work proceeds | Existing callback isolation reports the cause |
| Actor owner request | An actor listener asks its independent supervisor to close an owner | The listener gets acceptance. The native disposer and listener cleanup finish before external completion. The actor stream ends. | The listener does not await completion from inside the dependent close |

</intent-contract>

## Code Map

- `packages/core/src/internal/outbox.ts` — keep the existing foreign runner and nested fiber tracking. Replace only the waiting FIFO array with `MutableList`. The isolated candidate at `/tmp/effect-outbox-mutable-list.1JLRMO/src/internal/outbox.ts` contains the measured change. Preserve scope registration and interrupt order. Use one synchronous list and clear it when closing. Keep the queue empty after close.
- `packages/core/test/verify/verify-xstate-5-33-2-port-COV-4.spec.ts` — existing private outbox tests. Reuse them. Add one held-burst test covering time of the first prefix, FIFO drainage, nested failure isolation and independent close with queued work as needed. Reuse proven checks if a branch already has exact coverage.
- `packages/core/test/verify/verify-xstate-5-33-2-port-COV-2.spec.ts` — public Callback adapter test. The probe at `/tmp/effect-stop-review.DCLhZq/callback-supervised-owner-close.mjs` passed against both baseline and the queue candidate. Use latches, an independent supervisor, and the real Callback actor. Require acceptance, disposal, listener interruption, terminal publication and external completion. Confirm the expected order and no late work.
- `packages/core/docs/reference/actors/from-callback.md` — document the supported owner-close request from a listener. Link to the existing example and explain the wait dependency. Add a short example if it fits the established structure. Keep the tracked raw repro unchanged and use it as a baseline.
- `_bmad-output/initiative-effect-v4-alignment/tickets/epic-delivery-observation/actor-pressure-benchmark.md` — add a callback-only selector. Preserve the output dimensions. The matched raw output is in `/tmp/effect-outbox-queue.0VM9n2` (array) and `/tmp/effect-outbox-queue.A2sidD` (list). The array issue range at 4,000 was 22.47–33.74 ms. The candidate range was 1.10–3.30 ms. Drain ranges overlapped and retained heap remained near 1.3 MB. Preserve both samples together in `_bmad-output/initiative-effect-v4-alignment/tickets/epic-delivery-observation/outbox-queue-comparison.jsonl` with variant and runtime metadata. The earlier timing script selected `slowCallback` in the emission-only branch. The new selector must select the same workload.
- `packages/core/test/settlement/certificate.ts` — regenerate through the package build and certify CLI after source changes.

## Tasks & Acceptance

**Execution:**

- [ ] Change only queue storage in `packages/core/src/internal/outbox.ts`.
- [ ] Check the matrix in `packages/core/test/verify/verify-xstate-5-33-2-port-COV-4.spec.ts` and `packages/core/test/verify/verify-xstate-5-33-2-port-COV-2.spec.ts`.
- [ ] Document the opt-in in `packages/core/docs/reference/actors/from-callback.md`.
- [ ] Preserve the measurement and replay path in the two benchmark files.
- [ ] Regenerate `packages/core/test/settlement/certificate.ts` with the normal build tool.

**Acceptance Criteria:**

- Given a held Callback listener and a foreign burst, when its scope stays open, then the listeners receive each value in FIFO order and the initial listener prefix runs inline.
- Given a Callback listener that requests owner close, when the supervisor accepts, then independent completion follows callback disposal and interruption of the listener. A later emit has no effect.
- Given identical burst measurements, when the new queue runs them, then retain the accepted list decision with raw data and the exact replay command.

## Implementation Notes

Only the waiting queue changes in production. The direct-closure candidate excluded the running closer from finalizer interruption. It made raw close finish while a formerly scoped listener could execute after cleanup. Preserve the previously selected opt-in for owner requests. Root will record the exact alternative results and commit the reviewed change. Leave the working files for that review.

### Direct closure comparison

The tracked probe is `packages/core/scripts/repro-outbox-close.mjs`. Run it against source with `pnpm exec tsx scripts/repro-outbox-close.mjs`. For compiled copies, rewrite the two `../src/` imports to `./dist/` and feed the result to `node --input-type=module` from the built package directory. The current and accepted queue builds report `reproduced: true`.

The direct candidates capture the closer with `Effect.withFiber` in the outbox finalizer. The first filters out the exact closer from interruption. The second sends it an interrupt request without joining it. Both interrupt and join every other tracked delivery. Run from isolated source builds so these candidates do not affect the package.

| Candidate | Close before registration | Close after registration | Raw close from a Callback listener |
| --- | --- | --- | --- |
| Current and queue replacement | Close completed. The delivery continued after release. | The close and owner finalizer remained pending. | The disposer ran. The listener and owner finalizer remained pending. |
| Skip the exact closing fiber | The delivery still continued. | The owner finalizer and delivery completed. | The owner finalizer ran while the held listener remained live. The listener resumed after release. |
| Interrupt the exact closer without joining it | The delivery still continued. | The owner finalizer ran and the delivery was interrupted. | The disposer and owner finalizer ran. The listener was interrupted before its close returned. |
| Existing independent supervised request | Use the public request at the actor boundary. | Use the public request at the actor boundary. | The listener accepted the request. The disposer, listener interruption and owner finalizer all finished before independent completion. |

The two provisional changes leave the first case open. The owner request supplies a stable lifecycle contract for the supported actor use. Both Effect peers showed the same decisions. The parallel-owner request also completed on both peers. Its independent owner finalizer could precede disposal, so the test checked completion of each resource.

## Plan Change Log

## Review Triage Log

### 2026-11-20 — Review pass

- Verdicts: five findings. Four medium and one low.
- `[medium] [patch]` Close did not have to wait for the nested finalizer to finish to pass the test. Added independent outer and nested cleanup gates and checked for pending close at both.
- `[medium] [patch]` Prefix assertion failure could suspend teardown. Captured all observations and released both gates before assertions.
- `[medium] [patch]` Benchmark replay lacked variant and source identity. The command now emits both and the documentation identifies the two exact runtime revisions.
- `[medium] [patch]` The example could wait for an unavailable notification after startup failed. The example returns the raw startup error and states the raw close dependency. The throwing and successful example paths passed.
- `[low] [patch]` The state comment still described the old queue. Corrected it to describe the runner state.

The 129 affected tests and strict Effect file diagnostics passed after the review fixes. The original package gate identified three terminal generators that needed explicit returns. The reviewed tests now use those returns. The root package gate passed against the reviewed source and tests.

## Verification

Run these from `packages/core`:

```sh
pnpm exec vitest run --maxWorkers=2 test/actors.test.ts test/verify/verify-xstate-5-33-2-port-{COV-2,COV-4,C7,C8,C9}.spec.ts
pnpm test:upstream --maxWorkers=2 test/upstream/{actor,invoke,emit}.test.ts
pnpm build
node dist/scripts/certify.js scripts/settlement.config.mjs
pnpm check
pnpm test:coverage --maxWorkers=2
```

Expect all focused cases and conformance to pass. Expect the build and gate to pass above the package thresholds. Compile the same source on Effect 4.0.0 and 4.1.4. Run the callback-only benchmark at both peers for correctness and the supervised close case for matching interruption and release. Avoid rerunning valid full gates in the implementer. Root runs the independent package and peer gates.

## Auto Run Result

Adopted the measured callback FIFO and kept the existing inline foreign runner. The 4,000-post median issue time fell from 24.36 ms to 1.31 ms across the five local repetitions. The [raw comparison](../outbox-queue-comparison.jsonl) preserves both variants. The drain ranges overlapped and retained heap stayed near 1.3 MB.

The raw close experiments support the existing supervised request. The new callback test proves acceptance, interruption and external completion. The reference includes the supported use and the startup failure branch. The direct before-registration case still permits a continuation after raw close. The documented request avoids that path.

The candidate passed 196 focused tests and 143 upstream tests. After review, the two affected COV files passed 129 tests and their strict Effect checks. Both peer builds passed the compiled FIFO, raw baseline and independent supervisor probes. `pnpm check`, the documentation audit and the settlement certificate passed. Full coverage passed all 4,068 tests in 160 files, with 98.42% line and 95.44% branch coverage.

The five review findings and three diagnostics were corrected. No unresolved implementation finding requires follow-up.
