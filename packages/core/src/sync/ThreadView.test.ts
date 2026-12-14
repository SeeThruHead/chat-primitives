import { assert, describe, it } from "@effect/vitest"
import { Array, Option, Record, Schema } from "effect"
import { ClientMessageId, MessageId } from "../protocol/Ids.ts"
import { SendParent } from "../protocol/Rpcs.ts"
import * as EventLog from "../protocol/testing/EventLog.ts"
import * as ReferenceThread from "../protocol/testing/ReferenceThread.ts"
import type * as ThreadState from "../protocol/ThreadState.ts"
import * as Outbox from "./Outbox.ts"
import { messageIdAt, sendEntry, text, threadId } from "./testing/samples.ts"
import * as ThreadView from "./ThreadView.ts"

const Pick = Schema.Struct({
  known: Schema.Boolean,
  index: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 20 }))
})

const isClientMinted = Schema.is(ClientMessageId)

const knownIds = (state: ThreadState.ThreadState): ReadonlyArray<MessageId> =>
  [
    ...Record.keys(state.conversation.messages).map((id) => MessageId.make(id)),
    ...Record.keys(state.run.previews).map((id) => MessageId.make(id)),
    ...state.run.queue.map((item) => item.id)
  ].filter(isClientMinted)

const idFor = (state: ThreadState.ThreadState, pick: typeof Pick.Type): MessageId =>
  Option.getOrElse(
    Option.filter(Array.get(knownIds(state), pick.index), () => pick.known),
    () => messageIdAt(pick.index)
  )

const outboxFor = (state: ThreadState.ThreadState, picks: ReadonlyArray<typeof Pick.Type>): Outbox.Outbox => ({
  entries: picks.map((pick, n) => {
    const entry = sendEntry({ n, words: "pending", mode: pick.index % 2 === 0 ? "queue" : "steer" })
    const send = Option.getOrThrow(Outbox.sendOf(entry))

    return {
      ...entry,
      command: Outbox.PendingCommand.cases.Send.make({ payload: { ...send, messageId: idFor(state, pick) } })
    }
  })
})

const shownIds = (rows: ReadonlyArray<ThreadView.Row>) => rows.map(ThreadView.messageIdOf)

const started = ReferenceThread.newThread(threadId)

const sent = (state: ThreadState.ThreadState, n: number, mode: "queue" | "steer" = "queue") =>
  ReferenceThread.decide(
    state,
    ReferenceThread.personOrigin(null),
    ReferenceThread.send({
      id: messageIdAt(n),
      parts: [text(`message ${n}`)],
      parent: SendParent.cases.ActiveLeaf.make({}),
      mode,
      settings: {}
    })
  ).state

const pendingIn = (rows: ReadonlyArray<ThreadView.Row>) => rows.filter(ThreadView.Row.guards.Pending)

describe("ThreadView.overlay", () => {
  it.prop(
    "F16: never shows one message twice, whatever the thread and the outbox hold",
    [EventLog.arbitrary, Schema.Array(Pick)],
    ([log, picks]) => {
      const state = EventLog.replayAll(log)
      const ids = shownIds(ThreadView.overlay(state, outboxFor(state, picks)))

      assert.strictEqual(new Set(ids).size, ids.length)
    }
  )

  it.prop(
    "a message is shown either in the transcript or in the queue, never both",
    [EventLog.arbitrary, Schema.Array(Pick)],
    ([log, picks]) => {
      const state = EventLog.replayAll(log)
      const outbox = outboxFor(state, picks)
      const queued = ThreadView.queue(state, outbox).map((row) =>
        ThreadView.QueueRow.match(row, { Unsent: ({ messageId }) => messageId, Queued: ({ item }) => item.id })
      )

      assert.deepStrictEqual(
        shownIds(ThreadView.overlay(state, outbox)).filter((id) => queued.includes(id)),
        []
      )
    }
  )

  it("draws an unsent message after the transcript until the server settles it", () => {
    const outbox = { entries: [sendEntry({ n: 1, words: "message 1" })] }
    const before = ThreadView.overlay(started.state, outbox)

    assert.deepStrictEqual(
      pendingIn(before).map((row) => [row.messageId, row.parts]),
      [[messageIdAt(1), [text("message 1")]]]
    )

    const after = ThreadView.overlay(sent(started.state, 1), outbox)

    assert.deepStrictEqual(pendingIn(after), [])
    assert.deepStrictEqual(shownIds(after), [messageIdAt(1)])
  })

  it("puts a message sent to the queue during a turn in the queue, first as not sent yet", () => {
    const running = sent(started.state, 1)
    const queuedOnServer = sent(running, 2)
    const outbox = { entries: [sendEntry({ n: 3, words: "later", mode: "queue" })] }

    assert.deepStrictEqual(pendingIn(ThreadView.overlay(queuedOnServer, outbox)), [])
    assert.deepStrictEqual(
      ThreadView.queue(queuedOnServer, outbox).map((row) => row._tag),
      ["Unsent", "Queued"]
    )
  })

  it("keeps a steer in the transcript while a turn runs", () => {
    const running = sent(started.state, 1)
    const outbox = { entries: [sendEntry({ n: 2, words: "steer", mode: "steer" })] }

    assert.deepStrictEqual(shownIds(pendingIn(ThreadView.overlay(running, outbox))), [messageIdAt(2)])
  })
})
