import { BunHttpServer, BunSocket } from "@effect/platform-bun"
import { Context, Effect, Layer, Option, Predicate, PubSub, Ref, Schema } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { RpcClient, RpcSerialization, RpcServer } from "effect/rpc"
import { Socket } from "effect/socket"
import { ContractRpcs } from "../protocol/testing/ContractHarness.ts"
import { ReferenceBackend } from "../protocol/testing/ReferenceBackend.ts"
import { handlers } from "../protocol/testing/ReferenceHandlers.ts"
import { ChatClient } from "../sync/ChatClient.ts"

export class Wire extends Context.Service<
  Wire,
  {
    readonly goOffline: Effect.Effect<void>
    readonly goOnline: Effect.Effect<void>
    readonly dropAfterNextSend: Effect.Effect<void>
  }
>()("chat-primitives/e2e/Wire") {}

const SendFrame = Schema.fromJsonString(Schema.TaggedStruct("Request", { tag: Schema.Literal("send") }))

const isSendFrame = (chunk: Uint8Array | string | Socket.CloseEvent): boolean =>
  Predicate.isString(chunk) && Option.isSome(Schema.decodeOption(SendFrame)(chunk))

const dropped = new Socket.SocketError({
  reason: new Socket.SocketCloseError({ code: 1006, closeReason: "the network dropped" })
})

const unreachable = new Socket.SocketError({
  reason: new Socket.SocketOpenError({ kind: "Unknown", cause: "the network is offline" })
})

export const serverLayer = HttpRouter.serve(
  RpcServer.layerHttp({ group: ContractRpcs, path: "/rpc", protocol: "websocket" }).pipe(
    Layer.provide([handlers, RpcSerialization.layerJson])
  ),
  { disableLogger: true, disableListenLog: true }
).pipe(
  Layer.provideMerge(BunHttpServer.layer({ port: 0, hostname: "127.0.0.1" })),
  Layer.provideMerge(ReferenceBackend.layer("full"))
)

const rpcUrl = Effect.gen(function* () {
  const server = yield* HttpServer.HttpServer

  return `${HttpServer.formatAddress(server.address).replace(/^http/, "ws")}/rpc`
})

const cuttable = Effect.gen(function* () {
  const url = yield* rpcUrl
  const socket = yield* Socket.makeWebSocket(url)
  const online = yield* Ref.make(true)
  const dropNextSend = yield* Ref.make(false)
  const cuts = yield* PubSub.unbounded<void>()

  const goOffline = Ref.set(online, false).pipe(Effect.andThen(PubSub.publish(cuts, undefined)), Effect.asVoid)

  const afterWrite = (chunk: Uint8Array | string | Socket.CloseEvent) =>
    isSendFrame(chunk)
      ? Effect.flatMap(Ref.getAndSet(dropNextSend, false), (drop) => (drop ? goOffline : Effect.void))
      : Effect.void

  const reader = Effect.gen(function* () {
    yield* Effect.filterOrFail(
      Ref.get(online),
      (up) => up,
      () => unreachable
    )
    const cut = yield* PubSub.subscribe(cuts)
    const opened = yield* socket.reader
    const severed: Effect.Effect<never, Socket.SocketError> = Effect.andThen(PubSub.take(cut), Effect.fail(dropped))

    return { ...opened, pull: Effect.raceFirst(opened.pull, severed) }
  })

  const writer = Effect.map(socket.writer, (opened) => ({
    write: (chunk: Uint8Array | string | Socket.CloseEvent) => Effect.tap(opened.write(chunk), () => afterWrite(chunk)),
    writeAll: (chunks: readonly [Uint8Array | string, ...Array<Uint8Array | string>]) =>
      Effect.tap(opened.writeAll(chunks), () => Effect.forEach(chunks, afterWrite, { discard: true }))
  }))

  const wire = Wire.of({
    goOffline,
    goOnline: Ref.set(online, true),
    dropAfterNextSend: Ref.set(dropNextSend, true)
  })

  return Context.make(Socket.Socket, Socket.make({ reader, writer })).pipe(Context.add(Wire, wire))
})

export const clientLayer = ChatClient.layer.pipe(
  Layer.provide(RpcClient.layerProtocolSocket({ retryTransientErrors: true })),
  Layer.provide(RpcSerialization.layerJson),
  Layer.provideMerge(Layer.effectContext(cuttable)),
  Layer.provide(BunSocket.layerWebSocketConstructor)
)
