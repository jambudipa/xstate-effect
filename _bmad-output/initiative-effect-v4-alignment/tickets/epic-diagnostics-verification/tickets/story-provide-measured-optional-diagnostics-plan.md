---
title: "Provide measured optional diagnostics"
type: feature
ticket: 1
created: '2026-11-20'
status: done
baseline_revision: 518b13c103e46716c6c699f5baa2eb02d3736069
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context: ["/Users/marknorgate/Projects/effect-xstate/.claude/worktrees/effect-v4-alignment/AGENTS.md", "/Users/marknorgate/Projects/effect-xstate/.claude/worktrees/effect-v4-alignment/packages/core/AGENTS.md", "/Users/marknorgate/Projects/effect-xstate/.claude/worktrees/effect-v4-alignment/docs/testing.md", "/Users/marknorgate/.agents/guidance/typescript-effect/AGENTS.md"]
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** An application cannot observe actor lifecycle counts, cleanup failures, mailbox pressure or timer counts through optional Effect diagnostics.

**Approach:** Add an explicit root opt-in. Record the measurements in the current Effect telemetry services. Compare baseline, disabled and enabled actor behavior and cost.

## Boundaries & Constraints

**Always:** Retain default behavior, package entry points, persistence, actor scope ownership, raw inspection and existing error reports. Use supported Effect 4.0.0 APIs.

**Never:** Record event, context, agent or cleanup detail in the optional signals. Keep actor and session IDs out of metric attributes. Avoid detached work, new dependencies, new required Effect services and global enablement.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Default | An opted-out root with invoked work and timers | No optional measurements. Events, snapshots and cleanup match the enabled trace. | Existing reports remain available. |
| Opt in | Root opted in. Its child uses the same system. A second root stays disabled. | Counts cover construction and terminal publication in the opted-in system. Completed event macrosteps give duration and remaining mailbox depth. Schedule, cancel and fire give logical pending timer counts. Verify nonzero observations and a return to zero for mailbox and timers. | Other roots stay isolated. |
| Defective cleanup | A child cleanup defects with a sentinel payload | Existing report preserves the cause. Optional signals give one cleanup failure and a Debug summary with actor ID, session ID and reason count. Fixed metric attributes omit all identifiers. | The actor still publishes its terminal state. A telemetry sink defect cannot change the actor result. |

</intent-contract>

## Code Map

- `packages/core/src/Types.ts` — add optional root `ActorOptions.diagnostics`. Child actors inherit the parent's system setting.
- `packages/core/src/Actor.ts` — `build` creates the root system and owns finalization. Measure completed event envelopes in `processLoop`. Sample queue length after take. Record termination once at the final publication boundary.
- `packages/core/src/ActorSystem.ts` — `makeActorSystem` and `makeScheduler`. Sample logical pending count after timer operations. Keep the registration mutation and native callback order intact.
- `packages/core/src/internal/diagnostics.ts` — private helpers. Use Effect Metric and Debug log. A private immutable system marker lets matching copies follow the setting.
- `packages/core/test/verify/verify-xstate-5-33-2-port-COV-{1,4}.spec.ts` — runtime opt-in, unchanged trace, positive pressure, sink cause isolation and labels.

The isolated prototype established the sample points and matched Effect APIs. The [compiled verification](../diagnostics-verification.md) records the adopted source and replay commands.

## Tasks & Acceptance

**Execution:**

- [x] Add the optional instrumentation and the root and internal coverage.
- [x] Document the activation, signals and sample points in `packages/core/docs/reference/create-actor.md`. Add the internal helper to its folder README.
- [x] Run the exact tests and smoke. Report evidence and any limitations. The root agent will measure baseline, disabled and enabled with the recorded workload.

**Acceptance Criteria:**

- The options add no named exports or persisted fields.
- The disabled path never calls the probes. The enabled path keeps timer delivery order and equivalent actor outcomes.
- A telemetry registry or sink failure leaves normal delivery and cleanup intact.

## Implementation Notes

The root creates an opted-in actor system through the existing construction path. Matching child runtimes read its immutable private marker. The default event loop uses the original processor. An enabled loop measures one completed event and samples the remaining depth. The scheduler records the logical count after its operation and retains the existing registration order.

The helper uses the captured Effect registry and fixed attributes. The cleanup summary removes application log annotations and spans. The existing report retains the complete Cause. Separate timing and sink exits keep measurement defects out of actor outcomes. The new reusable macrostep handler uses Effect.fnUntraced and reads the monotonic clock synchronously.

The focused root and internal coverage verifies equivalent event, snapshot, cleanup and persisted traces, isolated enablement, timer order, bounded fields and failing sinks. The internal tests verify clock defects leave the wrapped operation's result and failure intact. The [compiled probes and matched benchmark](../diagnostics-verification.md) specify their exact cases, outcome and reproduction.

## Plan Change Log

The compiled invoked-actor case disproved the finalizer reason tracker. Two failed actor lifetime closes can each observe a separate occurrence of the same error, while the owner aggregates both. Other cases propagate the child's reason through a second failed close. Reason identity does not distinguish these paths. Use the existing cleanup error report as the counting boundary. Preserve the captured registry, samples, original causes and bounded summaries.

## Review Triage Log


### 2026-11-20 — Review pass

- verdicts: 4 findings — high 0, medium 4, low 0, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` Registry split — a compiled actor created in one registry and stopped in another split its lifecycle counters. The root now captures its metric context once. Both exact peer probes report both phases in that context.
  - `[medium]` `[patch]` Propagated cleanup reason — one child finalizer defect increased the metric twice during external owner closure. The first correction tried to filter descendant reasons. The compiled follow-up below superseded that filter and records the final boundary.
  - `[medium]` `[patch]` Late timer pressure sample — delivery that schedules a replacement hid the intermediate empty registry. The scheduler captures the count before dispatch and publishes the held value.
  - `[medium]` `[patch]` Overdue restore sample — a delayed raise delivered once during restore without recording the pending count. The direct dispatch path records the relevant logical count.


### 2026-11-20 — Follow-up review

- verdicts: 1 finding — high 0, medium 1, low 0, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` Independent failed finalizers can reuse one reason object. Both peers preserved two occurrences and the initial filter counted one closure. Consume one propagated occurrence per identity. The owned count reflects both independent failures and the original Cause retains both reasons.


### 2026-11-20 — Compiled follow-up

- An invocation that shared its failure effect with its parent reproduced a false suppression on both peers. Replaced inferred reason attribution with one count per existing failed lifetime close report. The regression compares the optional reports with the existing ones for direct propagation and shared failures.

## Verification

From `packages/core`:

```sh
pnpm exec vitest run --maxWorkers=2 test/verify/verify-xstate-5-33-2-port-{COV-1,COV-4,P4}.spec.ts
pnpm test:upstream --maxWorkers=2 test/upstream/{actor,invoke,after,actions}.test.ts
pnpm build
node dist/scripts/certify.js scripts/settlement.config.mjs
pnpm check
pnpm test:coverage --maxWorkers=2
```

Expect no test failures, no strict Effect diagnostics and coverage above both thresholds. Keep package configuration and reporters. Verify documentation coverage. Use exact Effect 4.0.0 source build and run the compiled smoke on both peers. The root agent runs the package-wide gates, peer and benchmark checks after focused implementer verification. The measured workload accepts the same send, drain, and stop outcomes in all modes. The root agent records cost ranges without a fixed timing gate.

The first implementation passed 293 focused tests, 272 upstream tests and 4,082 full coverage tests. Review found gaps in the compiled behavior and invalidated these package results. The shipping source passed 263 COV-1 and 20 COV-4 tests, plus 272 upstream tests.

Both final peer builds passed the optional-signal probe, the four reviewed regressions and the shared invoked cleanup case. The one opted-in termination sample also passed. The corrected build, certificate generator and documentation audit passed. The final 4,000-event drain median was 209.50 ms at baseline, 215.74 ms disabled and 268.56 ms enabled. The final cleanup measurement changed enabled stop execution. The observed host timings also shifted between runs. The matched benchmark ran all three modes with the final compiled runtime.

The [final package checks](story-run-peer-floor-and-final-package-gates-plan.md#auto-run-result) include the corrected generated schedule checks from story 7.2.

## Auto Run Result

The root diagnostics option captures the system registry. The root and its children emit bounded Effect measurements. Existing cleanup error reports carry their full causes. Optional failure counts and summaries follow each failed actor lifetime close. A propagated error can therefore appear in two reports when both lifetimes fail to close.

Both exact peers passed the compiled option and review probes. COV-1 passed 263 cases and COV-4 passed 20. The matching four upstream specs passed 272 tests. The final matched burst drained 4,000 events in median 209.50 ms before the change, 215.74 ms with diagnostics disabled and 268.56 ms enabled. The held stop ranges overlapped. [Replay and raw evidence](../diagnostics-verification.md)
