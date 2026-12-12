import { assert, layer } from "@effect/vitest"
import { Array, Effect, Queue, Stream } from "effect"
import { TestClock } from "effect/testing"
import { PersistentThreadId } from "../protocol/ThreadId.ts"
import { ThreadSignal, ThreadSignalBody, ThreadStreamItem } from "../protocol/ThreadEvent.ts"
import * as ThreadState from "../protocol/ThreadState.ts"
import { ContractHarness } from "../protocol/testing/ContractHarness.ts"
import * as ReferenceThread from "../protocol/testing/ReferenceThread.ts"
import { ChatClient } from "./ChatClient.ts"
import * as ThreadFeed from "./ThreadFeed.ts"
import * as ReferenceChat from "./testing/ReferenceChat.ts"
import { commandIdAt, messageIdAt, text, threadId } from "./testing/samples.ts"

const watch = Effect.fn("test.watch")(function* (watched: PersistentThreadId) {
  const items = yield* Queue.unbounded<ThreadFeed.FeedItem>()

  yield* Effect.forkChild(Stream.runForEach(ThreadFeed.follow(watched), (item) => Queue.offer(items, item)))

  return { next: Queue.take(items) }
})

const eventsIn = (items: ReadonlyArray<ThreadFeed.FeedItem>) =>
  items.flatMap((item) =>
    ThreadFeed.FeedItem.guards.Received(item) && ThreadStreamItem.guards.Event(item.item) ? [item.item] : []
  )

const folded = (items: ReadonlyArray<ThreadFeed.FeedItem>) =>
  Array.reduce(items, ThreadState.empty(threadId), (state, item) =>
    ThreadFeed.FeedItem.guards.Resynced(item) ? item.snapshot : ThreadState.replay(state, eventsIn([item]))
  )

const startThread = Effect.gen(function* () {
  const client = yield* ChatClient

  yield* client.createThread({ commandId: commandIdAt(1), threadId })
  yield* client.send({
    commandId: commandIdAt(2),
    threadId,
    messageId: messageIdAt(2),
    parts: [text("hello")],
    mode: "queue",
    settings: {}
  })
})

const takeUntil = (
  next: Effect.Effect<ThreadFeed.FeedItem>,
  done: (item: ThreadFeed.FeedItem) => boolean,
  seen: ReadonlyArray<ThreadFeed.FeedItem> = []
): Effect.Effect<ReadonlyArray<ThreadFeed.FeedItem>> =>
  Effect.flatMap(next, (item) =>
    done(item) ? Effect.succeed([...seen, item]) : takeUntil(next, done, [...seen, item])
  )

const isEventAt = (seq: number) => (item: ThreadFeed.FeedItem) => eventsIn([item]).some((event) => event.seq === seq)

const serverState = Effect.gen(function* () {
  const client = yield* ChatClient

  return yield* client.snapshot({ threadId })
})

const serverHead = Effect.map(serverState, (state) => state.cursor ?? 0)

const caughtUp = (next: Effect.Effect<ThreadFeed.FeedItem>) =>
  Effect.flatMap(serverHead, (head) => takeUntil(next, isEventAt(head)))

layer(ReferenceChat.layer(), { buildPerTest: true })("ThreadFeed.follow", (it) => {
  it.effect("opens, then folds to exactly the server's state", () =>
    Effect.gen(function* () {
      yield* startThread
      const feed = yield* watch(threadId)

      const items = yield* caughtUp(feed.next)
      const server = yield* serverState

      assert.strictEqual(items[0]?._tag, "Opened")
      assert.deepStrictEqual(folded(items), server)
    })
  )

  it.effect("reports the drop, then resumes after the last event it saw without repeating any", () =>
    Effect.gen(function* () {
      const { agent } = yield* ContractHarness
      const network = yield* ReferenceChat.Network
      yield* startThread
      const feed = yield* watch(threadId)
      const before = yield* caughtUp(feed.next)

      yield* network.goOffline
      const lost = yield* feed.next
      yield* agent.streamPreview(threadId, "while you were away")
      yield* network.goOnline
      yield* TestClock.adjust("1 second")
      const after = yield* caughtUp(feed.next)
      const seqs = eventsIn([...before, ...after]).map((event) => event.seq)
      const server = yield* serverState

      assert.deepInclude(lost, { _tag: "Lost", attempt: 1 })
      assert.strictEqual(after[0]?._tag, "Opened")
      assert.deepStrictEqual(seqs, Array.dedupe(seqs))
      assert.deepStrictEqual(folded([...before, ...after]), server)
    })
  )

  it.effect("folds to the same state when a server delivers everything again after a reconnect", () =>
    Effect.gen(function* () {
      const network = yield* ReferenceChat.Network
      yield* startThread
      const feed = yield* watch(threadId)
      const before = yield* caughtUp(feed.next)

      yield* network.redeliverFromStart
      yield* network.goOffline
      yield* network.goOnline
      yield* TestClock.adjust("1 second")
      const again = yield* caughtUp(feed.next)
      const server = yield* serverState

      assert.isAbove(eventsIn(again).length, 1)
      assert.deepStrictEqual(folded([...before, ...again]), server)
    })
  )

  it.effect("takes a snapshot when the cursor has expired, then follows from the snapshot", () =>
    Effect.gen(function* () {
      const { agent } = yield* ContractHarness
      const network = yield* ReferenceChat.Network
      yield* startThread
      const feed = yield* watch(threadId)
      const before = yield* caughtUp(feed.next)

      yield* network.expireNextCursor
      yield* network.goOffline
      yield* network.goOnline
      yield* TestClock.adjust("1 second")
      const resynced = yield* takeUntil(feed.next, ThreadFeed.FeedItem.guards.Resynced)
      yield* agent.streamPreview(threadId, "after the snapshot")
      const after = yield* caughtUp(feed.next)
      const server = yield* serverState

      assert.deepStrictEqual(
        resynced.map((item) => item._tag),
        ["Lost", "Opened", "Resyncing", "Resynced"]
      )
      assert.deepStrictEqual(folded([...before, ...resynced, ...after]), server)
    })
  )

  it.effect("passes the agent's live signals through", () =>
    Effect.gen(function* () {
      const signals = yield* ReferenceChat.LiveSignals
      yield* startThread
      const feed = yield* watch(threadId)
      yield* caughtUp(feed.next)
      const working = ThreadSignal.make({
        threadId,
        at: ReferenceThread.instantAt(1),
        turnId: null,
        body: ThreadSignalBody.cases.Status.make({ phase: "working" })
      })

      yield* signals.emit(working)
      const passed = yield* feed.next

      assert.deepStrictEqual(passed, ThreadFeed.FeedItem.cases.Received.make({ item: working }))
    })
  )

  it.effect("says the thread is missing and stops", () =>
    Effect.gen(function* () {
      const feed = yield* watch(PersistentThreadId.make("no-such-thread"))

      const items = yield* takeUntil(feed.next, ThreadFeed.FeedItem.guards.Missing)

      assert.deepStrictEqual(items, [
        ThreadFeed.FeedItem.cases.Opened.make({}),
        ThreadFeed.FeedItem.cases.Missing.make({})
      ])
    })
  )
})
