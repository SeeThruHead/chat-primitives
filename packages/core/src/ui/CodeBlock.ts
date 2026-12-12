import { Context, Effect, Layer, Option, Schema } from "effect"
import { Feature } from "effect/ui"
import { Html } from "effect/ui/html"
import { CodeHighlight, HighlightRequest } from "./CodeHighlight.ts"
import type { Language } from "./Language.ts"
import type * as Token from "./Token.ts"

const TokenSpan = <M>(h: Html.H<M>, token: Token.Token) =>
  token.kind === "plain" ? token.text : h.span.class(`tok-${token.kind}`).children(token.text)

const label = (language: Option.Option<Language>): string =>
  Option.match(language, { onNone: () => "Code", onSome: (name) => `${name} code` })

export const CodeTokens = <M>(
  h: Html.H<M>,
  options: { readonly tokens: Token.Tokens; readonly language: Option.Option<Language> }
) =>
  h.figure
    .attr("aria-label", label(options.language))
    .children(
      h.pre
        .attr("data-language", Option.getOrUndefined(options.language))
        .children(h.code.children(options.tokens.map((token) => TokenSpan(h, token))))
    )

export const CodeBlock = (highlight: Context.Service.Shape<typeof CodeHighlight>) =>
  Html.component({
    name: "CodeBlock",
    props: HighlightRequest,
    model: Schema.Struct({}),
    message: Schema.Never
  }).make({
    init: () => ({}),
    update: {},
    view: (h) => CodeTokens(h, { tokens: highlight.highlight(h.props), language: h.props.language })
  })

export class CodeView extends Feature.Service<CodeView>()("chat-primitives/ui/CodeView", {
  props: HighlightRequest
}) {
  static readonly layer = Layer.unwrap(
    Effect.gen(function* () {
      const highlight = yield* CodeHighlight

      return CodeView.toLayer(CodeBlock(highlight))
    })
  )

  static readonly layerPlain = CodeView.layer.pipe(Layer.provide(CodeHighlight.layerPlain))

  static readonly fallback = <M>(h: Html.H<M>, request: HighlightRequest) =>
    CodeTokens(h, { tokens: CodeHighlight.plain.highlight(request), language: request.language })
}
