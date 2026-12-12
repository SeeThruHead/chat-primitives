import { Context, type Effect } from "effect"
import type { RpcClient, RpcClientError, RpcGroup } from "effect/rpc"
import type { MessageId } from "../Ids.ts"
import type { RequestBody } from "../Requests.ts"
import { ServerQueries, ThreadCommands, ThreadQueries } from "../Rpcs.ts"
import type { ThreadId } from "../ThreadId.ts"

export const ContractRpcs = ThreadCommands.merge(ThreadQueries, ServerQueries)

export type ContractClient<TransportError = never> = RpcClient.RpcClient<
  RpcGroup.Rpcs<typeof ContractRpcs>,
  TransportError
>

export type ScriptedAgent = {
  readonly streamPreview: (threadId: ThreadId, text: string) => Effect.Effect<void>
  readonly finishTurn: (threadId: ThreadId) => Effect.Effect<void>
  readonly openRequest: (threadId: ThreadId, body: RequestBody) => Effect.Effect<void>
  readonly supersede: (threadId: ThreadId, messageIds: ReadonlyArray<MessageId>) => Effect.Effect<void>
}

export type Harness<TransportError = never> = {
  readonly client: ContractClient<TransportError>
  readonly agent: ScriptedAgent
  readonly restart: Effect.Effect<void>
  readonly reconnect: Effect.Effect<ContractClient<TransportError>, TransportError>
}

export class ContractHarness extends Context.Service<ContractHarness, Harness<RpcClientError.RpcClientError>>()(
  "chat-primitives/protocol/testing/ContractHarness"
) {}
