import { assert, describe, it } from "@effect/vitest"
import { Effect, Option } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import * as EventLog from "../protocol/testing/EventLog.ts"
import { answered, regenerated, stoppedHoldingQueue, streaming, streamingWithQueue } from "./testing/chat.ts"
import { isTurnOpen, phaseText, propsOf, TurnControls, TurnControlsEvents } from "./TurnControls.ts"

const button = (name: string) => HtmlLocator.role("button", { name })

describe("TurnControls.propsOf", () => {
  it("follows the run from replying to stopped with a held queue", () => {
    assert.deepStrictEqual(
      [answered, streaming, streamingWithQueue, stoppedHoldingQueue].map((state) => {
        const props = propsOf(state)

        return [props.phase, props.queued, props.queueHeld, props.lastReply !== null]
      }),
      [
        ["idle", 0, false, true],
        ["running", 0, false, false],
        ["running", 1, false, false],
        ["stopped", 1, true, false]
      ]
    )
  })

  it.prop("offers stop exactly while a turn is open", [EventLog.arbitrary], ([log]) => {
    const state = EventLog.replayAll(log)
    const props = propsOf(state)

    assert.strictEqual(isTurnOpen(props.phase), state.run.openTurn !== null)
  })

  it("says what the turn is doing", () => {
    assert.deepStrictEqual(
      (["idle", "running", "awaiting-input", "stopped", "failed", "limited", "refused"] as const).map(phaseText),
      [
        "Ready",
        "Replying",
        "Waiting for your answer",
        "Stopped",
        "Reply failed",
        "Stopped at a limit",
        "This route was refused"
      ]
    )
  })
})

describe("TurnControls", () => {
  it.effect("stops a reply with no queue in one step", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(TurnControls, propsOf(streaming))

      s.expect(button("Regenerate"))
        .toHaveCount(0)
        .click(button("Stop"))
        .emitted(TurnControlsEvents.StopRequested({ queue: "hold" }))
    })
  )

  it.effect("asks what to do with the queue when stopping", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(TurnControls, propsOf(streamingWithQueue))

      s.click(button("Stop and hold the queue"))
        .emitted(TurnControlsEvents.StopRequested({ queue: "hold" }))
        .click(button("Stop, then send the queue"))
        .emitted(TurnControlsEvents.StopRequested({ queue: "continue" }))
        .click(button("Stop and clear the queue"))
        .emitted(TurnControlsEvents.StopRequested({ queue: "clear" }))
    })
  )

  it.effect("sends a held queue on request", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(TurnControls, propsOf(stoppedHoldingQueue))

      s.expect(HtmlLocator.role("group", { name: "Turn controls" }))
        .toHaveText(/Stopped/)
        .click(button("Send 1 queued"))
        .emitted(TurnControlsEvents.ResumeQueueRequested())
    })
  )

  it.effect("regenerates the last reply once the turn is over", () =>
    Effect.gen(function* () {
      const props = propsOf(regenerated)
      const lastReply = Option.getOrThrow(Option.fromNullOr(props.lastReply))
      const s = yield* HtmlScene.make(TurnControls, props)

      s.click(button("Regenerate")).emitted(TurnControlsEvents.RegenerateRequested({ messageId: lastReply }))
    })
  )
})
