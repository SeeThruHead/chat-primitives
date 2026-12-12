import { Effect, Layer, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { PersistentThreadId, ThreadId } from "../protocol/ThreadId.ts"
import * as ThreadIds from "../protocol/ThreadId.ts"
import { DraftStore } from "./DraftStore.ts"

export const Attachment = Schema.Struct({ id: Schema.String, name: Schema.String })

export const WhileRunning = Schema.Literals(["queue", "steer"])

export const SendMode = Schema.Literals(["send", "queue", "steer"])

export const ComposerProps = Schema.Struct({
  threadId: ThreadId,
  running: Schema.Boolean,
  attachments: Schema.Array(Attachment)
})

export type ComposerProps = typeof ComposerProps.Type

export const ComposerMessage = UiSchema.TaggedEnum({
  LoadedDraft: { text: Schema.String },
  Typed: { text: Schema.String },
  Submitted: {},
  ChoseMode: { mode: WhileRunning },
  ClickedAttach: {},
  ClickedRemove: { id: Schema.String }
})

export const ComposerEvents = UiSchema.TaggedEnum({
  Sent: { text: Schema.String, mode: SendMode, attachments: Schema.Array(Attachment) },
  AttachRequested: {},
  AttachmentRemoved: { id: Schema.String }
})

export class LoadDraft extends Command.Service<LoadDraft>()("chat-primitives/ui/LoadDraft", {
  args: { threadId: PersistentThreadId },
  success: ComposerMessage
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const drafts = yield* DraftStore

      return ({ threadId }) => Effect.map(drafts.load(threadId), (text) => ComposerMessage.LoadedDraft({ text }))
    })
  )
}

export class SaveDraft extends Command.Service<SaveDraft>()("chat-primitives/ui/SaveDraft", {
  args: { threadId: PersistentThreadId, text: Schema.String }
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const drafts = yield* DraftStore

      return drafts.save
    })
  )
}

export const draftsLayer = Layer.mergeAll(LoadDraft.layer, SaveDraft.layer)

export const draftsLayerMemory = draftsLayer.pipe(Layer.provide(DraftStore.layerMemory))

const sendLabel = (mode: typeof WhileRunning.Type): string => (mode === "steer" ? "Steer" : "Queue")

const isPlainEnter = (key: { readonly key: string; readonly shift: boolean }): boolean =>
  key.key === "Enter" && !key.shift

export const submitsOnKey = (key: {
  readonly key: string
  readonly shift: boolean
  readonly composing: boolean
}): boolean => isPlainEnter(key) && !key.composing

const ComposerModel = Schema.Struct({ draft: Schema.String, mode: WhileRunning })

type ComposerModel = typeof ComposerModel.Type

const persisted = (threadId: ThreadId): threadId is PersistentThreadId => !ThreadIds.isGhost(threadId)

const saving = (threadId: ThreadId, text: string) => (persisted(threadId) ? [SaveDraft.make({ threadId, text })] : [])

const hasSomethingToSend = (model: ComposerModel, props: ComposerProps): boolean =>
  model.draft.trim() !== "" || props.attachments.length > 0

export const sendModeOf = (running: boolean, chosen: typeof WhileRunning.Type): typeof SendMode.Type =>
  running ? chosen : "send"

export const Composer = Html.component({
  name: "Composer",
  props: ComposerProps,
  model: ComposerModel,
  message: ComposerMessage,
  events: ComposerEvents
}).make({
  init: ($) => {
    const start = $.set({ draft: "", mode: "queue" })
    const threadId = $.props.threadId

    return persisted(threadId) ? start.run(LoadDraft.make({ threadId })) : start
  },
  update: {
    LoadedDraft: ($, { text }) => ($.model.draft === "" ? { ...$.model, draft: text } : $.model),
    Typed: ($, { text }) => $.set({ ...$.model, draft: text }).run(...saving($.props.threadId, text)),
    Submitted: ($) => {
      if (!hasSomethingToSend($.model, $.props)) return $.model

      return $.set({ ...$.model, draft: "" })
        .emit(
          ComposerEvents.Sent({
            text: $.model.draft.trim(),
            mode: sendModeOf($.props.running, $.model.mode),
            attachments: $.props.attachments
          })
        )
        .run(...saving($.props.threadId, ""))
    },
    ChoseMode: ($, { mode }) => ({ ...$.model, mode }),
    ClickedAttach: ($) => $.emit(ComposerEvents.AttachRequested()),
    ClickedRemove: ($, { id }) => $.emit(ComposerEvents.AttachmentRemoved({ id }))
  },
  view: (h, model) => {
    const { running, attachments } = h.props
    const modeChoice = (mode: typeof WhileRunning.Type, label: string) =>
      h.label.children(
        h.input
          .attrs({ type: "radio", name: "while-running" })
          .checked(model.mode === mode)
          .on("click", ComposerMessage.ChoseMode({ mode })),
        ` ${label}`
      )

    return h.form
      .attrs({ "aria-label": "Message composer" })
      .on("submit", ComposerMessage.Submitted())
      .children(
        h.ul.attr("aria-label", "Attachments").children(
          attachments.map((attachment) =>
            h.li.key(attachment.id).children(
              attachment.name,
              h.button
                .attrs({ type: "button", "aria-label": `Remove ${attachment.name}` })
                .on("click", ComposerMessage.ClickedRemove({ id: attachment.id }))
                .children("×")
            )
          )
        ),
        h.textarea
          .attrs({ "aria-label": "Message", rows: "3" })
          .value(model.draft)
          .on("input", ({ value }) => ComposerMessage.Typed({ text: value }))
          .on("keydown", (key) => (submitsOnKey(key) ? ComposerMessage.Submitted() : undefined), {
            preventDefault: true
          }),
        h.button.attr("type", "button").on("click", ComposerMessage.ClickedAttach()).children("Attach"),
        running
          ? h.fieldset.children(
              h.legend.children("While a reply is running"),
              modeChoice("queue", "Queue after it"),
              modeChoice("steer", "Steer it now")
            )
          : null,
        h.button
          .attr("type", "submit")
          .disabled(!hasSomethingToSend(model, h.props))
          .children(running ? sendLabel(model.mode) : "Send")
      )
  }
})
