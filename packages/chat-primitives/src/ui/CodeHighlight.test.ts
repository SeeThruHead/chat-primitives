import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { CodeHighlight, type HighlightRequest } from "./CodeHighlight.ts"
import { Language } from "./Language.ts"
import * as KeywordHighlight from "./testing/KeywordHighlight.ts"
import * as Token from "./Token.ts"

const request = (code: string, complete: boolean): HighlightRequest => ({
  code,
  language: Language.makeOption("ts"),
  complete
})

const highlight = KeywordHighlight.codeHighlight.highlight

describe("CodeHighlight", () => {
  it.prop(
    "keeps every character of the code, in order, however much has streamed",
    [Schema.String, Schema.Boolean],
    ([code, complete]) => {
      assert.strictEqual(Token.text(highlight(request(code, complete))), code)
    }
  )

  it.prop(
    "leaves the unfinished last line plain and highlights the finished lines as if they were whole",
    [Schema.String, Schema.NonEmptyString],
    ([settled, tail]) => {
      const openLine = tail.replaceAll("\n", " ")
      const finished = `${settled}\n`
      const streaming = highlight(request(finished + openLine, false))
      const whole = highlight(request(finished, true))
      const last = streaming.at(-1)

      assert.strictEqual(last?.kind, "plain")
      assert.isTrue(last?.text.endsWith(openLine))
      assert.deepStrictEqual(streaming.slice(0, -1), whole.slice(0, streaming.length - 1))
    }
  )

  it.prop(
    "never puts two tokens of the same kind side by side",
    [Schema.String, Schema.Boolean],
    ([code, complete]) => {
      const tokens = highlight(request(code, complete))

      assert.isTrue(tokens.every((token, index) => token.kind !== tokens[index + 1]?.kind))
      assert.isTrue(tokens.every((token) => token.text !== ""))
    }
  )

  it("streams a keyword plain until its line is finished", () => {
    assert.deepStrictEqual(highlight(request("const a = 1\nconst", false)), [
      { text: "const", kind: "keyword" },
      { text: " a = ", kind: "plain" },
      { text: "1", kind: "number" },
      { text: "\nconst", kind: "plain" }
    ])
  })

  it("has no tokens for empty code", () => {
    assert.deepStrictEqual(highlight(request("", true)), [])
    assert.deepStrictEqual(CodeHighlight.plain.highlight(request("", false)), [])
  })

  it("the plain highlighter never styles anything, so it can stand in for a real one", () => {
    assert.deepStrictEqual(CodeHighlight.plain.highlight(request("const x = 1", true)), Token.plain("const x = 1"))
  })
})
