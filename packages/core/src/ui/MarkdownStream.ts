import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { MarkdownBlock, plainPresentation, Presentation } from "./MarkdownBlock.ts"
import { advance, start, StreamState } from "./MarkdownStreamState.ts"

export const MarkdownStreamProps = Schema.Struct({
  source: Schema.String,
  complete: Schema.Boolean,
  remoteImages: Schema.optionalKey(Presentation.fields.remoteImages),
  headingShift: Schema.optionalKey(Presentation.fields.headingShift)
})

export const MarkdownStreamMessage = UiSchema.TaggedEnum({
  ChangedSource: { source: Schema.String, complete: Schema.Boolean }
})

export const MarkdownStream = Html.component({
  name: "MarkdownStream",
  props: MarkdownStreamProps,
  model: StreamState,
  message: MarkdownStreamMessage
}).make({
  init: ($) => start($.props),
  onPropsChange: ({ source, complete }) => MarkdownStreamMessage.ChangedSource({ source, complete }),
  update: {
    ChangedSource: ($, source) => advance($.model, source)
  },
  view: (h, model) => {
    const remoteImages = h.props.remoteImages ?? plainPresentation.remoteImages
    const headingShift = h.props.headingShift ?? plainPresentation.headingShift

    return h.div.attr("aria-busy", h.props.complete ? "false" : "true").children(
      model.settled.map((chunk, index) =>
        MarkdownBlock(h, { key: `block-${index}`, props: { chunk, streaming: false, remoteImages, headingShift } })
      ),
      Option.match(model.tail, {
        onNone: () => null,
        onSome: (tail) =>
          MarkdownBlock(h, {
            key: `block-${model.settled.length}`,
            props: { chunk: tail.chunk, streaming: tail.fenceOpen, remoteImages, headingShift }
          })
      })
    )
  }
})
