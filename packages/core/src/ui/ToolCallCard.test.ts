import { assert, describe, it } from "@effect/vitest"
import { Effect, Option } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { ToolCallId } from "../protocol/Ids.ts"
import type { ToolIdentity } from "../protocol/MessagePart.ts"
import * as ToolCall from "./ToolCall.ts"
import { bodyFor, genericBody, noBodies, type ToolBodies, type ToolBody, ToolCallCard } from "./ToolCallCard.ts"

const routedRead: ToolIdentity = {
  name: "read_file",
  server: "files",
  via: { server: "router", name: "mcp__router__call_tool" },
  presentation: "read"
}

const callWith = (stage: ToolCall.Stage, tool: ToolIdentity = routedRead): ToolCall.ToolCall => ({
  toolCallId: ToolCallId.make("call-1"),
  tool,
  stage
})

const fileBody: ToolBody = (h, call) => h.p.children(`File body for ${call.tool.name}`)
const readBody: ToolBody = (h) => h.p.children("Read body")

const bodies: ToolBodies = { tools: { "files/read_file": fileBody }, presentations: { read: readBody } }

const card = HtmlLocator.role("group", { name: "Tool read_file on files" })

describe("ToolCallCard", () => {
  it.effect("names the real tool behind the router and shows the streamed input", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(
        ToolCallCard(noBodies),
        callWith(ToolCall.Stage.cases.StreamingParams.make({ paramsText: '{"path":' }))
      )

      s.expect(card)
        .toHaveText(/read_file on files through router Preparing/)
        .expect(HtmlLocator.label("Input so far"))
        .toHaveText('{"path":')
    })
  )

  it.effect("shows progress, then the result", () =>
    Effect.gen(function* () {
      const running = yield* HtmlScene.make(
        ToolCallCard(noBodies),
        callWith(ToolCall.Stage.cases.Running.make({ params: { path: "a.txt" }, progress: Option.some("half way") }))
      )
      running.expect(card).toHaveText(/Running.*Progress.*half way/s)

      const done = yield* HtmlScene.make(
        ToolCallCard(noBodies),
        callWith(ToolCall.Stage.cases.Succeeded.make({ params: { path: "a.txt" }, result: "contents" }))
      )
      done.expect(card).toHaveText(/Done.*Result.*contents/s)
    })
  )

  it.effect("shows why a call did not finish", () =>
    Effect.gen(function* () {
      const failed = yield* HtmlScene.make(
        ToolCallCard(noBodies),
        callWith(ToolCall.Stage.cases.Failed.make({ params: {}, error: { code: 404 } }))
      )
      failed.expect(card).toHaveText(/Failed.*Error.*404/s)

      const denied = yield* HtmlScene.make(
        ToolCallCard(noBodies),
        callWith(ToolCall.Stage.cases.Denied.make({ params: {}, message: "Not this file" }))
      )
      denied.expect(card).toHaveText(/Denied.*Not this file/s)

      const deniedSilently = yield* HtmlScene.make(
        ToolCallCard(noBodies),
        callWith(ToolCall.Stage.cases.Denied.make({ params: {} }))
      )
      deniedSilently.expect(card).toHaveText(/Denied.*Input.*Denied/s)

      const stopped = yield* HtmlScene.make(
        ToolCallCard(noBodies),
        callWith(ToolCall.Stage.cases.Interrupted.make({ params: {} }), { name: "bash", presentation: "shell" })
      )
      stopped.expect(HtmlLocator.role("group", { name: "Tool bash" })).toHaveText(/bash Stopped/)
    })
  )

  it.effect("uses the body registered for the tool", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(
        ToolCallCard(bodies),
        callWith(ToolCall.Stage.cases.Succeeded.make({ params: {}, result: "x" }))
      )

      s.expect(card).toHaveText(/File body for read_file/)
    })
  )
})

describe("bodyFor", () => {
  it("prefers the tool on its server, then the tool name, then its presentation, then the generic body", () => {
    const named: ToolBodies = { tools: { read_file: fileBody }, presentations: {} }

    assert.strictEqual(bodyFor(bodies, routedRead), fileBody)
    assert.strictEqual(bodyFor(named, routedRead), fileBody)
    assert.strictEqual(bodyFor(bodies, { name: "cat", presentation: "read" }), readBody)
    assert.strictEqual(bodyFor(bodies, { name: "bash", presentation: "shell" }), genericBody)
  })
})
