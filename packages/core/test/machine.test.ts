/**
 * State Machine tests
 */
import { describe, it, expect } from "@effect/vitest"
import { Effect } from "effect"
import { setup, createMachine } from "../src/index.js"
import { getInitialSnapshot, getNextSnapshot } from "../src/testing/index.js"

describe("StateMachine", () => {
  describe("basic machine creation", () => {
    it("should create a simple toggle machine", async () => {
      const toggleMachine = createMachine({
        id: "toggle",
        initial: "inactive",
        states: {
          inactive: {
            on: { TOGGLE: "active" },
          },
          active: {
            on: { TOGGLE: "inactive" },
          },
        },
      })

      expect(toggleMachine.id).toBe("toggle")
    })

    it.effect("should get initial snapshot", () => Effect.gen(function* () {
      const toggleMachine = createMachine({
        id: "toggle",
        initial: "inactive",
        context: { count: 0 },
        states: {
          inactive: {
            on: { TOGGLE: "active" },
          },
          active: {
            on: { TOGGLE: "inactive" },
          },
        },
      })

      const snapshot = yield* getInitialSnapshot(toggleMachine, undefined)

      expect(snapshot.value).toBe("inactive")
      expect(snapshot.context).toEqual({ count: 0 })
    }))

    it.effect("should transition between states", () => Effect.gen(function* () {
      const toggleMachine = createMachine({
        id: "toggle",
        initial: "inactive",
        states: {
          inactive: {
            on: { TOGGLE: "active" },
          },
          active: {
            on: { TOGGLE: "inactive" },
          },
        },
      })

      const initial = yield* getInitialSnapshot(toggleMachine, undefined)
      expect(initial.value).toBe("inactive")

      const afterToggle = yield* getNextSnapshot(toggleMachine, initial, { type: "TOGGLE" })
      expect(afterToggle.value).toBe("active")

      const afterToggle2 = yield* getNextSnapshot(toggleMachine, afterToggle, { type: "TOGGLE" })
      expect(afterToggle2.value).toBe("inactive")
    }))
  })

  describe("setup API", () => {
    it.effect("should create machine with setup", () => Effect.gen(function* () {
      interface Context {
        count: number
      }

      type Event = { type: "INCREMENT" } | { type: "DECREMENT" }

      const counterSetup = setup<Context, Event>({})

      const counterMachine = counterSetup.createMachine({
        id: "counter",
        initial: "counting",
        context: { count: 0 },
        states: {
          counting: {
            on: {
              INCREMENT: "counting",
              DECREMENT: "counting",
            },
          },
        },
      })

      expect(counterMachine.id).toBe("counter")

      const snapshot = yield* getInitialSnapshot(counterMachine, undefined)
      expect(snapshot.context.count).toBe(0)
    }))
  })

  describe("nested states", () => {
    it.effect("should handle compound states", () => Effect.gen(function* () {
      const machine = createMachine({
        id: "traffic-light",
        initial: "green",
        states: {
          green: {
            on: { TIMER: "yellow" },
          },
          yellow: {
            on: { TIMER: "red" },
          },
          red: {
            initial: "walk",
            states: {
              walk: {
                on: { PED_TIMER: "wait" },
              },
              wait: {
                on: { PED_TIMER: "stop" },
              },
              stop: {},
            },
            on: { TIMER: "green" },
          },
        },
      })

      const initial = yield* getInitialSnapshot(machine, undefined)
      expect(initial.value).toBe("green")

      const yellow = yield* getNextSnapshot(machine, initial, { type: "TIMER" })
      expect(yellow.value).toBe("yellow")

      const red = yield* getNextSnapshot(machine, yellow, { type: "TIMER" })
      // Compound state should show the nested value
      expect(red.value).toEqual({ red: "walk" })

      // The parent's own transition leaves the compound state. (Sibling targets inside
      // `red`, such as PED_TIMER, need source-relative targets: gap row S9, a later phase.)
      const green = yield* getNextSnapshot(machine, red, { type: "TIMER" })
      expect(green.value).toBe("green")
    }))
  })

  describe("context", () => {
    it.effect("should initialize context from function", () => Effect.gen(function* () {
      interface Context {
        userId: string
        timestamp: number
      }

      type Input = { userId: string }

      const machine = createMachine<Context, { type: "INIT" }, Input>({
        id: "user",
        initial: "idle",
        context: ({ input }) => ({
          userId: input.userId,
          timestamp: Date.now(),
        }),
        states: {
          idle: {},
        },
      })

      const snapshot = yield* getInitialSnapshot(machine, { userId: "user-123" })

      expect(snapshot.context.userId).toBe("user-123")
      expect(typeof snapshot.context.timestamp).toBe("number")
    }))
  })

  describe("tags", () => {
    it.effect("should handle state tags", () => Effect.gen(function* () {
      const machine = createMachine({
        id: "fetch",
        initial: "idle",
        states: {
          idle: {
            tags: ["ready"],
            on: { FETCH: "loading" },
          },
          loading: {
            tags: ["busy", "fetching"],
            on: { SUCCESS: "success", ERROR: "error" },
          },
          success: {
            tags: ["ready", "done"],
          },
          error: {
            tags: ["ready", "error"],
          },
        },
      })

      const idle = yield* getInitialSnapshot(machine, undefined)
      expect(idle.tags).toContain("ready")

      const loading = yield* getNextSnapshot(machine, idle, { type: "FETCH" })
      expect(loading.tags).toContain("busy")
      expect(loading.tags).toContain("fetching")
      expect(loading.tags).not.toContain("ready")
    }))
  })

  describe("final states", () => {
    it.effect("should handle final states", () => Effect.gen(function* () {
      const machine = createMachine({
        id: "workflow",
        initial: "pending",
        states: {
          pending: {
            on: { COMPLETE: "completed" },
          },
          completed: {
            type: "final",
          },
        },
      })

      const pending = yield* getInitialSnapshot(machine, undefined)
      expect(pending.status).toBe("active")

      const completed = yield* getNextSnapshot(machine, pending, { type: "COMPLETE" })
      expect(completed.value).toBe("completed")
      // Final state should mark the machine as done
      expect(completed.status).toBe("done")
    }))
  })
})
