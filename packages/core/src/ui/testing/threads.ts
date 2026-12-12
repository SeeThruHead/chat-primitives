import { DateTime } from "effect"
import { ListCursor, Sequence } from "../../protocol/Ids.ts"
import { ArchiveState, ThreadListItem, type ThreadSummary } from "../../protocol/ThreadList.ts"
import { GhostThreadId, PersistentThreadId } from "../../protocol/ThreadId.ts"
import { Retention } from "../../protocol/ThreadMeta.ts"
import * as Usage from "../../protocol/Usage.ts"
import type { Ghost } from "../ThreadDirectory.ts"

export const summary = (input: {
  readonly id: string
  readonly title: string
  readonly minute: number
  readonly overrides?: Partial<ThreadSummary>
}): ThreadSummary => ({
  id: PersistentThreadId.make(input.id),
  title: input.title,
  group: [],
  tags: [],
  pinned: false,
  archived: ArchiveState.cases.Active.make({}),
  createdAt: DateTime.makeUnsafe(0),
  lastActivityAt: DateTime.makeUnsafe(input.minute * 60_000),
  head: Sequence.make(1),
  readThrough: Sequence.make(1),
  runStatus: "Idle",
  needsYou: 0,
  forkedFrom: null,
  compareGroup: null,
  processing: null,
  retention: Retention.cases.Indefinite.make({}),
  shares: [],
  usage: Usage.empty,
  cost: [],
  responsible: null,
  ...input.overrides
})

export const budget = summary({
  id: "budget",
  title: "December budget",
  minute: 30,
  overrides: { head: Sequence.make(9), readThrough: Sequence.make(4), needsYou: 1, runStatus: "AwaitingInput" }
})

export const recipes = summary({ id: "recipes", title: "Weeknight recipes", minute: 50 })

export const trip = summary({ id: "trip", title: "Trip plan", minute: 10, overrides: { pinned: true } })

export const oldNotes = summary({
  id: "notes",
  title: "Old notes",
  minute: 5,
  overrides: { archived: ArchiveState.cases.Archived.make({}) }
})

export const privateChat: Ghost = {
  id: GhostThreadId.make("ghost_00000000-0000-4000-8000-000000000002"),
  title: "Private chat"
}

export const upserted = (thread: ThreadSummary, n: number) =>
  ThreadListItem.cases.ThreadUpserted.make({ cursor: ListCursor.make(`c${n}`), summary: thread })
