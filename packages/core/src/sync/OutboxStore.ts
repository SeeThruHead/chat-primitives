import { Context, Effect, Layer, Option, Semaphore } from "effect"
import { KeyValueStore } from "effect/persistence"
import type { PersistentThreadId } from "../protocol/ThreadId.ts"
import * as Outbox from "./Outbox.ts"

const keyOf = (threadId: PersistentThreadId) => `chat-primitives/outbox/${threadId}`

export class OutboxStore extends Context.Service<
  OutboxStore,
  {
    readonly load: (threadId: PersistentThreadId) => Effect.Effect<Outbox.Outbox>
    readonly record: (input: {
      readonly threadId: PersistentThreadId
      readonly event: Outbox.OutboxEvent
    }) => Effect.Effect<void>
  }
>()("chat-primitives/sync/OutboxStore") {
  static readonly layer = Layer.effect(
    OutboxStore,
    Effect.gen(function* () {
      const keyValues = yield* KeyValueStore.KeyValueStore
      const store = KeyValueStore.toSchemaStore(keyValues, Outbox.Outbox)
      const writes = yield* Semaphore.make(1)

      const load = Effect.fn("OutboxStore.load")(function* (threadId: PersistentThreadId) {
        const stored = yield* store.get(keyOf(threadId))

        return Option.getOrElse(stored, () => Outbox.empty)
      }, Effect.orDie)

      const record = Effect.fn("OutboxStore.record")(
        function* (input: { readonly threadId: PersistentThreadId; readonly event: Outbox.OutboxEvent }) {
          const current = yield* load(input.threadId)

          yield* store.set(keyOf(input.threadId), Outbox.apply(current, input.event))
        },
        Effect.orDie,
        Semaphore.withPermits(writes, 1)
      )

      return OutboxStore.of({ load, record })
    })
  )

  static readonly layerMemory = OutboxStore.layer.pipe(Layer.provide(KeyValueStore.layerMemory))
}
