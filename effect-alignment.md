# Apply the Effect v4 alignment audit

Apply the recommendations in the full [Effect v4 alignment audit](packages/core/docs/reference/effect-v4-feature-alignment.md)
throughout `@jambudipa/xstate-effect`. Deliver the refactor, its verification, and a
record that accounts for every recommendation. Use the audit as the source of scope.
Reuse its runtime findings and its checks where their inputs still apply.

## 1. Plan the full refactor with BMad

- Read the audit in full. Read the repository instructions, the core package instructions,
  the [test policy](docs/testing.md), and the [XState compatibility decisions](packages/core/docs/explanation/differences-from-xstate.md).
- Use Sofia (`bmad-agent-po`) to create or resume a local BMad initiative called
  **Effect v4 alignment**. Adopt the audit as a source. Slice the initiative into
  epics and order the stories by dependency. Give each distinct recommendation a
  stable requirement ID, a source location, an affected area, and a verification check.
- Use `bmad-architecture` to record the shared rules for scope ownership, startup,
  termination, delivery order, failure reporting, and compatibility. Use the Fast path
  with the architecture document as the deliverable. Adopt it as a companion of the
  initiative so the epics use the same rules.
- Build each ready story with `bmad-build`. Use `bmad-build-auto` for individual stories
  when the BMad workflow runs unattended. Refine uncertain stories before implementation.
  Use the existing ticket tree to track progress and resume from the next unfinished story.

## 2. Cover every recommendation

Use these groups to organize the work. Use the audit to find each requirement within
the groups and to identify all relevant code paths.

| Area | Coverage |
| --- | --- |
| Actor lifecycles and execution | Cover startup, termination, spawn, invoke, restore, scope ownership, interruption, and macrostep order. Verify the concurrency of independent child work. |
| Delivery and observation | Cover mailboxes, acknowledgement waiters, snapshots, emissions, subscriber scopes, and back pressure. Verify whether `PubSub.end` can replace the emissions end flag. |
| Time and native adapters | Cover scheduled events, duplicate timer IDs, cancellation, clock adapters, retry, deadlines, Promises, callbacks, Observables, Streams, and the outbox. |
| Services and data | Cover typed requirements, layers, runtime boundaries, failures, schemas, persisted snapshots, and restoration. Verify the boundaries between core and application integrations. |
| Diagnostics and verification | Cover inspection, logging, metrics, graph traversal, agent settlement, and test tooling. Measure queue growth and stop latency before selecting performance changes. |

Record one outcome for every requirement in the BMad tickets. Record the source,
the code or test that supports the outcome, and the result of verification. Apply
this rule to recommendations in the reference tables and the surrounding prose.

- **Applied.** Implement the change throughout its applicable code paths. Verify it.
- **Retained.** Verify that the current pattern already meets the recommendation
  or preserves a required compatibility rule.
- **Evaluated.** Run the proposed experiment or benchmark. Implement and verify the
  change if the result supports it. Otherwise record the result and retain the
  existing pattern.

## 3. Fix the confirmed lifecycle gaps first

1. Reproduce interrupted startup with a latch in custom logic. Implement the
   actor-owned startup handoff. Verify that interrupting a caller cannot leave an
   actor marked running without a mailbox consumer. Check concurrent starts, sends,
   explicit stop, and owner-scope closure.
2. Reproduce the defective finalizer case. Ensure terminal publication and waiter
   release complete after cleanup ends, including when cleanup defects. Preserve
   the actor's error payload and report the cleanup cause. Test stream readers,
   pending sends, and child stop across the relevant termination paths.
3. Apply the emissions simplification after the termination fix. Verify that current
   readers drain buffered emissions, late readers finish, and terminal publication
   works for stop, done, and error.

Preserve the scoped actor tree, one mailbox consumer per actor, deferred child
start order, and XState 5.33.2 behaviour. Preserve the public API, persistence
compatibility, and the documented differences from XState. Record any proposed
change to a compatibility contract before implementing it. Use Effect primitives
where their semantics fit the port and the supported Effect peer range.

## 4. Verify and complete the goal

1. Add targeted regressions in the existing coverage specs for the source folders
   that change. Use `TestClock`, `SimulatedClock`, and latches to control timing
   and fiber order. Verify the relevant XState conformance tests for each change.
2. Check new Effect APIs on the development version and the minimum version in the
   declared peer range. Run a source type check and focused runtime probes against
   the minimum version in isolation. Keep the repository lockfile on its current
   development pin unless a separately justified dependency change is required.
3. Run `pnpm check` and `pnpm test:coverage` from `packages/core` after the runtime
   work. Follow the repository rules for test evidence and the settlement certificate.
   Fix failures at their source. Make small, atomic local commits as work passes.
4. Review each epic against the audit and its tests. Trace each recommendation to
   its outcome. Resolve gaps in coverage, compatibility, or implementation before
   closing the epic.
5. Finish when every audit recommendation has a verified outcome, all required
   checks pass, and the changes are committed. Report the initiative path, the
   implementation commits, and the verification results.

Continue through planning, implementation, and verification. Use the existing
ticket record to resume after interruptions. Ask for a decision only when a
material contract change or a blocker requires the owner. Continue other ready
work while that decision is pending.
