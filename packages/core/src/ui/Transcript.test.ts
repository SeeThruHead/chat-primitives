import { assert, describe, it } from "@effect/vitest"
import { Array, Option, Record } from "effect"
import { Response } from "effect/ai"
import { Author } from "../protocol/Message.ts"
import * as ReferenceThread from "../protocol/testing/ReferenceThread.ts"
import * as Outbox from "../sync/Outbox.ts"
import { sendEntry, threadId } from "../sync/testing/samples.ts"
import * as ThreadSession from "../sync/ThreadSession.ts"
import { answered, followedUp, regenerated, streaming } from "./testing/chat.ts"
import { headingsOf, rowsOf, rowsOfSession } from "./Transcript.ts"

describe("Transcript.rowsOf", () => {
  it("takes a streaming reply's text from its text parts only", () => {
    const withTool = {
      ...streaming,
      run: {
        ...streaming.run,
        previews: Record.map(streaming.run.previews, (preview) => ({
          ...preview,
          parts: [
            ...preview.parts,
            Response.makePart("tool-params-start", { id: "c", name: "bash", providerExecuted: false })
          ]
        }))
      }
    }
    const reply = rowsOf(withTool).filter((row) => row.streaming)

    assert.deepStrictEqual(
      reply.map((row) => [row.text, row.content.length]),
      [["Blue", 2]]
    )
  })

  it("carries each message's language", () => {
    const inFrench = {
      ...regenerated,
      conversation: {
        ...regenerated.conversation,
        messages: Record.map(regenerated.conversation.messages, (entry) => ({
          ...entry,
          message: { ...entry.message, lang: "fr" }
        }))
      }
    }

    assert.deepStrictEqual(
      rowsOf(inFrench).map((row) => row.lang),
      ["fr", "fr"]
    )
  })

  it("lets the person edit a prompt that has a parent to branch from, and regenerate replies", () => {
    assert.deepStrictEqual(
      rowsOf(followedUp).map((row) => [row.canEdit, row.canRegenerate]),
      [
        [false, false],
        [false, true],
        [true, false],
        [false, true]
      ]
    )
  })
})

describe("Transcript.rowsOfSession", () => {
  const you = Author.cases.Person.make({ userId: ReferenceThread.person })
  const session = ThreadSession.make(threadId)
  const sending = sendEntry({ n: 1, words: "On its way" })
  const refused = { ...sendEntry({ n: 2, words: "Not allowed" }), rejection: "SendRejected" }
  const withOutbox = Array.reduce([sending, refused], { ...session, thread: answered }, (current, entry) =>
    ThreadSession.record(current, Outbox.OutboxEvent.cases.Enqueued.make({ entry }))
  )

  it("adds the device's unsent messages after the conversation, with their delivery", () => {
    assert.deepStrictEqual(
      rowsOfSession({ session: withOutbox, you }).map((row) => [row.text, row.unsent?.rejection]),
      [
        ["Name a colour", undefined],
        ["Blue", undefined],
        ["On its way", null],
        ["Not allowed", "SendRejected"]
      ]
    )
  })

  it("shows unsent messages as the viewer's", () => {
    assert.deepStrictEqual(
      rowsOfSession({ session: withOutbox, you })
        .filter((row) => row.unsent !== null)
        .map((row) => row.author),
      [you, you]
    )
  })

  it("shows a streaming reply as streaming", () => {
    assert.deepStrictEqual(
      rowsOfSession({ session: { ...session, thread: streaming }, you }).map((row) => row.streaming),
      [false, true]
    )
  })
})

describe("Transcript.headingsOf", () => {
  it("finds headings outside code fences, with their level", () => {
    const prompt = Option.getOrThrow(Array.head(rowsOf(regenerated)))
    const text = "# Plan\n\n```md\n# not a heading\n```\n\n## Steps\nplain"

    assert.deepStrictEqual(headingsOf({ ...prompt, text }), [
      { level: 1, text: "Plan" },
      { level: 2, text: "Steps" }
    ])
  })
})
