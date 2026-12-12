import { assert, layer } from "@effect/vitest"
import { Effect } from "effect"
import { KeyValueStore } from "effect/persistence"
import * as Outbox from "./Outbox.ts"
import { OutboxStore } from "./OutboxStore.ts"
import { commandIdAt, sendEntry, threadId } from "./testing/samples.ts"

const onThisDevice = <A>(use: (store: OutboxStore["Service"]) => Effect.Effect<A>) =>
  Effect.gen(function* () {
    const store = yield* OutboxStore

    return yield* use(store)
  }).pipe(Effect.provide(OutboxStore.layer))

const loaded = onThisDevice((store) => store.load(threadId))

const enqueue = (store: OutboxStore["Service"]) => (entry: Outbox.OutboxEntry) =>
  store.record({ threadId, event: Outbox.OutboxEvent.cases.Enqueued.make({ entry }) })

const hello = sendEntry({ n: 1, words: "hello" })

const later = sendEntry({ n: 2, words: "later" })

layer(KeyValueStore.layerMemory, { buildPerTest: true })("OutboxStore", (it) => {
  it.effect("starts empty for a thread it has never seen", () =>
    Effect.gen(function* () {
      const outbox = yield* loaded

      assert.deepStrictEqual(outbox, Outbox.empty)
    })
  )

  it.effect("keeps what was waiting across a restart of the app", () =>
    Effect.gen(function* () {
      yield* onThisDevice((store) => Effect.forEach([hello, later], enqueue(store), { concurrency: "unbounded" }))
      const restarted = yield* loaded
      yield* onThisDevice((store) =>
        store.record({ threadId, event: Outbox.OutboxEvent.cases.Confirmed.make({ commandId: commandIdAt(1) }) })
      )
      const confirmed = yield* loaded

      assert.sameDeepMembers([...restarted.entries], [hello, later])
      assert.deepStrictEqual(confirmed, { entries: [later] })
    })
  )
})
