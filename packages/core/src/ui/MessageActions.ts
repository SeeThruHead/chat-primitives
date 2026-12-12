import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { MessageId } from "../protocol/Ids.ts"
import { Clipboard } from "./Clipboard.ts"

export const MessageActionsProps = Schema.Struct({
  messageId: MessageId,
  text: Schema.String,
  canEdit: Schema.Boolean,
  canRegenerate: Schema.Boolean,
  canFork: Schema.Boolean
})

export const MessageActionsMessage = UiSchema.TaggedEnum({
  ClickedCopy: {},
  Copied: { ok: Schema.Boolean },
  ClickedEdit: {},
  ClickedRegenerate: {},
  ClickedFork: {},
  ClickedQuote: {}
})

export const MessageActionsEvents = UiSchema.TaggedEnum({
  EditRequested: { messageId: MessageId },
  RegenerateRequested: { messageId: MessageId },
  ForkRequested: { messageId: MessageId },
  QuoteRequested: { messageId: MessageId, text: Schema.String }
})

export const CopyState = Schema.Literals(["idle", "copied", "refused"])

export class CopyText extends Command.Service<CopyText>()("chat-primitives/ui/CopyText", {
  args: { text: Schema.String },
  success: MessageActionsMessage
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const clipboard = yield* Clipboard

      return ({ text }) =>
        clipboard.write(text).pipe(
          Effect.match({
            onSuccess: () => MessageActionsMessage.Copied({ ok: true }),
            onFailure: () => MessageActionsMessage.Copied({ ok: false })
          })
        )
    })
  )
}

const copyLabel = (state: typeof CopyState.Type): string =>
  ({ idle: "Copy", copied: "Copied", refused: "Copy failed" })[state]

export const MessageActions = Html.component({
  name: "MessageActions",
  props: MessageActionsProps,
  model: Schema.Struct({ copy: CopyState }),
  message: MessageActionsMessage,
  events: MessageActionsEvents
}).make({
  init: () => ({ copy: "idle" }),
  update: {
    ClickedCopy: ($) => $.run(CopyText.make({ text: $.props.text })),
    Copied: (_, { ok }) => ({ copy: ok ? "copied" : "refused" }),
    ClickedEdit: ($) => $.emit(MessageActionsEvents.EditRequested({ messageId: $.props.messageId })),
    ClickedRegenerate: ($) => $.emit(MessageActionsEvents.RegenerateRequested({ messageId: $.props.messageId })),
    ClickedFork: ($) => $.emit(MessageActionsEvents.ForkRequested({ messageId: $.props.messageId })),
    ClickedQuote: ($) =>
      $.emit(MessageActionsEvents.QuoteRequested({ messageId: $.props.messageId, text: $.props.text }))
  },
  view: (h, model) => {
    const action = (label: string, message: typeof MessageActionsMessage.Type) =>
      h.button.attr("type", "button").on("click", message).children(label)

    return h.div
      .attrs({ role: "group", "aria-label": "Message actions" })
      .children(
        action(copyLabel(model.copy), MessageActionsMessage.ClickedCopy()),
        action("Quote", MessageActionsMessage.ClickedQuote()),
        h.props.canEdit && action("Edit", MessageActionsMessage.ClickedEdit()),
        h.props.canRegenerate && action("Regenerate", MessageActionsMessage.ClickedRegenerate()),
        h.props.canFork && action("Fork", MessageActionsMessage.ClickedFork())
      )
  }
})
