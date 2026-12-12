import { assert, describe, it } from "@effect/vitest"
import { type HighlightRequest, Language, Token } from "@chat-primitives/core/ui"
import { Option, Schema } from "effect"
import { codeHighlight } from "./LezerHighlight.ts"

const LanguageName = Schema.Literals(["ts", "tsx", "javascript", "json", "python", "cobol", "Rust"])

const request = (code: string, language: string, complete: boolean): HighlightRequest => ({
  code,
  language: Language.Language.makeOption(language),
  complete
})

const typescript = (code: string) => codeHighlight.highlight(request(code, "ts", true))

const kindOf = (tokens: Token.Tokens, text: string) => tokens.find((token) => token.text === text)?.kind

describe("LezerHighlight", () => {
  it.prop(
    "keeps every character of the code, in order, whatever the language and however much has streamed",
    [Schema.String, LanguageName, Schema.Boolean],
    ([code, language, complete]) => {
      assert.strictEqual(Token.text(codeHighlight.highlight(request(code, language, complete))), code)
    }
  )

  it.prop(
    "leaves the unfinished last line of streaming code plain and highlights the finished lines as if they were whole",
    [Schema.String, Schema.NonEmptyString],
    ([settled, tail]) => {
      const openLine = tail.replaceAll("\n", " ")
      const finished = `${settled}\n`
      const streaming = codeHighlight.highlight(request(finished + openLine, "ts", false))
      const whole = codeHighlight.highlight(request(finished, "ts", true))
      const last = streaming.at(-1)

      assert.strictEqual(last?.kind, "plain")
      assert.isTrue(last?.text.endsWith(openLine))
      assert.deepStrictEqual(streaming.slice(0, -1), whole.slice(0, streaming.length - 1))
    }
  )

  it.prop(
    "never puts two tokens of the same kind side by side",
    [Schema.String, LanguageName, Schema.Boolean],
    ([code, language, complete]) => {
      const tokens = codeHighlight.highlight(request(code, language, complete))

      assert.isTrue(tokens.every((token, index) => token.kind !== tokens[index + 1]?.kind))
      assert.isTrue(tokens.every((token) => token.text !== ""))
    }
  )

  it("names keywords, strings, numbers, comments and types in TypeScript", () => {
    const tokens = typescript('const answer: Answer = 42 // the "answer"\nconst greeting = "hi"')

    assert.strictEqual(kindOf(tokens, "const"), "keyword")
    assert.strictEqual(kindOf(tokens, "Answer"), "type")
    assert.strictEqual(kindOf(tokens, "42"), "number")
    assert.strictEqual(kindOf(tokens, '// the "answer"'), "comment")
    assert.strictEqual(kindOf(tokens, '"hi"'), "string")
  })

  it("highlights Python and JSON", () => {
    const python = codeHighlight.highlight(request("def greet():\n  return None + 1\n", "python", true))
    const json = codeHighlight.highlight(request('{"ok": true}', "json", true))

    assert.strictEqual(kindOf(python, "def"), "keyword")
    assert.strictEqual(kindOf(python, "None"), "literal")
    assert.strictEqual(kindOf(python, "+"), "operator")
    assert.strictEqual(kindOf(json, "true"), "literal")
    assert.strictEqual(kindOf(json, '"ok"'), "property")
  })

  it("shows code in a language it has no grammar for as one plain token", () => {
    assert.deepStrictEqual(codeHighlight.highlight(request("PERFORM X.", "cobol", true)), Token.plain("PERFORM X."))
    assert.deepStrictEqual(codeHighlight.highlight({ code: "x", language: Option.none(), complete: true }), [
      { text: "x", kind: "plain" }
    ])
  })

  it("has no tokens for empty code", () => {
    assert.deepStrictEqual(codeHighlight.highlight(request("", "ts", true)), [])
    assert.deepStrictEqual(codeHighlight.highlight(request("", "cobol", false)), [])
  })

  it("an unclosed string or comment on a finished line still highlights without failing", () => {
    const tokens = codeHighlight.highlight(request('const s = "open\n/* still\n', "ts", false))

    assert.strictEqual(kindOf(tokens, "const"), "keyword")
    assert.strictEqual(Token.text(tokens), 'const s = "open\n/* still\n')
  })
})
