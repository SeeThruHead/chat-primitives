import { assert, layer } from "@effect/vitest"
import { Array, Effect, Layer, Option, Record, Schedule, Schema } from "effect"
import { Response } from "effect/ai"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import * as Conversation from "../protocol/Conversation.ts"
import { TextPart } from "../protocol/MessagePart.ts"
import { ReferenceBackend } from "../protocol/testing/ReferenceBackend.ts"
import * as ReferenceThread from "../protocol/testing/ReferenceThread.ts"
import { TurnOutcome } from "../protocol/Run.ts"
import type { ThreadState } from "../protocol/ThreadState.ts"
import { Delivery } from "../sync/Delivery.ts"
import { device, threadId, threadOnServer } from "../sync/testing/samples.ts"
import { ThreadOwnerCommands } from "../sync/ThreadOwner.ts"
import { ChatScreenApp } from "../ui/ChatScreen.ts"
import { draftsLayerMemory } from "../ui/Composer.ts"
import { inPromptRow, promptRow } from "../ui/testing/locators.ts"
import { messageListLayer } from "../ui/testing/MessageList.cases.ts"
import { clientLayer, serverLayer, Wire } from "./Wire.ts"

const journeyLayer = Layer.mergeAll(ThreadOwnerCommands, messageListLayer, draftsLayerMemory).pipe(
  Layer.provideMerge(Delivery.layer),
  Layer.provideMerge(device),
  Layer.provideMerge(clientLayer),
  Layer.provideMerge(serverLayer),
  Layer.provideMerge(TestHost.layer())
)

const connection = HtmlLocator.role("status", { name: "Connection" })
const announcement = Locator.and(HtmlLocator.role("status"), Locator.attr("aria-live", "polite"))
const message = HtmlLocator.label("Message")
const send = HtmlLocator.role("button", { name: "Send" })
const toolCall = HtmlLocator.role("group", { name: "Tool GetMonth" })
const approval = HtmlLocator.role("group", { name: ReferenceThread.permissionBody.title })
const allow = HtmlLocator.role("button", { name: "Allow" })
const editOf = (text: string) => inPromptRow(text, HtmlLocator.role("button", { name: "Edit" }))
const edited = HtmlLocator.label("Edited message")
const saveVersion = HtmlLocator.role("button", { name: "Save as new version" })
const versions = HtmlLocator.role("group", { name: "Versions" })
const idle = Locator.attr("data-phase", "idle")
const unsent = HtmlLocator.role("button", { name: "Discard unsent message" })

const eventually = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  check.pipe(
    Effect.sandbox,
    Effect.retry({ schedule: Schedule.spaced("50 millis"), times: 200 }),
    Effect.catch(Effect.failCause)
  )

const asAgent = Effect.fnUntraced(function* (decision: ReferenceThread.Decision) {
  const backend = yield* ReferenceBackend

  yield* backend
    .transact({ threadId, origin: ReferenceThread.agentOrigin, plan: () => Effect.succeed(decision) })
    .pipe(Effect.orDie)
})

const serverThread = Effect.gen(function* () {
  const backend = yield* ReferenceBackend
  const stored = yield* Effect.orDie(backend.read(threadId))

  return stored.state
})

const isText = Schema.is(TextPart)

const promptsSaying = (state: ThreadState, words: string) =>
  Record.values(state.conversation.messages).filter((entry) =>
    entry.message.parts.some((part) => isText(part) && part.text === words)
  ).length

const wordsOf = (entry: Conversation.MessageEntry): string =>
  entry.message.parts.flatMap((part) => (isText(part) ? [part.text] : [])).join(" ")

const firstOnPath = (state: ThreadState): string =>
  Option.match(Array.head(Conversation.path(state.conversation)), { onNone: () => "", onSome: wordsOf })

const rootsSaying = (state: ThreadState): ReadonlyArray<string> =>
  Option.match(Array.head(Conversation.path(state.conversation)), {
    onNone: () => [],
    onSome: (first) => Conversation.siblings(state.conversation, first.message.id).map(wordsOf)
  })

const toolCallParts = [
  Response.makePart("tool-params-start", { id: "call-1", name: "GetMonth", providerExecuted: false }),
  Response.makePart("tool-params-delta", { id: "call-1", delta: '{"month":' }),
  Response.makePart("tool-params-delta", { id: "call-1", delta: '"2026-12"}' }),
  Response.makePart("tool-params-end", { id: "call-1" }),
  Response.makePart("tool-call", {
    id: "call-1",
    name: "GetMonth",
    params: { month: "2026-12" },
    providerExecuted: false
  })
]

const viewer = ReferenceThread.person

layer(journeyLayer, { buildPerTest: true, excludeTestServices: true })(
  "ChatScreen over a WebSocket RPC server",
  (it) => {
    it.effect("sends, streams a tool call, approves it, edits to a branch and survives a dropped send", () =>
      Effect.gen(function* () {
        const wire = yield* Wire
        yield* threadOnServer
        const play = yield* HtmlPlay.make(ChatScreenApp, { threadId, viewer })

        yield* eventually(play.expect(connection).toHaveText("Connected"))
        yield* play.type(message, "Plan my week")
        yield* play.click(send)
        yield* eventually(play.expect(HtmlLocator.role("article")).toHaveCount(1))

        yield* asAgent(ReferenceThread.streamPreview("Checking your budget. "))
        yield* Effect.forEach(toolCallParts, (part) => asAgent(ReferenceThread.streamPart(part)), { discard: true })
        yield* eventually(play.expect(toolCall).toHaveText(/GetMonth Running/))

        yield* asAgent(ReferenceThread.openRequest(ReferenceThread.permissionBody))
        yield* eventually(play.expect(announcement).toHaveText("Waiting for your answer"))
        yield* play.click(allow)
        yield* eventually(play.expect(approval).toHaveText(/Allowed by you on web/))

        yield* asAgent(ReferenceThread.streamPreview("You have 40 left."))
        yield* asAgent(ReferenceThread.finishTurn(TurnOutcome.cases.Completed.make({})))
        yield* eventually(play.expect(announcement).toHaveText("Checking your budget. You have 40 left."))

        yield* play.type(message, "And next week?")
        yield* play.click(send)
        yield* eventually(play.expect(editOf("And next week?")).toExist())
        yield* asAgent(ReferenceThread.finishTurn(TurnOutcome.cases.Completed.make({})))
        yield* eventually(play.expect(idle).toExist())
        yield* play.click(editOf("And next week?"))
        yield* play.type(edited, "And the week after?")
        yield* play.click(saveVersion)
        yield* eventually(play.expect(versions).toExist())

        yield* asAgent(ReferenceThread.finishTurn(TurnOutcome.cases.Completed.make({})))
        yield* wire.dropAfterNextSend
        yield* play.type(message, "Remember the milk")
        yield* play.click(send)
        yield* eventually(play.expect(connection).toHaveText("Offline, reconnecting"))
        yield* play.expect(unsent).toExist()

        yield* wire.goOnline
        yield* eventually(play.expect(connection).toHaveText("Connected"))
        yield* eventually(play.expect(unsent).toHaveCount(0))

        const state = yield* serverThread
        assert.strictEqual(promptsSaying(state, "Remember the milk"), 1)
        assert.strictEqual(promptsSaying(state, "Plan my week"), 1)
        assert.strictEqual(promptsSaying(state, "And the week after?"), 1)
      })
    )

    it.effect("edits the opening prompt into a new root version and steps back to the first", () =>
      Effect.gen(function* () {
        yield* threadOnServer
        const play = yield* HtmlPlay.make(ChatScreenApp, { threadId, viewer })

        yield* eventually(play.expect(connection).toHaveText("Connected"))
        yield* play.type(message, "Plan my week")
        yield* play.click(send)
        yield* eventually(play.expect(editOf("Plan my week")).toExist())
        yield* asAgent(ReferenceThread.streamPreview("Monday first."))
        yield* asAgent(ReferenceThread.finishTurn(TurnOutcome.cases.Completed.make({})))
        yield* eventually(play.expect(idle).toExist())

        yield* play.click(editOf("Plan my week"))
        yield* play.type(edited, "Plan my month")
        yield* play.click(saveVersion)
        yield* eventually(play.expect(inPromptRow("Plan my month", versions)).toHaveText(/2 of 2/))
        yield* asAgent(ReferenceThread.finishTurn(TurnOutcome.cases.Completed.make({})))
        yield* eventually(play.expect(idle).toExist())

        const branched = yield* serverThread
        yield* play.click(HtmlLocator.role("button", { name: "Previous version" }))
        yield* eventually(play.expect(promptRow("Plan my week")).toExist())
        const selected = yield* serverThread

        assert.deepStrictEqual(rootsSaying(branched), ["Plan my week", "Plan my month"])
        assert.deepStrictEqual(firstOnPath(branched), "Plan my month")
        assert.deepStrictEqual(firstOnPath(selected), "Plan my week")
      })
    )
  }
)
