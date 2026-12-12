import { assert, describe, it } from "@effect/vitest"
import { Effect, Option } from "effect"
import { Story } from "effect/ui/testing"
import { MarkdownStream } from "./MarkdownStream.ts"
import { reply } from "./testing/samples.ts"

const sources = (state: { readonly settled: ReadonlyArray<{ readonly source: string }> }) =>
  state.settled.map((chunk) => chunk.source)

describe("MarkdownStream", () => {
  it.effect("settles each block once the next begins and keeps the rest as a live tail", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(MarkdownStream, { source: "# Streaming a reply\n\nHere is\na sho", complete: false })
      assert.deepStrictEqual(sources(s.model), ["# Streaming a reply\n\n"])

      const settledHeading = s.model.settled[0]
      s.props({ source: "# Streaming a reply\n\nHere is\na short answer.\n\n- first\n", complete: false })
      assert.deepStrictEqual(sources(s.model), ["# Streaming a reply\n\n", "Here is\na short answer.\n\n"])
      assert.strictEqual(s.model.settled[0], settledHeading)
      assert.isTrue(Option.isSome(s.model.tail))
    })
  )

  it.effect("settles the tail once the reply is complete", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(MarkdownStream, { source: reply, complete: false })
      s.props({ source: reply, complete: true })

      assert.isTrue(Option.isNone(s.model.tail))
      assert.strictEqual(sources(s.model).join(""), reply)
    })
  )
})
