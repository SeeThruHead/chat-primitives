import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { MessageId } from "../protocol/Ids.ts"
import { Author } from "../protocol/Message.ts"
import { ContentPolicy } from "./ContentPolicy.ts"
import { Presentation } from "./MarkdownBlock.ts"
import { MarkdownStream } from "./MarkdownStream.ts"
import { authorName, ContentPart } from "./MessageContent.ts"
import { ToolCallView } from "./ToolCallCard.ts"

export const MessageShellProps = Schema.Struct({
  messageId: MessageId,
  author: Author,
  content: Schema.Array(ContentPart),
  lang: Schema.optionalKey(Schema.String),
  streaming: Schema.Boolean,
  headingShift: Presentation.fields.headingShift
})

export const MessageShellMessage = UiSchema.TaggedEnum({
  ReadPolicy: { remoteImages: Schema.Boolean }
})

export const ReadContentPolicy = Command.make(
  "ReadContentPolicy",
  {},
  Effect.fnUntraced(function* () {
    const { remoteImages } = yield* ContentPolicy

    return MessageShellMessage.ReadPolicy({ remoteImages })
  })
)

const ShellModel = Schema.Struct({ remoteImages: Schema.Boolean })

type ShellModel = typeof ShellModel.Type

export const MessageShell = Html.component({
  name: "MessageShell",
  props: MessageShellProps,
  model: ShellModel,
  message: MessageShellMessage
}).make({
  init: ($) => $.set({ remoteImages: false }).run(ReadContentPolicy.make()),
  update: {
    ReadPolicy: (_, { remoteImages }): ShellModel => ({ remoteImages })
  },
  view: (h, model) => {
    const { streaming, headingShift } = h.props
    const piece = (part: ContentPart, index: number) =>
      ContentPart.match(part, {
        Text: ({ text }) =>
          MarkdownStream(h, {
            key: `text-${index}`,
            props: { source: text, complete: !streaming, remoteImages: model.remoteImages, headingShift }
          }),
        Reasoning: ({ text, redacted }) =>
          h.details.children(
            h.summary.children(redacted ? "Reasoning hidden" : "Reasoning"),
            h.p.style({ whiteSpace: "pre-wrap" }).children(redacted ? "" : text)
          ),
        Tool: ({ call }) =>
          ToolCallView.render(h, {
            key: `tool-${call.toolCallId}`,
            props: call,
            fallback: () => ToolCallView.fallback(h, call)
          }),
        Notice: ({ kind, text }) => h.p.attr("data-notice", kind).children(text),
        Attachment: ({ name }) => h.p.children(`Attachment: ${name}`),
        Quote: ({ text }) => h.blockquote.children(text)
      })

    return h.article
      .attrs({
        "aria-label": `Message from ${authorName(h.props.author)}`,
        "aria-busy": streaming ? "true" : "false",
        lang: h.props.lang,
        "data-message-id": h.props.messageId
      })
      .children(h.props.content.map(piece))
  }
})
