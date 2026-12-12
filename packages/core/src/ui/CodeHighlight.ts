import { Context, Layer, type Option, Schema } from "effect"
import { Language } from "./Language.ts"
import * as Token from "./Token.ts"

export const HighlightRequest = Schema.Struct({
  code: Schema.String,
  language: Schema.Option(Language),
  complete: Schema.Boolean
})

export type HighlightRequest = typeof HighlightRequest.Type

export type Grammar = (code: string, language: Option.Option<Language>) => Token.Tokens

const settledEnd = (request: HighlightRequest): number =>
  request.complete ? request.code.length : request.code.lastIndexOf("\n") + 1

const finishedLinesOnly =
  (grammar: Grammar) =>
  (request: HighlightRequest): Token.Tokens => {
    const end = settledEnd(request)

    return Token.merge([
      ...grammar(request.code.slice(0, end), request.language),
      ...Token.plain(request.code.slice(end))
    ])
  }

export class CodeHighlight extends Context.Service<
  CodeHighlight,
  {
    readonly highlight: (request: HighlightRequest) => Token.Tokens
  }
>()("chat-primitives/ui/CodeHighlight") {
  static readonly fromGrammar = (grammar: Grammar) => CodeHighlight.of({ highlight: finishedLinesOnly(grammar) })

  static readonly plain = CodeHighlight.fromGrammar(Token.plain)

  static readonly layerPlain = Layer.succeed(CodeHighlight, CodeHighlight.plain)
}
