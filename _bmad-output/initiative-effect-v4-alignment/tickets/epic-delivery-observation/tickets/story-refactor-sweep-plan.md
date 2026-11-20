---
title: "Refactor sweep"
type: chore
ticket: 6
created: '2026-11-20'
status: done
baseline_revision: bfa0d296702364b6a321dce60ca0fe56e08bf9e3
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

**Problem:** The architecture still lists scoped mailbox and callback runners as open decisions. The delivery stories have evaluated those alternatives.

**Approach:** Close the stale record with the measured decisions. Verify the packaged FIFO and re-entry paths. Apply a runtime refactor only if a preceding delivery story left an unresolved issue in scope.

</intent-contract>

## Implementation Notes

The direct owner-close alternatives are documented in 4.5. Keep the existing opt-in. The remaining older-parent and independent-fork issues belong to the actor execution epic. Amend the architecture with the runner, waiter and FIFO decisions. This sweep changes documentation only.

## Plan Change Log

## Review Triage Log

### 2026-11-20 — Review pass

- Verdicts: two findings, both medium.
- `[medium] [patch]` The focused tests import source directly. Ran the compiled callback prototype and FIFO benchmark on both peers with the adopted outbox.
- `[medium] [patch]` The architecture points to the active 4.5 plan. The outbox plan lands before this sweep so that each linked target exists in the committed tree.

## Verification

Run from `packages/core`:

```sh
pnpm exec vitest run --maxWorkers=2 test/verify/verify-xstate-5-33-2-port-{CONC-2,CONC-3,C13b,C16b}.spec.ts
```

All 19 tests passed. They cover external acknowledgements, recursive delivery, stop drops and replay.

Run the compiled stream prototype documented in [4.3](../native-stream-prototype.md). Expect ten records and a synchronous native nested callback before the foreign return. It passed on both Effect 4.0.0 and 4.1.4. The separately recorded callback-only benchmark drained 250, 1,000 and 4,000 posts in FIFO order on both peers.

## Auto Run Result

Refreshed the resolved delivery decisions and checked their links. All 19 focused tests passed. Both compiled checks passed. No source changes remained in this story. The explicit raw-close limitation belongs to the supported owner-request contract in 4.5. Actor ownership follow-ups remain in the next epic.
