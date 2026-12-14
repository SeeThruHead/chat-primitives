import { Array, Option, Schema } from "effect"
import { dual } from "effect/Function"
import * as Conversation from "../protocol/Conversation.ts"
import { CommandId, Instant, MessageId } from "../protocol/Ids.ts"
import { UserPart } from "../protocol/MessagePart.ts"
import { Preview, QueueItem } from "../protocol/Run.ts"
import { parentIdGiven, parentOf, type SendTurn } from "../protocol/Rpcs.ts"
import * as ThreadState from "../protocol/ThreadState.ts"
import * as Outbox from "./Outbox.ts"

export const Row = Schema.Union([
  Schema.TaggedStruct("Settled", { entry: Conversation.MessageEntry }),
  Schema.TaggedStruct("Previewing", { preview: Preview }),
  Schema.TaggedStruct("Pending", {
    commandId: CommandId,
    messageId: MessageId,
    parentId: Schema.NullOr(MessageId),
    parts: Schema.NonEmptyArray(UserPart),
    enqueuedAt: Instant,
    rejection: Schema.NullOr(Schema.String)
  })
]).pipe(Schema.toTaggedUnion("_tag"))

export type Row = typeof Row.Type

export const QueueRow = Schema.Union([
  Schema.TaggedStruct("Unsent", {
    commandId: CommandId,
    messageId: MessageId,
    parts: Schema.NonEmptyArray(UserPart),
    rejection: Schema.NullOr(Schema.String)
  }),
  Schema.TaggedStruct("Queued", { item: QueueItem })
]).pipe(Schema.toTaggedUnion("_tag"))

export type QueueRow = typeof QueueRow.Type

export const messageIdOf = (row: Row): MessageId =>
  Row.match(row, {
    Settled: ({ entry }) => entry.message.id,
    Previewing: ({ preview }) => preview.messageId,
    Pending: ({ messageId }) => messageId
  })

const rowOf = (visible: ThreadState.VisibleMessage): Row =>
  ThreadState.VisibleMessage.$match(visible, {
    Settled: ({ entry }) => Row.cases.Settled.make({ entry }),
    Previewing: ({ preview }) => Row.cases.Previewing.make({ preview })
  })

type Unsent = { readonly entry: Outbox.OutboxEntry; readonly send: SendTurn }

const unsentSends = (outbox: Outbox.Outbox): ReadonlyArray<Unsent> =>
  Array.dedupeWith(
    Array.getSomes(outbox.entries.map((entry) => Option.map(Outbox.sendOf(entry), (send) => ({ entry, send })))),
    (a, b) => a.send.messageId === b.send.messageId
  )

const isServerSide = (state: ThreadState.ThreadState, id: MessageId): boolean =>
  Conversation.knows(state.conversation, id) || state.run.queue.some((item) => item.id === id)

const waitsForTurn = (state: ThreadState.ThreadState, send: SendTurn): boolean =>
  state.run.openTurn !== null && send.mode === "queue"

const notYetAccepted =
  (state: ThreadState.ThreadState, shown: ReadonlyArray<MessageId>) =>
  (unsent: Unsent): boolean =>
    !isServerSide(state, unsent.send.messageId) && !shown.includes(unsent.send.messageId)

const pendingRow = (state: ThreadState.ThreadState, { entry, send }: Unsent): Row =>
  Row.cases.Pending.make({
    commandId: send.commandId,
    messageId: send.messageId,
    parentId: parentIdGiven(state.conversation.activeLeaf)(parentOf(send)),
    parts: send.parts,
    enqueuedAt: entry.enqueuedAt,
    rejection: entry.rejection
  })

export const overlay: {
  (outbox: Outbox.Outbox): (state: ThreadState.ThreadState) => ReadonlyArray<Row>
  (state: ThreadState.ThreadState, outbox: Outbox.Outbox): ReadonlyArray<Row>
} = dual(2, (state: ThreadState.ThreadState, outbox: Outbox.Outbox): ReadonlyArray<Row> => {
  const shown = ThreadState.visibleMessages(state).map(rowOf)
  const pending = unsentSends(outbox)
    .filter(notYetAccepted(state, shown.map(messageIdOf)))
    .filter((unsent) => !waitsForTurn(state, unsent.send))

  return [...shown, ...pending.map((unsent) => pendingRow(state, unsent))]
})

const unsentRow = ({ entry, send }: Unsent): QueueRow =>
  QueueRow.cases.Unsent.make({
    commandId: send.commandId,
    messageId: send.messageId,
    parts: send.parts,
    rejection: entry.rejection
  })

export const queue: {
  (outbox: Outbox.Outbox): (state: ThreadState.ThreadState) => ReadonlyArray<QueueRow>
  (state: ThreadState.ThreadState, outbox: Outbox.Outbox): ReadonlyArray<QueueRow>
} = dual(2, (state: ThreadState.ThreadState, outbox: Outbox.Outbox): ReadonlyArray<QueueRow> => [
  ...unsentSends(outbox)
    .filter(notYetAccepted(state, []))
    .filter((unsent) => waitsForTurn(state, unsent.send))
    .map(unsentRow),
  ...state.run.queue.map((item) => QueueRow.cases.Queued.make({ item }))
])
