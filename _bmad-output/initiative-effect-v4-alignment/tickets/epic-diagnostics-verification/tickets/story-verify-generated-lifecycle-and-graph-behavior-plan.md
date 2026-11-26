---
title: "Verify generated lifecycle and graph behavior"
type: chore
ticket: 2
created: '2026-11-20'
status: done
baseline_revision: 0de36b35bb33793727f8e14f4e043b9c612637c2
route: oneshot
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context: []
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** The seeded agent lifecycle tests report the set of outcomes and the full range of seeds. An unexpected outcome needs the exact seed and the generated scheduling choices.

**Approach:** Preserve the scoped tests and generator. Record each mismatch with its seed and schedule. Verify the graph and settlement cases on the final runtime.

</intent-contract>

## Implementation Notes

Retain the existing generated lifecycle races and 50-seed persistence replays. The root lifecycle tests already cover interrupted startup, held actions, defect cleanup and terminal readers with explicit latches. Seeded tests add schedule variation to the agent terminal and deadline races. Register each existing schedule as a separately named test. The name contains the seed, number of scheduler yields and deadline registration order where applicable. The runner records those values for mismatches, defects and test timeouts. Keep the same 50 seeds per case by default. A replay with `AGENT_SEEDS=<reported seed>` repeats the deterministic range through that seed.

Keep graph evaluation serial. The explorer runs through an inert actor scope with a bounded timeout and defined snapshot projection. The current paths, hashes and proof contracts already have coverage. The evidence preserves the current path order and hashes against the certified module closure. These checks require no graph execution change.

## Plan Change Log

The Effect Vitest each adapter types the schedule as a tuple argument. The initial callback used separate arguments and failed the package type check. Register each generated schedule directly with a name built from its values. The corrected COV-2 run passed 209 tests.

## Review Triage Log

### 2026-11-20 — Review pass

- verdicts: 1 finding — high 0, medium 1, low 0, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` A stalled or defective schedule fails before the final outcome can record the seed and scheduling choices. Register the existing seeds as individually named tests so the runner identifies the schedule on any failure, including its time limit.

## Verification

From `packages/core`:

```sh
pnpm test:coverage --maxWorkers=2
pnpm check
```

Expect both generated agent races, the generated persistence round trips and the graph snapshots and proof checks to pass. Read the COV-2, COV-5, TD-1, TD-2, P13, INV-1, CONF-7 and SNAP-1 results from the coverage run. COV-5 covers timeout, actor-scope effects, projection and certificate changes. Expect the matching package check to verify the settlement proof, certificates and strict Effect diagnostics on the changed COV-2 spec. Inspect the case names and assertions. Each case name gives the generated scheduling choices even on a defect or timeout. Keep the existing expected outcomes and default number of seeds.

The shared package coverage run passed COV-2 (111), TD-1 (6), TD-2 (8), COV-5 (105), P13 (21), INV-1 (74), CONF-7 (96) and SNAP-1 (7). Strict Effect diagnostics checked 350 files with zero warnings or errors. Both seeded actor cases passed all 50 schedules. The seeded persistence test completed 50 contexts. No replay of a product failure was required.

The final direct registration passed all 209 focused COV-2 tests, including 100 generated schedules. The same 209 passed in the final full coverage run. Replayed runs use the same generator and test-level deadlines. The runner now retains the schedule label even when a seed fails before it records the actor outcome.

## Auto Run Result

The two generated actor races register 50 independent schedules each. A failed or timed-out case identifies its seed, the scheduler yields and any deadline registration order. The corrected COV-2 run passed 209 tests. TD-1 passed its generated persistence round trips.

Graph traversal stayed serial. The COV-5, P13, INV-1, CONF-7, SNAP-1 and TD-2 results cover its scoped behavior, timeout, projection, paths and proofs. The regenerated settlement hashes cover the final module closure and the certificate generator passed.


A generated trace is the schedule in the case name. It gives the seed, the number of scheduler yields, and the deadline registration order when applicable. A failed assertion gives the observed state and response. A timeout gives the same case name.

Run this replay from `packages/core` for an example report that names seed 17. It repeats schedules 1 through 17 in both generated actor cases.

```sh
AGENT_SEEDS=17 pnpm exec vitest run --maxWorkers=2 test/verify/verify-xstate-5-33-2-port-COV-2.spec.ts
```
