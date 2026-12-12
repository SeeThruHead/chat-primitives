import { Schema } from "effect"
import type { Actor } from "../protocol/Actor.ts"
import { type CommandId, MessageId, RequestId } from "../protocol/Ids.ts"
import { UserPart } from "../protocol/MessagePart.ts"
import { RequestResponse } from "../protocol/Requests.ts"
import { QueueEdit, SendMode, StopQueue } from "../protocol/Rpcs.ts"
import type { ThreadId } from "../protocol/ThreadId.ts"
import { PendingCommand } from "./Outbox.ts"

export const Intent = Schema.Union([
  Schema.TaggedStruct("Create", {}),
  Schema.TaggedStruct("Send", {
    parts: Schema.NonEmptyArray(UserPart),
    mode: SendMode,
    parentId: Schema.NullOr(MessageId)
  }),
  Schema.TaggedStruct("Regenerate", { messageId: MessageId }),
  Schema.TaggedStruct("Stop", { queue: StopQueue }),
  Schema.TaggedStruct("ResumeQueue", {}),
  Schema.TaggedStruct("EditQueue", { edit: QueueEdit }),
  Schema.TaggedStruct("Respond", { requestId: RequestId, response: RequestResponse }),
  Schema.TaggedStruct("SelectBranch", { leafId: MessageId })
]).pipe(Schema.toTaggedUnion("_tag"))

export type Intent = typeof Intent.Type

export type Minted = {
  readonly threadId: ThreadId
  readonly commandId: CommandId
  readonly messageId: MessageId
  readonly by: Actor
}

export const toCommand = (intent: Intent, minted: Minted): PendingCommand => {
  const target = { commandId: minted.commandId, threadId: minted.threadId }

  return Intent.match(intent, {
    Create: () => PendingCommand.cases.CreateThread.make({ payload: target }),
    Send: ({ parts, mode, parentId }) =>
      PendingCommand.cases.Send.make({
        payload: {
          ...target,
          messageId: minted.messageId,
          parts,
          mode,
          settings: {},
          ...(parentId === null ? {} : { parentId })
        }
      }),
    Regenerate: ({ messageId }) =>
      PendingCommand.cases.Regenerate.make({ payload: { ...target, messageId, settings: {} } }),
    Stop: ({ queue }) => PendingCommand.cases.Stop.make({ payload: { ...target, queue } }),
    ResumeQueue: () => PendingCommand.cases.ResumeQueue.make({ payload: target }),
    EditQueue: ({ edit }) => PendingCommand.cases.EditQueue.make({ payload: { ...target, edit } }),
    Respond: ({ requestId, response }) =>
      PendingCommand.cases.Respond.make({ payload: { ...target, requestId, response, by: minted.by } }),
    SelectBranch: ({ leafId }) => PendingCommand.cases.SelectBranch.make({ payload: { ...target, leafId } })
  })
}
