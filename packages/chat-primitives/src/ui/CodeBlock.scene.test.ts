import { describe, it } from "@effect/vitest"
import { Effect, Option, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { CodeBlock, CodeView } from "./CodeBlock.ts"
import { HighlightRequest } from "./CodeHighlight.ts"
import { Language } from "./Language.ts"
import * as KeywordHighlight from "./testing/KeywordHighlight.ts"
import { asRead, pythonStreaming, typescriptSource } from "./testing/samples.ts"

const KeywordCodeBlock = CodeBlock(KeywordHighlight.codeHighlight)

const FallbackOnly = Html.component({
  name: "FallbackOnly",
  props: HighlightRequest,
  model: Schema.Struct({}),
  message: Schema.Never
}).make({
  init: () => ({}),
  update: {},
  view: (h) => CodeView.fallback(h, h.props)
})

const token = (kind: string, text: string) => Locator.and(Locator.className(`tok-${kind}`), Locator.text(text))

describe("CodeBlock", () => {
  it.effect("shows the code under a label naming its language, with the highlighter's tokens marked", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(KeywordCodeBlock, {
        code: typescriptSource,
        language: Language.makeOption("ts"),
        complete: true
      })

      s.expect(HtmlLocator.role("figure", { name: "ts code" }))
        .toHaveText(asRead(typescriptSource))
        .expect(token("keyword", "import"))
        .toExist()
        .expect(token("number", "1"))
        .toExist()
    })
  )

  it.effect("keeps the line still streaming plain, then highlights it once it is finished", () =>
    Effect.gen(function* () {
      const language = Language.makeOption("python")
      const s = yield* HtmlScene.make(KeywordCodeBlock, {
        code: `${pythonStreaming} return`,
        language,
        complete: false
      })

      s.expect(token("keyword", "def"))
        .toExist()
        .expect(token("keyword", "return"))
        .toHaveCount(1)
        .props({ code: `${pythonStreaming} return\n`, language, complete: true })
        .expect(HtmlLocator.role("figure", { name: "python code" }))
        .toHaveText(asRead(`${pythonStreaming} return`))
        .expect(token("keyword", "return"))
        .toHaveCount(2)
    })
  )

  it.effect("labels code with no language plainly", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(KeywordCodeBlock, { code: "just text", language: Option.none(), complete: true })

      s.expect(HtmlLocator.role("figure", { name: "Code" })).toHaveText("just text")
    })
  )
})

describe("CodeView.fallback", () => {
  it.effect("shows the code unstyled while no highlighter is available", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(FallbackOnly, {
        code: "const x = 1",
        language: Language.makeOption("ts"),
        complete: true
      })

      s.expect(HtmlLocator.role("figure", { name: "ts code" }))
        .toHaveText("const x = 1")
        .expect(token("keyword", "const"))
        .toBeAbsent()
    })
  )
})
