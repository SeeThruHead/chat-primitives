import { assert, describe, it } from "@effect/vitest"
import { Array, Effect, Option, Stream } from "effect"
import { SecureRandom } from "effect/crypto"
import { ClientMessageId, CommandId } from "../protocol/Ids.ts"
import { RunEvent, TurnOutcome } from "../protocol/Run.ts"
import { ThreadEventBody, ThreadStreamItem } from "../protocol/ThreadEvent.ts"
import { ThreadAction } from "../protocol/ThreadList.ts"
import { PersistentThreadId } from "../protocol/ThreadId.ts"
import { ChatClient } from "../sync/ChatClient.ts"
import { clientLayer, isRequested } from "./Assistant.ts"

const turnOutcome = (item: ThreadStreamItem): Option.Option<TurnOutcome> => {
  if (!ThreadStreamItem.guards.Event(item)) return Option.none()
  if (!ThreadEventBody.guards.TurnEnded(item.body)) return Option.none()

  return Option.some(item.body.outcome)
}

const isStreamedPreview = (item: ThreadStreamItem): boolean =>
  ThreadStreamItem.guards.Event(item) && RunEvent.guards.PreviewStreamed(item.body)

const freshIds = Effect.gen(function* () {
  const random = yield* SecureRandom.SecureRandom
  const thread = yield* random.uuidV4()
  const message = yield* random.uuidV4()
  const created = yield* random.uuidV7()
  const sent = yield* random.uuidV7()
  const deleted = yield* random.uuidV7()

  return {
    threadId: PersistentThreadId.make(`chat-primitives-live-${thread}`),
    messageId: ClientMessageId.make(message),
    created: CommandId.make(created),
    sent: CommandId.make(sent),
    deleted: CommandId.make(deleted)
  }
})

const oneShortPrompt = Effect.gen(function* () {
  const client = yield* ChatClient
  const { threadId, messageId, created, sent, deleted } = yield* freshIds

  const deleteThread = client
    .threadAction({ threadId, commandId: deleted, action: ThreadAction.cases.Delete.make({}) })
    .pipe(
      Effect.tapCause((cause) => Effect.logWarning("could not delete the live-check thread", cause)),
      Effect.ignore
    )

  const askForPong = client.send({
    threadId,
    commandId: sent,
    messageId,
    parts: [{ type: "text", text: "Reply with the single word: pong" }],
    mode: "queue",
    settings: {}
  })

  const itemsUntilTheTurnEnds = client.subscribe({ threadId }).pipe(
    Stream.takeUntil((item) => Option.isSome(turnOutcome(item))),
    Stream.runCollect
  )

  yield* client.createThread({ threadId, commandId: created })

  return yield* askForPong.pipe(
    Effect.andThen(itemsUntilTheTurnEnds),
    Effect.timeout("90 seconds"),
    Effect.ensuring(deleteThread)
  )
}).pipe(Effect.provide([clientLayer, SecureRandom.layerWebCrypto]))

describe("the assistant's server on STHDEV", () => {
  it.live(
    "streams a reply to one short prompt and ends the turn Completed",
    Effect.fnUntraced(function* (context) {
      const requested = yield* isRequested

      if (!requested) return context.skip("set CHAT_PRIMITIVES_LIVE=1 to run the live check")

      const items = yield* oneShortPrompt

      assert.isTrue(items.some(isStreamedPreview))
      assert.deepStrictEqual(
        Option.flatMap(Array.last(items), turnOutcome),
        Option.some(TurnOutcome.cases.Completed.make({}))
      )
    }),
    120_000
  )
})
