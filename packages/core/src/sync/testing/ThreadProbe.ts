import { Schema, String } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { TextPart } from "../../protocol/MessagePart.ts"
import { afterActiveLeaf } from "../../protocol/Rpcs.ts"
import { ThreadId } from "../../protocol/ThreadId.ts"
import { Intent } from "../Intent.ts"
import { ThreadOwner, ThreadOwnerMessage } from "../ThreadOwner.ts"
import * as ThreadSession from "../ThreadSession.ts"
import * as ThreadView from "../ThreadView.ts"

export const ThreadProbeMessage = UiSchema.TaggedEnum({
  Typed: { draft: Schema.String },
  Submitted: {}
})

const isText = Schema.is(TextPart)

const wordsOf = (parts: ReadonlyArray<unknown>): string =>
  parts
    .filter(isText)
    .map((part) => part.text)
    .join(" ")

const pendingNote = (rejection: string | null): string => (rejection === null ? "sending" : `refused: ${rejection}`)

const said = (words: string) =>
  Intent.cases.Send.make({ parts: [{ type: "text", text: words }], mode: "queue", parent: afterActiveLeaf })

const describeRow = (row: ThreadView.Row): string =>
  ThreadView.Row.match(row, {
    Settled: ({ entry }) => wordsOf(entry.message.parts),
    Previewing: ({ preview }) => `${wordsOf(preview.parts)} (streaming)`,
    Pending: ({ parts, rejection }) => `${wordsOf(parts)} (${pendingNote(rejection)})`
  })

export const ThreadProbe = Html.component({
  name: "ThreadProbe",
  props: Schema.Struct({ threadId: ThreadId }),
  model: Schema.Struct({ draft: Schema.String }),
  message: ThreadProbeMessage,
  reads: { thread: ThreadOwner }
}).make({
  init: () => ({ draft: "" }),
  update: {
    Typed: ($, { draft }) => $.evolve({ draft: () => draft }),
    Submitted: ($) =>
      String.isEmpty(String.trim($.model.draft))
        ? $.model
        : $.set({ draft: "" }).send(ThreadOwner, ThreadOwnerMessage.Intended({ intent: said($.model.draft) }))
  },
  view: (h, model) =>
    h.main(
      h.p.attrs({ role: "status", "aria-label": "Connection" }).children(h.reads.thread.connection._tag),
      h.ol
        .attr("aria-label", "Transcript")
        .children(
          ...ThreadSession.rows(h.reads.thread).map((row) =>
            h.li.key(ThreadView.messageIdOf(row)).children(describeRow(row))
          )
        ),
      h.form.on("submit", ThreadProbeMessage.Submitted()).children(
        h.label.attr("for", "draft").children("Message"),
        h.input
          .attrs({ id: "draft", name: "draft" })
          .value(model.draft)
          .on("input", ({ value }) => ThreadProbeMessage.Typed({ draft: value })),
        h.button.attr("type", "submit").children("Send")
      )
    )
})

export const ThreadProbeApp = Component.provide(ThreadProbe, [
  { provider: ThreadOwner, props: (props) => ({ threadId: props.threadId }) }
])
