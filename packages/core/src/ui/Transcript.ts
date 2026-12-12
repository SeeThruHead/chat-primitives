import { Array, Option, Schema } from "effect"
import type * as Conversation from "../protocol/Conversation.ts"
import { MessageId } from "../protocol/Ids.ts"
import { Author } from "../protocol/Message.ts"
import type * as Run from "../protocol/Run.ts"
import * as ThreadState from "../protocol/ThreadState.ts"
import { plainText } from "./Announcements.ts"
import * as Branches from "./Branches.ts"
import { ContentPart, fromParts, fromPreview } from "./MessageContent.ts"

export const Row = Schema.Struct({
  messageId: MessageId,
  author: Author,
  content: Schema.Array(ContentPart),
  lang: Schema.optionalKey(Schema.String),
  streaming: Schema.Boolean,
  text: Schema.String,
  position: Schema.NullOr(Branches.BranchPosition),
  canEdit: Schema.Boolean,
  canRegenerate: Schema.Boolean
})

export type Row = typeof Row.Type

const settledRow = (state: ThreadState.ThreadState, entry: Conversation.MessageEntry): Row => ({
  messageId: entry.message.id,
  author: entry.message.author,
  content: fromParts(entry.message.parts),
  ...(entry.message.lang === undefined ? {} : { lang: entry.message.lang }),
  streaming: false,
  text: plainText(entry.message),
  position: Option.getOrNull(Branches.positionOf(state.conversation, entry.message.id)),
  canEdit: Author.guards.Person(entry.message.author),
  canRegenerate: Author.guards.Agent(entry.message.author)
})

const textOf = (content: ReadonlyArray<ContentPart>): string =>
  content
    .flatMap((part) => (ContentPart.guards.Text(part) ? [part.text] : []))
    .join("\n")
    .trim()

const previewRow = (preview: Run.Preview): Row => {
  const content = fromPreview(preview.parts)

  return {
    messageId: preview.messageId,
    author: preview.author,
    content,
    streaming: true,
    text: textOf(content),
    position: null,
    canEdit: false,
    canRegenerate: false
  }
}

export const rowsOf = (state: ThreadState.ThreadState): ReadonlyArray<Row> =>
  ThreadState.visibleMessages(state).map(
    ThreadState.VisibleMessage.$match({
      Settled: ({ entry }) => settledRow(state, entry),
      Previewing: ({ preview }) => previewRow(preview)
    })
  )

export const Heading = Schema.Struct({ level: Schema.Int, text: Schema.String })

export type Heading = typeof Heading.Type

const headingLine = /^#{1,6}\s+\S/

const hashesAtStart = (line: string): number => line.length - line.replace(/^#+/, "").length

const headingOf = (line: string): ReadonlyArray<Heading> => {
  if (!headingLine.test(line)) return []
  const level = hashesAtStart(line)

  return [{ level, text: line.slice(level).trim() }]
}

const isFence = (line: string): boolean => line.trimStart().startsWith("```")

const outsideFences = (lines: ReadonlyArray<string>): ReadonlyArray<string> => {
  const fencedBefore = Array.scan(lines, false, (fenced, line) => (isFence(line) ? !fenced : fenced))

  return lines.filter((line, index) => !isFence(line) && fencedBefore[index] === false)
}

export const headingsOf = (row: Row): ReadonlyArray<Heading> => outsideFences(row.text.split("\n")).flatMap(headingOf)
