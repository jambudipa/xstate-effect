---
title: "End emissions through PubSub"
type: refactor
ticket: 1
created: '2026-11-20'
status: done
baseline_revision: 835374d06016ae4c831a6fa8143ca2da415a7b13
route: oneshot
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context: []
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** The actor tracks emissions termination with a shared flag and a separately published sentinel. The bus already provides an atomic end operation.

**Approach:** End the bus with `PubSub.end` and an `Option.none()` marker. Keep the marker check and the termination call sites. A current reader drains buffered values before it ends. A late reader ends without values. The bus rejects later publishes. This applies to stop, completion, actor error and owner closure.

</intent-contract>

## Implementation Notes

The source change is local to `packages/core/src/Actor.ts`. The COV-1 emission test already exercises stop and done. Extend it to hold the first item while a second item buffers, and exercise the error outcome. The source and regression edits fit the oneshot route.

## Plan Change Log

## Review Triage Log

### 2026-11-20 — Quick review

- verdicts: 1 finding — high 0, medium 0, low 1, false 0, maybe-false 0
- findings:
  - `[low]` `[reject]` The draft named suites without exact commands. This is a plan documentation item. The verification section records the commands and results below.

## Verification

Run the following from `packages/core`:

- `CI=true pnpm exec vitest run test/verify/verify-xstate-5-33-2-port-COV-1.spec.ts test/verify/verify-xstate-5-33-2-port-CONC-2.spec.ts` — 241 tests passed.
- `CI=true pnpm exec vitest run --config vitest.upstream.config.ts test/upstream/actor.test.ts test/upstream/invoke.test.ts test/upstream/errors.test.ts test/upstream/emit.test.ts` — 164 tests passed.
- `pnpm build && node dist/scripts/certify.js scripts/settlement.config.mjs` — the build passed and the certifier regenerated the proofs.
- `pnpm check` — passed lint, typecheck, build, settlement and 14 bin tests.
- `pnpm test:coverage --maxWorkers=2` — 4,050 tests passed in 160 files. Line coverage was 98.40% and branch coverage was 95.38%.

The same source built against Effect 4.0.0 in isolation with `./node_modules/.bin/tsc -p tsconfig.build.json`. The commands below passed from the 4.0.0 and 4.1.4 package roots. Give each reader the same terminal behavior on both versions.

- `node --input-type=module < scripts/probe-termination-peer-floor.mjs` from the development root. From the isolated root, read the same script from the development package. The termination probe passes.
- `node --input-type=module < /tmp/effect-stop-review.DCLhZq/actor-emissions.mjs` — drains buffered values in order after stop, done, error or owner closure. Late readers get no values. SHA-256 `153906b6807f15f3f7c7f32cc61d010c2b10a082bb64b2f2bca78f9679de973d`.
- `node --input-type=module < /tmp/effect-alignment-review-probes/pubsub-end-peer.mjs` — returns `{"ended":true,"afterEnd":false,"early":["first","second"],"late":[]}`. SHA-256 `7813ce58c1ee442fef0cd0d5e8263140d06616b809d150eb1239ae7fdf02ffb7`.

## Auto Run Result

Commit `3cb41488` uses `PubSub.end` for the existing actor termination signals. `Stream.fromPubSub` receives the terminal marker and ends the stream. The existing lifecycle owns the timing. The new COV-1 test holds the first callback until termination so the second item remains in the buffer. Both Effect peers preserve buffered order and end late reads.

The quick review found one documentation gap. The commands above record the expected and observed results from `0da9144f7e4e78ffbdeed32095d80fc0c995de34`.
