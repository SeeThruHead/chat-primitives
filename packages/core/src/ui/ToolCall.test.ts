import { assert, describe, it } from "@effect/vitest"
import { Arbitrary, Array, Option, Schema } from "effect"
import { Response } from "effect/ai"
import { ToolCallId } from "../protocol/Ids.ts"
import { ToolPart } from "../protocol/MessagePart.ts"
import * as Run from "../protocol/Run.ts"
import * as ToolCall from "./ToolCall.ts"

const Lifecycle = Schema.Struct({
  reached: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 6 })),
  isFailure: Schema.Boolean,
  identified: Schema.Boolean
})

const Stream = Schema.Struct({
  calls: Schema.Tuple([Lifecycle, Lifecycle, Lifecycle]),
  picks: Schema.Array(Schema.Literals([0, 1, 2]))
})

type Lifecycle = typeof Lifecycle.Type

const callId = (index: number) => `call-${index}`

const realTool = { name: "read_file", server: "files", presentation: "read" } as const

const lifecycleParts = (index: number, lifecycle: Lifecycle): ReadonlyArray<Run.PreviewPart> => {
  const id = callId(index)
  const steps: ReadonlyArray<Run.PreviewPart> = [
    Response.makePart("tool-params-start", { id, name: "lookup", providerExecuted: false }),
    Response.makePart("tool-params-delta", { id, delta: '{"q":' }),
    Response.makePart("tool-params-delta", { id, delta: "1}" }),
    Response.makePart("tool-call", { id, name: "lookup", params: { q: 1 }, providerExecuted: false }),
    Response.makePart("tool-result", {
      id,
      name: "lookup",
      result: "half",
      encodedResult: "half",
      isFailure: false,
      providerExecuted: false,
      preliminary: true
    }),
    Response.makePart("tool-result", {
      id,
      name: "lookup",
      result: "done",
      encodedResult: "done",
      isFailure: lifecycle.isFailure,
      providerExecuted: false,
      preliminary: false
    })
  ]
  const identity: ReadonlyArray<Run.PreviewPart> = lifecycle.identified
    ? [{ type: "tool-identity", toolCallId: ToolCallId.make(id), tool: realTool }]
    : []

  return [...identity, ...steps.slice(0, lifecycle.reached)]
}

const interleave = (
  queues: ReadonlyArray<ReadonlyArray<Run.PreviewPart>>,
  picks: ReadonlyArray<0 | 1 | 2>
): ReadonlyArray<Run.PreviewPart> => {
  const picked = Array.reduce(picks, { queues, out: Array.empty<Run.PreviewPart>() }, (taken, pick) => ({
    queues: taken.queues.map((queue, index) => (index === pick ? queue.slice(1) : queue)),
    out: [...taken.out, ...(taken.queues[pick] ?? []).slice(0, 1)]
  }))

  return [...picked.out, ...picked.queues.flat()]
}

const previewOf = (stream: typeof Stream.Type): ReadonlyArray<Run.PreviewPart> =>
  Array.reduce(
    interleave(
      stream.calls.map((lifecycle, index) => lifecycleParts(index, lifecycle)),
      stream.picks
    ),
    Array.empty<Run.PreviewPart>(),
    Run.appendPart
  )

const expectedStage = (lifecycle: Lifecycle): string => {
  if (lifecycle.reached <= 3) return "StreamingParams"
  if (lifecycle.reached <= 5) return "Running"
  return lifecycle.isFailure ? "Failed" : "Succeeded"
}

const paramsTextAt = ["", "", '{"q":', '{"q":1}']

const startedCalls = (stream: typeof Stream.Type) =>
  stream.calls.flatMap((lifecycle, index) => (lifecycle.reached > 0 ? [{ id: callId(index), lifecycle }] : []))

const findCall = (calls: ReadonlyArray<ToolCall.ToolCall>, id: string) =>
  Array.findFirst(calls, (call) => call.toolCallId === id)

const streams = Arbitrary.schema(Stream)

const streamedSoFar = (stage: ToolCall.Stage): string | undefined =>
  ToolCall.Stage.guards.StreamingParams(stage) ? stage.paramsText : undefined

describe("ToolCall.fromPreview", () => {
  it.prop("shows one card for every call that has started streaming", [streams], ([stream]) => {
    const calls = ToolCall.fromPreview(previewOf(stream))

    assert.deepStrictEqual(
      calls.map((call) => call.toolCallId).toSorted(),
      startedCalls(stream).map(({ id }) => id)
    )
  })

  it.prop("each card is at the stage its stream reached", [streams], ([stream]) => {
    const calls = ToolCall.fromPreview(previewOf(stream))

    assert.isTrue(
      startedCalls(stream).every(({ id, lifecycle }) =>
        Option.exists(findCall(calls, id), (call) => call.stage._tag === expectedStage(lifecycle))
      )
    )
  })

  it.prop("streamed input shows the joined text so far", [streams], ([stream]) => {
    const calls = ToolCall.fromPreview(previewOf(stream))
    const streamingParams = startedCalls(stream).filter(({ lifecycle }) => lifecycle.reached <= 3)

    assert.isTrue(
      streamingParams.every(({ id, lifecycle }) =>
        Option.exists(findCall(calls, id), (call) => streamedSoFar(call.stage) === paramsTextAt[lifecycle.reached])
      )
    )
  })

  it.prop("the identity the backend sent wins over the streamed name", [streams], ([stream]) => {
    const calls = ToolCall.fromPreview(previewOf(stream))

    assert.isTrue(
      startedCalls(stream).every(({ id, lifecycle }) =>
        Option.exists(findCall(calls, id), (call) =>
          lifecycle.identified ? call.tool === realTool : call.tool.name === "lookup"
        )
      )
    )
  })

  it("names the real tool behind a router call", () => {
    assert.deepStrictEqual(
      ToolCall.identityFor("mcp__router__call_tool", { server: "files", tool: "read_file", arguments: {} }),
      {
        name: "read_file",
        server: "files",
        via: { server: "router", name: "mcp__router__call_tool" },
        presentation: "generic"
      }
    )
    assert.deepStrictEqual(ToolCall.identityFor("mcp__router__call_tool", { query: "x" }), {
      name: "mcp__router__call_tool",
      presentation: "generic"
    })
  })

  it("ignores parts that are not about tools", () => {
    assert.deepStrictEqual(ToolCall.fromPreview([Response.makePart("text-delta", { id: "t", delta: "hi" })]), [])
  })

  it("still shows a call whose start or input it never saw", () => {
    const calls = ToolCall.fromPreview([
      Response.makePart("tool-params-delta", { id: "late", delta: "{" }),
      Response.makePart("tool-result", {
        id: "orphan",
        name: "lookup",
        result: 1,
        encodedResult: 1,
        isFailure: false,
        providerExecuted: true,
        preliminary: false
      })
    ])

    assert.deepStrictEqual(
      calls.map((call) => [call.tool.name, call.stage]),
      [
        ["tool", ToolCall.Stage.cases.StreamingParams.make({ paramsText: "{" })],
        ["lookup", ToolCall.Stage.cases.Succeeded.make({ params: undefined, result: 1 })]
      ]
    )
  })
})

describe("ToolCall.fromPart", () => {
  it.prop("a settled tool part keeps its identity, input and outcome", [Arbitrary.schema(ToolPart)], ([part]) => {
    const call = ToolCall.fromPart(part)

    assert.strictEqual(call.tool, part.tool)
    assert.strictEqual(call.stage._tag, part.status._tag)
    assert.isTrue("params" in call.stage && Object.is(call.stage.params, part.params))
  })
})

describe("ToolCall labels", () => {
  it("says where a tool runs and how far it got", () => {
    assert.strictEqual(ToolCall.displayName(realTool), "read_file on files")
    assert.strictEqual(ToolCall.displayName({ name: "bash", presentation: "shell" }), "bash")
    assert.deepStrictEqual(
      [
        ToolCall.Stage.cases.StreamingParams.make({ paramsText: "" }),
        ToolCall.Stage.cases.Running.make({ params: {}, progress: Option.none() }),
        ToolCall.Stage.cases.Succeeded.make({ params: {}, result: 1 }),
        ToolCall.Stage.cases.Failed.make({ params: {}, error: 1 }),
        ToolCall.Stage.cases.Denied.make({ params: {} }),
        ToolCall.Stage.cases.Interrupted.make({ params: {} })
      ].map(ToolCall.statusText),
      ["Preparing", "Running", "Done", "Failed", "Denied", "Stopped"]
    )
  })
})
