# Technology and project-fit review

Verdict: changes required before the spine is final.

## High: AD-1 and AD-6 conflate actor and scheduler scopes

AD-1 says every actor owns its timer work, and AD-6 says to scope timer work to its owner. The current default scheduler forks sleeping fibers into the root system scope (`packages/core/src/ActorSystem.ts:175-185,646-655`). Its logical pending-event index tracks the source actor and clears matching entries through `cancelAll` (`ActorSystem.ts:235-314`). The custom clock path uses that clock's timeout API (`ActorSystem.ts:198-208`).

The audit asks for timer races to be tested before choosing an ownership change. The spine's current wording can instead require an actor-scope refactor before that evidence exists. Duplicate IDs make the distinction observable: the logical index can replace an entry while an older physical timer still exists.

**Fix:** distinguish the system-owned physical timer mechanism from the actor-associated cancellation index. Preserve the current clock paths and duplicate-ID contract until the race tests justify a separately recorded change.

## High: AD-5 omits send exceptions

AD-5 says an external send waits for its macrostep. The public `Actor.send` documentation says a send before `start` only queues, and a send to a terminal actor is dropped (`packages/core/src/Actor.ts:244-250`). The implementation waits only when the target is running and the caller is outside actor processing (`Actor.ts:1253-1263`). The event-processing explanation also states that a waiting send returns when the event is dropped (`packages/core/docs/explanation/event-processing.md`, What `send` waits for).

A builder following the unconditional sentence could make a pre-start send wait for a start that never occurs or strand a send when the actor stops.

**Fix:** state that an external send to a running actor waits for commit or drop; a pre-start send queues without waiting; terminal sends return after their documented drop behavior. Keep internal sends non-waiting.

## Medium: operational envelope does not state the checked runtime boundary

The package declares `node >=20` (`packages/core/package.json`, engines). Its development instructions distinguish that declaration from the Effect 4.1.4 requirement and use Node 22.19+ or Node 24 (`packages/core/README.md:45-46,180-200`). CI runs the checks on Node 22 and 24 (`.github/workflows/ci.yml:12-21`). The spine says only that CI verifies the supported library boundary, which can be read as evidence for every declared Node version.

**Fix:** state the declaration and the Node 22/24 verification boundary separately. Do not change the engine contract as part of this clarification.

## Verified technology and fit

- The manifest, lockfile and installed package agree on Effect 4.1.4; the manifest declares the peer range `^4.0.0`. The audit records its prior isolated floor probes. The new implementation still needs the requested floor checks.
- The manifest specifies TypeScript `~6.0.3`; the lockfile and installed compiler resolve 6.0.3. The compiler uses strict mode and NodeNext modules.
- The package identifies XState 5.33.2 as its behavioral target. Its existing actor lifecycle and event-processing documentation support scoped actors, ordered macrosteps and subscriber-owned observation.
- The package declares ESM through `type: module`. The installed Effect package documents scoped resources and fibers, and the official [Effect v4 fiber guide](https://effect.website/docs/v4/concurrency/fibers) confirms their structured-concurrency role.
- The official Effect sources for [4.0.0](https://github.com/Effect-TS/effect/blob/effect@4.0.0/packages/effect/src/Effect.ts) and [4.1.4](https://github.com/Effect-TS/effect/blob/effect@4.1.4/packages/effect/src/PubSub.ts) exist. Their availability does not replace source type checking and runtime probes for any new API use.

## Follow-up review

Verdict: one clarification remains.

- Resolved: AD-1 and AD-6 now distinguish system-scoped default timer fibers from the source-actor cancellation index.
- Resolved: the operational envelope now separates the declared Node range from the Node 22/24 checks.
- Partly resolved: AD-5 now covers pre-start and already-terminal sends, but still says a running actor's external send waits for its macrostep. A queued event can be dropped when the actor stops; that sender must return without its macrostep running. AD-3 requires waiter release, so the two statements can be read as contradictory. Change the sentence to “An external send to a running actor waits for its macrostep to commit or for the event to be dropped.”
- No other contradiction was introduced by these edits.
