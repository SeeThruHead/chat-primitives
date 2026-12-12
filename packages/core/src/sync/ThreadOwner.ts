import { Cause, DateTime, Effect, Layer, Option, Schema, Stream } from "effect"
import { SecureRandom } from "effect/crypto"
import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ClientMessageId, CommandId } from "../protocol/Ids.ts"
import { PersistentThreadId, ThreadId } from "../protocol/ThreadId.ts"
import { Delivery } from "./Delivery.ts"
import { Intent, toCommand } from "./Intent.ts"
import * as Outbox from "./Outbox.ts"
import { OutboxStore } from "./OutboxStore.ts"
import * as ThreadFeed from "./ThreadFeed.ts"
import * as ThreadSession from "./ThreadSession.ts"
import { Viewer } from "./Viewer.ts"

export const ThreadOwnerMessage = UiSchema.TaggedEnum({
  Intended: { intent: Intent },
  DiscardedUnsent: { commandId: CommandId },
  ReceivedFeed: { item: ThreadFeed.FeedItem },
  RestoredOutbox: { outbox: Outbox.Outbox },
  Enqueued: { entry: Outbox.OutboxEntry },
  Delivered: { commandId: CommandId },
  Refused: { commandId: CommandId, reason: Schema.String }
})

const isPersistent = Schema.is(PersistentThreadId)

export class RestoreOutbox extends Command.Service<RestoreOutbox>()("chat-primitives/sync/RestoreOutbox", {
  args: { threadId: PersistentThreadId },
  success: ThreadOwnerMessage
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const store = yield* OutboxStore

      return ({ threadId }) =>
        store.load(threadId).pipe(Effect.map((outbox) => ThreadOwnerMessage.RestoredOutbox({ outbox })))
    })
  )
}

export class RememberOutbox extends Command.Service<RememberOutbox>()("chat-primitives/sync/RememberOutbox", {
  args: { threadId: PersistentThreadId, event: Outbox.OutboxEvent }
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const store = yield* OutboxStore

      return store.record
    })
  )
}

const remembered = ({
  threadId,
  events
}: {
  readonly threadId: ThreadId
  readonly events: ReadonlyArray<Outbox.OutboxEvent>
}) => (isPersistent(threadId) ? events.map((event) => RememberOutbox.make({ threadId, event })) : [])

export class Enqueue extends Command.Service<Enqueue>()("chat-primitives/sync/Enqueue", {
  args: { threadId: ThreadId, intent: Intent },
  success: ThreadOwnerMessage
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const store = yield* OutboxStore
      const random = yield* SecureRandom.SecureRandom
      const viewer = yield* Viewer

      return Effect.fnUntraced(function* ({ threadId, intent }) {
        const commandId = yield* Effect.map(random.uuidV7(), (uuid) => CommandId.make(uuid))
        const messageId = yield* Effect.map(random.uuidV4(), (uuid) => ClientMessageId.make(uuid))
        const enqueuedAt = yield* DateTime.now
        const entry: Outbox.OutboxEntry = {
          command: toCommand(intent, { threadId, commandId, messageId, by: viewer.actor }),
          enqueuedAt,
          rejection: null
        }

        if (isPersistent(threadId)) {
          yield* store.record({ threadId, event: Outbox.OutboxEvent.cases.Enqueued.make({ entry }) })
        }

        return ThreadOwnerMessage.Enqueued({ entry })
      })
    })
  )
}

const reasonOf = <E extends { readonly _tag: string }>(cause: Cause.Cause<E>): string =>
  Option.match(Cause.findErrorOption(cause), { onNone: () => "Defect", onSome: (error) => error._tag })

const refusal = ({ commandId, reason }: { readonly commandId: CommandId; readonly reason: string }) => ({
  event: Outbox.OutboxEvent.cases.Rejected.make({ commandId, reason }),
  message: ThreadOwnerMessage.Refused({ commandId, reason })
})

export class Deliver extends Command.Service<Deliver>()("chat-primitives/sync/Deliver", {
  args: { entry: Outbox.OutboxEntry },
  success: ThreadOwnerMessage,
  mode: "queue"
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const store = yield* OutboxStore
      const delivery = yield* Delivery

      const keep = (threadId: ThreadId, event: Outbox.OutboxEvent) =>
        isPersistent(threadId) ? store.record({ threadId, event }) : Effect.void

      return Effect.fnUntraced(function* ({ entry }) {
        const commandId = Outbox.commandIdOf(entry)
        const threadId = entry.command.payload.threadId
        const settled = yield* delivery.deliver(entry.command).pipe(
          Effect.matchCause({
            onSuccess: () => ({
              event: Outbox.OutboxEvent.cases.Confirmed.make({ commandId }),
              message: ThreadOwnerMessage.Delivered({ commandId })
            }),
            onFailure: (cause) => refusal({ commandId, reason: reasonOf(cause) })
          })
        )

        yield* keep(threadId, settled.event)

        return settled.message
      })
    })
  )
}

const confirmations = (commandIds: ReadonlyArray<CommandId>) =>
  commandIds.map((commandId) => Outbox.OutboxEvent.cases.Confirmed.make({ commandId }))

export const ThreadOwner = Html.component({
  name: "ThreadOwner",
  props: Schema.Struct({ threadId: ThreadId }),
  model: ThreadSession.ThreadSession,
  message: ThreadOwnerMessage,
  shares: {
    value: ({ model }) => model,
    receives: ["Intended", "DiscardedUnsent"]
  }
}).make({
  init: ($) => {
    const session = ThreadSession.make($.props.threadId)

    return isPersistent($.props.threadId)
      ? $.set(session).run(RestoreOutbox.make({ threadId: $.props.threadId }))
      : session
  },
  update: {
    Intended: ($, { intent }) => $.run(Enqueue.make({ threadId: $.props.threadId, intent })),
    DiscardedUnsent: ($, { commandId }) => {
      const discarded = Outbox.OutboxEvent.cases.Discarded.make({ commandId })

      return $.set(ThreadSession.record($.model, discarded)).run(
        ...remembered({ threadId: $.props.threadId, events: [discarded] })
      )
    },
    ReceivedFeed: ($, { item }) => {
      const received = ThreadSession.receive($.model, item)

      return $.set(received.session).run(
        ...remembered({ threadId: $.props.threadId, events: confirmations(received.confirmed) })
      )
    },
    RestoredOutbox: ($, { outbox }) => {
      const restored = ThreadSession.restore($.model, outbox)

      return $.set(restored.session).run(...restored.toDeliver.map((entry) => Deliver.make({ entry })))
    },
    Enqueued: ($, { entry }) =>
      $.set(ThreadSession.record($.model, Outbox.OutboxEvent.cases.Enqueued.make({ entry }))).run(
        Deliver.make({ entry })
      ),
    Delivered: ($, { commandId }) =>
      ThreadSession.record($.model, Outbox.OutboxEvent.cases.Confirmed.make({ commandId })),
    Refused: ($, { commandId, reason }) =>
      ThreadSession.record($.model, Outbox.OutboxEvent.cases.Rejected.make({ commandId, reason }))
  },
  subscriptions: ({ props }) => [
    Subscription.make("thread", props.threadId, (threadId) =>
      ThreadFeed.follow(threadId).pipe(Stream.map((item) => ThreadOwnerMessage.ReceivedFeed({ item })))
    )
  ]
})

export const ThreadOwnerCommands = Layer.mergeAll(
  RestoreOutbox.layer,
  RememberOutbox.layer,
  Enqueue.layer,
  Deliver.layer
)
