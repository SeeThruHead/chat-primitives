import { Array, Option, Record, Schema } from "effect"
import { dual } from "effect/Function"
import type { CommandId } from "../protocol/Ids.ts"
import { ToolCallId } from "../protocol/Ids.ts"
import { type ThreadEvent, ThreadEventBody, ThreadSignalBody, ThreadStreamItem } from "../protocol/ThreadEvent.ts"
import type { ThreadId } from "../protocol/ThreadId.ts"
import * as ThreadState from "../protocol/ThreadState.ts"
import * as Connection from "./Connection.ts"
import * as Outbox from "./Outbox.ts"
import { FeedItem } from "./ThreadFeed.ts"
import * as ThreadView from "./ThreadView.ts"

export const ToolProgress = ThreadSignalBody.cases.ToolProgress

export const Activity = ThreadSignalBody.cases.Status.fields.phase

export const ThreadSession = Schema.Struct({
  thread: ThreadState.ThreadState,
  outbox: Outbox.Outbox,
  connection: Connection.Connection,
  activity: Schema.NullOr(Activity),
  progress: Schema.Record(ToolCallId, ToolProgress)
})

export type ThreadSession = typeof ThreadSession.Type

export type Received = { readonly session: ThreadSession; readonly confirmed: ReadonlyArray<CommandId> }

export type Restored = { readonly session: ThreadSession; readonly toDeliver: ReadonlyArray<Outbox.OutboxEntry> }

export const make = (threadId: ThreadId): ThreadSession => ({
  thread: ThreadState.empty(threadId),
  outbox: Outbox.empty,
  connection: Connection.initial,
  activity: null,
  progress: {}
})

const confirmedBy = (session: ThreadSession, event: ThreadEvent): ReadonlyArray<CommandId> =>
  event.commandId !== null && Outbox.has(session.outbox, event.commandId) ? [event.commandId] : []

const settleOutbox = (outbox: Outbox.Outbox, confirmed: ReadonlyArray<CommandId>): Outbox.Outbox =>
  Array.reduce(confirmed, outbox, (current, commandId) =>
    Outbox.apply(current, Outbox.OutboxEvent.cases.Confirmed.make({ commandId }))
  )

const afterTurn = (session: ThreadSession, event: ThreadEvent): ThreadSession =>
  ThreadEventBody.guards.TurnEnded(event.body) ? { ...session, activity: null, progress: {} } : session

const applyEvent = (session: ThreadSession, event: ThreadEvent): Received => {
  const confirmed = confirmedBy(session, event)
  const advanced = afterTurn({ ...session, thread: ThreadState.apply(session.thread, event) }, event)

  return { session: { ...advanced, outbox: settleOutbox(advanced.outbox, confirmed) }, confirmed }
}

const applySignal = (session: ThreadSession, body: typeof ThreadSignalBody.Type): ThreadSession =>
  ThreadSignalBody.match(body, {
    Status: ({ phase }) => ({ ...session, activity: phase }),
    ToolProgress: (progress) => ({ ...session, progress: Record.set(session.progress, progress.toolCallId, progress) }),
    Retrying: () => session,
    RateLimited: () => session,
    TaskProgress: () => session,
    ThinkingTokens: () => session
  })

const unchanged = (session: ThreadSession): Received => ({ session, confirmed: [] })

const applyStreamItem = (session: ThreadSession, item: ThreadStreamItem): Received =>
  ThreadStreamItem.match(item, {
    Event: (event) => applyEvent(session, event),
    Signal: (signal) => unchanged(applySignal(session, signal.body))
  })

const applyFeed = (session: ThreadSession, item: FeedItem): Received =>
  FeedItem.match(item, {
    Received: ({ item: streamed }) => applyStreamItem(session, streamed),
    Resynced: ({ snapshot }) => unchanged({ ...session, thread: snapshot }),
    Opened: () => unchanged(session),
    Resyncing: () => unchanged(session),
    Lost: () => unchanged(session),
    Missing: () => unchanged(session)
  })

export const receive: {
  (item: FeedItem): (session: ThreadSession) => Received
  (session: ThreadSession, item: FeedItem): Received
} = dual(2, (session: ThreadSession, item: FeedItem): Received => {
  const received = applyFeed(session, item)

  return {
    ...received,
    session: { ...received.session, connection: Connection.apply(received.session.connection, item) }
  }
})

export const record: {
  (event: Outbox.OutboxEvent): (session: ThreadSession) => ThreadSession
  (session: ThreadSession, event: Outbox.OutboxEvent): ThreadSession
} = dual(2, (session: ThreadSession, event: Outbox.OutboxEvent): ThreadSession => ({
  ...session,
  outbox: Outbox.apply(session.outbox, event)
}))

const isNewTo =
  (session: ThreadSession) =>
  (entry: Outbox.OutboxEntry): boolean =>
    !Outbox.has(session.outbox, Outbox.commandIdOf(entry))

export const restore: {
  (stored: Outbox.Outbox): (session: ThreadSession) => Restored
  (session: ThreadSession, stored: Outbox.Outbox): Restored
} = dual(2, (session: ThreadSession, stored: Outbox.Outbox): Restored => {
  const arriving = stored.entries.filter(isNewTo(session))

  return {
    session: Array.reduce(arriving, session, (current, entry) =>
      record(current, Outbox.OutboxEvent.cases.Enqueued.make({ entry }))
    ),
    toDeliver: arriving.filter(Outbox.isAwaitingDelivery)
  }
})

export const rows = (session: ThreadSession): ReadonlyArray<ThreadView.Row> =>
  ThreadView.overlay(session.thread, session.outbox)

export const queue = (session: ThreadSession): ReadonlyArray<ThreadView.QueueRow> =>
  ThreadView.queue(session.thread, session.outbox)

export const progressOf: {
  (toolCallId: ToolCallId): (session: ThreadSession) => Option.Option<typeof ToolProgress.Type>
  (session: ThreadSession, toolCallId: ToolCallId): Option.Option<typeof ToolProgress.Type>
} = dual(2, (session: ThreadSession, toolCallId: ToolCallId): Option.Option<typeof ToolProgress.Type> =>
  Record.get(session.progress, toolCallId)
)
