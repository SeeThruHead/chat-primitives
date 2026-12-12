import { Array, Option, Record, Schema } from "effect"
import { ToolCallId } from "../protocol/Ids.ts"
import { ToolIdentity, ToolPart, ToolStatus } from "../protocol/MessagePart.ts"
import type { PreviewPart } from "../protocol/Run.ts"

export const Stage = Schema.Union([
  Schema.TaggedStruct("StreamingParams", { paramsText: Schema.String }),
  Schema.TaggedStruct("Running", { params: Schema.Unknown, progress: Schema.Option(Schema.Unknown) }),
  Schema.TaggedStruct("Succeeded", { params: Schema.Unknown, result: Schema.Unknown }),
  Schema.TaggedStruct("Failed", { params: Schema.Unknown, error: Schema.Unknown }),
  Schema.TaggedStruct("Denied", { params: Schema.Unknown, message: Schema.optionalKey(Schema.String) }),
  Schema.TaggedStruct("Interrupted", { params: Schema.Unknown })
]).pipe(Schema.toTaggedUnion("_tag"))

export type Stage = typeof Stage.Type

export const ToolCall = Schema.Struct({ toolCallId: ToolCallId, tool: ToolIdentity, stage: Stage })

export type ToolCall = typeof ToolCall.Type

const RoutedParams = Schema.Struct({ server: Schema.NonEmptyString, tool: Schema.NonEmptyString })

const routerCall = /^mcp__(.+)__call_tool$/

const generic = (name: string): ToolIdentity => ({ name, presentation: "generic" })

export const identityFor = (name: string, params: unknown): ToolIdentity => {
  const router = routerCall.exec(name)?.[1]
  if (router === undefined) return generic(name)

  return Option.match(Schema.decodeUnknownOption(RoutedParams)(params), {
    onNone: () => generic(name),
    onSome: ({ server, tool }) => ({ name: tool, server, via: { server: router, name }, presentation: "generic" })
  })
}

const stageOf = (part: typeof ToolPart.Type): Stage =>
  ToolStatus.match(part.status, {
    Succeeded: ({ result }) => Stage.cases.Succeeded.make({ params: part.params, result }),
    Failed: ({ error }) => Stage.cases.Failed.make({ params: part.params, error }),
    Denied: ({ message }) =>
      Stage.cases.Denied.make({ params: part.params, ...(message === undefined ? {} : { message }) }),
    Interrupted: () => Stage.cases.Interrupted.make({ params: part.params })
  })

export const fromPart = (part: typeof ToolPart.Type): ToolCall => ({
  toolCallId: part.toolCallId,
  tool: part.tool,
  stage: stageOf(part)
})

type Streamed = { readonly name: string; readonly params: unknown; readonly stage: Stage }

type StreamedCall = Streamed & { readonly id: string }

type Fold = {
  readonly calls: ReadonlyArray<StreamedCall>
  readonly identities: Record<string, ToolIdentity>
}

const emptyFold: Fold = { calls: [], identities: {} }

const streaming = (name: string, paramsText: string): Streamed => ({
  name,
  params: undefined,
  stage: Stage.cases.StreamingParams.make({ paramsText })
})

const settledResult = (params: unknown, result: unknown, isFailure: boolean): Stage =>
  isFailure ? Stage.cases.Failed.make({ params, error: result }) : Stage.cases.Succeeded.make({ params, result })

const record = (fold: Fold, id: string, update: (earlier: Option.Option<Streamed>) => Streamed): Fold => {
  const earlier = Array.findFirst(fold.calls, (call) => call.id === id)
  const next: StreamedCall = { ...update(earlier), id }
  const calls = Option.isSome(earlier)
    ? fold.calls.map((call) => (call.id === id ? next : call))
    : Array.append(fold.calls, next)

  return { ...fold, calls }
}

const nameOf = (earlier: Option.Option<Streamed>): string =>
  Option.match(earlier, { onNone: () => "tool", onSome: ({ name }) => name })

const paramsOf = (earlier: Option.Option<Streamed>): unknown =>
  Option.match(earlier, { onNone: () => undefined, onSome: ({ params }) => params })

const step = (fold: Fold, part: PreviewPart): Fold => {
  switch (part.type) {
    case "tool-params-start":
      return record(fold, part.id, () => streaming(part.name, ""))
    case "tool-params-delta":
      return record(fold, part.id, (earlier) => streaming(nameOf(earlier), part.delta))
    case "tool-call":
      return record(fold, part.id, () => ({
        name: part.name,
        params: part.params,
        stage: Stage.cases.Running.make({ params: part.params, progress: Option.none() })
      }))
    case "tool-result":
      return record(fold, part.id, (earlier) => ({
        name: part.name,
        params: paramsOf(earlier),
        stage: part.preliminary
          ? Stage.cases.Running.make({ params: paramsOf(earlier), progress: Option.some(part.result) })
          : settledResult(paramsOf(earlier), part.result, part.isFailure)
      }))
    case "tool-identity":
      return { ...fold, identities: Record.set(fold.identities, part.toolCallId, part.tool) }
    default:
      return fold
  }
}

const toCall = (identities: Fold["identities"], streamed: StreamedCall): ToolCall => ({
  toolCallId: ToolCallId.make(streamed.id),
  tool: Option.getOrElse(Record.get(identities, streamed.id), () => identityFor(streamed.name, streamed.params)),
  stage: streamed.stage
})

export const fromPreview = (parts: ReadonlyArray<PreviewPart>): ReadonlyArray<ToolCall> => {
  const fold = Array.reduce(parts, emptyFold, step)

  return fold.calls.map((streamed) => toCall(fold.identities, streamed))
}

export const statusText = (stage: Stage): string =>
  Stage.match(stage, {
    StreamingParams: () => "Preparing",
    Running: () => "Running",
    Succeeded: () => "Done",
    Failed: () => "Failed",
    Denied: () => "Denied",
    Interrupted: () => "Stopped"
  })

export const displayName = (tool: ToolIdentity): string =>
  tool.server === undefined ? tool.name : `${tool.name} on ${tool.server}`
