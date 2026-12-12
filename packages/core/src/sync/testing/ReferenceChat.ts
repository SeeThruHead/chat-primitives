import { Context, Effect, Layer, PubSub, Ref, Stream } from "effect"
import { RpcClientError } from "effect/rpc"
import { Socket } from "effect/socket"
import type { Sequence } from "../../protocol/Ids.ts"
import { CursorExpired } from "../../protocol/ProtocolError.ts"
import type { GhostBranching } from "../../protocol/ServerInfo.ts"
import type { ThreadSignal } from "../../protocol/ThreadEvent.ts"
import type { ThreadId } from "../../protocol/ThreadId.ts"
import { ContractHarness } from "../../protocol/testing/ContractHarness.ts"
import * as ReferenceHandlers from "../../protocol/testing/ReferenceHandlers.ts"
import { ChatClient } from "../ChatClient.ts"

export class Network extends Context.Service<
  Network,
  {
    readonly goOffline: Effect.Effect<void>
    readonly goOnline: Effect.Effect<void>
    readonly redeliverFromStart: Effect.Effect<void>
    readonly loseNextReply: Effect.Effect<void>
    readonly expireNextCursor: Effect.Effect<void>
  }
>()("chat-primitives/sync/testing/Network") {}

export class LiveSignals extends Context.Service<
  LiveSignals,
  { readonly emit: (signal: ThreadSignal) => Effect.Effect<void> }
>()("chat-primitives/sync/testing/LiveSignals") {}

const offline = new RpcClientError.RpcClientError({
  reason: new Socket.SocketCloseError({ code: 1006, closeReason: "the network is offline" })
})

const flaky = Effect.gen(function* () {
  const { client } = yield* ContractHarness
  const online = yield* Ref.make(true)
  const redeliver = yield* Ref.make(false)
  const loseReply = yield* Ref.make(false)
  const expireCursor = yield* Ref.make(false)
  const cuts = yield* PubSub.unbounded<void>()
  const signals = yield* PubSub.unbounded<ThreadSignal>()

  const reachable = Effect.flatMap(Ref.get(online), (up) => (up ? Effect.void : Effect.fail(offline)))

  const replyLost = Effect.flatMap(Ref.getAndSet(loseReply, false), (lost) =>
    lost ? Effect.fail(offline) : Effect.void
  )

  const command =
    <I, A, E>(call: (input: I) => Effect.Effect<A, E>) =>
    (input: I): Effect.Effect<A, E | RpcClientError.RpcClientError> =>
      reachable.pipe(
        Effect.andThen(call(input)),
        Effect.tap(() => replyLost)
      )

  const severed = Stream.fromPubSub(cuts).pipe(Stream.flatMap(() => Stream.fail(offline)))

  const signalsFor = (threadId: ThreadId) =>
    Stream.fromPubSub(signals).pipe(Stream.filter((signal) => signal.threadId === threadId))

  const cursorExpired = Effect.fnUntraced(function* (input: {
    readonly threadId: ThreadId
    readonly after?: Sequence
  }) {
    const expire = yield* Ref.get(expireCursor)

    if (!expire || input.after === undefined) return

    yield* Ref.set(expireCursor, false)

    return yield* new CursorExpired({ threadId: input.threadId, head: null })
  })

  const chat = ChatClient.of({
    createThread: command((input) => client.createThread(input)),
    threadAction: command((input) => client.threadAction(input)),
    selectBranch: command((input) => client.selectBranch(input)),
    fork: command((input) => client.fork(input)),
    send: command((input) => client.send(input)),
    regenerate: command((input) => client.regenerate(input)),
    stop: command((input) => client.stop(input)),
    resumeQueue: command((input) => client.resumeQueue(input)),
    editQueue: command((input) => client.editQueue(input)),
    respond: command((input) => client.respond(input)),
    provideSecret: command((input) => client.provideSecret(input)),
    mcpAppCall: command((input) => client.mcpAppCall(input)),
    snapshot: command((input) => client.snapshot(input)),
    preflight: command((input) => client.preflight(input)),
    readResource: command((input) => client.readResource(input)),
    subscribe: (input) =>
      Stream.unwrap(
        reachable.pipe(
          Effect.andThen(cursorExpired(input)),
          Effect.andThen(Ref.get(redeliver)),
          Effect.map((fromStart) =>
            client
              .subscribe(fromStart ? { threadId: input.threadId } : input)
              .pipe(
                Stream.merge(signalsFor(input.threadId), { haltStrategy: "left" }),
                Stream.merge(severed, { haltStrategy: "left" })
              )
          )
        )
      )
  })

  const network = Network.of({
    goOffline: Ref.set(online, false).pipe(Effect.andThen(PubSub.publish(cuts, undefined)), Effect.asVoid),
    goOnline: Ref.set(online, true),
    redeliverFromStart: Ref.set(redeliver, true),
    loseNextReply: Ref.set(loseReply, true),
    expireNextCursor: Ref.set(expireCursor, true)
  })

  const live = LiveSignals.of({ emit: (signal) => PubSub.publish(signals, signal).pipe(Effect.asVoid) })

  return Context.make(ChatClient, chat).pipe(Context.add(Network, network), Context.add(LiveSignals, live))
})

export const layer = (ghostBranching: GhostBranching = "full") =>
  Layer.effectContext(flaky).pipe(Layer.provideMerge(ReferenceHandlers.harness(ghostBranching)))
