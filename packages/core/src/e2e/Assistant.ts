import { BunServices, BunSocket } from "@effect/platform-bun"
import { Config, Effect, FileSystem, Layer, Redacted, String } from "effect"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { ChatClient } from "../sync/ChatClient.ts"

export const isRequested = Config.Boolean("CHAT_PRIMITIVES_LIVE").pipe(Config.withDefault(false))

const bearerToken = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const tokenFile = yield* Config.String("CHAT_PRIMITIVES_LIVE_TOKEN_FILE")
  const contents = yield* fs.readFileString(tokenFile)

  return Redacted.make(String.trim(contents))
})

const socketLayer = Effect.gen(function* () {
  const url = yield* Config.String("CHAT_PRIMITIVES_LIVE_URL").pipe(Config.withDefault("ws://127.0.0.1:8798/rpc"))
  const token = yield* bearerToken

  return BunSocket.layerWebSocket(url, { headers: { authorization: `Bearer ${Redacted.value(token)}` } })
})

export const clientLayer = ChatClient.layer.pipe(
  Layer.provide(RpcClient.layerProtocolSocket()),
  Layer.provide(RpcSerialization.layerJson),
  Layer.provide(Layer.unwrap(socketLayer)),
  Layer.provide(BunServices.layer)
)
