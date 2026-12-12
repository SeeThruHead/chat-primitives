import { Context, Effect, Layer, Option, Schema } from "effect"
import { KeyValueStore } from "effect/persistence"
import type { PersistentThreadId } from "../protocol/ThreadId.ts"

const keyOf = (threadId: PersistentThreadId) => `chat-primitives/draft/${threadId}`

export class DraftStore extends Context.Service<
  DraftStore,
  {
    readonly load: (threadId: PersistentThreadId) => Effect.Effect<string>
    readonly save: (draft: { readonly threadId: PersistentThreadId; readonly text: string }) => Effect.Effect<void>
  }
>()("chat-primitives/ui/DraftStore") {
  static readonly layer = Layer.effect(
    DraftStore,
    Effect.gen(function* () {
      const keyValues = yield* KeyValueStore.KeyValueStore
      const store = KeyValueStore.toSchemaStore(keyValues, Schema.String)

      const load = Effect.fn("DraftStore.load")(function* (threadId: PersistentThreadId) {
        const stored = yield* store.get(keyOf(threadId))

        return Option.getOrElse(stored, () => "")
      }, Effect.orDie)

      const save = Effect.fn("DraftStore.save")(function* (draft: {
        readonly threadId: PersistentThreadId
        readonly text: string
      }) {
        if (draft.text === "") return yield* store.remove(keyOf(draft.threadId))

        return yield* store.set(keyOf(draft.threadId), draft.text)
      }, Effect.orDie)

      return DraftStore.of({ load, save })
    })
  )

  static readonly layerMemory = DraftStore.layer.pipe(Layer.provide(KeyValueStore.layerMemory))
}
