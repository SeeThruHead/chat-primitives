import { Option, Record, Schema, String } from "effect"
import { MessageId } from "../protocol/Ids.ts"
import { SendParent, siblingUnder } from "../protocol/Rpcs.ts"
import type { ThreadState } from "../protocol/ThreadState.ts"
import { plainText } from "./Announcements.ts"

export const EditDraft = Schema.Struct({ messageId: MessageId, parent: SendParent, text: Schema.String })

export type EditDraft = typeof EditDraft.Type

export const ofMessage = (state: ThreadState, messageId: MessageId): Option.Option<EditDraft> =>
  Option.map(Record.get(state.conversation.messages, messageId), ({ message }) => ({
    messageId,
    parent: siblingUnder(message.parentId),
    text: plainText(message)
  }))

export const isBlank = (draft: EditDraft): boolean => String.isEmpty(String.trim(draft.text))
