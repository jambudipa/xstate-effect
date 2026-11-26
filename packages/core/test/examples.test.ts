/**
 * Examples Tests
 *
 * Tests for all example state machines demonstrating
 * the effect-first XState implementation. The pure transition functions come from the root
 * entry point, as upstream's do (they return Effects, SD-13).
 */
import { describe, it, expect } from "@effect/vitest"
import { Effect } from "effect"
import { createActor, fromPromise, getInitialSnapshot, getNextSnapshot, waitFor } from "../src/index.js"

// Import all examples
import {
  counterMachine,
  toggleMachine,
  toggleWithCountMachine,
  stopwatchMachine,
  simpleStopwatchMachine,
  fetchMachine,
  simpleFetchMachine,
  creditCheckMachine,
  mediaScannerMachine,
  type MediaScannerInput,
} from "../examples/index.js"

describe("Examples", () => {
  // ============================================================
  // COUNTER EXAMPLE
  // ============================================================
  describe("Counter Machine", () => {
    it.effect("should have correct initial state", () => Effect.gen(function* () {
      const snapshot = yield* getInitialSnapshot(counterMachine, undefined)

      expect(snapshot.value).toBe("active")
      expect(snapshot.context.count).toBe(0)
      expect(snapshot.status).toBe("active")
    }))

    it.effect("should increment count", () => Effect.gen(function* () {
      const initial = yield* getInitialSnapshot(counterMachine, undefined)

      const after = yield* getNextSnapshot(counterMachine, initial, { type: "increment" })

      expect(after.context.count).toBe(1)
    }))

    it.effect("should decrement count", () => Effect.gen(function* () {
      const initial = yield* getInitialSnapshot(counterMachine, undefined)

      // First increment to 1
      const afterInc = yield* getNextSnapshot(counterMachine, initial, { type: "increment" })

      // Then decrement
      const afterDec = yield* getNextSnapshot(counterMachine, afterInc, { type: "decrement" })

      expect(afterDec.context.count).toBe(0)
    }))

    it.effect("should handle multiple increments", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(counterMachine, undefined)

      // Increment 5 times
      for (let i = 0; i < 5; i++) {
        snapshot = yield* getNextSnapshot(counterMachine, snapshot, { type: "increment" })
      }

      expect(snapshot.context.count).toBe(5)
    }))

    it.effect("should reset count to zero", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(counterMachine, undefined)

      // Increment to 3
      for (let i = 0; i < 3; i++) {
        snapshot = yield* getNextSnapshot(counterMachine, snapshot, { type: "increment" })
      }

      expect(snapshot.context.count).toBe(3)

      // Reset
      snapshot = yield* getNextSnapshot(counterMachine, snapshot, { type: "reset" })

      expect(snapshot.context.count).toBe(0)
    }))

    it.effect("should set count to specific value", () => Effect.gen(function* () {
      const initial = yield* getInitialSnapshot(counterMachine, undefined)

      const after = yield* getNextSnapshot(counterMachine, initial, { type: "set", value: 42 })

      expect(after.context.count).toBe(42)
    }))

    it.effect("should handle negative counts", () => Effect.gen(function* () {
      const initial = yield* getInitialSnapshot(counterMachine, undefined)

      // Decrement from 0
      const after = yield* getNextSnapshot(counterMachine, initial, { type: "decrement" })

      expect(after.context.count).toBe(-1)
    }))
  })

  // ============================================================
  // TOGGLE EXAMPLE
  // ============================================================
  describe("Toggle Machine", () => {
    it.effect("should have correct initial state", () => Effect.gen(function* () {
      const snapshot = yield* getInitialSnapshot(toggleMachine, undefined)

      expect(snapshot.value).toBe("inactive")
      expect(snapshot.status).toBe("active")
    }))

    it.effect("should toggle from inactive to active", () => Effect.gen(function* () {
      const initial = yield* getInitialSnapshot(toggleMachine, undefined)

      expect(initial.value).toBe("inactive")

      const toggled = yield* getNextSnapshot(toggleMachine, initial, { type: "toggle" })

      expect(toggled.value).toBe("active")
    }))

    it.effect("should toggle from active to inactive", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(toggleMachine, undefined)

      // Toggle to active
      snapshot = yield* getNextSnapshot(toggleMachine, snapshot, { type: "toggle" })
      expect(snapshot.value).toBe("active")

      // Toggle back to inactive
      snapshot = yield* getNextSnapshot(toggleMachine, snapshot, { type: "toggle" })
      expect(snapshot.value).toBe("inactive")
    }))

    it.effect("should toggle multiple times", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(toggleMachine, undefined)

      const expectedStates = ["active", "inactive", "active", "inactive", "active"]

      for (const expectedState of expectedStates) {
        snapshot = yield* getNextSnapshot(toggleMachine, snapshot, { type: "toggle" })
        expect(snapshot.value).toBe(expectedState)
      }
    }))
  })

  describe("Toggle With Count Machine", () => {
    it.effect("should have correct initial state", () => Effect.gen(function* () {
      const snapshot = yield* getInitialSnapshot(toggleWithCountMachine, undefined)

      expect(snapshot.value).toBe("inactive")
      expect(snapshot.context.toggleCount).toBe(0)
    }))

    it.effect("should toggle states", () => Effect.gen(function* () {
      const initial = yield* getInitialSnapshot(toggleWithCountMachine, undefined)

      const toggled = yield* getNextSnapshot(toggleWithCountMachine, initial, { type: "toggle" })

      expect(toggled.value).toBe("active")
    }))

    it.effect("should reset to inactive", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(toggleWithCountMachine, undefined)

      // Toggle to active
      snapshot = yield* getNextSnapshot(toggleWithCountMachine, snapshot, { type: "toggle" })
      expect(snapshot.value).toBe("active")

      // Reset
      snapshot = yield* getNextSnapshot(toggleWithCountMachine, snapshot, { type: "reset" })
      expect(snapshot.value).toBe("inactive")
    }))

    it.effect("should count each toggle, in both directions", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(toggleWithCountMachine, undefined)

      for (const expected of [1, 2, 3]) {
        snapshot = yield* getNextSnapshot(toggleWithCountMachine, snapshot, { type: "toggle" })
        expect(snapshot.context.toggleCount).toBe(expected)
      }
      expect(snapshot.value).toBe("active")
    }))

    it.effect("should clear the count on reset", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(toggleWithCountMachine, undefined)

      snapshot = yield* getNextSnapshot(toggleWithCountMachine, snapshot, { type: "toggle" })
      snapshot = yield* getNextSnapshot(toggleWithCountMachine, snapshot, { type: "toggle" })
      expect(snapshot.context.toggleCount).toBe(2)

      snapshot = yield* getNextSnapshot(toggleWithCountMachine, snapshot, { type: "reset" })
      expect(snapshot.value).toBe("inactive")
      expect(snapshot.context.toggleCount).toBe(0)
    }))
  })

  // ============================================================
  // STOPWATCH EXAMPLE
  // ============================================================
  describe("Stopwatch Machine", () => {
    it.effect("should have correct initial state", () => Effect.gen(function* () {
      const snapshot = yield* getInitialSnapshot(stopwatchMachine, undefined)

      expect(snapshot.value).toBe("stopped")
      expect(snapshot.context.elapsed).toBe(0)
    }))

    it.effect("should start from stopped state", () => Effect.gen(function* () {
      const initial = yield* getInitialSnapshot(stopwatchMachine, undefined)

      const running = yield* getNextSnapshot(stopwatchMachine, initial, { type: "start" })

      expect(running.value).toBe("running")
    }))

    it.effect("should increment elapsed on TICK", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(stopwatchMachine, undefined)

      // Start
      snapshot = yield* getNextSnapshot(stopwatchMachine, snapshot, { type: "start" })

      // Tick
      snapshot = yield* getNextSnapshot(stopwatchMachine, snapshot, { type: "TICK" })

      expect(snapshot.context.elapsed).toBe(1)
    }))

    it.effect("should handle multiple ticks", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(stopwatchMachine, undefined)

      // Start
      snapshot = yield* getNextSnapshot(stopwatchMachine, snapshot, { type: "start" })

      // 10 ticks
      for (let i = 0; i < 10; i++) {
        snapshot = yield* getNextSnapshot(stopwatchMachine, snapshot, { type: "TICK" })
      }

      expect(snapshot.context.elapsed).toBe(10)
    }))

    it.effect("should stop from running state", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(stopwatchMachine, undefined)

      // Start
      snapshot = yield* getNextSnapshot(stopwatchMachine, snapshot, { type: "start" })

      // Some ticks
      for (let i = 0; i < 5; i++) {
        snapshot = yield* getNextSnapshot(stopwatchMachine, snapshot, { type: "TICK" })
      }

      // Stop
      snapshot = yield* getNextSnapshot(stopwatchMachine, snapshot, { type: "stop" })

      expect(snapshot.value).toBe("stopped")
      expect(snapshot.context.elapsed).toBe(5) // Preserves elapsed time
    }))

    it.effect("should pause from running state", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(stopwatchMachine, undefined)

      // Start
      snapshot = yield* getNextSnapshot(stopwatchMachine, snapshot, { type: "start" })

      // Some ticks
      for (let i = 0; i < 3; i++) {
        snapshot = yield* getNextSnapshot(stopwatchMachine, snapshot, { type: "TICK" })
      }

      // Pause
      snapshot = yield* getNextSnapshot(stopwatchMachine, snapshot, { type: "pause" })

      expect(snapshot.value).toBe("paused")
      expect(snapshot.context.elapsed).toBe(3)
    }))

    it.effect("should resume from paused state", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(stopwatchMachine, undefined)

      // Start -> tick -> pause
      snapshot = yield* getNextSnapshot(stopwatchMachine, snapshot, { type: "start" })
      snapshot = yield* getNextSnapshot(stopwatchMachine, snapshot, { type: "TICK" })
      snapshot = yield* getNextSnapshot(stopwatchMachine, snapshot, { type: "pause" })

      expect(snapshot.value).toBe("paused")
      expect(snapshot.context.elapsed).toBe(1)

      // Resume
      snapshot = yield* getNextSnapshot(stopwatchMachine, snapshot, { type: "resume" })

      expect(snapshot.value).toBe("running")
      expect(snapshot.context.elapsed).toBe(1) // Preserves elapsed
    }))

    it.effect("should reset from any state", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(stopwatchMachine, undefined)

      // Start and tick
      snapshot = yield* getNextSnapshot(stopwatchMachine, snapshot, { type: "start" })
      for (let i = 0; i < 5; i++) {
        snapshot = yield* getNextSnapshot(stopwatchMachine, snapshot, { type: "TICK" })
      }

      expect(snapshot.context.elapsed).toBe(5)

      // Reset
      snapshot = yield* getNextSnapshot(stopwatchMachine, snapshot, { type: "reset" })

      expect(snapshot.value).toBe("stopped")
      expect(snapshot.context.elapsed).toBe(0)
    }))

    it.effect("should ignore TICK when stopped", () => Effect.gen(function* () {
      const snapshot = yield* getInitialSnapshot(stopwatchMachine, undefined)

      // Try to tick while stopped
      const afterTick = yield* getNextSnapshot(stopwatchMachine, snapshot, { type: "TICK" })

      expect(afterTick.value).toBe("stopped")
      expect(afterTick.context.elapsed).toBe(0)
    }))
  })

  describe("Simple Stopwatch Machine", () => {
    it.effect("should have correct initial state", () => Effect.gen(function* () {
      const snapshot = yield* getInitialSnapshot(simpleStopwatchMachine, undefined)

      expect(snapshot.value).toBe("stopped")
      expect(snapshot.context.elapsed).toBe(0)
    }))

    it.effect("should handle full lifecycle", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(simpleStopwatchMachine, undefined)

      // Start
      snapshot = yield* getNextSnapshot(simpleStopwatchMachine, snapshot, { type: "start" })
      expect(snapshot.value).toBe("running")

      // Tick
      snapshot = yield* getNextSnapshot(simpleStopwatchMachine, snapshot, { type: "TICK" })
      expect(snapshot.context.elapsed).toBe(1)

      // Pause
      snapshot = yield* getNextSnapshot(simpleStopwatchMachine, snapshot, { type: "pause" })
      expect(snapshot.value).toBe("paused")

      // Resume
      snapshot = yield* getNextSnapshot(simpleStopwatchMachine, snapshot, { type: "resume" })
      expect(snapshot.value).toBe("running")

      // More ticks
      snapshot = yield* getNextSnapshot(simpleStopwatchMachine, snapshot, { type: "TICK" })
      expect(snapshot.context.elapsed).toBe(2)

      // Stop
      snapshot = yield* getNextSnapshot(simpleStopwatchMachine, snapshot, { type: "stop" })
      expect(snapshot.value).toBe("stopped")
      expect(snapshot.context.elapsed).toBe(2)
    }))
  })

  // ============================================================
  // FETCH EXAMPLE
  // ============================================================
  describe("Fetch Machine", () => {
    it.effect("should have correct initial state", () => Effect.gen(function* () {
      const snapshot = yield* getInitialSnapshot(fetchMachine, undefined)

      expect(snapshot.value).toBe("idle")
      expect(snapshot.context.name).toBe("World")
      expect(snapshot.context.data).toBeNull()
      expect(snapshot.context.error).toBeNull()
    }))

    it.effect("should transition to loading on FETCH", () => Effect.gen(function* () {
      const initial = yield* getInitialSnapshot(fetchMachine, undefined)

      const loading = yield* getNextSnapshot(fetchMachine, initial, { type: "FETCH" })

      expect(loading.value).toBe("loading")
    }))

    it.effect("should transition to success on SUCCESS event", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(fetchMachine, undefined)

      // Start fetch
      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, { type: "FETCH" })
      expect(snapshot.value).toBe("loading")

      // Simulate successful fetch
      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, {
          type: "SUCCESS",
          data: { greeting: "Hello, World!" },
        })

      expect(snapshot.value).toBe("success")
      expect(snapshot.context.data).toEqual({ greeting: "Hello, World!" })
      expect(snapshot.context.error).toBeNull()
    }))

    it.effect("should transition to failure on ERROR event", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(fetchMachine, undefined)

      // Start fetch
      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, { type: "FETCH" })

      // Simulate failed fetch
      const error = new Error("Network error")
      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, {
          type: "ERROR",
          error,
        })

      expect(snapshot.value).toBe("failure")
      expect(snapshot.context.error).toBe(error)
    }))

    it.effect("should retry from failure state", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(fetchMachine, undefined)

      // FETCH -> loading -> failure
      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, { type: "FETCH" })
      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, {
          type: "ERROR",
          error: new Error("Failed"),
        })
      expect(snapshot.value).toBe("failure")

      // Retry
      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, { type: "RETRY" })

      expect(snapshot.value).toBe("loading")
      expect(snapshot.context.retryCount).toBe(1)
    }))

    it.effect("should total the retries across failed retries", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(fetchMachine, undefined)
      const fail = { type: "ERROR", error: new Error("Failed") } as const

      // FETCH -> failure, then two retries that fail too
      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, { type: "FETCH" })
      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, fail)
      expect(snapshot.context.retryCount).toBe(0)

      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, { type: "RETRY" })
      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, fail)
      expect(snapshot.value).toBe("failure")
      expect(snapshot.context.retryCount).toBe(1)

      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, { type: "RETRY" })
      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, fail)
      expect(snapshot.context.retryCount).toBe(2)

      // RESET starts the total again
      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, { type: "RESET" })
      expect(snapshot.context.retryCount).toBe(0)
    }))

    it.effect("should reset from success state", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(fetchMachine, undefined)

      // FETCH -> success
      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, { type: "FETCH" })
      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, {
          type: "SUCCESS",
          data: { greeting: "Hello!" },
        })
      expect(snapshot.value).toBe("success")
      expect(snapshot.context.data).not.toBeNull()

      // Reset
      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, { type: "RESET" })

      expect(snapshot.value).toBe("idle")
      expect(snapshot.context.data).toBeNull()
    }))

    it.effect("should refetch from success state", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(fetchMachine, undefined)

      // FETCH -> success
      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, { type: "FETCH" })
      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, {
          type: "SUCCESS",
          data: { greeting: "Hello!" },
        })

      // Fetch again
      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, { type: "FETCH" })

      expect(snapshot.value).toBe("loading")
    }))

    it.effect("should update name in idle state", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(fetchMachine, undefined)

      expect(snapshot.context.name).toBe("World")

      snapshot = yield* getNextSnapshot(fetchMachine, snapshot, {
          type: "SET_NAME",
          name: "Alice",
        })

      expect(snapshot.context.name).toBe("Alice")
      expect(snapshot.value).toBe("idle") // Still in idle
    }))
  })

  describe("Simple Fetch Machine", () => {
    it.effect("should have correct initial state", () => Effect.gen(function* () {
      const snapshot = yield* getInitialSnapshot(simpleFetchMachine, undefined)

      expect(snapshot.value).toBe("idle")
      expect(snapshot.context.name).toBe("World")
    }))

    it.effect("should handle fetch lifecycle", () => Effect.gen(function* () {
      let snapshot = yield* getInitialSnapshot(simpleFetchMachine, undefined)

      // FETCH
      snapshot = yield* getNextSnapshot(simpleFetchMachine, snapshot, { type: "FETCH" })
      expect(snapshot.value).toBe("loading")

      // Success
      snapshot = yield* getNextSnapshot(simpleFetchMachine, snapshot, {
          type: "SUCCESS",
          data: { greeting: "Test" },
        })
      expect(snapshot.value).toBe("success")
      expect(snapshot.context.data).toEqual({ greeting: "Test" })
    }))
  })

  // ============================================================
  // MONGODB CREDIT CHECK EXAMPLE
  // ============================================================
  describe("Credit Check Machine", () => {
    /** The bureau scores of one run, and the bureaus the run fetched a report from. */
    interface CreditCheckRun {
      readonly scores: readonly [number, number, number]
      readonly bureausFetched: ReadonlyArray<string>
    }

    /**
     * Runs the credit check for one applicant to "RatesProvided". The reports table answers
     * from `cache` (a missing bureau is a cache miss) and each bureau fetch gives 650; the
     * mock services' delays, randomness and console output are replaced.
     */
    const runCreditCheck = (cache: Readonly<Record<string, number>>) => {
      const bureausFetched: Array<string> = []
      const machine = creditCheckMachine.provide({
        actors: {
          checkReportsTable: fromPromise<{ creditScore: number } | null, { ssn: string; bureauName: string }>(
            async ({ input }) => {
              const creditScore = cache[input.bureauName]
              return creditScore === undefined ? null : { creditScore }
            }
          ),
          checkBureau: fromPromise<number, { ssn: string; bureauName: string }>(async ({ input }) => {
            bureausFetched.push(input.bureauName)
            return 650
          }),
          determineMiddleScore: fromPromise<number, number[]>(async ({ input }) =>
            [...input].sort((a, b) => a - b)[1] ?? 0
          ),
          generateInterestRates: fromPromise<number, number>(async ({ input }) => 3.5 + (850 - input) / 100),
        },
        actions: {
          saveCreditProfile: () => undefined,
          emailUser: () => undefined,
          emailSalesTeam: () => undefined,
        },
      })
      return Effect.scoped(
        Effect.gen(function* () {
          const actor = yield* createActor(machine)
          yield* actor.start
          yield* actor.send({ type: "Submit", SSN: "123-45-6789", firstName: "Ada", lastName: "Lovelace" })
          const done = yield* waitFor(
            actor,
            (snapshot) => snapshot.matches({ creditCheck: { DeterminingInterestRateOptions: "RatesProvided" } }),
            { timeout: 5000 }
          )
          const { EquiGavinScore, GavUnionScore, GavperianScore } = done.context
          return {
            scores: [EquiGavinScore, GavUnionScore, GavperianScore] as const,
            bureausFetched: [...bureausFetched].sort(),
          } satisfies CreditCheckRun
        })
      )
    }

    it.effect("should use a cached report and not fetch that bureau", () => Effect.gen(function* () {
      const run = yield* runCreditCheck({ EquiGavin: 720, GavUnion: 730, Gavperian: 740 })

      expect(run.bureausFetched).toEqual([])
      expect(run.scores).toEqual([720, 730, 740])
    }))

    it.effect("should fetch from the bureau on a cache miss only", () => Effect.gen(function* () {
      const run = yield* runCreditCheck({ GavUnion: 730 })

      expect(run.bureausFetched).toEqual(["EquiGavin", "Gavperian"])
      expect(run.scores).toEqual([650, 730, 650])
    }))
  })

  // ============================================================
  // WORKFLOW MEDIA SCANNER EXAMPLE
  // ============================================================
  describe("Media Scanner Machine", () => {
    it.effect("should take its paths from the input", () => Effect.gen(function* () {
      const input: MediaScannerInput = { basePath: "/library", destinationPath: "/archive/4k" }
      const snapshot = yield* getInitialSnapshot(mediaScannerMachine, input)

      expect(snapshot.value).toBe("idle")
      expect(snapshot.context.basePath).toBe("/library")
      expect(snapshot.context.destinationPath).toBe("/archive/4k")
    }))
  })
})
