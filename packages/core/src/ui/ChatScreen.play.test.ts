import { assert, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { ContractHarness } from "../protocol/testing/ContractHarness.ts"
import { permissionBody } from "../protocol/testing/ReferenceThread.ts"
import * as ReferenceChat from "../sync/testing/ReferenceChat.ts"
import { threadId, threadOnServer } from "../sync/testing/samples.ts"
import { ChatScreenApp, ChatScreenEvents } from "./ChatScreen.ts"
import { ChatScreenCases, chatScreenLayer, viewer } from "./testing/ChatScreen.cases.ts"
import { inPromptRow, prompts } from "./testing/locators.ts"

const message = HtmlLocator.label("Message")
const send = HtmlLocator.role("button", { name: "Send" })
const queue = HtmlLocator.role("button", { name: "Queue" })
const button = (name: string) => HtmlLocator.role("button", { name })
const turnControls = HtmlLocator.role("group", { name: "Turn controls" })
const inTurnControls = (name: string) => Locator.inside(turnControls, button(name))
const replies = HtmlLocator.role("article", { name: "Message from Assistant" })
const announcement = Locator.and(HtmlLocator.role("status"), Locator.attr("aria-live", "polite"))
const versions = HtmlLocator.role("group", { name: "Versions" })
const editOf = (text: string) => inPromptRow(text, button("Edit"))

const agent = Effect.gen(function* () {
  const harness = yield* ContractHarness

  return harness.agent
})

const reply = Effect.fnUntraced(function* (text: string) {
  const { streamPreview, finishTurn } = yield* agent

  yield* streamPreview(threadId, text)
  yield* finishTurn(threadId)
})

layer(chatScreenLayer.pipe(Layer.provideMerge(TestHost.layer())), { buildPerTest: true })("ChatScreen", (it) => {
  it.effect("sends a message, hears the reply, regenerates it and steps back to the first version", () =>
    Effect.gen(function* () {
      yield* threadOnServer
      const play = yield* HtmlPlay.make(ChatScreenApp, { threadId, viewer })

      yield* play.expect(HtmlLocator.role("status", { name: "Connection" })).toHaveText("Connected")
      yield* play.type(message, "Name a colour")
      yield* play.click(send)
      yield* play.expect(prompts).toHaveText("Name a colour")
      yield* reply("Blue")
      yield* play.expect(announcement).toHaveText("Blue")

      yield* play.click(inTurnControls("Regenerate"))
      yield* reply("Green")
      yield* play.expect(replies).toHaveText("Green")
      yield* play.click(button("Previous version"))
      yield* play.expect(replies).toHaveText("Blue")

      yield* play.click(Locator.inside(HtmlLocator.role("group", { name: "Message actions" }), button("Regenerate")))
      yield* reply("Red")
      yield* play.expect(replies).toHaveText("Red")
      yield* play.expect(HtmlLocator.role("group", { name: "Versions" })).toHaveText(/3 of 3/)
    })
  )

  it.effect("stops a reply holding the queue, then sends what was queued", () =>
    Effect.gen(function* () {
      const { streamPreview } = yield* agent
      yield* threadOnServer
      const play = yield* HtmlPlay.make(ChatScreenApp, { threadId, viewer })

      yield* play.type(message, "First")
      yield* play.click(send)
      yield* streamPreview(threadId, "Thinking")
      yield* play.type(message, "Second")
      yield* play.click(queue)
      yield* play.click(button("Stop and hold the queue"))
      yield* play.expect(inTurnControls("Send 1 queued")).toExist()
      yield* play.click(inTurnControls("Send 1 queued"))

      yield* play.expect(prompts).toHaveCount(2)
    })
  )

  it.effect("stops a reply with nothing queued", () =>
    Effect.gen(function* () {
      const { streamPreview } = yield* agent
      yield* threadOnServer
      const play = yield* HtmlPlay.make(ChatScreenApp, { threadId, viewer })

      yield* play.type(message, "Go")
      yield* play.click(send)
      yield* streamPreview(threadId, "Going")
      yield* play.click(inTurnControls("Stop"))

      yield* play.expect(turnControls).toHaveText(/Stopped/)
      yield* play.expect(announcement).toHaveText("Response stopped")
    })
  )

  it.effect("answers a permission request from its card", () =>
    Effect.gen(function* () {
      const { openRequest } = yield* agent
      yield* threadOnServer
      const play = yield* HtmlPlay.make(ChatScreenApp, { threadId, viewer })

      yield* play.type(message, "Check the budget")
      yield* play.click(send)
      yield* openRequest(threadId, permissionBody)
      yield* play.expect(announcement).toHaveText("Waiting for your answer")
      yield* play.click(button("Allow"))

      yield* play.expect(HtmlLocator.role("group", { name: permissionBody.title })).toHaveText(/Allowed by you on web/)
    })
  )

  it.effect("edits a follow-up into a new version beside the old one", () =>
    Effect.gen(function* () {
      yield* threadOnServer
      const play = yield* HtmlPlay.make(ChatScreenApp, { threadId, viewer })

      yield* play.type(message, "Name a colour")
      yield* play.click(send)
      yield* reply("Blue")
      yield* play.type(message, "Why blue?")
      yield* play.click(send)
      yield* reply("It is calm")
      yield* play.click(editOf("Why blue?"))
      yield* play.expect(HtmlLocator.label("Edited message")).toHaveValue("Why blue?")
      yield* play.type(HtmlLocator.label("Edited message"), "Why not red?")
      yield* play.click(button("Save as new version"))

      yield* play.expect(Locator.inside(prompts, Locator.text("Why not red?"))).toExist()
      yield* play.expect(Locator.inside(prompts, Locator.text("Why blue?"))).toBeAbsent()
      yield* play.expect(HtmlLocator.role("group", { name: "Versions" })).toHaveText(/2 of 2/)
    })
  )

  it.effect("edits the opening prompt into a new root version and steps back to the first", () =>
    Effect.gen(function* () {
      yield* threadOnServer
      const play = yield* HtmlPlay.make(ChatScreenApp, { threadId, viewer })

      yield* play.type(message, "Name a colour")
      yield* play.click(send)
      yield* reply("Blue")
      yield* play.click(editOf("Name a colour"))
      yield* play.expect(HtmlLocator.label("Edited message")).toHaveValue("Name a colour")
      yield* play.type(HtmlLocator.label("Edited message"), "Name a shape")
      yield* play.click(button("Save as new version"))
      yield* reply("Square")

      yield* play.expect(prompts).toHaveText(/Name a shape/)
      yield* play.expect(replies).toHaveText("Square")
      yield* play.expect(inPromptRow("Name a shape", versions)).toHaveText(/2 of 2/)
      yield* play.click(inPromptRow("Name a shape", button("Previous version")))
      yield* play.expect(prompts).toHaveText(/Name a colour/)
      yield* play.expect(replies).toHaveText("Blue")
      yield* play.expect(inPromptRow("Name a colour", versions)).toHaveText(/1 of 2/)
    })
  )

  it.effect("closes the edit form when the person cancels", () =>
    Effect.gen(function* () {
      yield* threadOnServer
      const play = yield* HtmlPlay.make(ChatScreenApp, { threadId, viewer })

      yield* play.type(message, "Name a colour")
      yield* play.click(send)
      yield* reply("Blue")
      yield* play.type(message, "Why blue?")
      yield* play.click(send)
      yield* reply("It is calm")
      yield* play.click(editOf("Why blue?"))
      yield* play.click(button("Cancel"))

      yield* play.expect(HtmlLocator.role("form", { name: "Edit message" })).toBeAbsent()
    })
  )

  it.effect("lets the person discard a message that could not be sent", () =>
    Effect.gen(function* () {
      const network = yield* ReferenceChat.Network
      yield* threadOnServer
      const play = yield* HtmlPlay.make(ChatScreenApp, { threadId, viewer })

      yield* network.goOffline
      yield* play.type(message, "Lost in the post")
      yield* play.click(send)
      yield* play.expect(HtmlLocator.role("feed")).toHaveText(/Lost in the post.*Sending/)
      yield* play.click(button("Discard unsent message"))

      yield* play.expect(prompts).toBeAbsent()
    })
  )
})

layer(TestHost.layer(), { buildPerTest: true })("ChatScreen cases", (it) => {
  it.effect("passes forks and quotes up, and ignores attachments it does not handle", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ChatScreenCases.connected)

      yield* play.type(message, "Name a colour")
      yield* play.click(send)
      yield* play.click(button("Fork"))
      yield* play.click(button("Quote"))
      yield* play.click(button("Attach"))

      assert.deepStrictEqual(play.root.emitted.length, 2)
      assert.isTrue(ChatScreenEvents.guards.ForkRequested(play.root.emitted[0]))
    })
  )
})
