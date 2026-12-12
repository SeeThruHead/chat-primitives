import { DateTime, Effect, Layer } from "effect"
import { SecureRandom } from "effect/crypto"
import { CommandId, MessageId } from "../../protocol/Ids.ts"
import type { UserPart } from "../../protocol/MessagePart.ts"
import * as ReferenceThread from "../../protocol/testing/ReferenceThread.ts"
import { GhostThreadId, PersistentThreadId, type ThreadId } from "../../protocol/ThreadId.ts"
import { Delivery } from "../Delivery.ts"
import { type OutboxEntry, PendingCommand } from "../Outbox.ts"
import { OutboxStore } from "../OutboxStore.ts"
import { ThreadOwnerCommands } from "../ThreadOwner.ts"
import { Viewer } from "../Viewer.ts"
import * as ReferenceChat from "./ReferenceChat.ts"

export const threadId = PersistentThreadId.make("thread-1")

export const ghostThreadId = GhostThreadId.make("ghost_00000000-0000-4000-8000-000000000001")

export const actor = ReferenceThread.personActor

export const commandIdAt = (n: number): CommandId => CommandId.make(ReferenceThread.uuidAt(n))

export const messageIdAt = (n: number): MessageId => MessageId.make(ReferenceThread.uuidAt(1000 + n))

export const text = (words: string): UserPart => ({ type: "text", text: words })

export const sendEntry = (input: {
  readonly n: number
  readonly words: string
  readonly mode?: "queue" | "steer"
  readonly threadId?: ThreadId
}): OutboxEntry => ({
  command: PendingCommand.cases.Send.make({
    payload: {
      commandId: commandIdAt(input.n),
      threadId: input.threadId ?? threadId,
      messageId: messageIdAt(input.n),
      parts: [text(input.words)],
      mode: input.mode ?? "queue",
      settings: {}
    }
  }),
  enqueuedAt: DateTime.makeUnsafe(input.n * 1000),
  rejection: null
})

export const createEntry = (n: number, target: ThreadId = threadId): OutboxEntry => ({
  command: PendingCommand.cases.CreateThread.make({ payload: { commandId: commandIdAt(n), threadId: target } }),
  enqueuedAt: DateTime.makeUnsafe(n * 1000),
  rejection: null
})

export const device = Layer.mergeAll(OutboxStore.layerMemory, Viewer.layer(actor), SecureRandom.layerWebCrypto)

export const ownerLayer = ThreadOwnerCommands.pipe(
  Layer.provideMerge(Delivery.layer),
  Layer.provideMerge(device),
  Layer.provideMerge(ReferenceChat.layer())
)

export const threadOnServer = Effect.gen(function* () {
  const delivery = yield* Delivery

  yield* delivery.deliver(createEntry(1).command)
}).pipe(Effect.orDie)
