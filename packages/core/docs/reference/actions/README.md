---
title: Action reference
doc-type: index
---

# Action reference

The built-in actions a transition, `entry` or `exit` can run. Open a page to look up an action's
arguments and its behaviour when the action runs.

- [assign and assignProperty](./assign.md) — merge new values into the machine's context.
- [raise](./raise.md) — send an event to the machine itself, at once or after a delay.
- [sendTo, sendParent, sendSelf and forwardTo](./send-to.md) — send an event to another actor.
- [emit](./emit.md) — send an event to the actor's listeners.
- [cancel](./cancel.md) — remove a pending delayed event by its id.
- [log and the level helpers](./log.md) — log a value when the action runs.
- [spawnChild](./spawn-child.md) — start a child actor from a transition.
- [stopChild, stop and stopAllChildren](./stop-child.md) — stop child actors.
- [enqueueActions](./enqueue-actions.md) — choose the actions to run when the transition runs.
