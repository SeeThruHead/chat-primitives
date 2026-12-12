import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { MarkdownBlock } from "./MarkdownBlock.ts"
import { render } from "./MarkdownRendering.ts"

const block = (source: string) => ({
  chunk: { source, rendering: render({ source, opensDocument: true }) },
  streaming: false
})

describe("MarkdownBlock", () => {
  it.effect("shows headings, links, lists and tables as their elements", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(
        MarkdownBlock,
        block("# Title\n\nSee [the docs](https://example.com).\n\n- one\n- two\n\n| a | b |\n| - | - |\n| 1 | 2 |\n")
      )

      s.expect(HtmlLocator.role("heading", { name: "Title" }))
        .toExist()
        .expect(HtmlLocator.role("link", { name: "the docs" }))
        .toHaveAttribute("href", "https://example.com")
        .expect(HtmlLocator.role("listitem"))
        .toHaveCount(2)
        .expect(HtmlLocator.role("table"))
        .toExist()
    })
  )

  it.effect("shows a paragraph that fails to parse as its own text, next to the ones that parse", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(MarkdownBlock, block("## Fine\n\n<div>raw</div>\n"))

      s.expect(HtmlLocator.role("heading", { name: "Fine" }))
        .toExist()
        .expect(HtmlLocator.role("paragraph"))
        .toHaveText("<div>raw</div>")
    })
  )

  it.effect("shows the whole block as text when nothing in it parses", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(MarkdownBlock, block("<i>a</i>\n\n<b>b</b>\n"))

      s.expect(HtmlLocator.role("paragraph")).toHaveText("<i>a</i> <b>b</b>")
    })
  )
})
