import { assert, describe, it } from "@effect/vitest"
import { Array, Option, Schema } from "effect"
import { MarkdownParser } from "effect/ui/html"
import { Rendering } from "./MarkdownRendering.ts"
import { Cuts, Fragment, ParsableFragment, prefixesAt, reply } from "./testing/samples.ts"
import { advance, type StreamState, start } from "./MarkdownStreamState.ts"

const streamed = (prefixes: ReadonlyArray<string>, whole: string): ReadonlyArray<StreamState> =>
  Array.scan(
    [...prefixes.map((source) => ({ source, complete: false })), { source: whole, complete: true }],
    start({ source: "", complete: false }),
    advance
  )

const keepsSettledChunks = (states: ReadonlyArray<StreamState>): boolean =>
  states.every((state, index) => {
    const next = states[index + 1]
    if (next === undefined) return true

    return state.settled.every((chunk, position) => next.settled[position] === chunk)
  })

const blocksOf = (state: StreamState) =>
  state.settled.flatMap((chunk) =>
    Rendering.match(chunk.rendering, { Whole: ({ blocks }) => blocks, Paragraphs: () => [], Plain: () => [] })
  )

describe("StreamState", () => {
  it.prop(
    "streaming any split of a reply ends exactly where rendering the whole reply at once does",
    [Schema.Array(Fragment), Cuts],
    ([fragments, cuts]) => {
      const whole = fragments.join("")
      const states = streamed(prefixesAt(whole, cuts), whole)

      assert.deepStrictEqual(states.at(-1), start({ source: whole, complete: true }))
    }
  )

  it.prop(
    "a settled chunk is the same value from the delta that settled it to the end, so it never redraws",
    [Schema.Array(Fragment), Cuts],
    ([fragments, cuts]) => {
      const whole = fragments.join("")

      assert.isTrue(keepsSettledChunks(streamed(prefixesAt(whole, cuts), whole)))
    }
  )

  it.prop(
    "splitting a reply that parses cleanly into blocks renders the same blocks as parsing it in one piece",
    [Schema.Array(ParsableFragment)],
    ([fragments]) => {
      const whole = fragments.join("")
      const parsed = MarkdownParser.parseMarkdownLenient(whole, { islands: {} })
      if (parsed.problems.length > 0) return

      assert.deepStrictEqual(blocksOf(start({ source: whole, complete: true })), parsed.document.blocks)
    }
  )

  it("starts again when the source is replaced rather than extended", () => {
    const first = start({ source: "# One\n\nalpha\n\nbeta", complete: false })
    const replaced = advance(first, { source: "# Two\n\ngamma", complete: true })

    assert.deepStrictEqual(replaced, start({ source: "# Two\n\ngamma", complete: true }))
  })

  it("keeps the tail's rendering when only the complete flag changes", () => {
    const finished = `${reply}\n`
    const streaming = start({ source: finished, complete: false })
    const done = advance(streaming, { source: finished, complete: true })
    const tail = Option.getOrThrow(streaming.tail)

    assert.strictEqual(done.settled.at(-1), tail.chunk)
    assert.isTrue(Option.isNone(done.tail))
  })
})
