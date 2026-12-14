import { assert, describe, it } from "@effect/vitest"
import { Array, Option } from "effect"
import { ToolCallId } from "../protocol/Ids.ts"
import { SendParent } from "../protocol/Rpcs.ts"
import { TurnOutcome } from "../protocol/Run.ts"
import { type ThreadEvent, ThreadSignal, ThreadSignalBody } from "../protocol/ThreadEvent.ts"
import * as ReferenceThread from "../protocol/testing/ReferenceThread.ts"
import * as Outbox from "./Outbox.ts"
import { FeedItem } from "./ThreadFeed.ts"
import * as ThreadSession from "./ThreadSession.ts"
import { commandIdAt, createEntry, messageIdAt, sendEntry, text, threadId } from "./testing/samples.ts"

const toolCallId = ToolCallId.make("tool-1")

const Body = ThreadSignalBody.cases

const signal = (body: typeof ThreadSignalBody.Type) =>
  FeedItem.cases.Received.make({
    item: ThreadSignal.make({ threadId, at: ReferenceThread.instantAt(1), turnId: null, body })
  })

const event = (item: ThreadEvent) => FeedItem.cases.Received.make({ item })

const receiveAll = (session: ThreadSession.ThreadSession, items: ReadonlyArray<FeedItem>) =>
  Array.reduce(items, session, (current, item) => ThreadSession.receive(current, item).session)

const turn = () => {
  const created = ReferenceThread.newThread(threadId)
  const started = ReferenceThread.decide(
    created.state,
    ReferenceThread.personOrigin(commandIdAt(2)),
    ReferenceThread.send({
      id: messageIdAt(2),
      parts: [text("hello")],
      parent: SendParent.cases.ActiveLeaf.make({}),
      mode: "queue",
      settings: {}
    })
  )
  const ended = ReferenceThread.decide(
    started.state,
    ReferenceThread.agentOrigin,
    ReferenceThread.finishTurn(TurnOutcome.cases.Completed.make({}))
  )

  return { started: [...created.events, ...started.events].map(event), ended: ended.events.map(event) }
}

describe("ThreadSession", () => {
  it("shows what the agent is doing and each tool's progress while a turn runs, and clears both when it ends", () => {
    const { started, ended } = turn()
    const running = receiveAll(ThreadSession.make(threadId), [
      ...started,
      signal(Body.Status.make({ phase: "working" })),
      signal(Body.ToolProgress.make({ toolCallId, elapsedMs: 1200, message: "reading" })),
      signal(Body.ThinkingTokens.make({ count: 40 })),
      signal(Body.TaskProgress.make({ childThreadId: ReferenceThread.childThread, message: "half way" })),
      signal(Body.Retrying.make({ attempt: 1, retryAt: ReferenceThread.instantAt(9), reason: "overloaded" })),
      signal(Body.RateLimited.make({ detail: "slow down" }))
    ])
    const finished = receiveAll(running, ended)

    assert.strictEqual(running.activity, "working")
    assert.deepStrictEqual(
      Option.map(ThreadSession.progressOf(running, toolCallId), (p) => p.message),
      Option.some("reading")
    )
    assert.isNull(finished.activity)
    assert.isTrue(Option.isNone(ThreadSession.progressOf(finished, toolCallId)))
  })

  it("replaces the thread with the snapshot after a resync and keeps what is waiting to send", () => {
    const snapshot = ReferenceThread.newThread(threadId).state
    const waiting = ThreadSession.record(
      ThreadSession.make(threadId),
      Outbox.OutboxEvent.cases.Enqueued.make({ entry: sendEntry({ n: 5, words: "later" }) })
    )
    const resynced = receiveAll(waiting, [
      FeedItem.cases.Resyncing.make({}),
      FeedItem.cases.Resynced.make({ snapshot }),
      FeedItem.cases.Lost.make({ attempt: 1, reason: "down" }),
      FeedItem.cases.Missing.make({})
    ])

    assert.deepStrictEqual(resynced.thread, snapshot)
    assert.deepStrictEqual(resynced.outbox, waiting.outbox)
  })

  it("restores only the stored commands it does not already hold, and delivers only those not refused", () => {
    const held = sendEntry({ n: 1, words: "held" })
    const refused = { ...sendEntry({ n: 2, words: "refused" }), rejection: "SendRejected" }
    const waiting = createEntry(3)
    const session = ThreadSession.record(
      ThreadSession.make(threadId),
      Outbox.OutboxEvent.cases.Enqueued.make({ entry: held })
    )

    const restored = ThreadSession.restore(session, { entries: [held, refused, waiting] })

    assert.deepStrictEqual(restored.toDeliver, [waiting])
    assert.deepStrictEqual(restored.session.outbox.entries, [held, refused, waiting])
  })

  it("lists a queue-mode send made during a turn in the queue, not the transcript", () => {
    const { started } = turn()
    const session = ThreadSession.record(
      receiveAll(ThreadSession.make(threadId), started),
      Outbox.OutboxEvent.cases.Enqueued.make({ entry: sendEntry({ n: 6, words: "next" }) })
    )

    assert.deepStrictEqual(
      ThreadSession.queue(session).map((row) => row._tag),
      ["Unsent"]
    )
  })
})
