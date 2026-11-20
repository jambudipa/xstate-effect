# Fork and macrostep verification

## Conformance checks

| Contract | Passing checks |
| --- | --- |
| Stop releases the caller's startup wait across matching runtime copies. | [COV-1](../../../../packages/core/test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts#L6942) holds a separately owned actor's startup until the caller's stop and send finish. The target processes an event after release. |
| A statechart action already in progress retains its macrostep. | [CONC-2](../../../../packages/core/test/verify/verify-xstate-5-33-2-port-CONC-2.spec.ts#L286) holds the action and queues an increment. Stop waits for the action, the macrostep commits, and the queued send returns without incrementing. |
| Stop interrupts owned Effect work. | [C10](../../../../packages/core/test/verify/verify-xstate-5-33-2-port-C10.spec.ts#L209) checks one interruption, one finalizer run, and no later child completion event. The upstream invoke file also passes. |
| Stop waits for the active macrostep and its invoked Effect's cleanup. | [COV-1](../../../../packages/core/test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts#L3297) holds a parent action while its invoked Effect runs. Stop waits for the action to finish. The macrostep commits, stop interrupts the Effect, and stop waits for the held cleanup. |
| Re-entry lets cleanup continue. Independent callers wait for cleanup. | The two fork probes below compare direct calls, joined forks, raw forks in another scope, and independent workers. COV-1 also checks supervised stop and owner close. |

The initial run passed 423 tests across seven focused specs. The upstream actor, invoke and actions files passed 263 tests. The review follow-up passed all 257 COV-1 tests, including the combined case.

## Fork inspection

- `Actor.ts` uses a caller-owned `forkChild` for the stop transition. The finishing operation waits for the transition's exit.
- `Actor.ts` places startup, its recovery, the mailbox, terminal adapter callbacks and observers in explicit scopes. `Actor.ts` and `OwnerClose.ts` place supervised request workers in the supplied scope.
- `ActorSystem.ts` places Effect timers in the system scope. The Effect, Promise and Observable adapters use `forkScoped`. The Agent adapter uses its attempt scope and its actor scope.
- `internal/outbox.ts` tracks its delivery fibers and interrupts them when its scope closes. `actors/fromTransition.ts` joins its immediate fibers or interrupts them on failure or interruption. It sends later work to the scoped outbox.

The actor runtime, timers and adapters contain no unsupervised detached fibers.

## Compiled probes

Build the package source at revision `6752e3c526cb0b972f41396dd7d85859427fe995` and at the revision with the shared stop wait. Use a separate disposable package directory for each revision and peer version. Install dependencies in each directory. For Effect 4.0.0, pin both `effect` and `@effect/vitest` to `4.0.0` in that disposable directory. The development pin is Effect 4.1.4.

Run `pnpm exec tsc -p tsconfig.build.json` in each package directory. Use the same Effect version for the baseline and candidate within each run. Set `baseline`, `candidate` and `artifact` to absolute paths. Point `baseline` and `candidate` to the package directories that contain `dist`.

```sh
set -e -o pipefail
cp -R "$baseline/dist" "$baseline/dist-fork-probe"
cp -R "$candidate/dist" "$candidate/dist-fork-probe"

run_probe() {
  (
    cd "$1" || exit 1
    awk -v marker="<!-- probe: $2 -->" '
      $0 == marker { nextFence = 1; next }
      nextFence && /^```js$/ { copy = 1; next }
      copy && /^```$/ { exit }
      copy { print; lines++ }
      END { if (!lines) exit 1 }
    ' "$artifact" |
      ALIGNMENT_SECOND_COPY="${3:-}" ALIGNMENT_SHARED_STOP="${4:-0}" node --input-type=module -
  )
}

run_probe "$baseline" cross-copy-start-stop "$baseline/dist-fork-probe/index.js"
run_probe "$candidate" cross-copy-start-stop "$candidate/dist-fork-probe/index.js" 1
run_probe "$candidate" cross-copy-start-stop "$baseline/dist/index.js"
run_probe "$baseline" cross-copy-start-stop "$candidate/dist/index.js"
run_probe "$baseline" cross-copy-start-stop
for package in "$baseline" "$candidate"; do
  run_probe "$package" startup-fork-ownership
  run_probe "$package" queued-child-fork-ownership
done
```

Both peer versions produced these results. The target's startup stayed held until its latch opened in all five cross-copy probe runs. Its final status was `active`.

| Caller and target | `stopWhileHeld` | `sendWhileHeld` | `otherWhileHeld` | `otherAfterRelease` |
| --- | --- | --- | --- | --- |
| Two baseline copies | `false` | `false` | `false` | `active` |
| Two candidate copies | `true` | `true` | `false` | `active` |
| Candidate caller and baseline target | `false` | `false` | `false` | `active` |
| Baseline caller and candidate target | `false` | `false` | `false` | `active` |
| One baseline copy | `true` | `true` | `false` | `active` |

The startup and queued stop probes gave identical output on both peers and revisions. Each records the state while cleanup is held. Both probes check that independent work completes successfully after cleanup releases. The queued stop probe also checks the cleanup trace.

```json
{"trace":["direct","joined"],"inherited":"Success","independent":"pending","close":"pending"}
{"trace":["direct","joined","accepted"],"inherited":"Success","completion":"pending","external":"pending","sending":"pending"}
```

### Cross-copy startup and stop

<!-- probe: cross-copy-start-stop -->

```js
import assert from "node:assert/strict"
import { Deferred, Effect, Fiber, Scope } from "effect"
import * as A from "./dist/index.js"

const B = process.env.ALIGNMENT_SECOND_COPY ? await import(process.env.ALIGNMENT_SECOND_COPY) : A
const fixed = process.env.ALIGNMENT_SHARED_STOP === "1" || A === B

const result = await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const entered = yield* Deferred.make()
  const release = yield* Deferred.make()
  const otherOwner = yield* Scope.fork(yield* Effect.scope)
  let startedOther = false
  const other = yield* Scope.provide(B.createActor(B.makeActorLogic({
    getInitialSnapshot: () => Effect.succeed(B.active()),
    getPersistedSnapshot: Effect.succeed,
    transition: Effect.succeed,
    start: () => Effect.gen(function* () {
      yield* Deferred.succeed(entered, undefined)
      yield* Deferred.await(release)
      startedOther = true
    }),
  })), otherOwner)
  const actor = yield* A.createActor(A.createMachine({
    initial: "idle",
    states: { idle: { on: { GO: { actions: () => other.start } } } },
  }))
  yield* actor.start
  const sending = yield* Effect.forkChild(actor.send({ type: "GO" }), { startImmediately: true })
  yield* Deferred.await(entered)
  const stopping = yield* Effect.forkChild(actor.stop, { startImmediately: true })
  for (let turn = 0; turn < 256 && !stopping.pollUnsafe(); turn++) yield* Effect.yieldNow
  const stopWhileHeld = stopping.pollUnsafe() !== undefined
  const sendWhileHeld = sending.pollUnsafe() !== undefined
  const otherWhileHeld = startedOther
  yield* Deferred.succeed(release, undefined)
  yield* Fiber.join(sending)
  yield* Fiber.join(stopping)
  assert.equal(stopWhileHeld, fixed)
  assert.equal(sendWhileHeld, fixed)
  assert.equal(otherWhileHeld, false)
  yield* other.start
  assert.equal(startedOther, true)
  const otherAfterRelease = yield* other.getSnapshot
  assert.equal(otherAfterRelease.status, "active")
  return { stopWhileHeld, sendWhileHeld, otherWhileHeld, otherAfterRelease: otherAfterRelease.status }
})))
console.log(JSON.stringify(result))
```

### Startup from a finalizer

<!-- probe: startup-fork-ownership -->

```js
import assert from "node:assert/strict"
import { Deferred, Effect, Exit, Fiber, Scope } from "effect"
import { active, createActor, makeActorLogic } from "./dist/index.js"

const result = await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const supervisor = yield* Effect.scope
  const owner = yield* Scope.fork(supervisor)
  const entered = yield* Deferred.make()
  const cleaning = yield* Deferred.make()
  const release = yield* Deferred.make()
  const requested = yield* Deferred.make()
  let actor
  let inherited
  const trace = []
  const logic = makeActorLogic({
    getInitialSnapshot: () => Effect.succeed(active()),
    getPersistedSnapshot: Effect.succeed,
    transition: Effect.succeed,
    start: () => Effect.gen(function* () {
      yield* Effect.addFinalizer(() => Effect.gen(function* () {
        yield* actor.start
        trace.push("direct")
        yield* Fiber.join(yield* Effect.forkChild(actor.start, { startImmediately: true }))
        trace.push("joined")
        inherited = yield* Effect.forkIn(actor.start, supervisor, { startImmediately: true })
        yield* Deferred.succeed(requested, undefined)
        yield* Deferred.succeed(cleaning, undefined)
        yield* Deferred.await(release)
      }))
      yield* Deferred.succeed(entered, undefined)
      return yield* Effect.never
    }),
  })
  actor = yield* Scope.provide(createActor(logic), owner)
  const independent = yield* Effect.forkIn(Effect.andThen(Deferred.await(requested), actor.start), supervisor, {
    startImmediately: true,
  })
  const startup = yield* Effect.forkChild(actor.start, { startImmediately: true })
  yield* Deferred.await(entered)
  const closing = yield* Effect.forkChild(Scope.close(owner, Exit.void), { startImmediately: true })
  yield* Deferred.await(cleaning)
  for (let turn = 0; turn < 64; turn++) yield* Effect.yieldNow
  const during = {
    trace: [...trace],
    inherited: inherited.pollUnsafe()?._tag ?? "pending",
    independent: independent.pollUnsafe()?._tag ?? "pending",
    close: closing.pollUnsafe()?._tag ?? "pending",
  }
  yield* Deferred.succeed(release, undefined)
  yield* Fiber.await(startup)
  yield* Fiber.join(closing)
  assert(Exit.isSuccess(yield* Fiber.await(independent)))
  assert.deepEqual(during, { trace: ["direct", "joined"], inherited: "Success", independent: "pending", close: "pending" })
  assert.equal((yield* actor.getSnapshot).status, "stopped")
  return during
})))
console.log(JSON.stringify(result))
```

### Queued stop from a child finalizer

<!-- probe: queued-child-fork-ownership -->

```js
import assert from "node:assert/strict"
import { Deferred, Effect, Exit, Fiber, Scope } from "effect"
import { active, createActor, createMachine, makeActorLogic, makeStopRequest } from "./dist/index.js"

const result = await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const supervisor = yield* Effect.scope
  const owner = yield* Scope.fork(supervisor)
  const entered = yield* Deferred.make()
  const release = yield* Deferred.make()
  const trace = []
  let parent
  let inherited
  let request
  const child = makeActorLogic({
    getInitialSnapshot: () => Effect.succeed(active()),
    getPersistedSnapshot: Effect.succeed,
    transition: Effect.succeed,
    start: () => Effect.addFinalizer(() => Effect.gen(function* () {
      yield* parent.stop
      trace.push("direct")
      yield* Fiber.join(yield* Effect.forkChild(parent.stop, { startImmediately: true }))
      trace.push("joined")
      inherited = yield* Effect.forkIn(parent.stop, supervisor, { startImmediately: true })
      trace.push(yield* request.request)
      yield* Deferred.succeed(entered, undefined)
      yield* Deferred.await(release)
      trace.push("cleanup")
    })),
  })
  parent = yield* Scope.provide(createActor(createMachine({
    initial: "invoking",
    states: { invoking: { invoke: { id: "child", src: child }, on: { LEAVE: "idle" } }, idle: {} },
  })), owner)
  request = yield* makeStopRequest(parent)
  const completion = yield* Effect.forkIn(request.completion, supervisor, { startImmediately: true })
  yield* parent.start
  const sending = yield* Effect.forkChild(parent.send({ type: "LEAVE" }), { startImmediately: true })
  yield* Deferred.await(entered)
  const external = yield* Effect.forkChild(parent.stop, { startImmediately: true })
  for (let turn = 0; turn < 64; turn++) yield* Effect.yieldNow
  const during = {
    trace: [...trace],
    inherited: inherited.pollUnsafe()?._tag ?? "pending",
    completion: completion.pollUnsafe()?._tag ?? "pending",
    external: external.pollUnsafe()?._tag ?? "pending",
    sending: sending.pollUnsafe()?._tag ?? "pending",
  }
  yield* Deferred.succeed(release, undefined)
  yield* Fiber.join(sending)
  yield* Fiber.join(external)
  assert(Exit.isSuccess(yield* Fiber.join(completion)))
  assert.deepEqual(during, {
    trace: ["direct", "joined", "accepted"], inherited: "Success",
    completion: "pending", external: "pending", sending: "pending",
  })
  assert.equal((yield* parent.getSnapshot).status, "stopped")
  assert.deepEqual(trace, ["direct", "joined", "accepted", "cleanup"])
  return during
})))
console.log(JSON.stringify(result))
```
