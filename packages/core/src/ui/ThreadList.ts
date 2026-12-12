import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ArchiveState, isUnread, ListAction, ThreadSummary } from "../protocol/ThreadList.ts"
import { PersistentThreadId, ThreadId } from "../protocol/ThreadId.ts"
import { Ghost } from "./ThreadDirectory.ts"

export const ThreadListProps = Schema.Struct({
  threads: Schema.Array(ThreadSummary),
  ghosts: Schema.Array(Ghost),
  selected: Schema.NullOr(ThreadId)
})

export const ThreadListMessage = UiSchema.TaggedEnum({
  ClickedThread: { threadId: ThreadId },
  ClickedNew: { ghost: Schema.Boolean },
  ClickedListAction: { threadId: PersistentThreadId, action: ListAction }
})

export const ThreadListEvents = UiSchema.TaggedEnum({
  ThreadSelected: { threadId: ThreadId },
  NewThreadRequested: { ghost: Schema.Boolean },
  ListActionRequested: { threadId: PersistentThreadId, action: ListAction }
})

const runningText: Partial<Record<typeof ThreadSummary.Type.runStatus, string>> = {
  Running: "Replying",
  AwaitingInput: "Waiting for you",
  Failed: "Failed"
}

export const badgesOf = (summary: ThreadSummary): ReadonlyArray<string> => [
  ...(isUnread(summary) ? ["Unread"] : []),
  ...(summary.needsYou > 0 ? [`Needs you (${summary.needsYou})`] : []),
  ...Option.toArray(Option.fromUndefinedOr(runningText[summary.runStatus])),
  ...(summary.pinned ? ["Pinned"] : []),
  ...(ArchiveState.guards.Active(summary.archived) ? [] : ["Archived"])
]

export const ThreadList = Html.component({
  name: "ThreadList",
  props: ThreadListProps,
  model: Schema.Struct({}),
  message: ThreadListMessage,
  events: ThreadListEvents
}).make({
  init: () => ({}),
  update: {
    ClickedThread: ($, { threadId }) => $.emit(ThreadListEvents.ThreadSelected({ threadId })),
    ClickedNew: ($, { ghost }) => $.emit(ThreadListEvents.NewThreadRequested({ ghost })),
    ClickedListAction: ($, { threadId, action }) => $.emit(ThreadListEvents.ListActionRequested({ threadId, action }))
  },
  view: (h) => {
    const { threads, ghosts, selected } = h.props
    const open = (entry: {
      readonly threadId: ThreadId
      readonly title: string
      readonly badges: ReadonlyArray<string>
    }) =>
      h.button
        .attrs({ type: "button", "aria-current": entry.threadId === selected ? "page" : undefined })
        .on("click", ThreadListMessage.ClickedThread({ threadId: entry.threadId }))
        .children(entry.title, ...entry.badges.map((badge) => h.span.children(` · ${badge}`)))
    const action = (request: {
      readonly threadId: PersistentThreadId
      readonly label: string
      readonly action: ListAction
    }) =>
      h.button
        .attrs({ type: "button", "aria-label": request.label })
        .on("click", ThreadListMessage.ClickedListAction({ threadId: request.threadId, action: request.action }))
        .children(request.label)

    return h.nav.attr("aria-label", "Threads").children(
      h.button
        .attr("type", "button")
        .on("click", ThreadListMessage.ClickedNew({ ghost: false }))
        .children("New thread"),
      h.button
        .attr("type", "button")
        .on("click", ThreadListMessage.ClickedNew({ ghost: true }))
        .children("New private thread"),
      h.ul.children(
        ghosts.map((ghost) =>
          h.li
            .key(ghost.id)
            .attr("data-ghost", "true")
            .children(open({ threadId: ghost.id, title: ghost.title, badges: ["Private, not saved"] }))
        ),
        threads.map((summary) =>
          h.li.key(summary.id).children(
            open({ threadId: summary.id, title: summary.title, badges: badgesOf(summary) }),
            action({
              threadId: summary.id,
              label: summary.pinned ? `Unpin ${summary.title}` : `Pin ${summary.title}`,
              action: ListAction.cases.Pin.make({ pinned: !summary.pinned })
            }),
            ArchiveState.guards.Active(summary.archived)
              ? action({
                  threadId: summary.id,
                  label: `Archive ${summary.title}`,
                  action: ListAction.cases.Archive.make({ until: null })
                })
              : action({
                  threadId: summary.id,
                  label: `Unarchive ${summary.title}`,
                  action: ListAction.cases.Unarchive.make({})
                })
          )
        )
      )
    )
  }
})
