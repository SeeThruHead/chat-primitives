import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { MarkdownBlock } from "./MarkdownBlock.ts"
import { advance, start, StreamState } from "./MarkdownStreamState.ts"

export const MarkdownStreamProps = Schema.Struct({ source: Schema.String, complete: Schema.Boolean })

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
  onPropsChange: (props) => MarkdownStreamMessage.ChangedSource(props),
  update: {
    ChangedSource: ($, source) => advance($.model, source)
  },
  view: (h, model) =>
    h.div.attr("aria-busy", h.props.complete ? "false" : "true").children(
      model.settled.map((chunk, index) =>
        MarkdownBlock(h, { key: `block-${index}`, props: { chunk, streaming: false } })
      ),
      Option.match(model.tail, {
        onNone: () => null,
        onSome: (tail) =>
          MarkdownBlock(h, {
            key: `block-${model.settled.length}`,
            props: { chunk: tail.chunk, streaming: tail.fenceOpen }
          })
      })
    )
})
