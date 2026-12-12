import { assert, describe, it } from "@effect/vitest"
import { Array, Option, Record } from "effect"
import { Response } from "effect/ai"
import { regenerated, streaming } from "./testing/chat.ts"
import { headingsOf, rowsOf } from "./Transcript.ts"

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

  it("lets the person edit their prompt and regenerate the reply", () => {
    assert.deepStrictEqual(
      rowsOf(regenerated).map((row) => [row.canEdit, row.canRegenerate]),
      [
        [true, false],
        [false, true]
      ]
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
