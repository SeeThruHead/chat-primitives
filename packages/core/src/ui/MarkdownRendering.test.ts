import { assert, describe, it } from "@effect/vitest"
import { Piece, Rendering, render } from "./MarkdownRendering.ts"

const tagOf = (rendering: Rendering) =>
  Rendering.match(rendering, { Whole: () => "Whole", Paragraphs: () => "Paragraphs", Plain: () => "Plain" })

const fineText = {
  _tag: "Paragraph",
  content: [
    { _tag: "Text", value: "Fine " },
    { _tag: "Emphasis", content: [{ _tag: "Text", value: "text" }] },
    { _tag: "Text", value: "." }
  ]
} as const

describe("Rendering.render", () => {
  it("parses valid Markdown as a whole", () => {
    const rendering = render({ source: "# Title\n\nSome *text*.\n", opensDocument: true })

    assert.strictEqual(tagOf(rendering), "Whole")
    assert.deepStrictEqual(
      Rendering.match(rendering, {
        Whole: ({ blocks }) => blocks.map((block) => block._tag),
        Paragraphs: () => [],
        Plain: () => []
      }),
      ["Heading", "Paragraph"]
    )
  })

  it("falls back to one paragraph at a time when the whole fails, showing only the bad paragraph as text", () => {
    const rendering = render({ source: "Fine *text*.\n\n<b>raw html</b>\n", opensDocument: true })

    assert.deepStrictEqual(
      rendering,
      Rendering.cases.Paragraphs.make({
        pieces: [Piece.cases.Parsed.make({ blocks: [fineText] }), Piece.cases.Plain.make({ text: "<b>raw html</b>\n" })]
      })
    )
  })

  it("shows the source as plain text when no paragraph parses", () => {
    assert.deepStrictEqual(
      render({ source: "<i>a</i>\n\n<b>b</b>\n", opensDocument: true }),
      Rendering.cases.Plain.make({ text: "<i>a</i>\n\n<b>b</b>" })
    )
  })

  it("treats a pair of rules as frontmatter only where they open the document", () => {
    assert.strictEqual(tagOf(render({ source: "---\n---\n", opensDocument: true })), "Plain")
    assert.strictEqual(tagOf(render({ source: "---\n---\n", opensDocument: false })), "Whole")
  })
})
