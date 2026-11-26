# @jambudipa/xstate-effect

[![CI](https://github.com/jambudipa/xstate-effect/actions/workflows/ci.yml/badge.svg)](https://github.com/jambudipa/xstate-effect/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/@jambudipa/xstate-effect.svg)](https://www.npmjs.com/package/@jambudipa/xstate-effect)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

The runtime behaviour of [XState](https://github.com/statelyai/xstate) 5.33.2, in Effect-native
form. The suite uses [Effect](https://effect.website) 4.1.4 and checks the 4.0.0 peer floor.
State machines, statecharts and actors run as Effects. Each actor lives in a `Scope`.
Failures are typed, and snapshots arrive as `Stream`s.
The 74 test files of `xstate@5.33.2` are rewritten in Effect form and run in this package's test
suite, and every deliberate difference from upstream is recorded with the decision behind it.

> **Pre-release API**: the package is at v0.x. A minor version may change the API. Read the
> [changelog](./CHANGELOG.md) before you upgrade.

## Key features

- **XState 5.33.2 behaviour** — the statechart algorithm is ported from XState's own: parallel
  and history states, eventless (`always`) and delayed (`after`) transitions, final states,
  `invoke` and `spawnChild`, and one published snapshot per macrostep.
- **Effect-native API** — `createActor`, `start`, `stop`, `send` and `getSnapshot` are Effects;
  there is no Promise facade. Actor logic can be an `Effect` (`fromEffect`) or a `Stream`
  (`fromStream`) beside upstream's `fromPromise`, `fromCallback`, `fromObservable` and
  `fromTransition`.
- **Scoped lifetimes** — an actor is a child of the caller's `Scope`: closing the scope stops
  the actor and its children, and their finalizers run.
- **Errors as XState reports them** — a failure in an action, guard or actor logic sets the
  actor's status to `error` and reaches the parent as an `xstate.error.actor.*` event;
  `snapshot.output` and `snapshot.error` are `Option` values.
- **Persistence** — `getPersistedSnapshot` encodes through an Effect `Schema` codec, children and
  tags included, and restore decodes through the same codec.
- **Same entry points as xstate** — `.`, `./actions`, `./actors`, `./guards`, `./graph` and
  `./dev`, with model-based testing in `./graph`.
- **Agent settlement** — `fromAgent` gives a turn an attempt budget and a deadline.
  The graph entry point provides the structural proof, explorer and certificate checks.

## Getting started

### Installation

```bash
pnpm add @jambudipa/xstate-effect effect
```

`effect` is a peer dependency (`^4.0.0`). The package uses ESM and declares Node.js 20 as its
engine minimum. Effect 4.1.4 requires Node.js 22.19 or later.

### Quick start

The counter machine of [`examples/counter.ts`](./examples/counter.ts), run through `createActor`:

```ts
import { Effect } from "effect"
import { assign, createActor, createMachine } from "@jambudipa/xstate-effect"

type CounterEvent =
  | { type: "increment" }
  | { type: "decrement" }
  | { type: "reset" }
  | { type: "set"; value: number }

const counterMachine = createMachine({
  types: {} as { context: { count: number }; events: CounterEvent },
  id: "counter",
  initial: "active",
  context: { count: 0 },
  states: {
    active: {
      on: {
        increment: { actions: assign(({ context }) => ({ count: context.count + 1 })) },
        decrement: { actions: assign(({ context }) => ({ count: context.count - 1 })) },
        reset: { actions: assign({ count: 0 }) },
        set: { actions: assign(({ event }) => ({ count: event.type === "set" ? event.value : 0 })) }
      }
    }
  }
})

const program = Effect.gen(function* () {
  // The actor lives in the scope of this program: closing the scope stops it
  const actor = yield* createActor(counterMachine)
  yield* actor.start

  // An external send completes after the event's macrostep, so each read sees it
  yield* actor.send({ type: "increment" })
  yield* actor.send({ type: "set", value: 42 })
  yield* actor.send({ type: "decrement" })

  const snapshot = yield* actor.getSnapshot
  console.log(snapshot.value, snapshot.context.count) // active 41
})

void Effect.runPromise(Effect.scoped(program))
```

To follow every change, read the actor's `changes` stream (the current snapshot, then each new
one). The actor ends the stream after cleanup. You can also pass `subscribe` a function
that returns an Effect. It receives snapshots published after the call until the caller's
scope closes. `waitFor(actor, predicate)` waits for a snapshot that matches.
The [`examples/`](./examples) folder holds more machines ported from XState's examples.

## Entry points

| Import | What it holds |
|---|---|
| `@jambudipa/xstate-effect` | `createMachine`, `setup`, `setupWithSchema`, `createActor`, actions, guards, actor logic creators, snapshot helpers, `waitFor`, `toEffect`, `toPromise`, `SimulatedClock`, `makeOwnerCloseRequest`, `makeStopRequest`, `certified`, `finiteDelay`, events and types |
| `@jambudipa/xstate-effect/actions` | `assign`, `sendTo`, `sendParent`, `raise`, `forwardTo`, `emit`, `cancel`, `log`, `spawnChild`, `stopChild`, `enqueueActions` and the port's extras |
| `@jambudipa/xstate-effect/actors` | `fromPromise`, `fromCallback`, `fromObservable`, `fromEventObservable`, `fromTransition`, `fromTransitionWithInput`, `createEmptyActor`, `fromEffect`, `fromEffectBackground`, `fromEffectRetry`, `fromStream`, `fromAgent` and `AgentTurn` |
| `@jambudipa/xstate-effect/guards` | `stateIn`, `stateNotIn`, `and`, `or`, `not`, `evaluateGuard` |
| `@jambudipa/xstate-effect/graph` | Graph traversal and model-based testing, plus `proveSettlement`, `explore`, `certify` and `checkCertificate` |
| `@jambudipa/xstate-effect/dev` | `devToolsAdapter`, `registerService`, `getGlobal` |

The [entry points reference](./docs/reference/entry-points.md) lists every name each one exports.

## How it differs from XState

Parity means the same behaviour, not the same signatures. The
[conformance ledger](./test/upstream/CONFORMANCE.md) lists each upstream test file with its
status, each upstream test that is not ported and why, and 75 deviation rows, each with the
decision that requires it. The decisions are in [`docs/decisions.md`](./docs/decisions.md). The
main differences:

- **Effects in place of synchronous calls and Promises** — `createActor` returns
  `Effect<Actor, never, Scope | …>`, and every API that can run a user guard or action returns an
  Effect: `machine.transition`, `snapshot.can`, `getNextSnapshot`, the graph traversals
  (D6, SD-8, SD-13). The package never throws synchronously (SD-3): a definition error of
  `createMachine` fails each Effect that computes a snapshot of the machine, and
  `machine.resolveState` and `assertEvent` fail their Effects, each with the upstream message.
- **Left out** — `interpret`, `toObserver`, the observer-object form of `subscribe` and
  `Subscription` objects; scoped Effects and Streams replace them (D6, SD-18).
- **`Option` for absent values** — `snapshot.output`, `snapshot.error`, `event.output` of done
  events and the context of `fromObservable` (D8, SD-17).
- **Unhandled errors** are logged with `Effect.logError`, through the program's Effect `Logger`,
  instead of being rethrown asynchronously (SD-21); the actor's `logger` option receives only the
  output of `log` actions.
- **`SimulatedClock`** keeps upstream's method names, but `increment` and `set` return Effects
  (SD-28).
- **An actor that errors** closes its scope, so its children stop too (SD-27).
- **ESM only** — each entry point has a `types`, an `import` and a `default` condition, and
  `import` and `default` name the same ES module file; upstream also ships CommonJS.

## Testing

- `test/upstream/` holds the 74 upstream test files of `xstate@5.33.2` (58 core files, 6
  examples, 10 graph files), rewritten in Effect form under their upstream names (D1). Each
  rewritten test carries a `// upstream: <file> > <describe path> > <title>` line.
- The default `pnpm test` runs them: the evidence files `CONF-2` to `CONF-8` under
  `test/verify/` import each rewrite exactly once and check its pass count against the frozen
  upstream inventory (`test/upstream/upstream-manifest.json`). Static `PARITY` checks compare
  each rewrite with upstream: at least the upstream assertion count, the same inline-snapshot
  text and the same number of `@ts-expect-error` lines (SD-2).
- No test may be skipped: the run fails when a test or suite ends skipped or todo, expects to
  fail, or retries.
- The type-level files (`types`, `setup.types`, `spawn.types`, `typeHelpers`) are proved by the
  type check of the tests (`pnpm typecheck`).
- `test/*.test.ts` and the other `test/verify/*.spec.ts` files are the port's own tests.

The suite needs a git checkout: one check lists the repository's files with git.

`pnpm test:coverage` runs the suite with the coverage gate: 90 % lines and 85 % branches over
`src/`. The pre-push hook and CI run it.
[`docs/testing.md`](https://github.com/jambudipa/xstate-effect/blob/main/docs/testing.md) covers
the gate, the hook and where a new test goes.

## Documentation

- [`docs/`](./docs/README.md) — tutorials, how-to guides, reference and explanation pages.
  `pnpm check-docs` compiles and lints the TypeScript samples.
- [`test/upstream/CONFORMANCE.md`](./test/upstream/CONFORMANCE.md) — the conformance ledger.
- [`docs/decisions.md`](./docs/decisions.md) — the decisions D1–D20 and SD-1–SD-53.
- [`llms.txt`](./llms.txt) — a short summary of the package for language models.

The compile-time settlement proof of `setup(...).createMachine` has known limits, one of which
lets an unsafe machine compile. Read
[Limits of the compile-time proof](./docs/reference/setup.md#limits-of-the-compile-time-proof)
before you rely on a green compile.

## Development

Use Node.js 22.19 or later in the 22.x line, or Node.js 24, with pnpm 10.
The package lives in `packages/core`, which holds its own lockfile, so install and run
everything there:

```bash
git clone https://github.com/jambudipa/xstate-effect.git
cd xstate-effect/packages/core
pnpm install

pnpm check                                   # lint, type check, build, the settlement gate
pnpm lint                                    # ESLint and strict Effect diagnostics
pnpm typecheck                               # src/, then src/ and test/ together
pnpm exec tsc -p tsconfig.test.json --noEmit # the type check of the tests that CI runs
pnpm test                                    # the whole suite, upstream rewrites included
pnpm test:coverage                           # the suite with the coverage gate
pnpm build                                   # dist/
```

`pnpm check` is also the gate of a publish, through `prepublishOnly`.

CI runs these commands on Node 22 and 24 for every push and pull request to `main`, with
`pnpm test:coverage` in place of `pnpm test`.

`pnpm test:upstream test/upstream/<file>.test.ts` runs one rewrite directly.

The reference clone of upstream XState is optional: no test reads it. `pnpm upstream:fetch`
clones `https://github.com/statelyai/xstate.git` at the tag `xstate@5.33.2` (commit
`fbee62e7c1586315ed478c2fedf530d7e0ff5a3e`) into `.upstream/xstate-5.33.2`, and skips the step
when that folder exists. `node --experimental-strip-types scripts/upstream/freeze-upstream.ts`
then rebuilds `test/upstream/upstream-manifest.json` from it.

Releases use [Changesets](https://github.com/changesets/changesets): `pnpm changeset` records a
change, and `pnpm run version` applies the changesets to `package.json` and `CHANGELOG.md`.

## Contributing

Start with [`src/README.md`](./src/README.md) for the module layout. The rules that apply to
every change:

- **Effect-native `src/`.** ESLint enforces the canonical Effect rule bundle at error on every
  file in `src/`: no `async`/`await` (use `Effect.gen` with `yield*`), no Promises (use
  `Effect.tryPromise` at the edge), no `throw` or `try`/`catch` (fail with a typed error), no
  native `Set`/`Map` or in-place array mutation (use `HashSet`/`HashMap`/`Chunk` or immutable
  arrays), no `Date`, `JSON.parse` or `console`. Tests and scripts have these rules relaxed.
- **Upstream first.** Where XState 5.33.2 defines a behaviour, the port follows it. A deliberate
  difference needs a row in [`test/upstream/CONFORMANCE.md`](./test/upstream/CONFORMANCE.md) that
  cites a decision in [`docs/decisions.md`](./docs/decisions.md).
- **Conventions.** Public exports carry JSDoc with `@since` and `@category`; an intentionally
  unused binding starts with `_`; generic types carry variance markers; runtime type checks use
  `TypeId` symbols.
- **Gates.** `pnpm check`, the test type check, `pnpm test:coverage` and `pnpm run docs:audit`
  all pass before a merge; CI runs them. `pnpm check` holds the lint, the type check, the build
  and the settlement gate, whose fixtures are in `test/settlement/`.

<!-- docs-audit:maintenance -->

## Keeping the documentation current

This package documents itself under three rules, and `pnpm run docs:audit` proves all three.
CI runs the same command, so a change that breaks a rule fails the build.

1. **Every declaration carries a JSDoc block** — exported, public, private, or internal alike.
   Say why the thing exists and what a caller must know. Do not restate the signature.
2. **Every folder that holds source files carries a `README.md`** describing what the folder is
   for. One file, not two: every agent and every reader opens the same text.
3. **This block stays in this `README.md`.** The `AGENTS.md` and `CLAUDE.md` beside it point at
   this file rather than repeating it.

When you change the code:

- Write or update the JSDoc block in the same commit as the declaration it describes. A stale
  block is worse than no block, because a reader trusts it.
- Update the folder's `README.md` when you change what the folder is for, add a new entry point,
  or move code in or out of it.
- Add a `README.md` when you add a folder.
- Run `pnpm run docs:audit` before you commit. The `eslint-rules/` folder is excluded on purpose:
  it holds a byte-exact copy of the canonical Effect lint bundle, which a test checks by hash.

## License

MIT — see [LICENSE](./LICENSE). The ported state-machine semantics and the rewritten upstream
tests derive from [XState](https://github.com/statelyai/xstate), © 2015 David Khourshid, under
the MIT licence; its notice is reproduced in [LICENSE](./LICENSE).
