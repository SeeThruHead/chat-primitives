import { Array, Option, Schema } from "effect"
import type * as Conversation from "../protocol/Conversation.ts"
import { CommandId, MessageId } from "../protocol/Ids.ts"
import { Author, type Message } from "../protocol/Message.ts"
import type * as Run from "../protocol/Run.ts"
import * as ThreadState from "../protocol/ThreadState.ts"
import * as ThreadSession from "../sync/ThreadSession.ts"
import * as ThreadView from "../sync/ThreadView.ts"
import { plainText } from "./Announcements.ts"
import * as Branches from "./Branches.ts"
import { ContentPart, fromParts, fromPreview } from "./MessageContent.ts"

export const Unsent = Schema.Struct({ commandId: CommandId, rejection: Schema.NullOr(Schema.String) })

export type Unsent = typeof Unsent.Type

export const Row = Schema.Struct({
  messageId: MessageId,
  author: Author,
  content: Schema.Array(ContentPart),
  lang: Schema.optionalKey(Schema.String),
  streaming: Schema.Boolean,
  text: Schema.String,
  position: Schema.NullOr(Branches.BranchPosition),
  canEdit: Schema.Boolean,
  canRegenerate: Schema.Boolean,
  unsent: Schema.NullOr(Unsent)
})

export type Row = typeof Row.Type

const isEditable = (message: Message): boolean => Author.guards.Person(message.author) && message.parentId !== null

const settledRow = (state: ThreadState.ThreadState, entry: Conversation.MessageEntry): Row => ({
  messageId: entry.message.id,
  author: entry.message.author,
  content: fromParts(entry.message.parts),
  ...(entry.message.lang === undefined ? {} : { lang: entry.message.lang }),
  streaming: false,
  text: plainText(entry.message),
  position: Option.getOrNull(Branches.positionOf(state.conversation, entry.message.id)),
  canEdit: isEditable(entry.message),
  canRegenerate: Author.guards.Agent(entry.message.author),
  unsent: null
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
    canRegenerate: false,
    unsent: null
  }
}

export const rowsOf = (state: ThreadState.ThreadState): ReadonlyArray<Row> =>
  ThreadState.visibleMessages(state).map(
    ThreadState.VisibleMessage.$match({
      Settled: ({ entry }) => settledRow(state, entry),
      Previewing: ({ preview }) => previewRow(preview)
    })
  )

type Pending = typeof ThreadView.Row.cases.Pending.Type

const pendingRow = ({ pending, you }: { readonly pending: Pending; readonly you: Author }): Row => {
  const content = fromParts(pending.parts)

  return {
    messageId: pending.messageId,
    author: you,
    content,
    streaming: false,
    text: textOf(content),
    position: null,
    canEdit: false,
    canRegenerate: false,
    unsent: { commandId: pending.commandId, rejection: pending.rejection }
  }
}

export const rowsOfSession = ({
  session,
  you
}: {
  readonly session: ThreadSession.ThreadSession
  readonly you: Author
}): ReadonlyArray<Row> =>
  ThreadSession.rows(session).map(
    ThreadView.Row.match({
      Settled: ({ entry }) => settledRow(session.thread, entry),
      Previewing: ({ preview }) => previewRow(preview),
      Pending: (pending) => pendingRow({ pending, you })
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
