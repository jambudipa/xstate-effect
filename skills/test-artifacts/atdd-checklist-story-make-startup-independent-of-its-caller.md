---
stepsCompleted: ['step-01-preflight-and-context', 'step-02-generation-mode', 'step-03-test-strategy']
lastStep: step-03-test-strategy
lastSaved: '2026-11-17'
storyId: 1.1
storyKey: story-make-startup-independent-of-its-caller
storyFile: _bmad-output/initiative-effect-v4-alignment/tickets/epic-lifecycle-handoffs/tickets/story-make-startup-independent-of-its-caller.md
atddChecklistPath: skills/test-artifacts/atdd-checklist-story-make-startup-independent-of-its-caller.md
generatedTestFiles: [packages/core/test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts]
inputDocuments:
  - "_bmad-output/initiative-effect-v4-alignment/tickets/epic-lifecycle-handoffs/tickets/story-make-startup-independent-of-its-caller.md"
  - "packages/core/vitest.config.ts"
  - "docs/testing.md"
  - "_bmad/tea/config.yaml"
  - ".agents/skills/bmad-testarch-atdd/resources/knowledge/data-factories.md"
  - ".agents/skills/bmad-testarch-atdd/resources/knowledge/component-tdd.md"
  - ".agents/skills/bmad-testarch-atdd/resources/knowledge/test-quality.md"
  - ".agents/skills/bmad-testarch-atdd/resources/knowledge/test-healing-patterns.md"
  - ".agents/skills/bmad-testarch-atdd/resources/knowledge/test-levels-framework.md"
  - ".agents/skills/bmad-testarch-atdd/resources/knowledge/test-priorities-matrix.md"
  - ".agents/skills/bmad-testarch-atdd/resources/knowledge/ci-burn-in.md"
acceptanceCriteria:
  - id: AC-1
    idSource: generated
    text: "Given an open owner scope, a queued send and custom startup paused at a latch, when the starting caller is interrupted and startup is released, then actor-owned startup finishes once and processes the queued send."
  - id: AC-2
    idSource: generated
    text: "Given two external starts overlap, when startup is released, then startup runs at most once, both remaining callers wait for the initial barrier and pre-start messages retain their order."
  - id: AC-3
    idSource: generated
    text: "Given startup and an external send are pending, when explicit stop wins, then startup is cancelled, waiters return, the actor terminates and no later registration, update or mailbox installation occurs."
  - id: AC-4
    idSource: generated
    text: "Given startup and child resources are owned by a scope, when the owner scope closes, then startup ends, waiters return, child resources release once and the actor unregisters."
  - id: AC-5
    idSource: generated
    text: "Given actor processing starts or addresses a child, when startup overlaps a macrostep, then the parent macrostep completes and initial updates and deferred child starts retain their order."
  - id: AC-6
    idSource: generated
    text: "Given custom startup fails or interrupts itself, when startup exits, then the original actor error or interruption-only caller exit is preserved and no waiter is stranded."
  - id: AC-7
    idSource: generated
    text: "Given startup has claimed the actor or is about to install its mailbox, when the caller is interrupted at either handoff, then actor-owned startup reaches a working mailbox or owner termination releases every waiter."
---

# ATDD checklist: actor startup

## Preflight

- The approved story has seven acceptance criteria and no prerequisites.
- The Node library uses Vitest and Effect test services; the configured coverage spec is COV-1.
- Regressions use latches or deterministic clocks and no skips, retries or real sleeps.
- The source and tests run from packages/core.

## Generation mode

Use source-based test generation. The package is a Node library and has no browser interaction.

## Test strategy

All scenarios use the public actor API, fresh Effect scopes and the existing COV-1 spec. P0 covers stranded waiters and resource leaks; P1 covers ordering and re-entry.

| Criterion | Priority | Primary regression and first observable check | Additional checks |
| --- | --- | --- | --- |
| AC-1 | P0 | Interrupt a caller at custom startup; a queued event reaches the actor after release. | One startup and interrupted caller exit. |
| AC-2 | P0 | A concurrent external start stays pending until startup completes. | Ordered distinct events and one startup. |
| AC-3 | P0 | Stop during startup releases a pending start and send. | No later registration or mailbox install; cleanup once. |
| AC-4 | P0 | Closing the owner scope releases a pending start. | Child cleanup once and registry removal. |
| AC-5 | P1 | A parent macrostep and its child both make progress through re-entrant startup. | Deferred child and snapshot order. |
| AC-6 | P0 | A self-interrupted startup does not strand a later send or waiter. | Original error snapshot and interruption-only caller exit. |
| AC-7 | P0 | Interrupt callers at the init inspection and devTools handoffs; queued events still arrive. | Exercise the owner-close/installation race with a controlled scheduler. |

The red run must expose the current defect. Existing compatibility behavior may already pass; retain its assertions without manufacturing a failure. Use TestClock to bound a real hang and preserve the no-skip reporter.

## Red run

On 2026-11-18, `CI=true pnpm exec vitest run test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts` ran in `packages/core`: six startup regressions failed and 76 tests passed. The self-re-entry case already passed. The no-skip project rule required active tests instead of the skill’s skipped scaffolds.

## Green run

The implementation added child resource cleanup, parent/child macrostep order and claim-to-installation race cases. After the fifth review repair, COV-1, COV-4 and P14 passed 152 tests. The actor and CONC-2 files passed 13 tests.
