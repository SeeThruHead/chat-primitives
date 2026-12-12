import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { MessageId } from "../protocol/Ids.ts"
import { BranchPosition } from "./Branches.ts"

export const BranchNavMessage = UiSchema.TaggedEnum({
  ClickedBranch: { leafId: MessageId }
})

export const BranchNavEvents = UiSchema.TaggedEnum({
  SelectedBranch: { leafId: MessageId }
})

export const BranchNav = Html.component({
  name: "BranchNav",
  props: BranchPosition,
  model: Schema.Null,
  message: BranchNavMessage,
  events: BranchNavEvents
}).make({
  init: () => null,
  update: {
    ClickedBranch: ($, { leafId }) => $.emit(BranchNavEvents.SelectedBranch({ leafId }))
  },
  view: (h) => {
    const button = (label: string, leafId: MessageId | null) =>
      leafId === null
        ? h.button.attrs({ type: "button", "aria-label": label }).disabled(true)
        : h.button
            .attrs({ type: "button", "aria-label": label })
            .on("click", BranchNavMessage.ClickedBranch({ leafId }))

    return h.props.count < 2
      ? h.div
      : h.div
          .attrs({ role: "group", "aria-label": "Versions" })
          .children(
            button("Previous version", h.props.previous).children("‹"),
            h.span.children(`${h.props.index} of ${h.props.count}`),
            button("Next version", h.props.next).children("›")
          )
  }
})
