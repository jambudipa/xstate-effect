---
type: epic
title: Emissions termination
status: done
parent: initiative-effect-v4-alignment
covers: ["R23"]
sources: [_bmad-output/initiative-effect-v4-alignment/initiative-effect-v4-alignment.md]
companions: [_bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md, _bmad-output/initiative-effect-v4-alignment/requirements.md]
after: ["epic-lifecycle-handoffs"]
refined: true
risk: high
---

# Emissions termination

## Description

Buffered and late emission readers finish after the repaired actor termination signals.

## Outcome

Emission readers retain their documented delivery and termination behavior.

## Requirements

- R23 (parent R23): Replace the emissions end flag with PubSub.end and retain the terminal sentinel check. Verify: Check buffered and late readers, later publish, stop, done and error on both Effect versions.

## Constraints

- Preserve the initiative's public API, persistence, XState and Effect peer-range constraints.
- Follow the adopted architecture and existing test policy.
- Check any new Effect API at the peer floor and development pin before closing its story.

## Done when

- R23 has an applied, retained or evaluated outcome with its source, evidence and verification result below.
- The package build contains the verified change and the relevant coverage and conformance checks pass.
- The epic closure review traces R23 to current implementation evidence.

## Boundaries

- Own emissions termination; the delivery epic owns the remaining mailbox and observation requirements.
- Preserve the shared termination, ordering and compatibility rules.

## References

- parent — _bmad-output/initiative-effect-v4-alignment/initiative-effect-v4-alignment.md, Requirements and Constraints.
- architecture — _bmad-output/initiative-effect-v4-alignment/architecture-effect-v4-alignment/architecture-effect-v4-alignment.md, Invariants & Rules.
- requirement ledger — _bmad-output/initiative-effect-v4-alignment/requirements.md.

## Requirement outcomes

| Requirement | Outcome | Evidence and verification |
| --- | --- | --- |
| R23 | Applied | Commit `3cb41488` replaces the flag with `PubSub.end`. COV-1 retains buffered and late reader behavior on stop, done and error. The compiled probes add owner closure and rejected publication on both Effect versions. The [story plan](tickets/story-end-emissions-through-pubsub-plan.md) records the commands and results. |

## Notes

- Decision: 2026-11-17 — End emissions through PubSub is the tracer and follows the termination fix because both touch terminal publication.
- Review: The emissions build passed 241 focused checks, 164 XState checks, both Effect peer probes, `pnpm check` and 4,050 coverage tests.
- Evidence: 2026-11-18 — Effect 4.0.0 and 4.1.4 both expose `PubSub.end`. A scoped probe published two values, ended with `Option.none()`, and read through `Stream.fromSubscription` with the sentinel check. Both versions returned the buffered values to the existing reader, an empty result to the late reader, and `false` for a later publish. The 4.1.4 declaration marks `end` stable; the 4.0.0 declaration records `@since 4.0.0` without a stability annotation. The [completed actor checks](tickets/story-end-emissions-through-pubsub-plan.md#auto-run-result) extend the primitive probe to stop, done and error.
