import { Array, Option, Schema } from "effect"
import { dual } from "effect/Function"
import { Actor } from "../protocol/Actor.ts"
import { CommandId, CompareGroupId, Instant, MessageId, RequestId } from "../protocol/Ids.ts"
import { RequestResponse } from "../protocol/Requests.ts"
import { QueueEdit, SendTurn, StopQueue } from "../protocol/Rpcs.ts"
import { SettingsValues } from "../protocol/Settings.ts"
import { ThreadId } from "../protocol/ThreadId.ts"
import { ThreadSettings } from "../protocol/ThreadMeta.ts"

const command = { commandId: CommandId, threadId: ThreadId }

export const PendingCommand = Schema.Union([
  Schema.TaggedStruct("CreateThread", {
    payload: Schema.Struct({
      ...command,
      compareGroup: Schema.optionalKey(CompareGroupId),
      settings: Schema.optionalKey(ThreadSettings)
    })
  }),
  Schema.TaggedStruct("Send", { payload: SendTurn }),
  Schema.TaggedStruct("Regenerate", {
    payload: Schema.Struct({ ...command, messageId: MessageId, settings: SettingsValues })
  }),
  Schema.TaggedStruct("Stop", { payload: Schema.Struct({ ...command, queue: StopQueue }) }),
  Schema.TaggedStruct("ResumeQueue", { payload: Schema.Struct(command) }),
  Schema.TaggedStruct("EditQueue", { payload: Schema.Struct({ ...command, edit: QueueEdit }) }),
  Schema.TaggedStruct("Respond", {
    payload: Schema.Struct({ ...command, requestId: RequestId, response: RequestResponse, by: Actor })
  }),
  Schema.TaggedStruct("SelectBranch", { payload: Schema.Struct({ ...command, leafId: MessageId }) })
]).pipe(Schema.toTaggedUnion("_tag"))

export type PendingCommand = typeof PendingCommand.Type

export const OutboxEntry = Schema.Struct({
  command: PendingCommand,
  enqueuedAt: Instant,
  rejection: Schema.NullOr(Schema.String)
})

export type OutboxEntry = typeof OutboxEntry.Type

export const Outbox = Schema.Struct({ entries: Schema.Array(OutboxEntry) })

export type Outbox = typeof Outbox.Type

export const OutboxEvent = Schema.Union([
  Schema.TaggedStruct("Enqueued", { entry: OutboxEntry }),
  Schema.TaggedStruct("Confirmed", { commandId: CommandId }),
  Schema.TaggedStruct("Rejected", { commandId: CommandId, reason: Schema.String }),
  Schema.TaggedStruct("Discarded", { commandId: CommandId })
]).pipe(Schema.toTaggedUnion("_tag"))

export type OutboxEvent = typeof OutboxEvent.Type

export const empty: Outbox = { entries: [] }

export const commandIdOf = (entry: OutboxEntry): CommandId => entry.command.payload.commandId

const isFor =
  (commandId: CommandId) =>
  (entry: OutboxEntry): boolean =>
    commandIdOf(entry) === commandId

export const has: {
  (commandId: CommandId): (outbox: Outbox) => boolean
  (outbox: Outbox, commandId: CommandId): boolean
} = dual(2, (outbox: Outbox, commandId: CommandId): boolean => outbox.entries.some(isFor(commandId)))

const enqueue = (outbox: Outbox, entry: OutboxEntry): Outbox =>
  has(outbox, commandIdOf(entry)) ? outbox : { entries: Array.append(outbox.entries, entry) }

const without = (outbox: Outbox, commandId: CommandId): Outbox =>
  has(outbox, commandId) ? { entries: outbox.entries.filter((entry) => !isFor(commandId)(entry)) } : outbox

const reject = (outbox: Outbox, commandId: CommandId, reason: string): Outbox =>
  has(outbox, commandId)
    ? { entries: outbox.entries.map((entry) => (isFor(commandId)(entry) ? { ...entry, rejection: reason } : entry)) }
    : outbox

export const apply: {
  (event: OutboxEvent): (outbox: Outbox) => Outbox
  (outbox: Outbox, event: OutboxEvent): Outbox
} = dual(2, (outbox: Outbox, event: OutboxEvent): Outbox =>
  OutboxEvent.match(event, {
    Enqueued: ({ entry }) => enqueue(outbox, entry),
    Confirmed: ({ commandId }) => without(outbox, commandId),
    Rejected: ({ commandId, reason }) => reject(outbox, commandId, reason),
    Discarded: ({ commandId }) => without(outbox, commandId)
  })
)

export const isAwaitingDelivery = (entry: OutboxEntry): boolean => entry.rejection === null

export const awaitingDelivery = (outbox: Outbox): ReadonlyArray<OutboxEntry> =>
  outbox.entries.filter(isAwaitingDelivery)

export const sendOf = (entry: OutboxEntry): Option.Option<SendTurn> =>
  PendingCommand.guards.Send(entry.command) ? Option.some(entry.command.payload) : Option.none()
