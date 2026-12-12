import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CommandId, MessageId } from "../protocol/Ids.ts"
import { BranchNav } from "./BranchNav.ts"
import { Presentation, shifted } from "./MarkdownBlock.ts"
import { MessageActions } from "./MessageActions.ts"
import { authorName } from "./MessageContent.ts"
import { MessageShell } from "./MessageShell.ts"
import { headingsOf, Row, type Unsent } from "./Transcript.ts"

export const MessageListProps = Schema.Struct({
  rows: Schema.Array(Row),
  fullRows: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  headingShift: Presentation.fields.headingShift
})

export const defaultFullRows = 2000

const requests = {
  EditRequested: { messageId: MessageId },
  RegenerateRequested: { messageId: MessageId },
  ForkRequested: { messageId: MessageId },
  QuoteRequested: { messageId: MessageId, text: Schema.String },
  SelectedBranch: { leafId: MessageId },
  DiscardRequested: { commandId: CommandId }
}

export const MessageListMessage = UiSchema.TaggedEnum(requests)

export const MessageListEvents = UiSchema.TaggedEnum(requests)

export const deliveryText = (unsent: Unsent): string =>
  unsent.rejection === null ? "Sending" : `Not sent: ${unsent.rejection}`

const hasActions = (row: Row): boolean => !row.streaming && row.unsent === null

export const MessageList = Html.component({
  name: "MessageList",
  props: MessageListProps,
  model: Schema.Struct({}),
  message: MessageListMessage,
  events: MessageListEvents
}).make({
  init: () => ({}),
  update: {
    EditRequested: ($, { messageId }) => $.emit(MessageListEvents.EditRequested({ messageId })),
    RegenerateRequested: ($, { messageId }) => $.emit(MessageListEvents.RegenerateRequested({ messageId })),
    ForkRequested: ($, { messageId }) => $.emit(MessageListEvents.ForkRequested({ messageId })),
    QuoteRequested: ($, { messageId, text }) => $.emit(MessageListEvents.QuoteRequested({ messageId, text })),
    SelectedBranch: ($, { leafId }) => $.emit(MessageListEvents.SelectedBranch({ leafId })),
    DiscardRequested: ($, { commandId }) => $.emit(MessageListEvents.DiscardRequested({ commandId }))
  },
  view: (h) => {
    const { rows, fullRows, headingShift } = h.props
    const firstFull = Math.max(0, rows.length - fullRows)

    const stub = (row: Row) =>
      h.div
        .key(row.messageId)
        .attrs({ "data-stub": "true", "aria-label": `Earlier message from ${authorName(row.author)}` })
        .children(
          headingsOf(row).map((heading, index) =>
            h.div
              .key(`heading-${index}`)
              .attrs({ role: "heading", "aria-level": String(shifted(heading.level, headingShift)) })
              .children(heading.text)
          )
        )

    const delivery = (unsent: Unsent) =>
      h.p.key(`delivery-${unsent.commandId}`).children(
        deliveryText(unsent),
        " ",
        h.button
          .attrs({ type: "button" })
          .on("click", MessageListMessage.DiscardRequested({ commandId: unsent.commandId }))
          .children("Discard unsent message")
      )

    const full = (row: Row) =>
      h.div.key(row.messageId).children(
        MessageShell(h, {
          key: `shell-${row.messageId}`,
          props: {
            messageId: row.messageId,
            author: row.author,
            content: row.content,
            ...(row.lang === undefined ? {} : { lang: row.lang }),
            streaming: row.streaming,
            headingShift
          }
        }),
        row.position === null
          ? null
          : BranchNav(h, {
              key: `versions-${row.messageId}`,
              props: row.position,
              onEmit: { SelectedBranch: ({ leafId }) => MessageListMessage.SelectedBranch({ leafId }) }
            }),
        row.unsent === null ? null : delivery(row.unsent),
        hasActions(row)
          ? MessageActions(h, {
              key: `actions-${row.messageId}`,
              props: {
                messageId: row.messageId,
                text: row.text,
                canEdit: row.canEdit,
                canRegenerate: row.canRegenerate,
                canFork: true
              },
              onEmit: {
                EditRequested: ({ messageId }) => MessageListMessage.EditRequested({ messageId }),
                RegenerateRequested: ({ messageId }) => MessageListMessage.RegenerateRequested({ messageId }),
                ForkRequested: ({ messageId }) => MessageListMessage.ForkRequested({ messageId }),
                QuoteRequested: ({ messageId, text }) => MessageListMessage.QuoteRequested({ messageId, text })
              }
            })
          : null
      )

    return h.div
      .attrs({
        role: "feed",
        "aria-label": "Conversation",
        "aria-busy": rows.some((row) => row.streaming) ? "true" : "false"
      })
      .children(rows.map((row, index) => (index < firstFull ? stub(row) : full(row))))
  }
})
