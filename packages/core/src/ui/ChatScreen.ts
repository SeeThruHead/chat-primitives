import { Option, Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CommandId, MessageId, UserId } from "../protocol/Ids.ts"
import { Author } from "../protocol/Message.ts"
import type { UserPart } from "../protocol/MessagePart.ts"
import { afterActiveLeaf, type SendParent, type SendMode as WireMode } from "../protocol/Rpcs.ts"
import { ThreadId } from "../protocol/ThreadId.ts"
import type * as Connection from "../sync/Connection.ts"
import { Intent } from "../sync/Intent.ts"
import { ThreadOwner, ThreadOwnerMessage } from "../sync/ThreadOwner.ts"
import * as Announcements from "./Announcements.ts"
import * as ApprovalCard from "./ApprovalCard.ts"
import { Composer, ComposerEvents, SendMode } from "./Composer.ts"
import * as EditDraft from "./EditDraft.ts"
import { LiveAnnouncer, LiveAnnouncerMessage, LiveRegion } from "./LiveAnnouncer.ts"
import { defaultFullRows, MessageList } from "./MessageList.ts"
import * as Transcript from "./Transcript.ts"
import * as TurnControls from "./TurnControls.ts"

export const ChatScreenProps = Schema.Struct({ threadId: ThreadId, viewer: UserId })

export const ChatScreenModel = Schema.Struct({ cue: Announcements.Cue, editing: Schema.NullOr(EditDraft.EditDraft) })

export const ChatScreenMessage = UiSchema.TaggedEnum({
  Heard: { cue: Announcements.Cue },
  Asked: { intent: Intent },
  Composed: { text: Schema.String, mode: SendMode },
  Discarded: { commandId: CommandId },
  EditStarted: { messageId: MessageId },
  EditTyped: { text: Schema.String },
  EditSaved: {},
  EditCancelled: {},
  Forked: { messageId: MessageId },
  Quoted: { messageId: MessageId, text: Schema.String }
})

export const ChatScreenEvents = UiSchema.TaggedEnum({
  ForkRequested: { messageId: MessageId },
  QuoteRequested: { messageId: MessageId, text: Schema.String }
})

export const connectionText = (connection: Connection.Connection): string =>
  ({
    Connecting: "Connecting",
    Live: "Connected",
    Offline: "Offline, reconnecting",
    Resyncing: "Catching up",
    Missing: "This thread no longer exists"
  })[connection._tag]

type WireSendMode = typeof WireMode.Type

const said = (text: string): readonly [UserPart] => [{ type: "text", text }]

const wireModeOf = (mode: typeof SendMode.Type): WireSendMode => (mode === "steer" ? "steer" : "queue")

const intendSend = ({
  text,
  mode,
  parent
}: {
  readonly text: string
  readonly mode: WireSendMode
  readonly parent: SendParent
}) => ThreadOwnerMessage.Intended({ intent: Intent.cases.Send.make({ parts: said(text), mode, parent }) })

const asked = (intent: Intent) => ChatScreenMessage.Asked({ intent })

const composed = (event: typeof ComposerEvents.Type) =>
  ComposerEvents.guards.Sent(event) ? ChatScreenMessage.Composed({ text: event.text, mode: event.mode }) : undefined

export const ChatScreen = Html.component({
  name: "ChatScreen",
  props: ChatScreenProps,
  model: ChatScreenModel,
  message: ChatScreenMessage,
  events: ChatScreenEvents,
  reads: {
    session: {
      provider: ThreadOwner,
      onChange: (session) => ChatScreenMessage.Heard({ cue: Announcements.cueOf(session.thread) })
    },
    announcer: LiveAnnouncer
  }
}).make({
  init: () => ({ cue: Announcements.silence, editing: null }),
  update: {
    Heard: ($, { cue }) =>
      Option.match(Announcements.spoken({ before: $.model.cue, after: cue }), {
        onNone: () => ({ ...$.model, cue }),
        onSome: (phrase) => $.set({ ...$.model, cue }).send(LiveAnnouncer, LiveAnnouncerMessage.Announced({ phrase }))
      }),
    Asked: ($, { intent }) => $.send(ThreadOwner, ThreadOwnerMessage.Intended({ intent })),
    Composed: ($, { text, mode }) =>
      $.send(ThreadOwner, intendSend({ text, mode: wireModeOf(mode), parent: afterActiveLeaf })),
    Discarded: ($, { commandId }) => $.send(ThreadOwner, ThreadOwnerMessage.DiscardedUnsent({ commandId })),
    EditStarted: ($, { messageId }) =>
      Option.match(EditDraft.ofMessage($.reads.session.thread, messageId), {
        onNone: () => $.model,
        onSome: (editing) => ({ ...$.model, editing })
      }),
    EditTyped: ($, { text }) =>
      $.model.editing === null ? $.model : { ...$.model, editing: { ...$.model.editing, text } },
    EditSaved: ($) => {
      const { editing } = $.model
      if (editing === null) return $.model
      if (EditDraft.isBlank(editing)) return $.model

      return $.set({ ...$.model, editing: null }).send(
        ThreadOwner,
        intendSend({ text: editing.text, mode: "queue", parent: editing.parent })
      )
    },
    EditCancelled: ($) => ({ ...$.model, editing: null }),
    Forked: ($, { messageId }) => $.emit(ChatScreenEvents.ForkRequested({ messageId })),
    Quoted: ($, { messageId, text }) => $.emit(ChatScreenEvents.QuoteRequested({ messageId, text }))
  },
  view: (h, model) => {
    const session = h.reads.session
    const turn = TurnControls.propsOf(session.thread)
    const you = Author.cases.Person.make({ userId: h.props.viewer })

    const editForm = (editing: EditDraft.EditDraft) =>
      h.form
        .key(`edit-${editing.messageId}`)
        .attr("aria-label", "Edit message")
        .on("submit", ChatScreenMessage.EditSaved(), { preventDefault: true })
        .children(
          h.label.attr("for", "edited-message").children("Edited message"),
          h.textarea
            .attrs({ id: "edited-message", name: "edited-message" })
            .value(editing.text)
            .on("input", ({ value }) => ChatScreenMessage.EditTyped({ text: value })),
          h.button.attr("type", "submit").children("Save as new version"),
          h.button.attr("type", "button").on("click", ChatScreenMessage.EditCancelled()).children("Cancel")
        )

    return h.main.attr("aria-label", "Chat").children(
      h.p.attrs({ role: "status", "aria-label": "Connection" }).children(connectionText(session.connection)),
      MessageList(h, {
        key: "transcript",
        props: { rows: Transcript.rowsOfSession({ session, you }), fullRows: defaultFullRows, headingShift: 1 },
        onEmit: {
          EditRequested: ({ messageId }) => ChatScreenMessage.EditStarted({ messageId }),
          RegenerateRequested: ({ messageId }) => asked(Intent.cases.Regenerate.make({ messageId })),
          ForkRequested: ({ messageId }) => ChatScreenMessage.Forked({ messageId }),
          QuoteRequested: ({ messageId, text }) => ChatScreenMessage.Quoted({ messageId, text }),
          SelectedBranch: ({ leafId }) => asked(Intent.cases.SelectBranch.make({ leafId })),
          DiscardRequested: ({ commandId }) => ChatScreenMessage.Discarded({ commandId })
        }
      }),
      model.editing === null ? null : editForm(model.editing),
      ...ApprovalCard.propsOf({ requests: session.thread.requests, viewer: h.props.viewer }).map((props) =>
        ApprovalCard.ApprovalCard(h, {
          key: `approval-${props.requestId}`,
          props,
          onEmit: {
            Responded: ({ requestId, response }) => asked(Intent.cases.Respond.make({ requestId, response }))
          }
        })
      ),
      TurnControls.TurnControls(h, {
        key: "turn",
        props: turn,
        onEmit: {
          StopRequested: ({ queue }) => asked(Intent.cases.Stop.make({ queue })),
          ResumeQueueRequested: () => asked(Intent.cases.ResumeQueue.make({})),
          RegenerateRequested: ({ messageId }) => asked(Intent.cases.Regenerate.make({ messageId }))
        }
      }),
      Composer(h, {
        key: "composer",
        props: { threadId: h.props.threadId, running: TurnControls.isTurnOpen(turn.phase), attachments: [] },
        onEmit: composed
      }),
      LiveRegion(h, { key: "announcements" })
    )
  }
})

export const ChatScreenApp = Component.provide(ChatScreen, [
  { provider: ThreadOwner, props: (props) => ({ threadId: props.threadId }) },
  LiveAnnouncer
])
