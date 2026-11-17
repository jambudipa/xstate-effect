---
type: epic
title: Diagnostics and verification
parent: initiative-effect-v4-alignment
covers: ["R41", "R42", "R43", "R44", "R45", "R46"]
sources: [_bmad-output/initiative-effect-v4-alignment/initiative-effect-v4-alignment.md]
companions: [_bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md, _bmad-output/initiative-effect-v4-alignment/requirements.md]
after: ["epic-services-data"]
refined: true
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
| R41 | Pending | Pending |
| R42 | Pending | Pending |
| R43 | Pending | Pending |
| R44 | Pending | Pending |
| R45 | Pending | Pending |
| R46 | Pending | Pending |

## Notes

- Decision: 2026-11-17 — Provide measured optional diagnostics is the tracer; graph and final gate stories follow because they verify the completed runtime.
