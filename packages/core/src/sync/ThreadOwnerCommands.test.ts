import { assert, layer } from "@effect/vitest"
import { Effect, Layer, Option, Schema } from "effect"
import { ClientMessageId, CommandId } from "../protocol/Ids.ts"
import { afterActiveLeaf } from "../protocol/Rpcs.ts"
import type { ThreadId } from "../protocol/ThreadId.ts"
import { Delivery } from "./Delivery.ts"
import { Intent } from "./Intent.ts"
import * as Outbox from "./Outbox.ts"
import { OutboxStore } from "./OutboxStore.ts"
import { Deliver, Enqueue, RememberOutbox, RestoreOutbox, ThreadOwnerMessage } from "./ThreadOwner.ts"
import { commandIdAt, createEntry, ghostThreadId, ownerLayer, sendEntry, text, threadId } from "./testing/samples.ts"

const sendHello = Intent.cases.Send.make({ parts: [text("hello")], mode: "queue", parent: afterActiveLeaf })

const stored = Effect.gen(function* () {
  const store = yield* OutboxStore

  return yield* store.load(threadId)
})

const enqueue = (target: ThreadId) =>
  Enqueue.make({ threadId: target, intent: sendHello }).effect.pipe(
    Effect.flatMap((message) =>
      ThreadOwnerMessage.guards.Enqueued(message) ? Effect.succeed(message.entry) : Effect.die(message)
    )
  )

const remember = (entry: Outbox.OutboxEntry) =>
  RememberOutbox.make({ threadId, event: Outbox.OutboxEvent.cases.Enqueued.make({ entry }) }).effect

const isCommandId = Schema.is(CommandId)

const isClientMinted = Schema.is(ClientMessageId)

layer(ownerLayer, { buildPerTest: true })("ThreadOwner commands", (it) => {
  it.effect("saves a new command on the device with fresh ids before it is sent", () =>
    Effect.gen(function* () {
      const entry = yield* enqueue(threadId)
      const saved = yield* stored
      const restored = yield* RestoreOutbox.make({ threadId }).effect

      assert.isTrue(isCommandId(Outbox.commandIdOf(entry)))
      assert.isTrue(Option.exists(Outbox.sendOf(entry), (sent) => isClientMinted(sent.messageId)))
      assert.deepStrictEqual(saved, { entries: [entry] })
      assert.deepStrictEqual(restored, ThreadOwnerMessage.RestoredOutbox({ outbox: { entries: [entry] } }))
    })
  )

  it.effect("never saves a ghost thread's commands", () =>
    Effect.gen(function* () {
      const entry = yield* enqueue(ghostThreadId)
      const settled = yield* Deliver.make({ entry }).effect
      const saved = yield* stored

      assert.deepStrictEqual(
        settled,
        ThreadOwnerMessage.Refused({ commandId: Outbox.commandIdOf(entry), reason: "ThreadNotFound" })
      )
      assert.deepStrictEqual(saved, Outbox.empty)
    })
  )

  it.effect("forgets a command on the device once the server confirms it", () =>
    Effect.gen(function* () {
      const created = createEntry(1)
      yield* remember(created)
      const settled = yield* Deliver.make({ entry: created }).effect
      const saved = yield* stored

      assert.deepStrictEqual(settled, ThreadOwnerMessage.Delivered({ commandId: commandIdAt(1) }))
      assert.deepStrictEqual(saved, Outbox.empty)
    })
  )

  it.effect("keeps a refused command on the device with the reason", () =>
    Effect.gen(function* () {
      const hello = sendEntry({ n: 2, words: "hello" })
      yield* remember(hello)
      const settled = yield* Deliver.make({ entry: hello }).effect
      const saved = yield* stored

      assert.deepStrictEqual(
        settled,
        ThreadOwnerMessage.Refused({ commandId: commandIdAt(2), reason: "ThreadNotFound" })
      )
      assert.deepStrictEqual(saved, { entries: [{ ...hello, rejection: "ThreadNotFound" }] })
    })
  )
})

const brokenDelivery = Layer.succeed(Delivery, Delivery.of({ deliver: () => Effect.die("the client crashed") }))

layer(Deliver.layer.pipe(Layer.provideMerge(Layer.mergeAll(brokenDelivery, OutboxStore.layerMemory))), {
  buildPerTest: true
})("Deliver when the client crashes", (it) => {
  it.effect("marks the command refused instead of leaving it sending forever", () =>
    Effect.gen(function* () {
      const hello = sendEntry({ n: 2, words: "hello" })

      const settled = yield* Deliver.make({ entry: hello }).effect

      assert.deepStrictEqual(settled, ThreadOwnerMessage.Refused({ commandId: commandIdAt(2), reason: "Defect" }))
    })
  )
})
