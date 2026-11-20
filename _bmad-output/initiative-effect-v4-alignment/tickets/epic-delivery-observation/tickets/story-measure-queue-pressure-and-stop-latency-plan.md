---
title: "Measure queue pressure and stop latency"
type: chore
ticket: 1
created: '2026-11-20'
status: in-progress
baseline_revision: e550142927bccf5d99433278df4ee295ac74fecb
route: oneshot
route_source: auto
risk: medium
review: ''
review_source: ''
lenses_ran: []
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

## Verification

Use the existing compiled runtime from the passing package gate. Run the following from `packages/core`:

```sh
awk '/^```js$/{script=1;next} script && /^```$/{exit} script{print}' ../../_bmad-output/initiative-effect-v4-alignment/tickets/epic-delivery-observation/actor-pressure-benchmark.md | ALIGNMENT_BENCH_REPETITIONS=5 node --expose-gc --input-type=module
```

The run must exit successfully. Expect five repetitions with 14 cases each. A held burst keeps all submitted senders waiting. The snapshot reader buffers all updates. The callback reader buffers all but its first callback. Stop waits for the held macrostep, an independent invoked worker interrupts on stop, and each child disposer runs once in the wide-tree cases.
