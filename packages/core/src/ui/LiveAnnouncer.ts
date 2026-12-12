import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

export const LiveAnnouncerMessage = UiSchema.TaggedEnum({
  Announced: { phrase: Schema.String }
})

export const Announcement = Schema.Struct({ phrase: Schema.String, spoken: Schema.Int })

export type Announcement = typeof Announcement.Type

export const LiveAnnouncer = Html.component({
  name: "LiveAnnouncer",
  model: Announcement,
  message: LiveAnnouncerMessage,
  shares: {
    value: ({ model }) => model,
    receives: ["Announced"]
  }
}).make({
  init: () => ({ phrase: "", spoken: 0 }),
  update: {
    Announced: ($, { phrase }) => ({ phrase, spoken: $.model.spoken + 1 })
  }
})

export const LiveRegion = Html.component({
  name: "LiveRegion",
  model: Schema.Null,
  message: Schema.Never,
  reads: { announcer: LiveAnnouncer }
}).make({
  init: () => null,
  update: {},
  view: (h) =>
    h.div
      .attrs({ role: "status", "aria-live": "polite", "aria-atomic": "true" })
      .children(h.p.key(`spoken-${h.reads.announcer.spoken}`).children(h.reads.announcer.phrase))
})
