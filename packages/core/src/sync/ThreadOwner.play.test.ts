import { assert, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { ChatClient } from "./ChatClient.ts"
import * as ReferenceChat from "./testing/ReferenceChat.ts"
import { ownerLayer, threadId, threadOnServer } from "./testing/samples.ts"
import { ThreadOwnerCases } from "./testing/ThreadOwner.cases.ts"
import { ThreadProbeApp } from "./testing/ThreadProbe.ts"

const connection = HtmlLocator.role("status", { name: "Connection" })

const transcript = HtmlLocator.role("listitem")

const message = HtmlLocator.label("Message")

const send = HtmlLocator.role("button", { name: "Send" })

const serverPrompts = Effect.gen(function* () {
  const client = yield* ChatClient
  const state = yield* client.snapshot({ threadId })

  return Object.values(state.conversation.messages).map((entry) => entry.message.parts)
})

layer(TestHost.layer(), { buildPerTest: true })("ThreadOwner cases", (it) => {
  it.effect("shows a message as sent once the server has it", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ThreadOwnerCases.connected)

      yield* play.expect(connection).toHaveText("Live")
      yield* play.type(message, "hello")
      yield* play.click(send)

      yield* play.expect(transcript).toHaveText("hello")
    })
  )

  it.effect("says when the thread does not exist", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ThreadOwnerCases.missingThread)

      yield* play.expect(connection).toHaveText("Missing")
    })
  )

  it.effect("keeps a message on screen with the reason when the server refuses it", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ThreadOwnerCases.ghost)
      yield* play.type(message, "off the record")
      yield* play.click(send)

      yield* play.expect(transcript).toHaveText("off the record (refused: ThreadNotFound)")
    })
  )
})

layer(ownerLayer.pipe(Layer.provideMerge(TestHost.layer())), { buildPerTest: true })(
  "ThreadOwner on a device",
  (it) => {
    it.effect("keeps a message typed offline through a restart and sends it once when back online", () =>
      Effect.gen(function* () {
        const network = yield* ReferenceChat.Network
        yield* threadOnServer

        yield* Effect.scoped(
          Effect.gen(function* () {
            const play = yield* HtmlPlay.make(ThreadProbeApp, { threadId })
            yield* network.goOffline
            yield* play.type(message, "hello")
            yield* play.click(send)

            yield* play.expect(connection).toHaveText("Offline")
            yield* play.expect(transcript).toHaveText("hello (sending)")
          })
        )

        yield* network.goOnline
        const play = yield* HtmlPlay.make(ThreadProbeApp, { threadId })
        yield* TestClock.adjust("1 second")

        yield* play.expect(connection).toHaveText("Live")
        yield* play.expect(transcript).toHaveCount(1)
        yield* play.expect(transcript).toHaveText("hello")
        const prompts = yield* serverPrompts

        assert.deepStrictEqual(prompts, [[{ type: "text", text: "hello" }]])
      })
    )
  }
)
