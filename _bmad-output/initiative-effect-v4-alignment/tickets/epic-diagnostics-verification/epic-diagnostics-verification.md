---
type: epic
title: Diagnostics and verification
parent: initiative-effect-v4-alignment
covers: ["R41", "R42", "R43", "R44", "R45", "R46"]
sources: [_bmad-output/initiative-effect-v4-alignment/initiative-effect-v4-alignment.md]
companions: [_bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md, _bmad-output/initiative-effect-v4-alignment/requirements.md]
after: ["epic-services-data"]
refined: true
status: done
risk: high
---

# Diagnostics and verification

## Description

Measured runtime diagnostics and the full compatibility and settlement gates verify all preceding changes.

## Outcome

The package behavior and its checks meet the owned initiative requirements without changing documented compatibility.

## Requirements

- R41 (parent R41): Offer optional Effect diagnostics for lifecycle, cleanup causes, queue pressure and timer counts based on measurements. Verify: Test enabled and disabled diagnostics against actor behavior and benchmark results.
- R42 (parent R42): Use low-cardinality metric labels, put actor or session IDs in logs or sampled spans, and omit event, context and agent payloads by default. Verify: Inspect emitted labels, logs and spans with sample payloads.
- R43 (parent R43): Use scoped actor tests and deterministic clocks and latches; add generated lifecycle checks when useful and retain each failure seed and trace. Verify: Run deterministic interleavings and replay any generated failure.
- R44 (parent R44): Preserve Effect graph traversal with inert or scoped actor services, timeout, snapshot projection, path order, certificate hashes and proof outcomes; benchmark before adding concurrency. Verify: Run graph and settlement checks and record any concurrency benchmark.
- R45 (parent R45): Keep strict Effect diagnostics and check each new API and export stability at the peer floor and development version. Evaluate whether CI needs a peer-floor smoke check. Verify: Run isolated 4.0.0 source typecheck and runtime probes, inspect stability, and run development pnpm check.
- R46 (parent R46): Verify changed folders and relevant XState conformance paths and run final package gates. Verify: Record focused COV and conformance commands, pnpm check and pnpm test:coverage.

## Constraints

- Preserve the initiative's public API, persistence, XState and Effect peer-range constraints.
- Follow the adopted architecture decisions and the existing test policy.
- Check any new Effect API at the peer floor and development pin before closing its story.

## Done when

- Each owned requirement has an applied, retained or evaluated outcome with its source, evidence and verification result below.
- The package build includes the verified changes and the relevant coverage and XState conformance checks pass.
- The epic closure review traces each requirement to current implementation or experiment evidence.

## Boundaries

- Own the requirements listed above; neighboring epics own their distinct requirements.
- Preserve the scope, ordering, failure and compatibility rules in the shared architecture.

## References

- parent — _bmad-output/initiative-effect-v4-alignment/initiative-effect-v4-alignment.md, Requirements and Constraints.
- architecture — _bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md, Invariants & Rules.
- requirement ledger — _bmad-output/initiative-effect-v4-alignment/requirements.md.

## Requirement outcomes

| Requirement | Outcome | Evidence and verification |
| --- | --- | --- |
| R41 | Applied | Both peers verified opt-in registry ownership, lifecycle counts, reported cleanup, mailbox depth, durations and timer samples. The matched benchmark recorded delivery and stop cost. [Verification](tickets/story-provide-measured-optional-diagnostics-plan.md#auto-run-result) |
| R42 | Applied | Fixed metric attributes and bounded Debug fields passed on both peers. Optional observations excluded the sample event, context, agent and cleanup fields. [Verification](tickets/story-provide-measured-optional-diagnostics-plan.md#auto-run-result) |
| R43 | Applied | The 100 seeded actor schedules run as individually named cases. Scoped latches and clocks cover interleavings. TD-1 also passed its 50 generated contexts. [Verification](tickets/story-verify-generated-lifecycle-and-graph-behavior-plan.md#auto-run-result) |
| R44 | Retained | Graph cases and settlement fixtures verified the inert scope, timeout, projection, path order, computed hashes and proof outcomes. No concurrent traversal was added. [Verification](tickets/story-verify-generated-lifecycle-and-graph-behavior-plan.md#auto-run-result) |
| R45 | Applied | The isolated Effect 4.0.0 CI job built source and passed default and enabled smoke cases locally. Both exact peers retained the public entry shape. [Verification](tickets/story-run-peer-floor-and-final-package-gates-plan.md#auto-run-result) |
| R46 | Applied | Final package checks passed. Coverage passed 4,184 tests in 160 files, with 98.38% line coverage and 95.45% branch coverage. The affected upstream run passed 272 cases. [Verification](tickets/story-run-peer-floor-and-final-package-gates-plan.md#auto-run-result) |

## Notes

- Decision: 2026-11-17 — Provide measured optional diagnostics is the tracer; graph and final gate stories follow because they verify the completed runtime.
- Baseline evidence: 2026-11-18 — The development CI matrix exercised only the frozen 4.1.4 lockfile. Story 7.3 added the [isolated floor job](../../../../.github/workflows/ci.yml) and verified it with Effect 4.0.0.

## Closure

The independent review traced all six requirements. It confirmed the public system option, benchmark comparison and reproducible seeded schedules. Both exact peers passed the final compiled probes. The package gate, coverage and final conformance checks passed.
