import { Layer } from "effect"
import { CodeView } from "../CodeBlock.ts"
import { CodeHighlight, type Grammar } from "../CodeHighlight.ts"
import * as Token from "../Token.ts"

const pieces = /[A-Za-z_]\w*|\d+|\s+|[^\w\s]+/g

const keywords: ReadonlySet<string> = new Set(["const", "let", "def", "return", "import", "from", "export", "function"])

const kindOf = (piece: string): Token.TokenKind => {
  if (keywords.has(piece)) return "keyword"
  if (/^\d+$/.test(piece)) return "number"

  return "plain"
}

export const grammar: Grammar = (code) =>
  Token.merge((code.match(pieces) ?? []).map((piece) => ({ text: piece, kind: kindOf(piece) })))

export const codeHighlight = CodeHighlight.fromGrammar(grammar)

export const layer = Layer.succeed(CodeHighlight, codeHighlight)

export const codeViewLayer = CodeView.layer.pipe(Layer.provide(layer))
