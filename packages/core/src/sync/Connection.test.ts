import { assert, describe, it } from "@effect/vitest"
import { Array, Schema } from "effect"
import { ThreadSignal, ThreadSignalBody } from "../protocol/ThreadEvent.ts"
import * as ReferenceThread from "../protocol/testing/ReferenceThread.ts"
import * as Connection from "./Connection.ts"
import { FeedItem } from "./ThreadFeed.ts"
import { threadId } from "./testing/samples.ts"

const opened = FeedItem.cases.Opened.make({})

const lost = FeedItem.cases.Lost.make({ attempt: 3, reason: "socket closed" })

const received = FeedItem.cases.Received.make({
  item: ThreadSignal.make({
    threadId,
    at: ReferenceThread.instantAt(1),
    turnId: null,
    body: ThreadSignalBody.cases.Status.make({ phase: "thinking" })
  })
})

const SessionItem = Schema.Union([
  FeedItem.cases.Opened,
  FeedItem.cases.Resyncing,
  FeedItem.cases.Lost,
  FeedItem.cases.Missing
])

describe("Connection", () => {
  it("starts out connecting", () => {
    assert.isFalse(Connection.isOnline(Connection.initial))
  })

  it("is live once the feed opens and stays the same value while items arrive", () => {
    const live = Connection.apply(Connection.initial, opened)

    assert.isTrue(Connection.isOnline(live))
    assert.strictEqual(Connection.apply(live, received), live)
  })

  it("reports the attempt and reason while it is offline", () => {
    assert.deepStrictEqual(
      Connection.apply(Connection.initial, lost),
      Connection.Connection.cases.Offline.make({ attempt: 3, reason: "socket closed" })
    )
  })

  it("comes back online when an item arrives after being offline", () => {
    assert.isTrue(Connection.isOnline(Connection.apply(Connection.apply(Connection.initial, lost), received)))
  })

  it("is resyncing from an expired cursor until the resumed feed opens", () => {
    const resyncing = Connection.apply(Connection.initial, FeedItem.cases.Resyncing.make({}))
    const resynced = Connection.apply(
      resyncing,
      FeedItem.cases.Resynced.make({ snapshot: ReferenceThread.newThread(threadId).state })
    )

    assert.deepStrictEqual([resyncing._tag, resynced._tag], ["Resyncing", "Resyncing"])
  })

  it("says so when the thread does not exist", () => {
    assert.strictEqual(Connection.apply(Connection.initial, FeedItem.cases.Missing.make({}))._tag, "Missing")
  })

  it.prop("an opened feed is live whatever came before it", [Schema.Array(SessionItem)], ([items]) => {
    const before = Array.reduce(items, Connection.initial, Connection.apply)

    assert.isTrue(Connection.isOnline(Connection.apply(before, opened)))
  })
})
