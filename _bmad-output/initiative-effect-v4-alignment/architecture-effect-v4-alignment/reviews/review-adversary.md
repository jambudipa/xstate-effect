# Adversarial architecture review

Verdict: **Revise before implementation.** Independent epic implementations can satisfy the current rules while disagreeing at lifecycle and delivery boundaries. AD-5 also conflicts with the existing pre-start send contract.

## High — External sends before startup

**Conflict.** AD-5 says an external send waits for its macrostep. The existing actor queues a send before startup and returns immediately. A caller may therefore send an event and then start the actor in the same fiber. A literal AD-5 implementation waits for a macrostep that cannot start until the caller returns. AD-8 simultaneously requires the existing public behavior.

**Evidence.** `packages/core/src/Actor.ts` `deliver` enqueues immediately when the actor is not running. `packages/core/docs/explanation/event-processing.md`, “One mailbox, one fiber, one event at a time,” says that pre-start events wait in the mailbox and external start drains them.

**Fix.** Distinguish an external send to a running actor from a pre-start send. State that the former waits until its event commits or is dropped, while the latter queues and returns. Preserve terminal drop and waiter-release behavior. Verify `send; start` in one fiber as well as a running send and a send racing stop.

## High — Startup and termination have no shared winner

**Conflict.** AD-2 protects the startup claim and installation from interruption. AD-3 claims termination once. Neither rule says which claim wins when another fiber stops the actor or closes its owner scope between those operations. One epic can close and unregister the actor while another installs the startup fiber and registers it afterward. A worker forked into an already closed scope may never execute the code that completes its shared outcome. Each implementation can follow its own rule while a start or send remains stranded.

**Fix.** Define one cross-epic handoff: either startup commits its mailbox and stop waits for that commit, or termination wins and no subsequent startup action can register, publish, or install a consumer. Resolve the shared startup outcome even if the owner closes before the worker body begins. Release every affected waiter without self-await. Verify closure and stop at claim, installation, custom startup, and mailbox handoff.

## High — Snapshot, deferred work, and acknowledgement order

**Conflict.** AD-4 permits publication at a macrostep boundary, but it does not say where the boundary falls relative to deferred sends, child starts, child stops, and emissions. The lifecycle epic can publish before deferred work while the delivery epic publishes afterward. Both preserve each list's internal order, yet a subscriber or emitted-event listener observes different state and child behavior.

**Evidence.** `packages/core/docs/explanation/event-processing.md`, “What runs inside the macrostep, and what runs after it,” specifies the held snapshot, ordered deferred work, then publication and inspection. The audit's “SubscriptionRef and replay” row also preserves the distinction.

**Fix.** Make the shared sequence explicit: hold the new snapshot, run the macrostep's deferred work in order, publish the snapshot and inspection event, and release the external acknowledgement at its documented commit point. Preserve the existing failure rule that discards deferred work when snapshot computation fails. Check what `getSnapshot`, an emission listener, a subscriber, and the sender observe.

## High — Cleanup reporting versus optional diagnostics

**Conflict.** AD-3 requires the full cleanup cause to be reported. AD-9 makes Effect diagnostics optional, but the spine does not identify a mandatory reporting path or isolate reporting failure from waiter release. A lifecycle implementation may send the cause only to an optional diagnostic hook, while another always uses the existing error-reporting boundary. Both can claim separate cause reporting, but a default installation either loses or retains the defect.

**Evidence.** `packages/core/src/internal/reportError.ts` exposes `reportUnhandledError`, which uses `Effect.logError`. The audit's “Complete termination after cleanup defects” section requires the full cause to be reported independently of the actor error.

**Fix.** Name the mandatory shared cleanup-cause reporting boundary and keep it independent of optional metrics and tracing. Ensure a defect in the reporting path cannot prevent terminal publication or waiter release. Test with diagnostics disabled and with a reporting failure.

## Medium — Terminal outcome agreement across observers and parent

**Conflict.** AD-3 claims termination once but does not bind the winning terminal status and actor error to the stream item, the parent notification, and every concurrent stop waiter. Separate epics can each use an at-most-once flag yet publish different outcomes when stop, completion, and failure race.

**Fix.** Define the terminal claim as the authority for the resulting terminal snapshot and any parent notification. Require terminal readers and external stop waiters to observe completion of that same cleanup sequence. Keep the existing XState winner semantics; add race tests before changing them.

## Follow-up review — revised spine

Verdict: **Revise the remaining shared rules.** The revised spine resolves the pre-start send conflict and the startup-versus-termination handoff. It also names the required cleanup-cause reporting boundary and sets the main snapshot sequence.

- **High — A queued send can be dropped.** AD-4 and AD-5 still say that a running external send waits for its macrostep and that publication precedes acknowledgement. AD-3 requires all waiters to be released when termination wins. A stop can discard an already queued event, so that event has no macrostep or publication. Amend both rules to allow acknowledgement after the event is dropped by termination. Preserve the existing non-failing send contract.
- **High — Reporting must not strand termination.** AD-3 now names the reporting boundary, but it does not say that a defect in that boundary cannot prevent terminal publication and waiter release. Isolate reporting from the completion path, and test a defective reporter with optional diagnostics disabled.
- **Medium — The terminal outcome still needs one authority.** AD-3 claims termination once, but does not bind that claim's terminal snapshot and actor error to the stream item and parent notification. State that all terminal outputs derive from the winning outcome, while preserving the existing winner semantics.
- **Medium — Failed snapshot computation needs an explicit branch.** AD-4 now fixes the successful hold/deferred/publish order. It does not state that a failure during snapshot computation discards that macrostep's deferred work. Record this branch so the lifecycle and delivery epics cannot disagree on it.

The timer ownership edits did not introduce a contradiction in this review.

## Final follow-up

Verdict: **Pass for the four remaining findings.** AD-5 releases a waiter when termination drops its queued event. AD-4 distinguishes successful and failed computations. AD-3 isolates reporter defects and aligns terminal streams with the parent notification. These rules resolve the findings listed in the follow-up review.
