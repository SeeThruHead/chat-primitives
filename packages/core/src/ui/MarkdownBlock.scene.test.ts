import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { MarkdownBlock, plainPresentation, type Presentation } from "./MarkdownBlock.ts"
import { render } from "./MarkdownRendering.ts"

const block = (source: string, presentation: Presentation = plainPresentation) => ({
  chunk: { source, rendering: render({ source, opensDocument: true }) },
  streaming: false,
  ...presentation
})

const withImage = "Look: ![a cat](https://example.com/cat.png)\n"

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

  it.effect("never loads a remote image from model output unless the policy allows it", () =>
    Effect.gen(function* () {
      const denied = yield* HtmlScene.make(MarkdownBlock, block(withImage))
      const allowed = yield* HtmlScene.make(
        MarkdownBlock,
        block(withImage, { ...plainPresentation, remoteImages: true })
      )

      denied.expect(HtmlLocator.role("img", { name: "Image not loaded: a cat" })).toExist()
      denied.expect(Locator.tag("img")).toHaveCount(0)
      allowed.expect(HtmlLocator.role("img", { name: "a cat" })).toHaveAttribute("src", "https://example.com/cat.png")
    })
  )

  it.effect("links from model output never pass a referrer or ranking credit", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(MarkdownBlock, block("See [docs](https://example.com).\n"))

      s.expect(HtmlLocator.role("link", { name: "docs" })).toHaveAttribute("rel", "noopener noreferrer nofollow")
    })
  )

  it.effect("moves model headings below the page's own, never past level six", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(
        MarkdownBlock,
        block("# Top\n\n##### Deep\n", { ...plainPresentation, headingShift: 2 })
      )

      s.expect(HtmlLocator.role("heading", { name: "Top", level: 3 }))
        .toExist()
        .expect(HtmlLocator.role("heading", { name: "Deep", level: 6 }))
        .toExist()
    })
  )
})
