import { Array, Option, Schema } from "effect"
import { Markdown, MarkdownParser } from "effect/ui/html"

export const Piece = Schema.TaggedUnion({
  Parsed: { blocks: Schema.Array(Markdown.Block) },
  Plain: { text: Schema.String }
})

export type Piece = typeof Piece.Type

export const Rendering = Schema.TaggedUnion({
  Whole: { blocks: Schema.Array(Markdown.Block) },
  Paragraphs: { pieces: Schema.Array(Piece) },
  Plain: { text: Schema.String }
})

export type Rendering = typeof Rendering.Type

export type Section = { readonly source: string; readonly opensDocument: boolean }

const parseable = (section: Section): string => (section.opensDocument ? section.source : `\n${section.source}`)

const parsedCleanly = (section: Section): Option.Option<ReadonlyArray<Markdown.Block>> => {
  const parsed = MarkdownParser.parseMarkdownLenient(parseable(section), { islands: {} })

  return parsed.problems.length === 0 ? Option.some(parsed.document.blocks) : Option.none()
}

const paragraphsOf = (source: string): ReadonlyArray<string> =>
  source.split(/\n[ \t]*\n/).filter((paragraph) => paragraph.trim() !== "")

const piece =
  (opensDocument: boolean) =>
  (paragraph: string, index: number): Piece =>
    Option.match(parsedCleanly({ source: paragraph, opensDocument: opensDocument && index === 0 }), {
      onSome: (blocks) => Piece.cases.Parsed.make({ blocks }),
      onNone: () => Piece.cases.Plain.make({ text: paragraph })
    })

const byParagraph = (section: Section): Rendering => {
  const pieces = paragraphsOf(section.source).map(piece(section.opensDocument))
  if (Array.every(pieces, Piece.guards.Plain)) return Rendering.cases.Plain.make({ text: section.source.trim() })

  return Rendering.cases.Paragraphs.make({ pieces })
}

export const render = (section: Section): Rendering =>
  Option.match(parsedCleanly(section), {
    onSome: (blocks) => Rendering.cases.Whole.make({ blocks }),
    onNone: () => byParagraph(section)
  })
