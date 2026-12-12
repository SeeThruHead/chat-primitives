import { assert, describe, it } from "@effect/vitest"
import { Effect, Option } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Story } from "effect/ui/testing"
import * as EventLog from "../protocol/testing/EventLog.ts"
import { Author, type Message } from "../protocol/Message.ts"
import { ThreadEventBody } from "../protocol/ThreadEvent.ts"
import * as Announcements from "./Announcements.ts"
import { LiveAnnouncer, LiveAnnouncerMessage, LiveRegion } from "./LiveAnnouncer.ts"

const isStreaming = (tag: string): boolean =>
  ["PreviewStarted", "PreviewStreamed", "PreviewDropped", "TurnStarted", "TurnSteered"].includes(tag)

const isSpokenReply = (message: Message): boolean =>
  Author.guards.Agent(message.author) && Announcements.plainText(message) !== ""

describe("Announcements.phraseFor", () => {
  it.prop("never speaks while a reply is streaming", [EventLog.arbitrary], ([log]) => {
    const spokenWhileStreaming = log.filter((event) => isStreaming(event.body._tag)).map(Announcements.phraseFor)

    assert.isTrue(spokenWhileStreaming.every(Option.isNone))
  })

  it.prop("speaks once for every turn that ends", [EventLog.arbitrary], ([log]) => {
    const ended = log.filter((event) => ThreadEventBody.guards.TurnEnded(event.body))

    assert.isTrue(ended.map(Announcements.phraseFor).every(Option.isSome))
  })

  it.prop(
    "speaks a settled reply from the agent and stays quiet for the person's own message",
    [EventLog.arbitrary],
    ([log]) => {
      const settled = log.flatMap((event) =>
        ThreadEventBody.guards.MessageSettled(event.body) ? [{ event, message: event.body.message }] : []
      )

      const expected = settled.map(({ message }) =>
        isSpokenReply(message) ? Option.some(Announcements.plainText(message)) : Option.none()
      )

      assert.deepStrictEqual(
        settled.map(({ event }) => Announcements.phraseFor(event)),
        expected
      )
    }
  )
})

describe("LiveAnnouncer", () => {
  it.effect("keeps the latest phrase and counts each one, so a repeat is spoken again", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(LiveAnnouncer, {})

      s.send(LiveAnnouncerMessage.Announced({ phrase: "Response complete" }))
      s.send(LiveAnnouncerMessage.Announced({ phrase: "Response complete" }))

      assert.deepStrictEqual(s.model, { phrase: "Response complete", spoken: 2 })
    })
  )
})

describe("LiveRegion", () => {
  it.effect("is the one polite status region and says the shared phrase", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(LiveRegion, {})

      s.shared(LiveAnnouncer, { phrase: "Response complete", spoken: 1 })
        .expect(HtmlLocator.role("status"))
        .toHaveText("Response complete")
        .expect(HtmlLocator.role("status"))
        .toHaveAttribute("aria-live", "polite")
    })
  )
})
