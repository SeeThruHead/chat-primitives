import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { CodeBlockCases, CodeViewCases } from "./testing/CodeBlock.cases.ts"
import { asRead, typescriptSource } from "./testing/samples.ts"

const keyword = Locator.and(Locator.className("tok-keyword"), Locator.text("import"))

describe("CodeView", () => {
  it.effect("renders through whichever highlighter the app provides", () =>
    Effect.gen(function* () {
      const keywords = yield* HtmlPlay.fromCase(CodeViewCases.keywords)
      yield* keywords.expect(keyword).toExist()

      const plain = yield* HtmlPlay.fromCase(CodeViewCases.plain)
      yield* plain.expect(HtmlLocator.role("figure", { name: "ts code" })).toHaveText(asRead(typescriptSource))
      yield* plain.expect(keyword).toBeAbsent()
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("every case mounts and shows its code", () =>
    Effect.gen(function* () {
      const streaming = yield* HtmlPlay.fromCase(CodeBlockCases.streamingPython)
      yield* streaming.expect(HtmlLocator.role("figure", { name: "python code" })).toExist()

      const unknown = yield* HtmlPlay.fromCase(CodeBlockCases.unknownLanguage)
      yield* unknown
        .expect(HtmlLocator.role("figure", { name: "cobol code" }))
        .toHaveText("IDENTIFICATION DIVISION. PROGRAM-ID. HELLO.")

      const unlabelled = yield* HtmlPlay.fromCase(CodeBlockCases.noLanguage)
      yield* unlabelled.expect(HtmlLocator.role("figure", { name: "Code" })).toExist()
    }).pipe(Effect.provide(TestHost.layer()))
  )
})
