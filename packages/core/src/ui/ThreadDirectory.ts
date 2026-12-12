import { Array, DateTime, HashMap, Order, Schema } from "effect"
import { dual } from "effect/Function"
import { ListCursor } from "../protocol/Ids.ts"
import { ArchiveState, ThreadListItem, ThreadSummary } from "../protocol/ThreadList.ts"
import { GhostThreadId, PersistentThreadId } from "../protocol/ThreadId.ts"

export const Directory = Schema.Struct({
  summaries: Schema.HashMap(PersistentThreadId, ThreadSummary),
  cursor: Schema.NullOr(ListCursor)
})

export type Directory = typeof Directory.Type

export const empty: Directory = { summaries: HashMap.empty(), cursor: null }

export const apply: {
  (item: typeof ThreadListItem.Type): (directory: Directory) => Directory
  (directory: Directory, item: typeof ThreadListItem.Type): Directory
} = dual(2, (directory: Directory, item: typeof ThreadListItem.Type): Directory =>
  ThreadListItem.match(item, {
    ThreadUpserted: ({ cursor, summary }) => ({
      summaries: HashMap.set(directory.summaries, summary.id, summary),
      cursor
    }),
    ThreadRemoved: ({ cursor, threadId }) => ({ summaries: HashMap.remove(directory.summaries, threadId), cursor })
  })
)

export const replay = (items: ReadonlyArray<typeof ThreadListItem.Type>): Directory => Array.reduce(items, empty, apply)

export const Ghost = Schema.Struct({ id: GhostThreadId, title: Schema.String })

export type Ghost = typeof Ghost.Type

const pinnedFirst = Order.mapInput(Order.Boolean, (summary: ThreadSummary) => !summary.pinned)

const newestFirst = Order.flip(Order.mapInput(DateTime.Order, (summary: ThreadSummary) => summary.lastActivityAt))

export const listOrder: Order.Order<ThreadSummary> = Order.combine(pinnedFirst, newestFirst)

export const shown = (directory: Directory, showArchived: boolean): ReadonlyArray<ThreadSummary> =>
  Array.sort(
    Array.fromIterable(HashMap.values(directory.summaries)).filter(
      (summary) => showArchived || ArchiveState.guards.Active(summary.archived)
    ),
    listOrder
  )
