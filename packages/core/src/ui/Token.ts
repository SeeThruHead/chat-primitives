import { Array, Schema } from "effect"

export const TokenKind = Schema.Literals([
  "plain",
  "keyword",
  "string",
  "number",
  "literal",
  "comment",
  "function",
  "type",
  "variable",
  "property",
  "operator",
  "punctuation",
  "regexp",
  "meta"
])

export type TokenKind = typeof TokenKind.Type

export const Token = Schema.Struct({ text: Schema.String, kind: TokenKind })

export type Token = typeof Token.Type

export const Tokens = Schema.Array(Token)

export type Tokens = typeof Tokens.Type

export const plain = (text: string): Tokens => (text === "" ? [] : [{ text, kind: "plain" }])

export const text = (tokens: Tokens): string => tokens.map((token) => token.text).join("")

const sameKind = (left: Token, right: Token): boolean => left.kind === right.kind

const joined = (run: Array.NonEmptyReadonlyArray<Token>): Token => ({
  text: run.map((token) => token.text).join(""),
  kind: Array.headNonEmpty(run).kind
})

export const merge = (tokens: Tokens): Tokens =>
  Array.match(
    tokens.filter((token) => token.text !== ""),
    { onEmpty: () => [], onNonEmpty: (present) => Array.groupWith(present, sameKind).map(joined) }
  )
