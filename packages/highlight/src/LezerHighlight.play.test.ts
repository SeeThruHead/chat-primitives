import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { LezerCodeBlockCases, LezerMarkdownStreamCases } from "./testing/index.ts"

const token = (kind: string, text: string) => Locator.and(Locator.className(`tok-${kind}`), Locator.text(text))

describe("LezerHighlight in a streamed reply", () => {
  it.effect("highlights a finished reply's code with the real grammar", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(LezerMarkdownStreamCases.complete)

      yield* play.expect(HtmlLocator.role("figure", { name: "ts code" })).toExist()
      yield* play.expect(token("keyword", "const")).toHaveCount(2)
      yield* play.expect(token("function", "greet")).toExist()
      yield* play.expect(token("type", "string")).toExist()
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("leaves the line still streaming plain", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(LezerMarkdownStreamCases.midCodeBlock)

      yield* play.expect(token("keyword", "const")).toHaveCount(1)
      yield* play.expect(Locator.text("export const")).toExist()
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("every code block case mounts", () =>
    Effect.gen(function* () {
      const json = yield* HtmlPlay.fromCase(LezerCodeBlockCases.json)
      yield* json.expect(token("property", '"ok"')).toExist()

      const python = yield* HtmlPlay.fromCase(LezerCodeBlockCases.streamingPython)
      yield* python.expect(token("keyword", "def")).toExist()

      const typescript = yield* HtmlPlay.fromCase(LezerCodeBlockCases.typescript)
      yield* typescript.expect(token("string", '"effect"')).toExist()
    }).pipe(Effect.provide(TestHost.layer()))
  )
})
