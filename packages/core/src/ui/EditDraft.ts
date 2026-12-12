import { Option, Record, Schema, String } from "effect"
import { MessageId } from "../protocol/Ids.ts"
import type { ThreadState } from "../protocol/ThreadState.ts"
import { plainText } from "./Announcements.ts"

export const EditDraft = Schema.Struct({ messageId: MessageId, parentId: MessageId, text: Schema.String })

export type EditDraft = typeof EditDraft.Type

export const ofMessage = (state: ThreadState, messageId: MessageId): Option.Option<EditDraft> =>
  Option.flatMap(Record.get(state.conversation.messages, messageId), ({ message }) =>
    Option.map(Option.fromNullOr(message.parentId), (parentId) => ({ messageId, parentId, text: plainText(message) }))
  )

export const isBlank = (draft: EditDraft): boolean => String.isEmpty(String.trim(draft.text))
