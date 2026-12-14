import { assert, describe, it } from "@effect/vitest"
import { Array, Effect } from "effect"
import { Component } from "effect/ui"
import { Story } from "effect/ui/testing"
import { afterActiveLeaf } from "../protocol/Rpcs.ts"
import type { ThreadEvent } from "../protocol/ThreadEvent.ts"
import * as ReferenceThread from "../protocol/testing/ReferenceThread.ts"
import * as Outbox from "./Outbox.ts"
import { Intent } from "./Intent.ts"
import * as ThreadFeed from "./ThreadFeed.ts"
import { Deliver, Enqueue, RememberOutbox, RestoreOutbox, ThreadOwner, ThreadOwnerMessage } from "./ThreadOwner.ts"
import * as Connection from "./Connection.ts"
import * as ThreadSession from "./ThreadSession.ts"
import * as ThreadView from "./ThreadView.ts"
import { commandIdAt, ghostThreadId, messageIdAt, sendEntry, text, threadId } from "./testing/samples.ts"

const hello = sendEntry({ n: 2, words: "hello" })

const sendHello = Intent.cases.Send.make({ parts: [text("hello")], mode: "queue", parent: afterActiveLeaf })

const settledHello = () => {
  const created = ReferenceThread.newThread(threadId)
  const accepted = ReferenceThread.decide(
    created.state,
    ReferenceThread.personOrigin(commandIdAt(2)),
    ReferenceThread.send({
      id: messageIdAt(2),
      parts: [text("hello")],
      parent: afterActiveLeaf,
      mode: "queue",
      settings: {}
    })
  )

  const [confirming, later] = Array.splitAt(accepted.events.map(received), 1)

  return { earlier: created.events.map(received), confirming, later }
}

const received = (event: ThreadEvent) =>
  ThreadOwnerMessage.ReceivedFeed({ item: ThreadFeed.FeedItem.cases.Received.make({ item: event }) })

const pendingIds = (session: ThreadSession.ThreadSession) =>
  ThreadSession.rows(session).flatMap((row) => (ThreadView.Row.guards.Pending(row) ? [row.messageId] : []))

describe("ThreadOwner", () => {
  it.effect("restores the outbox it saved on this device and delivers what was waiting", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(ThreadOwner, { threadId })

      s.expectExact(RestoreOutbox).resolve(
        RestoreOutbox,
        ThreadOwnerMessage.RestoredOutbox({ outbox: { entries: [hello] } })
      )
      s.expectExact(Deliver)
      assert.deepStrictEqual(s.pending[0]?.command.args, { entry: hello })
      assert.deepStrictEqual(pendingIds(s.model), [messageIdAt(2)])
      s.resolve(Deliver, ThreadOwnerMessage.Delivered({ commandId: commandIdAt(2) }))
      assert.deepStrictEqual(s.model.outbox, Outbox.empty)
    })
  )

  it.effect("follows its thread for as long as it is shown", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(ThreadOwner, { threadId })
      s.resolve(RestoreOutbox, ThreadOwnerMessage.RestoredOutbox({ outbox: Outbox.empty }))

      assert.deepStrictEqual(s.subscriptions, [`thread:"${threadId}"`])
    })
  )

  it.effect("turns a person's intent into a saved command, then delivers it", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(ThreadOwner, { threadId })
      s.resolve(RestoreOutbox, ThreadOwnerMessage.RestoredOutbox({ outbox: Outbox.empty }))

      s.send(ThreadOwnerMessage.Intended({ intent: sendHello })).expectExact(Enqueue)
      assert.deepStrictEqual(s.pending[0]?.command.args, { threadId, intent: sendHello })
      s.resolve(Enqueue, ThreadOwnerMessage.Enqueued({ entry: hello })).expectExact(Deliver)
      assert.deepStrictEqual(pendingIds(s.model), [messageIdAt(2)])
      s.resolve(Deliver, ThreadOwnerMessage.Delivered({ commandId: commandIdAt(2) }))
    })
  )

  it.effect("confirms a command as soon as an event carries its id, and forgets it on the device", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(ThreadOwner, { threadId })
      const { earlier, confirming, later } = settledHello()
      s.resolve(RestoreOutbox, ThreadOwnerMessage.RestoredOutbox({ outbox: { entries: [hello] } }))
      Array.forEach(earlier, (message) => s.send(message))

      Array.forEach(confirming, (message) => s.send(message))
      s.expectExact(Deliver, RememberOutbox)
      assert.deepStrictEqual(s.pending[1]?.command.args, {
        threadId,
        event: Outbox.OutboxEvent.cases.Confirmed.make({ commandId: commandIdAt(2) })
      })
      s.resolve(RememberOutbox, Component.noop)
      Array.forEach(later, (message) => s.send(message))

      assert.deepStrictEqual(s.model.outbox, Outbox.empty)
      assert.deepStrictEqual(
        ThreadSession.rows(s.model).map((row) => row._tag),
        ["Settled"]
      )
      s.resolve(Deliver, ThreadOwnerMessage.Delivered({ commandId: commandIdAt(2) })).expectNone()
    })
  )

  it.effect("keeps a refused message with the reason until the person discards it", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(ThreadOwner, { threadId })
      s.resolve(RestoreOutbox, ThreadOwnerMessage.RestoredOutbox({ outbox: { entries: [hello] } }))
      s.resolve(Deliver, ThreadOwnerMessage.Refused({ commandId: commandIdAt(2), reason: "SendRejected" }))

      assert.deepStrictEqual(
        ThreadSession.rows(s.model).flatMap((row) => (ThreadView.Row.guards.Pending(row) ? [row.rejection] : [])),
        ["SendRejected"]
      )

      s.send(ThreadOwnerMessage.DiscardedUnsent({ commandId: commandIdAt(2) })).expectExact(RememberOutbox)
      assert.deepStrictEqual(s.pending[0]?.command.args, {
        threadId,
        event: Outbox.OutboxEvent.cases.Discarded.make({ commandId: commandIdAt(2) })
      })
      assert.deepStrictEqual(s.model.outbox, Outbox.empty)
      s.resolve(RememberOutbox, Component.noop).expectNone()
    })
  )

  it.effect("keeps a ghost thread's outbox in memory only", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(ThreadOwner, { threadId: ghostThreadId })
      const ghostHello = sendEntry({ n: 3, words: "secret", threadId: ghostThreadId })

      s.expectNone()
      s.send(ThreadOwnerMessage.Intended({ intent: sendHello })).resolve(
        Enqueue,
        ThreadOwnerMessage.Enqueued({ entry: ghostHello })
      )
      s.send(ThreadOwnerMessage.DiscardedUnsent({ commandId: commandIdAt(9) }))
      s.resolve(Deliver, ThreadOwnerMessage.Delivered({ commandId: commandIdAt(3) })).expectNone()
    })
  )

  it.effect("shows the connection the feed reports", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(ThreadOwner, { threadId })
      s.resolve(RestoreOutbox, ThreadOwnerMessage.RestoredOutbox({ outbox: Outbox.empty }))

      s.send(ThreadOwnerMessage.ReceivedFeed({ item: ThreadFeed.FeedItem.cases.Opened.make({}) }))
      assert.isTrue(Connection.isOnline(s.model.connection))
      s.send(
        ThreadOwnerMessage.ReceivedFeed({ item: ThreadFeed.FeedItem.cases.Lost.make({ attempt: 2, reason: "down" }) })
      )
      assert.deepStrictEqual(
        s.model.connection,
        Connection.Connection.cases.Offline.make({ attempt: 2, reason: "down" })
      )
    })
  )
})
