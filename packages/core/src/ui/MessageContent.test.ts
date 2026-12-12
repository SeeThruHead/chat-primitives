import { assert, describe, it } from "@effect/vitest"
import { Arbitrary, Array, Schema } from "effect"
import { Response } from "effect/ai"
import { AgentId, FileId, ToolCallId, UserId, ViewId } from "../protocol/Ids.ts"
import { Author } from "../protocol/Message.ts"
import type { MessagePart } from "../protocol/MessagePart.ts"
import * as Run from "../protocol/Run.ts"
import { PersistentThreadId } from "../protocol/ThreadId.ts"
import { authorName, ContentPart, fromParts, fromPreview } from "./MessageContent.ts"

const tool = { name: "bash", presentation: "shell" } as const

describe("MessageContent.fromParts", () => {
  it("keeps what a reader sees and drops what only the app uses", () => {
    const parts: ReadonlyArray<MessagePart> = [
      { type: "text", text: "Hello" },
      { type: "reasoning", text: "think", redacted: false },
      {
        type: "tool",
        toolCallId: ToolCallId.make("c"),
        tool,
        params: { cmd: "ls" },
        status: { _tag: "Interrupted" }
      },
      { type: "notice", kind: "info", text: "Heads up" },
      { type: "file-ref", fileId: FileId.make("f"), mediaType: "text/csv", name: "a.csv" },
      { type: "file-ref", fileId: FileId.make("g"), mediaType: "image/png" },
      { type: "quote", text: "earlier" },
      { type: "url-source", id: "u", url: "https://example.com", title: "Example" },
      { type: "document-source", id: "d", title: "Doc", mediaType: "application/pdf" },
      { type: "view", viewId: ViewId.make("v"), format: "chart", view: {} },
      {
        type: "mcp-app",
        toolCallId: ToolCallId.make("c"),
        serverName: "s",
        toolName: "t",
        resourceUri: "ui://x",
        visibility: ["app"]
      },
      { type: "todo", listId: "l", items: [] },
      { type: "subagent", childThreadId: PersistentThreadId.make("child"), title: "Child", relation: "child" },
      { type: "suggestions", items: [] },
      { type: "citation", sourceId: "u", textPartIndex: 0, start: 0, end: 1 }
    ]

    assert.deepStrictEqual(
      fromParts(parts).map((part) => part._tag),
      ["Text", "Reasoning", "Tool", "Notice", "Attachment", "Attachment", "Quote"]
    )
    assert.deepStrictEqual(fromParts(parts)[5], ContentPart.cases.Attachment.make({ name: "image/png" }))
  })
})

const Piece = Schema.Struct({
  id: Schema.Literals(["a", "b"]),
  kind: Schema.Literals(["text", "reasoning"]),
  delta: Schema.Literals(["x", "yz", ""])
})

const deltaPart = ({ id, kind, delta }: typeof Piece.Type): Run.PreviewPart =>
  kind === "text" ? Response.makePart("text-delta", { id, delta }) : Response.makePart("reasoning-delta", { id, delta })

const joinedText = (pieces: ReadonlyArray<typeof Piece.Type>, kind: string): string => {
  const ofKind = pieces.filter((piece) => piece.kind === kind)
  const idsInOrder = Array.dedupe(ofKind.map((piece) => piece.id))

  return idsInOrder
    .map((id) =>
      ofKind
        .filter((piece) => piece.id === id)
        .map((piece) => piece.delta)
        .join("")
    )
    .join("")
}

const textOf = (content: ReadonlyArray<ContentPart>): string =>
  content.flatMap((part) => (ContentPart.guards.Text(part) ? [part.text] : [])).join("")

const reasoningOf = (content: ReadonlyArray<ContentPart>): string =>
  content.flatMap((part) => (ContentPart.guards.Reasoning(part) ? [part.text] : [])).join("")

describe("MessageContent.fromPreview", () => {
  it.prop(
    "streamed text and reasoning keep every delta exactly once",
    [Arbitrary.schema(Schema.Array(Piece))],
    ([pieces]) => {
      const content = fromPreview(Array.reduce(pieces.map(deltaPart), Array.empty<Run.PreviewPart>(), Run.appendPart))

      assert.strictEqual(textOf(content), joinedText(pieces, "text"))
      assert.strictEqual(reasoningOf(content), joinedText(pieces, "reasoning"))
    }
  )

  it("shows one card per tool call where it first appeared, between the text around it", () => {
    const parts: ReadonlyArray<Run.PreviewPart> = [
      Response.makePart("text-delta", { id: "t1", delta: "Checking" }),
      Response.makePart("tool-params-start", { id: "c", name: "bash", providerExecuted: false }),
      Response.makePart("tool-params-delta", { id: "c", delta: "{}" }),
      Response.makePart("tool-call", { id: "c", name: "bash", params: {}, providerExecuted: false }),
      { type: "notice", kind: "info", text: "Slow tool" },
      { type: "file-ref", fileId: FileId.make("f"), mediaType: "text/plain", name: "out.txt" },
      Response.makePart("text-delta", { id: "t2", delta: "Done" }),
      Response.makePart("finish", {
        reason: "stop",
        usage: new Response.Usage({
          inputTokens: { uncached: 0, total: 0, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 0, text: 0, reasoning: 0 }
        }),
        response: undefined
      })
    ]

    assert.deepStrictEqual(
      fromPreview(parts).map((part) => part._tag),
      ["Text", "Tool", "Notice", "Attachment", "Text"]
    )
  })
})

describe("authorName", () => {
  it("names who wrote a message", () => {
    assert.deepStrictEqual(
      [
        Author.cases.Person.make({ userId: UserId.make("sth") }),
        Author.cases.Person.make({ userId: UserId.make("sth"), name: "Shane" }),
        Author.cases.Agent.make({ agentId: AgentId.make("a") }),
        Author.cases.Agent.make({ agentId: AgentId.make("a"), name: "Helper" }),
        Author.cases.App.make({ toolCallId: ToolCallId.make("c"), serverName: "budget" }),
        Author.cases.System.make({})
      ].map(authorName),
      ["You", "Shane", "Assistant", "Helper", "budget", "System"]
    )
  })
})
