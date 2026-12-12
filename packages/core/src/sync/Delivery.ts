import { Cause, Context, Effect, Layer, Predicate } from "effect"
import { ChatClient } from "./ChatClient.ts"
import { PendingCommand } from "./Outbox.ts"
import { reconnectSchedule } from "./ThreadFeed.ts"

const replyTimeout = "15 seconds"

const isTransient = Predicate.or(Predicate.isTagged("RpcClientError"), Cause.isTimeoutError)

export class Delivery extends Context.Service<
  Delivery,
  { readonly deliver: (command: PendingCommand) => Effect.Effect<void, { readonly _tag: string }> }
>()("chat-primitives/sync/Delivery") {
  static readonly layer = Layer.effect(
    Delivery,
    Effect.gen(function* () {
      const client = yield* ChatClient

      const call = (command: PendingCommand) =>
        PendingCommand.match(command, {
          CreateThread: ({ payload }) => client.createThread(payload),
          Send: ({ payload }) => Effect.asVoid(client.send(payload)),
          Regenerate: ({ payload }) => Effect.asVoid(client.regenerate(payload)),
          Stop: ({ payload }) => client.stop(payload),
          ResumeQueue: ({ payload }) => client.resumeQueue(payload),
          EditQueue: ({ payload }) => client.editQueue(payload),
          Respond: ({ payload }) => client.respond(payload),
          SelectBranch: ({ payload }) => client.selectBranch(payload)
        })

      const deliver = Effect.fn("Delivery.deliver")(function* (command: PendingCommand) {
        return yield* call(command).pipe(
          Effect.timeout(replyTimeout),
          Effect.retry({ schedule: reconnectSchedule, while: isTransient })
        )
      })

      return Delivery.of({ deliver })
    })
  )
}
