import { assert, describe, it } from "@effect/vitest"
import { Option, Schema } from "effect"
import { split } from "./MarkdownChunks.ts"
import { Cuts, Fragment, prefixesAt } from "./testing/samples.ts"

const Source = Schema.Array(Fragment)

const sourceOf = (chunks: ReturnType<typeof split>): string =>
  chunks.settled.join("") + Option.match(chunks.tail, { onNone: () => "", onSome: (tail) => tail.source })

const isPrefix = (shorter: ReadonlyArray<string>, longer: ReadonlyArray<string>): boolean =>
  shorter.every((chunk, index) => longer[index] === chunk)

describe("Chunks.split", () => {
  it.prop("loses and reorders nothing", [Source, Schema.Boolean], ([fragments, complete]) => {
    const source = fragments.join("")

    assert.strictEqual(sourceOf(split(source, complete)), source)
  })

  it.prop("never changes a settled chunk as more text arrives", [Source, Cuts], ([fragments, cuts]) => {
    const source = fragments.join("")
    const final = split(source, true).settled

    assert.isTrue(prefixesAt(source, cuts).every((prefix) => isPrefix(split(prefix, false).settled, final)))
  })

  it("settles a block once the next one starts", () => {
    assert.deepStrictEqual(split("# Title\n\nFirst para\nstill typ", false), {
      settled: ["# Title\n\n"],
      tail: Option.some({ source: "First para\nstill typ", fenceOpen: false })
    })
  })

  it("waits for the first line after a blank line to finish before settling", () => {
    assert.deepStrictEqual(split("- one\n\n- tw", false).settled, [])
    assert.deepStrictEqual(split("- one\n\n- two\n", false).settled, [])
    assert.deepStrictEqual(split("para\n\nnext\n", false).settled, ["para\n\n"])
  })

  it("keeps a fenced code block with blank lines in one chunk and reports it open while it streams", () => {
    const streaming = split("```ts\nconst a = 1\n\nconst b", false)

    assert.deepStrictEqual(streaming.settled, [])
    assert.isTrue(Option.exists(streaming.tail, (tail) => tail.fenceOpen))
    assert.deepStrictEqual(split("```ts\na\n\nb\n```\n\nafter\n", true).settled, ["```ts\na\n\nb\n```\n\n", "after\n"])
  })

  it("closes a fence only with the same marker, at least as long", () => {
    assert.deepStrictEqual(split("````\na\n```\n\nb\n````\n\nc\n", true).settled, [
      "````\na\n```\n\nb\n````\n\n",
      "c\n"
    ])
    assert.deepStrictEqual(split("~~~\na\n```\n\n~~~\n\nc\n", true).settled, ["~~~\na\n```\n\n~~~\n\n", "c\n"])
  })

  it("keeps loose list items, indented continuations and same-kind list items together", () => {
    assert.deepStrictEqual(split("- a\n\n- b\n\n  more\n\n1. c\n", true).settled, [
      "- a\n\n- b\n\n  more\n\n",
      "1. c\n"
    ])
    assert.deepStrictEqual(split("1. a\n\n2) b\n\ntext\n", true).settled, ["1. a\n\n2) b\n\n", "text\n"])
  })

  it("does not start a chunk of nothing but blank lines", () => {
    assert.deepStrictEqual(split("\n\nHello\n\nWorld", true).settled, ["\n\nHello\n\n", "World"])
  })

  it("has nothing to show for an empty source", () => {
    assert.deepStrictEqual(split("", false), { settled: [], tail: Option.none() })
    assert.deepStrictEqual(split("", true), { settled: [], tail: Option.none() })
  })
})
