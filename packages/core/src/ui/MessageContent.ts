import { Array, Option, Schema } from "effect"
import { Author } from "../protocol/Message.ts"
import { MessagePart } from "../protocol/MessagePart.ts"
import type { PreviewPart } from "../protocol/Run.ts"
import * as ToolCall from "./ToolCall.ts"

export const ContentPart = Schema.Union([
  Schema.TaggedStruct("Text", { text: Schema.String }),
  Schema.TaggedStruct("Reasoning", { text: Schema.String, redacted: Schema.Boolean }),
  Schema.TaggedStruct("Tool", { call: ToolCall.ToolCall }),
  Schema.TaggedStruct("Notice", { kind: Schema.String, text: Schema.String }),
  Schema.TaggedStruct("Attachment", { name: Schema.String }),
  Schema.TaggedStruct("Quote", { text: Schema.String })
]).pipe(Schema.toTaggedUnion("_tag"))

export type ContentPart = typeof ContentPart.Type

const none: ReadonlyArray<ContentPart> = []

const attachment = (name: string | undefined, mediaType: string): ContentPart =>
  ContentPart.cases.Attachment.make({ name: name ?? mediaType })

export const fromParts = (parts: ReadonlyArray<MessagePart>): ReadonlyArray<ContentPart> =>
  parts.flatMap((part) =>
    MessagePart.match(part, {
      text: ({ text }) => [ContentPart.cases.Text.make({ text })],
      reasoning: ({ text, redacted }) => [ContentPart.cases.Reasoning.make({ text, redacted })],
      tool: (tool) => [ContentPart.cases.Tool.make({ call: ToolCall.fromPart(tool) })],
      notice: ({ kind, text }) => [ContentPart.cases.Notice.make({ kind, text })],
      "file-ref": ({ name, mediaType }) => [attachment(name, mediaType)],
      quote: ({ text }) => [ContentPart.cases.Quote.make({ text })],
      "url-source": () => none,
      "document-source": () => none,
      view: () => none,
      "mcp-app": () => none,
      todo: () => none,
      subagent: () => none,
      suggestions: () => none,
      citation: () => none
    })
  )

type Keyed = { readonly key: string; readonly content: ContentPart }

const toolKey = (id: string) => `tool:${id}`

const keyedPreviewPart = (calls: ReadonlyArray<ToolCall.ToolCall>, part: PreviewPart): ReadonlyArray<Keyed> => {
  const tool = (id: string): ReadonlyArray<Keyed> =>
    Option.toArray(Array.findFirst(calls, (call) => call.toolCallId === id)).map((call) => ({
      key: toolKey(id),
      content: ContentPart.cases.Tool.make({ call })
    }))

  switch (part.type) {
    case "text-delta":
      return [{ key: `text:${part.id}`, content: ContentPart.cases.Text.make({ text: part.delta }) }]
    case "reasoning-delta":
      return [
        {
          key: `reasoning:${part.id}`,
          content: ContentPart.cases.Reasoning.make({ text: part.delta, redacted: false })
        }
      ]
    case "tool-params-start":
    case "tool-params-delta":
    case "tool-call":
    case "tool-result":
      return tool(part.id)
    case "notice":
      return [
        { key: `notice:${part.text}`, content: ContentPart.cases.Notice.make({ kind: part.kind, text: part.text }) }
      ]
    case "file-ref":
      return [{ key: `file:${part.fileId}`, content: attachment(part.name, part.mediaType) }]
    default:
      return []
  }
}

export const fromPreview = (parts: ReadonlyArray<PreviewPart>): ReadonlyArray<ContentPart> => {
  const calls = ToolCall.fromPreview(parts)
  const keyed = parts.flatMap((part) => keyedPreviewPart(calls, part))

  return Array.dedupeWith(keyed, (first, second) => first.key === second.key).map(({ content }) => content)
}

export const authorName = (author: Author): string =>
  Author.match(author, {
    Person: ({ name }) => name ?? "You",
    Agent: ({ name }) => name ?? "Assistant",
    App: ({ serverName }) => serverName,
    System: () => "System"
  })
