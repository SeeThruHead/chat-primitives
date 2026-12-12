import { Effect, Ref, Schedule, Schema, Stream } from "effect"
import type { Sequence } from "../protocol/Ids.ts"
import { ThreadStreamItem } from "../protocol/ThreadEvent.ts"
import type { ThreadId } from "../protocol/ThreadId.ts"
import { ThreadSnapshot } from "../protocol/ThreadState.ts"
import { ChatClient } from "./ChatClient.ts"

export const FeedItem = Schema.Union([
  Schema.TaggedStruct("Opened", {}),
  Schema.TaggedStruct("Received", { item: ThreadStreamItem }),
  Schema.TaggedStruct("Resyncing", {}),
  Schema.TaggedStruct("Resynced", { snapshot: ThreadSnapshot }),
  Schema.TaggedStruct("Lost", { attempt: Schema.Int, reason: Schema.String }),
  Schema.TaggedStruct("Missing", {})
]).pipe(Schema.toTaggedUnion("_tag"))

export type FeedItem = typeof FeedItem.Type

class FeedClosed extends Schema.TaggedError<FeedClosed, { readonly brand: unique symbol }>(
  "@chat-primitives/sync/FeedClosed"
)("FeedClosed", {}) {}

export const reconnectSchedule = Schedule.min([Schedule.exponential("500 millis"), Schedule.spaced("10 seconds")])

const furthest = (current: Sequence | null, seq: Sequence): Sequence =>
  current !== null && current > seq ? current : seq

export const follow = (threadId: ThreadId): Stream.Stream<FeedItem, never, ChatClient> =>
  Stream.unwrap(
    Effect.gen(function* () {
      const client = yield* ChatClient
      const cursor = yield* Ref.make<Sequence | null>(null)
      const attempts = yield* Ref.make(0)

      const remember = (item: ThreadStreamItem) =>
        ThreadStreamItem.guards.Event(item) ? Ref.update(cursor, (current) => furthest(current, item.seq)) : Effect.void

      const opened = Stream.fromEffect(Ref.set(attempts, 0).pipe(Effect.as(FeedItem.cases.Opened.make({}))))

      const live = Stream.unwrap(
        Ref.get(cursor).pipe(
          Effect.map((after) => client.subscribe(after === null ? { threadId } : { threadId, after }))
        )
      ).pipe(
        Stream.tap(remember),
        Stream.map((item) => FeedItem.cases.Received.make({ item })),
        Stream.concat(Stream.fail(new FeedClosed()))
      )

      const snapshot = client.snapshot({ threadId }).pipe(
        Effect.tap((state) => Ref.set(cursor, state.cursor)),
        Effect.map((state) => FeedItem.cases.Resynced.make({ snapshot: state }))
      )

      const session = (): Stream.Stream<FeedItem, Effect.Error<typeof snapshot> | FeedClosed> =>
        Stream.concat(opened, live).pipe(
          Stream.catchTag("CursorExpired", () =>
            Stream.make(FeedItem.cases.Resyncing.make({})).pipe(
              Stream.concat(Stream.fromEffect(snapshot)),
              Stream.concat(Stream.suspend(session))
            )
          )
        )

      const lost = (error: { readonly message: string }) =>
        Stream.unwrap(
          Ref.updateAndGet(attempts, (count) => count + 1).pipe(
            Effect.map((attempt) =>
              Stream.make(FeedItem.cases.Lost.make({ attempt, reason: error.message })).pipe(
                Stream.concat(Stream.fail(error))
              )
            )
          )
        )

      return session().pipe(
        Stream.catchTag("ThreadNotFound", () => Stream.make(FeedItem.cases.Missing.make({}))),
        Stream.catch(lost),
        Stream.retry(reconnectSchedule),
        Stream.orDie
      )
    })
  )
