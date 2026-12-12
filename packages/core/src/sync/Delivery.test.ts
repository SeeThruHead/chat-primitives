import { assert, layer } from "@effect/vitest"
import { Effect, Fiber, Layer, Option } from "effect"
import { TestClock } from "effect/testing"
import * as Requests from "../protocol/Requests.ts"
import { QueueEdit } from "../protocol/Rpcs.ts"
import { ContractHarness } from "../protocol/testing/ContractHarness.ts"
import * as ReferenceThread from "../protocol/testing/ReferenceThread.ts"
import { ChatClient } from "./ChatClient.ts"
import { Delivery } from "./Delivery.ts"
import { PendingCommand } from "./Outbox.ts"
import * as ReferenceChat from "./testing/ReferenceChat.ts"
import { actor, commandIdAt, createEntry, messageIdAt, sendEntry, threadId } from "./testing/samples.ts"

const serverState = Effect.gen(function* () {
  const client = yield* ChatClient

  return yield* client.snapshot({ threadId })
})

const settledPrompts = Effect.map(serverState, (state) =>
  Object.values(state.conversation.messages).map((entry) => entry.message.id)
)

const logged = Effect.map(serverState, (state) => state.cursor)

const target = (n: number) => ({ threadId, commandId: commandIdAt(n) })

layer(Delivery.layer.pipe(Layer.provideMerge(ReferenceChat.layer())), { buildPerTest: true })("Delivery", (it) => {
  it.effect("keeps retrying with the same command id until the network is back", () =>
    Effect.gen(function* () {
      const delivery = yield* Delivery
      const network = yield* ReferenceChat.Network
      yield* delivery.deliver(createEntry(1).command)

      yield* network.goOffline
      const sending = yield* Effect.forkChild(delivery.deliver(sendEntry({ n: 2, words: "hello" }).command))
      yield* TestClock.adjust("5 seconds")
      yield* network.goOnline
      yield* TestClock.adjust("10 seconds")
      yield* Fiber.join(sending)
      const prompts = yield* settledPrompts

      assert.deepStrictEqual(prompts, [messageIdAt(2)])
    })
  )

  it.effect("sends a command whose reply was lost again, and the server applies it once", () =>
    Effect.gen(function* () {
      const delivery = yield* Delivery
      const network = yield* ReferenceChat.Network
      const send = sendEntry({ n: 2, words: "hello" }).command
      yield* delivery.deliver(createEntry(1).command)
      const before = yield* logged

      yield* network.loseNextReply
      const sending = yield* Effect.forkChild(delivery.deliver(send))
      yield* TestClock.adjust("1 second")
      yield* Fiber.join(sending)
      const once = yield* logged
      yield* delivery.deliver(send)
      const resent = yield* logged
      const prompts = yield* settledPrompts

      assert.isAbove(once ?? 0, before ?? 0)
      assert.strictEqual(resent, once)
      assert.strictEqual(prompts.length, 1)
    })
  )

  it.effect("gives back the server's refusal instead of retrying it", () =>
    Effect.gen(function* () {
      const delivery = yield* Delivery

      const refusal = yield* Effect.flip(delivery.deliver(sendEntry({ n: 2, words: "nobody hears" }).command))

      assert.strictEqual(refusal._tag, "ThreadNotFound")
    })
  )

  it.effect("carries regenerate, respond, stop, resume, select and queue edits to the server", () =>
    Effect.gen(function* () {
      const delivery = yield* Delivery
      const { agent } = yield* ContractHarness
      const state = serverState
      yield* delivery.deliver(createEntry(1).command)
      yield* delivery.deliver(sendEntry({ n: 2, words: "first" }).command)
      yield* agent.finishTurn(threadId)
      const reply = Option.getOrThrow(Option.fromNullOr((yield* state).conversation.activeLeaf))

      yield* delivery.deliver(
        PendingCommand.cases.Regenerate.make({ payload: { ...target(3), messageId: reply, settings: {} } })
      )
      yield* agent.openRequest(threadId, ReferenceThread.permissionBody)
      const [request] = Object.values((yield* state).requests.entries)
      yield* delivery.deliver(
        PendingCommand.cases.Respond.make({
          payload: {
            ...target(4),
            requestId: Option.getOrThrow(Option.fromUndefinedOr(request)).request.id,
            response: Requests.RequestResponse.cases.Allow.make({ remember: null }),
            by: actor
          }
        })
      )
      yield* delivery.deliver(PendingCommand.cases.Stop.make({ payload: { ...target(5), queue: "hold" } }))
      const stopped = yield* state
      yield* delivery.deliver(PendingCommand.cases.ResumeQueue.make({ payload: target(6) }))
      yield* delivery.deliver(PendingCommand.cases.SelectBranch.make({ payload: { ...target(7), leafId: reply } }))
      const refusal = yield* Effect.flip(
        delivery.deliver(
          PendingCommand.cases.EditQueue.make({
            payload: { ...target(8), edit: QueueEdit.cases.Remove.make({ id: messageIdAt(99) }) }
          })
        )
      )
      const after = yield* state

      assert.deepStrictEqual(
        Object.values(stopped.requests.entries).map((entry) => entry.status._tag),
        ["Resolved"]
      )
      assert.isTrue(stopped.run.queueHeld)
      assert.isFalse(after.run.queueHeld)
      assert.strictEqual(after.conversation.activeLeaf, reply)
      assert.strictEqual(refusal._tag, "QueueItemNotFound")
    })
  )
})
