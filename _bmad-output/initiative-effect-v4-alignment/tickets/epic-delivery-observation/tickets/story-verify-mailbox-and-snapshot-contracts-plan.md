---
title: "Verify mailbox and snapshot contracts"
type: chore
ticket: 2
created: '2026-11-20'
status: done
baseline_revision: 8de0bb54803480945b69be4fdd8285766cd5712b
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

**Problem:** The delivery benchmark found increasing wait time per send under burst traffic. Delivery and observation also need evidence for ordering, re-entry and termination.

**Approach:** Use ordered waiter storage if a matched measurement shows a benefit. Verify the existing FIFO, send acknowledgements, startup barrier and snapshot observation rules under controlled interleavings.

</intent-contract>

## Implementation Notes

The 4.1 benchmark measured queued events and waiters separately from work inside a macrostep. The first isolated comparison used the same burst workload across all waiter stores. At 4,000 events, the array took 346.24 ms to drain (five runs, range 319.79–461.88). An insertion-ordered Set took 183.67 ms (five runs, range 148.63–292.01). Retained heap was 19.59 MB and 19.63 MB, respectively. The persistent HashMap candidate took a median 16,953.49 ms to issue the burst across three full large samples and retained 305.74 MB. End that variant after the observed regression.

The package lint rejects native Set. Use Effect's `MutableHashMap` with a fresh symbol for each waiter and a Deferred as its value. Both supported Effect versions take the map's primitive-key path and iterate its insertion order. Register and remove within synchronous effects. Swap in an empty map when the finish path takes the pending waiters. This preserves the same admission, FIFO, acknowledgement, interruption and termination behavior.

The mailbox remains one unbounded queue with one consumer. Continue to use ordinary Ref operations for registry changes and claims. Keep user effects outside those operations. Keep current state in its snapshot ref and publish through the observation ref. `changes` replays state, while `subscribe` reports future deliveries.

The [raw waiter samples](../actor-waiter-comparison.jsonl) record five runs each for the array, Set and adopted Effect map. The HashMap run stopped early after its third complete 4,000-event window. The baseline runtime is `e550142927bccf5d99433278df4ee295ac74fecb`. The same burst and held stop cases are available in the [benchmark](../actor-pressure-benchmark.md) with `ALIGNMENT_BENCH_WAITERS=1`. All comparisons ran sequentially on the same Apple M1 Ultra with Effect 4.1.4.

| Waiting sends | Array drain median | Set drain median | Effect map drain median |
| ---: | ---: | ---: | ---: |
| 250 | 11.26 ms | 13.09 ms | 7.78 ms |
| 1,000 | 48.57 ms | 42.94 ms | 25.65 ms |
| 4,000 | 346.24 ms | 183.67 ms | 104.23 ms |

At 4,000 waiting sends, the Effect map drain ranged from 93.57 to 121.34 ms. Its median send p95 dropped from the array's 360.99 ms to 118.48 ms. The map retained 19.92 MB. These timings describe local runs of the same burst workload.

## Plan Change Log

## Review Triage Log

### 2026-11-20 — Review pass

- Verdicts: three findings. Two medium, one low.
- `[low] [patch]` The waiter insertion separated a comment from its declaration. Restored the mailbox comment and documented the two waiter properties. The documentation audit passed.
- `[medium] [patch]` Final arrays could miss an early acknowledgement. Held a second macrostep after the first sender returned. Both later sends still waited.
- `[medium] [patch]` Existing replay tests did not block deferred work. Added a latch between state commit and publication. Direct reads saw the held count, a stream replayed the previous count, and a callback waited for publication.

## Verification

Run from `packages/core`. Expect FIFO and releases on stop, an interrupted caller with an admitted event, startup barriers, callback and action re-entry, error acknowledgements and snapshot timing.

```sh
pnpm exec vitest run --maxWorkers=2 test/actor.test.ts test/snapshot.test.ts test/verify/verify-xstate-5-33-2-port-{COV-1,CONC-2,CONC-3,A3,C13b,C16b,C17,CONF-6}.spec.ts
pnpm test:upstream --maxWorkers=2 test/upstream/{actor,actions}.test.ts
```

Run `pnpm build`, then `node dist/scripts/certify.js scripts/settlement.config.mjs`. Expect the package build and certificate generation to succeed. Repeat the source build in isolation with Effect 4.0.0 and run the waiter probe on both peers. Run `pnpm check` and `pnpm test:coverage --maxWorkers=2`. Expect no diagnostics, passing tests, and coverage above both thresholds.

## Auto Run Result

Use the Effect map for pending acknowledgements. The mailbox keeps the same FIFO queue and the same admission and release branches. Added two COV-1 tests for the held burst and deferred snapshot publication. The review corrected three proven gaps. No remaining findings need a follow-up review.

The initial focused run passed 812 tests. The updated COV-1 file passed 247 tests after review. The separate upstream run passed 174 tests on the same behavior. Both peers built the source and passed the compiled burst and stop probes. `pnpm check`, certificate regeneration, the documentation audit and the targeted post-review type and lint checks passed. Full coverage passed 4,067 tests in 160 files, with 98.41% lines and 95.44% branches.

Single-cell claims, FIFO, re-entry, worker failures and observation have direct checks in COV-1, CONC-2, CONC-3, A3, C13b, C16b, C17 and CONF-6. No public behavior changed.
