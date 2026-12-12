import type { Parser, SyntaxNode } from "@lezer/common"
import { getStyleTags, tagHighlighter, tags } from "@lezer/highlight"
import { parser as javascript } from "@lezer/javascript"
import { parser as json } from "@lezer/json"
import { parser as python } from "@lezer/python"
import { Array, Layer, Option, Schema } from "effect"
import { CodeHighlight, CodeView, type Grammar, Token } from "@chat-primitives/core/ui"

const typescript = javascript.configure({ dialect: "ts" })

const parsers: ReadonlyMap<string, Parser> = new Map([
  ["javascript", javascript],
  ["js", javascript],
  ["mjs", javascript],
  ["cjs", javascript],
  ["jsx", javascript.configure({ dialect: "jsx" })],
  ["typescript", typescript],
  ["ts", typescript],
  ["mts", typescript],
  ["tsx", javascript.configure({ dialect: "ts jsx" })],
  ["json", json],
  ["python", python],
  ["py", python]
])

export const languages: ReadonlyArray<string> = [...parsers.keys()]

const kinds = tagHighlighter([
  { tag: tags.comment, class: "comment" },
  { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], class: "keyword" },
  { tag: [tags.string, tags.special(tags.string), tags.character], class: "string" },
  { tag: tags.regexp, class: "regexp" },
  { tag: tags.number, class: "number" },
  { tag: [tags.bool, tags.null, tags.atom, tags.self], class: "literal" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], class: "function" },
  { tag: [tags.typeName, tags.className, tags.namespace], class: "type" },
  { tag: tags.propertyName, class: "property" },
  { tag: tags.variableName, class: "variable" },
  { tag: tags.operator, class: "operator" },
  { tag: [tags.punctuation, tags.bracket, tags.separator], class: "punctuation" },
  { tag: [tags.meta, tags.annotation, tags.processingInstruction], class: "meta" }
])

type Span = { readonly from: number; readonly to: number; readonly kind: Token.TokenKind }

const isTokenKind = Schema.is(Token.TokenKind)

const kindOf = (node: SyntaxNode, inherited: Token.TokenKind): Token.TokenKind =>
  Option.fromNullishOr(getStyleTags(node)).pipe(
    Option.flatMap((style) => Option.fromNullishOr(kinds.style(style.tags))),
    Option.filter(isTokenKind),
    Option.getOrElse(() => inherited)
  )

const isOpaque = (node: SyntaxNode): boolean =>
  Option.exists(Option.fromNullishOr(getStyleTags(node)), (style) => style.opaque)

const children = (node: SyntaxNode): ReadonlyArray<SyntaxNode> =>
  Array.unfold(node.firstChild, (child) =>
    Option.map(Option.fromNullishOr(child), (found) => [found, found.nextSibling])
  )

const uncoveredRanges = (
  node: SyntaxNode,
  inner: ReadonlyArray<SyntaxNode>
): ReadonlyArray<readonly [number, number]> =>
  Array.zip([node.from, ...inner.map((child) => child.to)], [...inner.map((child) => child.from), node.to])

const spans = (node: SyntaxNode, inherited: Token.TokenKind): ReadonlyArray<Span> => {
  const kind = kindOf(node, inherited)
  const inner = isOpaque(node) ? [] : children(node)

  return uncoveredRanges(node, inner).flatMap(([from, to], index) => [
    { from, to, kind },
    ...Option.match(Array.get(inner, index), { onNone: () => [], onSome: (child) => spans(child, kind) })
  ])
}

const tokensOf = (code: string, parser: Parser): Token.Tokens =>
  Token.merge(
    spans(parser.parse(code).topNode, "plain").map((span) => ({
      text: code.slice(span.from, span.to),
      kind: span.kind
    }))
  )

export const grammar: Grammar = (code, language) =>
  Option.flatMap(language, (name) => Option.fromNullishOr(parsers.get(name))).pipe(
    Option.match({ onNone: () => Token.plain(code), onSome: (parser) => tokensOf(code, parser) })
  )

export const codeHighlight = CodeHighlight.fromGrammar(grammar)

export const layer = Layer.succeed(CodeHighlight, codeHighlight)

export const codeViewLayer = CodeView.layer.pipe(Layer.provide(layer))
