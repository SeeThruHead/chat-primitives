import { assert, describe, it } from "@effect/vitest"
import { Array, Option, Schema } from "effect"
import * as Outbox from "./Outbox.ts"
import { commandIdAt, createEntry, messageIdAt, sendEntry } from "./testing/samples.ts"

const Step = Schema.Union([
  Schema.TaggedStruct("Enqueue", { n: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 5 })) }),
  Schema.TaggedStruct("Confirm", { n: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 5 })) }),
  Schema.TaggedStruct("Reject", { n: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 5 })) }),
  Schema.TaggedStruct("Discard", { n: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 5 })) })
]).pipe(Schema.toTaggedUnion("_tag"))

const eventOf = (step: typeof Step.Type): Outbox.OutboxEvent =>
  Step.match(step, {
    Enqueue: ({ n }) => Outbox.OutboxEvent.cases.Enqueued.make({ entry: sendEntry({ n, words: `message ${n}` }) }),
    Confirm: ({ n }) => Outbox.OutboxEvent.cases.Confirmed.make({ commandId: commandIdAt(n) }),
    Reject: ({ n }) => Outbox.OutboxEvent.cases.Rejected.make({ commandId: commandIdAt(n), reason: "SendRejected" }),
    Discard: ({ n }) => Outbox.OutboxEvent.cases.Discarded.make({ commandId: commandIdAt(n) })
  })

const messageOf = (entry: Outbox.OutboxEntry) => Option.map(Outbox.sendOf(entry), (send) => send.messageId)

const replay = (steps: ReadonlyArray<typeof Step.Type>): Outbox.Outbox =>
  Array.reduce(steps.map(eventOf), Outbox.empty, Outbox.apply)

describe("Outbox", () => {
  it.prop(
    "F16: confirming a command twice is the same as confirming it once",
    [Schema.Array(Step), Step.cases.Confirm],
    ([steps, confirm]) => {
      const once = Outbox.apply(replay(steps), eventOf(confirm))

      assert.deepStrictEqual(Outbox.apply(once, eventOf(confirm)), once)
    }
  )

  it.prop("never holds two entries for one command", [Schema.Array(Step)], ([steps]) => {
    const ids = replay(steps).entries.map(Outbox.commandIdOf)

    assert.strictEqual(new Set(ids).size, ids.length)
  })

  it("keeps a refused command with its reason until the person discards it", () => {
    const entry = sendEntry({ n: 1, words: "message 1" })
    const refused = replay([Step.cases.Enqueue.make({ n: 1 }), Step.cases.Reject.make({ n: 1 })])

    assert.deepStrictEqual(refused.entries, [{ ...entry, rejection: "SendRejected" }])
    assert.deepStrictEqual(Outbox.awaitingDelivery(refused), [])
    assert.deepStrictEqual(Outbox.apply(refused, eventOf(Step.cases.Discard.make({ n: 1 }))), Outbox.empty)
  })

  it("ignores news about a command it does not hold", () => {
    const held = replay([Step.cases.Enqueue.make({ n: 1 })])

    assert.strictEqual(Outbox.apply(held, eventOf(Step.cases.Reject.make({ n: 2 }))), held)
    assert.strictEqual(Outbox.apply(held, eventOf(Step.cases.Confirm.make({ n: 2 }))), held)
  })

  it("reads the turn out of a send and nothing out of any other command", () => {
    assert.deepStrictEqual(
      [messageOf(sendEntry({ n: 1, words: "hello" })), messageOf(createEntry(2))],
      [Option.some(messageIdAt(1)), Option.none()]
    )
  })
})
