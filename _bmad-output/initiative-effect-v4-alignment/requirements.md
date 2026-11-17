# Effect v4 alignment requirement ledger

Each row keeps one audit recommendation. The letter codes are internal crosswalk labels, not audit source IDs. Outcomes remain pending until the named check and supporting evidence are recorded in its epic ticket.

| Requirement | Audit location | Owner | Verification | Outcome and evidence |
| --- | --- | --- | --- | --- |
| R1 / L01 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 33 | lifecycle | Check spawn ID, input, registry and same-macrostep ordering. | Pending |
| R2 / L02 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 34 | lifecycle | Check later actions can address or stop the child in the same macrostep. | Pending |
| R3 / L03 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 35 | lifecycle | Check invocation re-entry and resource cleanup. | Pending |
| R4 / L04 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 36 | lifecycle | Test each path, including restore order and the closed-parent fallback. | Pending |
| R5 / L05 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 37-42 | lifecycle | Use two invoked children and latches; check state exit releases both. | Pending |
| R6 / L06 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 49-51 | lifecycle | Inspect fork ownership and test interruption and delivery order. | Pending |
| R7 / L07 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 52,84-89 | delivery | Compare interruption, owner closure and ordering against the complete protocol. | Pending |
| R8 / L08 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 52 | delivery | Compare burst, re-entry, stop and registry behavior before deciding. | Pending |
| R9 / L09 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 53,63-69 | lifecycle | Check child overlap, shared permit limits and upstream parallel-region ordering. | Pending |
| R10 / L10 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 21,73-96,185 | lifecycle | Use latches around claim, custom startup and mailbox handoff; interrupt each caller. | Pending |
| R11 / L11 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 84-96 | lifecycle | Race a second start, send, stop and owner close; check one start, unregister and child cleanup. | Pending |
| R12 / L12 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 22,98-121,186 | lifecycle | Test root stop, exit, done, error, scope closure, defective children, readers and pending sends; check each finalizer runs once. | Pending |
| R13 / L13 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 110-121 | lifecycle | Control cleanup with a latch and a defect; check order and original failure. | Pending |
| R14 / L14 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 129 | lifecycle | Check cleanup order and callback, Observable and abort-listener release. | Pending |
| R15 / L15 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 161,189 | delivery | Measure a latch-blocked action and record the invoked-actor alternative. | Pending |
| R16 / S01 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 130 | delivery | Inspect update paths and test callback and action re-entry. | Pending |
| R17 / S02 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 131 | delivery | Check acknowledgements, interruption and worker failure paths. | Pending |
| R18 / S03 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 132 | delivery | Review shared-state updates and keep observable work outside retrying transactions. | Pending |
| R19 / S04 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 133 | services | Check root isolation and scoped service inheritance. | Pending |
| R20 / D01 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 139 | delivery | Test FIFO, recursive sends, actor cycles and lifecycle delivery. | Pending |
| R21 / D02 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 139,145-150 | delivery | Latch a macrostep and check acknowledgement, stop races and actor-cycle progress. | Pending |
| R22 / D03 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 140 | delivery | Check deferred work, initial replay and subscription timing. | Pending |
| R23 / D04 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 23,141,187 | delivery | Check buffered and late readers, later publish, stop, done and error on both Effect versions. | Pending |
| R24 / D05 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 142 | delivery | Compare synchronous bursts, terminal order, errors, re-entry and cleanup. | Pending |
| R25 / D06 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 143 | delivery | Check stream order and back pressure and inspect adapter boundaries. | Pending |
| R26 / D07 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 25,145-150,189 | delivery | Record reproducible burst, slow-reader and wide-tree results for send and macrostep latency, entries and memory. | Pending |
| R27 / T01 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 157 | timers | Test delay order and persisted timers with TestClock and SimulatedClock. | Pending |
| R28 / T02 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 24,158,188 | timers | Test zero or short delays, dispatch versus cancellation, restore, source stop and duplicate IDs. | Pending |
| R29 / T03 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 55-61,158 | timers | Run A4 and race tests; record any proposed contract departure first. | Pending |
| R30 / T04 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 159 | timers | Check scheduling, cancellation and visible retry states. | Pending |
| R31 / T05 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 160 | timers | Check timeout text, fast path, cancellation and deadline races. | Pending |
| R32 / T06 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 161 | lifecycle | Test blocked action and invoked-effect interruption; record proposed contract changes first. | Pending |
| R33 / B01 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 167 | services | Run inference and parent-child service propagation tests. | Pending |
| R34 / B02 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 168 | services | Review changed handlers and run strict Effect diagnostics. | Pending |
| R35 / B03 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 169 | services | Test validation, interruption, aggregate failures and defective finalizers; record the reporting decision. | Pending |
| R36 / B04 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 170 | timers | Test synchronous throw, rejected Promise, factory timing and abort on stop. | Pending |
| R37 / B05 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 170-171 | timers | Test callback and reducer re-entry, immediate effects, joins and guard results. | Pending |
| R38 / B06 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 171 | timers | Compare nested enqueue, synchronous prefix, ordering and cleanup. | Pending |
| R39 / B07 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 177 | services | Run persistence and restore tests; add golden fixtures if the format changes. | Pending |
| R40 / B08 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 181 | services | Review dependencies and the public boundary. | Pending |
| R41 / O01 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 178,189 | diagnostics | Test enabled and disabled diagnostics against actor behavior and benchmark results. | Pending |
| R42 / O02 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 178 | diagnostics | Inspect emitted labels, logs and spans with sample payloads. | Pending |
| R43 / O03 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 179 | diagnostics | Run deterministic interleavings and replay any generated failure. | Pending |
| R44 / O04 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 180 | diagnostics | Run graph and settlement checks and record any concurrency benchmark. | Pending |
| R45 / O05 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 180,193-198 | diagnostics | Run isolated 4.0.0 source typecheck and runtime probes, inspect export stability, and run development pnpm check. | Pending |
| R46 / O06 | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 185-194 | diagnostics | Record focused COV and conformance commands, pnpm check and pnpm test:coverage. | Pending |
| R47 / L06b | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 50 | lifecycle | Inspect scoped fork ownership and test interruption and delivery order. | Pending |
| R48 / L06c | `packages/core/docs/reference/effect-v4-feature-alignment.md` lines 51 | lifecycle | Inspect actor, timer and adapter work for detached fibers. | Pending |
