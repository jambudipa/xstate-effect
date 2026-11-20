---
type: epic
title: Services and data
parent: initiative-effect-v4-alignment
covers: ["R19", "R33", "R34", "R35", "R39", "R40"]
sources: [_bmad-output/initiative-effect-v4-alignment/initiative-effect-v4-alignment.md]
companions: [_bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md, _bmad-output/initiative-effect-v4-alignment/requirements.md]
after: ["epic-actor-execution"]
refined: true
status: in-progress
risk: high
---

# Services and data

## Description

Typed services, failure payloads and persisted data retain their documented boundaries across the repaired runtime.

## Outcome

The package behavior and its checks meet the owned initiative requirements without changing documented compatibility.

## Requirements

- R19 (parent R19): Keep shared resources in application layers and root actor systems private to their owners. Verify: Check root isolation and scoped service inheritance.
- R33 (parent R33): Preserve typed Effect requirements and the captured services and processing context across actor starts and forks. Verify: Run inference and parent-child service propagation tests.
- R34 (parent R34): Keep ordered generators, prefer fnUntraced for edited reusable hot-path handlers, and use named tracing where it adds value. Verify: Review changed handlers and run strict Effect diagnostics.
- R35 (parent R35): Preserve typed validation, interruption behavior, raw actor errors and full causes through reporting. Verify: Test validation, interruption, aggregate failures and defective finalizers; record the reporting decision.
- R39 (parent R39): Preserve Schema checks for events, context, input and output, plus codecs for persisted snapshots, child references and scheduled events. Restore persisted data and timer intent into new scopes; add format versions only when a migration needs them. Verify: Test each schema boundary and child-reference and scheduled-event codec round trip; run persistence and restore tests and add golden fixtures if the format changes.
- R40 (parent R40): Keep application integration packages outside the local actor core; any distributed or durable adapter needs separate ordering, delivery and persistence contracts. Verify: Review dependencies, public boundary and any adapter contract.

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
| R19 | Retained | Both peers verified one shared layer resource, private registries and separate child releases. [Verification](tickets/story-verify-service-ownership-and-effect-conventions-plan.md#auto-run-result) |
| R33 | Retained | COV-1, COV-2 and C10b verified scoped service propagation and typed requirements. [Verification](tickets/story-verify-service-ownership-and-effect-conventions-plan.md#auto-run-result) |
| R34 | Retained | The handler inspection and strict Effect diagnostics verified the conventions. [Verification](tickets/story-verify-service-ownership-and-effect-conventions-plan.md#auto-run-result) |
| R35 | Evaluated | Both peers preserved raw actor errors and full cleanup causes. The comparison retained Logger. [Verification](tickets/story-verify-failure-payload-and-cause-boundaries-plan.md#auto-run-result) |
| R39 | Retained | Both peers passed independent schema boundaries and restored the child and timer. P3 and P4 passed in package coverage. [Verification](tickets/story-verify-persisted-data-and-integration-boundaries-plan.md#auto-run-result) |
| R40 | Retained | The manifest, source imports and public entry points confirm the application boundary. [Verification](tickets/story-verify-persisted-data-and-integration-boundaries-plan.md#auto-run-result) |

## Notes

- Decision: 2026-11-17 — Verify service ownership and Effect conventions is the tracer; failure and persistence stories follow because they share actor service and data boundaries.
- Evidence: 2026-11-18 — A controlled probe passed on Effect 4.0.0 and 4.1.4 at source revision `a100fdda`. It rejected invalid event, context, input and output values, and preserved the schema cause on an invalid restore. A JSON round trip restored the valid context and a child actor reference. A persisted self-directed timer retained its id, event, delay, start time and target; after restore it fired once at the remaining deadline on `SimulatedClock`. The probe's expected schema errors were logged. The COV-1 schema regression passed in the 187-test run, and P3 and P4 passed in the earlier 4,001-test coverage run; the default test config includes both files and rejects skipped tests. P4 also checks parent, child and system-id timer targets. The actor, persistence and setup blobs were `26d57ef816e4da6be8382829683631b74cd26bee`, `7c394f3936845ed77312b1bfd34f17265ff7035b`, and `ac759b2aa289f7eafb06df91f7b4f6dce00db2b0`. The P3 and P4 test blobs were `95ace5d39ebf0e2a0f3eac984ff9637541be4319` and `c5ad820f9e53cd9f0d00bbac7fd34827ca5d99e1`. The temporary probe is `/tmp/effect-alignment-review-probes/persistence-peer-smoke.mjs`; its floor copy is in `/tmp/effect-alignment-peer-floor.EIdZQw/`. The final story must review all R39 boundaries against the completed runtime and rerun only checks affected by later changes.
- Evidence: 2026-11-18 — A preliminary review at `5c051dd8` found no runtime dependency declaration beyond the `effect` peer. The manifest lists the model SDK and RxJS as development dependencies. A Serena source scan found no imports of cluster, workflow, SQL, HTTP, AI-provider or UI packages. `fromAgent` accepts the application's `turn` Effect; it does not import a provider. The graph's `moduleClosure` uses supplied `FileSystem` and `Path` services to read certificate inputs, not actor storage. The public actor-model explanation states that actors live in one process and application transport handles cross-process events. No distributed actor adapter contract appeared in the reviewed source or documentation. The source tree was `bd29bb9709c0a5558f8665a81faf4fcc24cd158a`; the manifest blob was `6c10e535309ec8afd9b7ed4687d8081b033cc335`. Recheck only boundary changes before closing the story.
