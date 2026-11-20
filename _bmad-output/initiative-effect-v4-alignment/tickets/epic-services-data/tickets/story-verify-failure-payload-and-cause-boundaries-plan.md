---
title: "Verify failure payload and cause boundaries"
type: chore
ticket: 2
created: '2026-11-20'
status: done
baseline_revision: 15e12296ffef5cac2fc508e0ac4362a0a3d3d18e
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

**Problem:** Actor errors cross a compatibility boundary. Cleanup can produce several Effect causes after the actor reports its original failure.

**Approach:** Check raw snapshot and stream errors, validation, interruption, and aggregate cleanup reporting. Compare the existing Logger boundary with ErrorReporter before selecting a reporting mechanism.

</intent-contract>

## Implementation Notes

Use the Actor aggregate probe and the exact Effect reporter probe. A custom actor fails with an object. Both its snapshot and stream expose that same value. Two defective finalizers produce a single log entry with both reasons in cleanup order. A separate Effect probe passes a failure, a defect and an interrupt to the logger, then compares ErrorReporter. The default reporter adapter emits one enriched Error per distinct non-interruption reason.

Keep the current Logger boundary. Effect 4.1.4 marks its ErrorReporter module unstable. Effect 4.0.0 exposes the module without that annotation. Its per-error reporting and deduplication are a separate application integration policy. The current actor contract preserves raw errors as required and supplies the full cleanup Cause to Logger.

## Plan Change Log

## Review Triage Log

Quick review found one documentation error about stability annotations. Checked both exact peer sources and corrected the statement. The observed reporting behavior still supports retaining Logger.

## Verification

Run the compiled [failure boundary probes](../services-data-verification.md#failure-boundaries) on Effect 4.1.4 and 4.0.0. Expect the actor's original error object, both cleanup reasons in order, the full log Cause, and two reporter entries after duplicate and interrupt reports.

Reuse the successful `pnpm test:coverage --maxWorkers=2` run from `packages/core`. The run includes COV-1, COV-4, C8, C10, ERR-1, ERR-2, S24 and TD-2 and passed 4,078 tests in 160 files. They cover validation errors, interrupt-only outcomes and defective finalizers. No runtime source changes in this story.

Both peers preserved object identity in the snapshot and stream. They logged the two defective finalizers in second-then-first order. Logger retained the same three-reason Cause in the reporter comparison. ErrorReporter emitted two enriched Error copies and skipped the interrupt reason and duplicate reports.

## Auto Run Result

R35 was evaluated. Actor error identity, validation, interruption and aggregate cleanup reporting passed. The two peers preserved the full cleanup Cause through Logger. Their ErrorReporter copied and deduplicated the two non-interruption errors and omitted the interrupt. Keep the actor logger and leave ErrorReporter selection to the application.
