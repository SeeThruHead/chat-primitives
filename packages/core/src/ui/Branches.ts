import { Array, Option, Record, Schema } from "effect"
import * as Conversation from "../protocol/Conversation.ts"
import { MessageId } from "../protocol/Ids.ts"

export const BranchPosition = Schema.Struct({
  index: Schema.Int,
  count: Schema.Int,
  previous: Schema.NullOr(MessageId),
  next: Schema.NullOr(MessageId)
})

export type BranchPosition = typeof BranchPosition.Type

const childrenOf = (state: Conversation.ConversationState, id: MessageId): ReadonlyArray<MessageId> =>
  Option.match(
    Array.findFirst(
      Record.values(state.messages),
      (entry) => entry.message.parentId === id && Conversation.isVisible(state, entry.message.id)
    ),
    {
      onNone: () => [],
      onSome: (child) => Conversation.siblings(state, child.message.id).map((entry) => entry.message.id)
    }
  )

export const newestLeafUnder = (state: Conversation.ConversationState, id: MessageId): MessageId =>
  Option.match(Array.last(childrenOf(state, id)), {
    onNone: () => id,
    onSome: (newest) => newestLeafUnder(state, newest)
  })

const leafAt = (
  state: Conversation.ConversationState,
  siblings: ReadonlyArray<MessageId>,
  index: number
): MessageId | null =>
  Option.match(Array.get(siblings, index), {
    onNone: () => null,
    onSome: (id) => newestLeafUnder(state, id)
  })

export const positionOf = (state: Conversation.ConversationState, id: MessageId): Option.Option<BranchPosition> => {
  const siblings = Conversation.siblings(state, id).map((entry) => entry.message.id)
  const index = siblings.indexOf(id)

  return index < 0
    ? Option.none()
    : Option.some({
        index: index + 1,
        count: siblings.length,
        previous: leafAt(state, siblings, index - 1),
        next: leafAt(state, siblings, index + 1)
      })
}
