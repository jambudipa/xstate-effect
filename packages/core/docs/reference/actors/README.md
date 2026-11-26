---
title: Actor logic reference
doc-type: index
---

# Actor logic reference

The creators that turn a Promise, a callback, a reducer, an Observable, an Effect, a Stream or a
model turn loop into actor logic. Open a page to look up a creator's input, output and lifetime.

- [fromPromise](./from-promise.md) — actor logic from a function that returns a Promise.
- [fromCallback](./from-callback.md) — actor logic from a callback that can send, receive and clean up.
- [fromTransition and fromTransitionWithInput](./from-transition.md) — actor logic from a reducer.
- [fromObservable and fromEventObservable](./from-observable.md) — actor logic from an Observable-like source.
- [fromEffect, fromEffectBackground and fromEffectRetry](./from-effect.md) — actor logic from an Effect.
- [fromStream](./from-stream.md) — actor logic from an Effect `Stream`.
- [fromAgent and AgentTurn](./from-agent.md) — agent logic: a literal-bounded model turn loop that must move its state.
- [Custom actor logic and createEmptyActor](./custom-logic.md) — the `ActorLogic` contract and `makeActorLogic`.
