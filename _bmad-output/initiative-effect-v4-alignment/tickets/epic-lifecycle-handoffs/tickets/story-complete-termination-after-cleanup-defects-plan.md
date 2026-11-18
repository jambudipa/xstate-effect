---
title: "Complete termination after cleanup defects"
ticket: 2
status: blocked
blocked_at: "2026-11-18"
blocked_reason: "intent gap: initial-done changes stream timing requires the owner decision"
---

## Auto Run Result

Status: blocked. The owner decision on the initial-done `changes` contract is pending.

The current build emits the initial done snapshot and completes `changes` before startup. A controlled actor with a scope finalizer completed the stream while its cleanup count was zero. The documented current-snapshot contract and the requested cleanup-before-terminal-notification rule lead to different observable results in that case.

The remaining cleanup work is independently reproduced: defective cleanup leaves stop and early and late readers pending; concurrent stops do not share the cleanup barrier; a child can deadlock against a parent waiting for its stop; done and error notifications can precede cleanup. No implementation was changed in this run.

The startup review also reproduced a pre-existing self-interruption cycle. A startup interruption handler can wait for an actor-scope finalizer without initiating scope closure. Putting the dependent resource in a closeable child scope and closing that child inside the handler resolves the probe and preserves its interruption-only exit. Review the broader termination policy with the evidence in the [startup plan](story-make-startup-independent-of-its-caller-plan.md).

The startup-first default can deadlock stop when interruption cleanup waits for an actor resource. The resource-first logic option handles that dependency when callers opt in. A defective actor-scope finalizer can also leave a pending send blocked on the startup-first path, as it did on the baseline. Review both outcomes with the same startup evidence.

Resolve whether an initial done snapshot and its stream completion wait for cleanup. Then clear this block, record the decision in the ticket, and resume planning. Preserve the completed startup work and its checks.
