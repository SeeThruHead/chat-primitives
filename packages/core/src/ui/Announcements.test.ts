import { assert, describe, it } from "@effect/vitest"
import { DateTime, Option } from "effect"
import { Initiator } from "../protocol/Actor.ts"
import { RequestId, Sequence, TurnId } from "../protocol/Ids.ts"
import { Processing } from "../protocol/Processing.ts"
import { RequestOpened, RequestOrigin, RequestWithdrawn } from "../protocol/Requests.ts"
import { permissionBody } from "../protocol/testing/ReferenceThread.ts"
import { TurnEnded, TurnOutcome } from "../protocol/Run.ts"
import { ThreadEvent, type ThreadEventBody } from "../protocol/ThreadEvent.ts"
import { ThreadRetitled } from "../protocol/ThreadMeta.ts"
import * as Announcements from "./Announcements.ts"
import { threadId } from "./testing/chat.ts"

const eventOf = (body: ThreadEventBody) =>
  ThreadEvent.make({
    threadId,
    seq: Sequence.make(1),
    at: DateTime.makeUnsafe(0),
    device: null,
    initiator: Initiator.cases.System.make({}),
    commandId: null,
    body
  })

const ended = (outcome: TurnOutcome) => eventOf(TurnEnded.make({ turnId: TurnId.make("turn-1"), outcome }))

describe("Announcements.phraseFor", () => {
  it("says how every turn ended", () => {
    assert.deepStrictEqual(
      [
        TurnOutcome.cases.Completed.make({}),
        TurnOutcome.cases.Interrupted.make({ by: "person" }),
        TurnOutcome.cases.Failed.make({ message: "overloaded", retryable: true }),
        TurnOutcome.cases.LimitReached.make({ limit: "budget" }),
        TurnOutcome.cases.RouteRefused.make({ floor: "device", needed: Processing.cases.Device.make({}) })
      ].map((outcome) => Announcements.phraseFor(ended(outcome))),
      [
        Option.some("Response complete"),
        Option.some("Response stopped"),
        Option.some("Response failed: overloaded"),
        Option.some("Response stopped at the budget limit"),
        Option.some("Response not sent: it needs a processing route this thread does not allow")
      ]
    )
  })

  it("says when the thread is waiting for the person", () => {
    const request = RequestOpened.make({
      request: {
        id: RequestId.make("r"),
        origin: RequestOrigin.cases.Turn.make({ turnId: TurnId.make("turn-1") }),
        anchor: { messageId: null, toolCallId: null },
        openedAt: DateTime.makeUnsafe(0),
        channels: ["screen"],
        mayNotRespond: [],
        body: permissionBody
      }
    })

    assert.deepStrictEqual(Announcements.phraseFor(eventOf(request)), Option.some("Waiting for your answer"))
  })

  it("stays quiet for housekeeping", () => {
    assert.deepStrictEqual(
      [
        RequestWithdrawn.make({ requestId: RequestId.make("r"), reason: "timeout" }),
        ThreadRetitled.make({ title: "New title", by: "auto" })
      ].map((body) => Announcements.phraseFor(eventOf(body))),
      [Option.none(), Option.none()]
    )
  })
})
