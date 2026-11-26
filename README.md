# xstate-effect

[![CI](https://github.com/jambudipa/xstate-effect/actions/workflows/ci.yml/badge.svg)](https://github.com/jambudipa/xstate-effect/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/@jambudipa/xstate-effect.svg)](https://www.npmjs.com/package/@jambudipa/xstate-effect)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

[`@jambudipa/xstate-effect`](https://www.npmjs.com/package/@jambudipa/xstate-effect) ports the
runtime behaviour of [XState](https://github.com/statelyai/xstate) 5.33.2 to
[`effect`](https://effect.website). The test suite uses Effect 4.1.4.

- Build statecharts with XState configuration. Run actors as scoped Effects and read their
  snapshots as Streams.
- Persist and restore snapshots with Effect Schema. Generate test paths from a machine with
  the graph API.
- Check agent machines with the settlement proof and explorer. See the
  [settlement guide](./packages/core/docs/how-to/prove-an-agent-machine-settles.md) for the limits of each check.

## Install

```bash
pnpm add @jambudipa/xstate-effect effect
```

The package uses ESM and declares `effect` as a peer dependency (`^4.0.0`).
Use Node.js 22.19 or later with Effect 4.1.4.
See the [quick start](./packages/core/README.md#quick-start) or the
[release notes](./packages/core/CHANGELOG.md).

## Documentation

The [documentation](./packages/core/docs/README.md) of the package is in four parts:

- [Tutorials](./packages/core/docs/tutorials/README.md) — learn the package step by step, from a
  first machine to child actors and tests.
- [How-to guides](./packages/core/docs/how-to/README.md) — get a task done: persist an actor, give
  a machine Effect services, test delayed transitions, port XState code, and more.
- [Reference](./packages/core/docs/reference/README.md) — every entry point, function, option and
  type.
- [Explanation](./packages/core/docs/explanation/README.md) — the design: actors and scopes, how
  events are processed, how failures surface, and how the package differs from XState.

See [`llms.txt`](./packages/core/llms.txt) for a compact API guide. See the
[package README](./packages/core/README.md#development) for contributor commands.
Run those commands in `packages/core`, which holds the lockfile.

## License

MIT — see [LICENSE](./LICENSE), which also reproduces the MIT notice of XState, from which the
port derives.
