---
title: "Measure queue pressure and stop latency"
type: chore
ticket: 1
created: '2026-11-20'
status: done
baseline_revision: e550142927bccf5d99433278df4ee295ac74fecb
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

**Problem:** An unbounded mailbox, slow reader or callback producer can keep work in memory. A running macrostep can hold stop.

**Approach:** Measure queue peaks, retained heap, send and macrostep latency and stop time on the existing build. Use controlled bursts, blocked consumers and wide invoked actor trees. Compare the held macrostep with cancelable invoked work before choosing performance changes.

</intent-contract>

## Implementation Notes

The [benchmark](../actor-pressure-benchmark.md) exercises the published actor APIs and the built package. It derives peak counts from the submitted or processed events while a latch holds the consumer. Each result reports its measured scope. The heap differences include the probe's waiting fibers and supporting structures, so they are comparative process measurements.

## Plan Change Log

## Review Triage Log

The quick review identified two high findings and one medium finding. All three were confirmed and fixed.

| Finding | Result |
| --- | --- |
| The slow snapshot reader and native callback left emission stream pressure unmeasured. | Added a held `actor.emissions` reader at all three sizes. The assertions prove delivery of every event. |
| The stop probe held a custom transition and omitted the total wait. | Held a statechart entry action and measured both request-to-return and release-to-return. Used the same parent statechart shape for the invoked comparison. |
| The raw results were local to the original host. | Preserved all 95 sample records with hardware, build and command provenance. |

## Verification

Use the existing compiled runtime from the passing package gate. Run the following from `packages/core`:

```sh
awk '/^```js$/{script=1;next} script && /^```$/{exit} script{print}' ../../_bmad-output/initiative-effect-v4-alignment/tickets/epic-delivery-observation/actor-pressure-benchmark.md | ALIGNMENT_BENCH_REPETITIONS=5 node --expose-gc --input-type=module
```

The run must exit successfully. Expect five repetitions with 14 cases each. A held burst keeps all submitted senders waiting. The snapshot reader buffers all updates. The callback reader buffers all but its first callback. Stop waits for the held macrostep, an independent invoked worker interrupts on stop, and each child disposer runs once in the wide-tree cases.

Set the exact runtime revision and Effect version for the two focused runs. Run these commands from `packages/core`.

```sh
awk '/^```js$/{script=1;next} script && /^```$/{exit} script{print}' ../../_bmad-output/initiative-effect-v4-alignment/tickets/epic-delivery-observation/actor-pressure-benchmark.md | ALIGNMENT_BENCH_RUNTIME_REVISION=e550142927bccf5d99433278df4ee295ac74fecb ALIGNMENT_BENCH_EFFECT_VERSION=4.1.4 ALIGNMENT_BENCH_REPETITIONS=5 ALIGNMENT_BENCH_STOP_CONTROL=1 node --expose-gc --input-type=module
```

The control must exit successfully with five results per stop case. The entry action holds stop until release. Stop interrupts the invoked Effect without a release.

```sh
awk '/^```js$/{script=1;next} script && /^```$/{exit} script{print}' ../../_bmad-output/initiative-effect-v4-alignment/tickets/epic-delivery-observation/actor-pressure-benchmark.md | ALIGNMENT_BENCH_RUNTIME_REVISION=e550142927bccf5d99433278df4ee295ac74fecb ALIGNMENT_BENCH_EFFECT_VERSION=4.1.4 ALIGNMENT_BENCH_REPETITIONS=5 ALIGNMENT_BENCH_EMISSIONS=1 node --expose-gc --input-type=module
```

Expect five results at each of the three burst sizes. Each emission reaches the slow reader after release.

## Results

Runtime source at `e550142927bccf5d99433278df4ee295ac74fecb`. Effect 4.1.4, Node 24.18.0, macOS arm64 on Apple M1 Ultra. All three commands passed their assertions. The tables report medians of five cases and use decimal MB.

| Waiting sends | Issue ms | Drain after release ms | Send p50 / p95 ms | Macrostep p50 / p95 ms | Retained MB |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 250 | 9.64 | 18.48 | 35.01 / 42.11 | 0.021 / 0.066 | 1.16 |
| 1,000 | 30.26 | 83.51 | 86.28 / 100.69 | 0.019 / 0.052 | 4.99 |
| 4,000 | 160.29 | 570.29 | 435.13 / 607.86 | 0.020 / 0.063 | 19.97 |

| Case | Size | Waiting or buffered | Issue or start ms | Drain or stop ms | Retained MB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Held snapshot reader | 250 | 250 | 17.06 | 2.25 | 0.05 |
| Held snapshot reader | 1,000 | 1,000 | 52.93 | 7.60 | 0.19 |
| Held snapshot reader | 4,000 | 4,000 | 256.22 | 31.78 | 0.79 |
| Held emission reader | 250 | 250 | 12.74 | 0.47 | 0.03 |
| Held emission reader | 1,000 | 1,000 | 50.03 | 1.83 | 0.14 |
| Held emission reader | 4,000 | 4,000 | 178.46 | 6.19 | 0.59 |
| Held callback delivery | 250 | 249 | 0.35 | 5.44 | 0.08 |
| Held callback delivery | 1,000 | 999 | 2.42 | 20.69 | 0.33 |
| Held callback delivery | 4,000 | 3,999 | 29.28 | 82.11 | 1.32 |
| Invoked actor tree | 16 | 16 children | 37.10 | 20.39 | 0.71 |
| Invoked actor tree | 64 | 64 children | 88.92 | 84.85 | 2.54 |
| Invoked actor tree | 256 | 256 children | 254.56 | 214.70 | 10.19 |

Stop with 4,000 blocked senders took a median 37.01 ms from release. It dropped all 4,000 queued events and released their senders.

The paired control had no queued sends. Stop stayed pending across 128 scheduler yields while the entry action waited. Stop took a median 7.53 ms from request to return (range 4.45–15.06 ms). It took a median 1.76 ms from release to return (range 0.99–7.91 ms). Stop interrupted the invoked Effect once and returned in a median 2.09 ms (range 1.43–8.01 ms). These samples establish different wait dependencies. The timing ranges overlap.

The [raw measurements](../actor-pressure-results.jsonl) contain the original five repetitions for all three commands. A metadata line precedes each command's results. The initial broad run used the benchmark at `a7b7aa4e`. The two focused runs used the benchmark linked above. All three used the same runtime source and peer.

## Auto Run Result

Retain macrostep protection and use a scoped invoked Effect for work that must stop without a macrostep release. The burst time increased faster than the event count while individual macrostep samples stayed stable. The measurements justify comparing waiter storage with the current loop in story 4.2. Callback issue time shows its own growth and belongs with the outbox comparison in story 4.5. Both experiments must preserve event order, termination and re-entry.
