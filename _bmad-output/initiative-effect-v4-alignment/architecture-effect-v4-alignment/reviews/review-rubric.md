# Architecture rubric review

Verdict: **Needs fixes before finalization.** The spine captures the main ownership and compatibility decisions, but it contradicts the current timer scope and leaves lifecycle and delivery seams underspecified.

## High findings

### 1. Timer ownership contradicts the existing runtime

AD-1 says each actor owns its timer work. In `packages/core/src/ActorSystem.ts`, `effectClockTimers` forks the physical sleeping fiber into `systemScope`; `makeScheduler` associates logical timer records with the source actor. In `packages/core/src/Actor.ts`, termination calls `system.scheduler.cancelAll(actor)`. For child actors, the root system scope and the child scope differ. AD-6 also says to scope work to its owner without identifying which owner. This makes one conforming builder move all timer fibers into child scopes while another preserves the system-scope scheduler. The audit directs an investigation of timer races before a change in ownership or cancellation behavior. Distinguish physical system-scope ownership, source-associated logical cancellation and the existing duplicate-ID limitation. Require race tests and a compatibility decision before an ownership change.

### 2. Startup and termination do not define the race boundary

AD-2 requires stop or owner closure to cancel startup and release waiters, but it does not say what happens if closure wins between the claim and worker installation, before the worker body can complete the shared outcome. It also does not forbid startup from registering the actor, publishing an initial update, starting children or forking a mailbox after termination has won. AD-3 does not explicitly require concurrent external stop callers and a parent waiting for a child to share the terminal completion signal. Two implementations can satisfy the text yet leave a caller waiting or resurrect a terminated actor. Define the one winning startup/termination claim, completion of the startup outcome even when the worker never starts, and the prohibition on post-terminal startup effects. Define the terminal signals and all waiters that must complete after cleanup, including when cleanup or its reporting defects; preserve the non-waiting finalizer re-entry path.

### 3. Macrostep interruption protection is missing

AD-4 requires one consumer and ordered macrosteps but does not require the current run-to-completion protection across user effects. A builder may make action effects interruptible, preserve their order until interruption and still satisfy AD-4, while another leaves the whole macrostep protected. The audit explicitly retains this protection until a partial-execution contract is defined, and requires stop-latency measurement first. Add that rule to AD-4 or a dedicated invariant, with the contract-change and measurement prerequisites.

## Medium findings

### 4. The observation rule does not fix the shared terminal contract

AD-5 refers to separate stream contracts and buffered and late readers, but it does not state the required outcomes. In particular, it does not choose `PubSub.end` for emissions, require existing readers to drain in order, late readers to end, and later publishes to be rejected. Nor does it distinguish the snapshot stream's stop/done completion from its actor-error failure, or initial `changes` replay from `subscribe`. Different delivery and lifecycle stories can otherwise implement different terminal behavior. State these shared rules or cite a precise normative contract and the mandatory `PubSub.end` decision.

### 5. Optional diagnostics lack an integration boundary

AD-9 requires optional diagnostics while AD-8 preserves the public API and captured requirements. The spine does not say how diagnostics are selected or what must remain unchanged when they are disabled. Separate stories can introduce incompatible opt-in controls, required Effect services, or defaults. State the compatibility constraints for the opt-in boundary, including no new mandatory service requirement and unchanged behavior with diagnostics disabled. Defer the mechanism only if the stories share a single chosen boundary before implementation.

### 6. Requirement coverage is not directly auditable from the capability map

The frontmatter binds `R1-R46`, but the capability map names only broad areas. It does not identify where specific shared requirements such as graph/settlement behavior, agent deadline arbitration, persistence restoration and native callback ordering are governed. Some requirements belong to the ticket rather than the architecture, but a reviewer cannot distinguish intentionally inherited detail from a gap. Map the initiative requirement IDs to the relevant invariant, explicit inherited ticket rule, or a deferred decision. In particular, keep graph path order and certificate/proof outcomes and agent deadline arbitration visible to the stories that can affect them.

## Checklist disposition

- **Divergence and enforceability:** Fails until findings 1–5 are resolved.
- **Ticket coverage:** The capability categories span the initiative, but ID-level coverage needs the crosswalk in finding 6.
- **Brownfield fit:** Timer scope conflicts with the existing implementation. Other principal decisions align with the audit's intended changes.
- **Operational envelope:** The ESM library boundary, application-owned deployment/providers and package verification are stated.
- **Technology versions:** The spine lists the development pin, peer floor, XState target and TypeScript version. The separate technology reviewer must confirm current sources and fit.
- **Inherited architecture:** None; this is the initiative-level spine.
- **Deferred decisions:** The fiber collection and concurrency decisions correctly remain evidence-gated, but timer ownership must not silently move ahead of that gate.

## Re-review after AD-1–AD-6 edits

Verdict: **Needs one correction for a new compatibility conflict.**

- **Finding 1, resolved:** AD-1 and AD-6 now distinguish the system scope for physical timer fibers from source-indexed scheduler cancellation. Ownership changes remain subject to race checks.
- **Finding 2, substantially resolved:** AD-2 now defines the winner at the startup handoff and prohibits later registration, update and mailbox installation after termination wins. AD-3 now requires external stop to wait and termination to release waiters after cleanup defects. Implementations must still test the worker-never-starts case and parent child-stop waiter.
- **Finding 3, resolved:** AD-4 now retains interruption protection for macrosteps.
- **Finding 4, partially resolved:** AD-5 now states snapshot termination and emissions draining. R23 in the initiative still supplies the mandatory `PubSub.end` choice and later-publish check. AD-5 does not itself name the initial replay distinction or the mandatory primitive; a precise normative reference would remove ambiguity between stories.
- **Finding 5, open:** AD-9 remains unchanged. The spine still does not define the shared opt-in boundary or explicitly prohibit a new mandatory service requirement.
- **Finding 6, open:** The capability map still does not identify the requirement IDs or inherited ticket rules.

### New high finding: the successful macrostep sequence is stated as universal

AD-4 now says each macrostep holds the next snapshot, runs deferred work, publishes and then acknowledges delivery. `processEnvelope` in `packages/core/src/Actor.ts` has a different path when `logic.transition` fails: it discards deferred effects, retains the prior snapshot, fails the actor and emits no `@xstate.snapshot` event. A successful terminal transition also releases the sender through termination rather than the normal acknowledgment path. The new wording can direct a builder to execute failed deferred effects or publish a snapshot contrary to the existing compatibility contract. Limit the hold/defer/publish/acknowledge sequence to successful non-terminal processing and explicitly preserve failure and terminal release paths.

No other new contradiction was established in the changed rules. The operational envelope now states the manifest and CI Node versions; that addition does not change the library contract.
