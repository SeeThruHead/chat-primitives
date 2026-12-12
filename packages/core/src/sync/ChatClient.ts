import { Context, Layer } from "effect"
import { type Rpc, RpcClient, type RpcClientError, type RpcGroup } from "effect/rpc"
import { ThreadCommands, ThreadQueries } from "../protocol/Rpcs.ts"

export const ThreadRpcs = ThreadCommands.merge(ThreadQueries)

type ThreadRpc = RpcGroup.Rpcs<typeof ThreadRpcs>

export class ChatClient extends Context.Service<
  ChatClient,
  {
    readonly [Current in ThreadRpc as Current["_tag"]]: (
      input: Rpc.PayloadConstructor<Current>
    ) => RpcClient.RpcClient.Result<Current, RpcClientError.RpcClientError, false, false>
  }
>()("chat-primitives/sync/ChatClient") {
  static readonly layer = Layer.effect(ChatClient, RpcClient.make(ThreadRpcs))
}
