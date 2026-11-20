# Child lifetime verification

## Conformance checks

| Contract | Passing checks |
| --- | --- |
| Direct creation uses the live parent owner and registry. A closed parent uses the caller scope. | COV-1 checks scope closure, shared registry identity and key reuse. The probe below checks the older parent's registry with both startup policies. |
| Spawn defers startup until the parent update. Actions in the same macrostep can address the child. | A9, A10 and COV-1 check spawn identity, deferred start order, event delivery and one stop. Upstream actor, spawn and spawnChild passed. |
| Invocation follows state entry and exit. Independent work overlaps and shared permits bound it. | C3 and C4 check registry cleanup and completion. COV-1 checks peaks of two and one and both resource releases. Upstream invoke and parallel passed. |
| Restoration rehydrates active children and their registrations. | P3 and P4 check JSON restoration and the restored registration. TD-1 P0-006 replays a restored machine with an invoked and a spawned child. Upstream rehydration passed. |
| Subscriber scopes and actor scopes have separate lifetimes. Statechart cleanup retains its order. | C17 closes one subscription while the other subscriptions and the actor continue. COV-1 checks both startup cleanup orders. S13 checks exit, transition and entry action order. TD-1 P0-001 checks finalizers run once. |

The focused run passed 417 tests across 18 conformance and coverage specs. The six upstream files passed 180 tests.

## Compiled probe

Build the current package and the legacy parent at revision `30b76de071dc246db6b0a99cab047c2503d74bbc`.
Use the same Effect version for both builds. Run from the current `packages/core` directory.
Set `legacy_parent` to the older package's absolute `dist/index.js` path.

```sh
set -o pipefail
probe=../../_bmad-output/initiative-effect-v4-alignment/tickets/epic-actor-execution/child-lifetime-verification.md
awk '/^```js$/{script=1;found=1;next} script && /^```$/{exit} script{print;lines++} END{if(!found || !lines)exit 1}' "$probe" |
  node --input-type=module - "$legacy_parent"
```

For an isolated peer build, extract the JavaScript to a file in the checkout. Pass its contents on standard input from the isolated package directory.
Add `--expect-legacy-leak` after the legacy path to reproduce the failure with a current package build from before the fix.

The fixed child skips the write after held inspection. It reports one write attempt when the write starts before closure. Both cases leave the registry empty when custom snapshot initialization begins. Visibility inside a legacy registry's own write depends on that registry.
The permit cases report peaks of two and one. Both resources release by the end of state exit.
On Effect 4.1.4 the baseline reproduced both races with the two startup policies. The fixed build passed all four race checks and both permit checks.

```js
import assert from "node:assert/strict"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { Deferred, Effect, Exit, Fiber, Option, Scope, Semaphore } from "effect"
import * as childRuntime from "./dist/index.js"

/** Read the entry point of the separately built older package. */
const [parentEntry, mode] = process.argv.slice(2)
assert(parentEntry, "Pass the older parent's dist/index.js path")
assert(mode === undefined || mode === "--expect-legacy-leak", "Unknown mode")

/** Keep the parent registry in a separate runtime copy. */
const parentRuntime = await import(pathToFileURL(resolve(parentEntry)).href)

/** Also allow the probe to reproduce the baseline leak. */
const expectLeak = mode === "--expect-legacy-leak"

/** Hold the chosen legacy operation across caller-scope closure. */
const probe = (policy, phase) => Effect.scoped(Effect.gen(function* () {
  const scope = yield* Effect.scope
  const parentOwner = yield* Scope.fork(scope)
  const childOwner = yield* Scope.fork(scope)
  const entered = yield* Deferred.make()
  const resume = yield* Deferred.make()
  const snapshot = yield* Deferred.make()
  const resumeSnapshot = yield* Deferred.make()
  const key = "legacy-child"
  const held = Effect.andThen(Deferred.succeed(entered, undefined), Deferred.await(resume))
  const parent = yield* Scope.provide(parentRuntime.createActor(parentRuntime.makeActorLogic({
    getInitialSnapshot: () => Effect.succeed(parentRuntime.active()),
    getPersistedSnapshot: Effect.succeed,
    transition: Effect.succeed,
  }), {
    inspect: (event) => phase === "inspection" &&
      event.type === "@xstate.actor" && event.actorRef.id === "child" ? held : Effect.void,
  }), parentOwner)

  const set = parent.system._set
  let writes = 0
  parent.system._set = (id, actor) => {
    if (id !== key) return set(id, actor)
    writes += 1
    return phase === "write" ? Effect.andThen(held, set(id, actor)) : set(id, actor)
  }

  const logic = childRuntime.makeActorLogic({
    startupCleanupOrder: policy,
    getInitialSnapshot: () => Effect.gen(function* () {
      yield* Deferred.succeed(snapshot, yield* parent.system.get(key))
      yield* Deferred.await(resumeSnapshot)
      return childRuntime.active()
    }),
    getPersistedSnapshot: Effect.succeed,
    transition: Effect.succeed,
  })
  const creating = yield* Effect.forkChild(Scope.provide(
    childRuntime.createActor(logic, { parent, systemId: key, id: "child" }), childOwner
  ), { startImmediately: true })
  yield* Deferred.await(entered)
  yield* Scope.close(childOwner, Exit.void)
  assert(Option.isNone(yield* parent.system.get(key)), "the slot is empty when the owner closes")
  yield* Deferred.succeed(resume, undefined)
  const registeredAtSnapshot = Option.isSome(yield* Deferred.await(snapshot))
  yield* Deferred.succeed(resumeSnapshot, undefined)
  const child = yield* Fiber.join(creating)
  assert.equal((yield* child.getSnapshot).status, "active", "the initial snapshot completes")
  assert.equal(registeredAtSnapshot, expectLeak, "registration at the start of snapshot initialization")
  assert.equal(writes, expectLeak || phase === "write" ? 1 : 0, "legacy writes attempted")
  if (!expectLeak) {
    assert(Option.isNone(yield* parent.system.get(key)), "the revoked child leaves the slot empty")
  }
  return { policy, phase, registeredAtSnapshot, writes }
}))

for (const policy of ["startup-first", "resource-first"]) {
  for (const phase of ["inspection", "write"]) {
    console.log(JSON.stringify(await Effect.runPromise(probe(policy, phase))))
  }
}

for (const constrained of [false, true]) {
  const result = await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const enteredFirst = yield* Deferred.make()
    const enteredSecond = yield* Deferred.make()
    const releaseFirst = yield* Deferred.make()
    const permit = yield* Semaphore.make(1)
    const released = []
    let active = 0
    let peak = 0
    const work = (label, entered, hold) => {
      const resource = Effect.acquireUseRelease(
        Effect.sync(() => { active += 1; peak = Math.max(active, peak) }),
        () => Effect.andThen(Deferred.succeed(entered, undefined), hold),
        () => Effect.sync(() => { active -= 1; released.push(label) }),
      )
      return childRuntime.fromEffect(() => constrained ? permit.withPermit(resource) : resource)
    }
    const actor = yield* childRuntime.createActor(childRuntime.createMachine({
      initial: "work",
      states: {
        work: {
          invoke: [
            { id: "first", src: work("first", enteredFirst, Deferred.await(releaseFirst)) },
            { id: "second", src: work("second", enteredSecond, Effect.never) },
          ],
          on: { LEAVE: "idle" },
        },
        idle: {},
      },
    }))
    yield* actor.start
    yield* Deferred.await(enteredFirst)
    if (constrained) {
      for (let turn = 0; turn < 32; turn++) yield* Effect.yieldNow
      assert.equal(yield* Deferred.isDone(enteredSecond), false)
      yield* Deferred.succeed(releaseFirst, undefined)
    }
    yield* Deferred.await(enteredSecond)
    assert.equal(peak, constrained ? 1 : 2)
    yield* actor.send({ type: "LEAVE" })
    assert.equal(active, 0)
    assert.deepEqual([...released].sort(), ["first", "second"])
    return { constrained, peak, released }
  })))
  console.log(JSON.stringify(result))
}
```
