import { Array, Match, Option, Schema } from "effect"
import type { View } from "effect/ui"
import { Html, Markdown } from "effect/ui/html"
import { CodeView } from "./CodeBlock.ts"
import type { HighlightRequest } from "./CodeHighlight.ts"
import * as Language from "./Language.ts"
import { Piece, Rendering } from "./MarkdownRendering.ts"
import { Chunk } from "./MarkdownStreamState.ts"

const codeBlocksIn = (blocks: ReadonlyArray<Markdown.Block>): number =>
  Array.reduce(blocks, 0, (count, block) => count + codeBlocksOf(block))

const codeBlocksOf = (block: Markdown.Block): number =>
  Match.value(block).pipe(
    Match.tag("CodeBlock", () => 1),
    Match.tag("List", (list) => codeBlocksIn(list.items.flatMap((item) => item.blocks))),
    Match.tag("Blockquote", "Island", (container) => codeBlocksIn(container.blocks)),
    Match.tag("Heading", "Paragraph", "ThematicBreak", "Table", () => 0),
    Match.exhaustive
  )

const requestFor = (code: Markdown.CodeBlock, complete: boolean): HighlightRequest => ({
  code: code.value,
  language: Option.flatMap(code.language, Language.fromFenceInfo),
  complete
})

export const Presentation = Schema.Struct({
  remoteImages: Schema.Boolean,
  headingShift: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 5 }))
})

export type Presentation = typeof Presentation.Type

export const plainPresentation: Presentation = { remoteImages: false, headingShift: 0 }

type BlocksOptions = {
  readonly blocks: ReadonlyArray<Markdown.Block>
  readonly streaming: boolean
  readonly keyPrefix: string
  readonly presentation: Presentation
}

const isHeadingLevel = Schema.is(Schema.Literals([1, 2, 3, 4, 5, 6]))

export const shifted = (level: number, shift: number): Markdown.HeadingLevel => {
  const deeper = level + shift

  return isHeadingLevel(deeper) ? deeper : 6
}

const BlockedImage = <M>(h: Html.H<M>, image: Markdown.Image) =>
  h.span.attr("role", "img").attr("aria-label", `Image not loaded: ${image.alt}`).children(`[image: ${image.alt}]`)

const Blocks = <M>(h: Html.H<M>, options: BlocksOptions): ReadonlyArray<View.Content<M, CodeView>> => {
  const lastCode = codeBlocksIn(options.blocks) - 1
  const isStillStreaming = (index: number): boolean => options.streaming && index === lastCode
  const { remoteImages, headingShift } = options.presentation

  return Markdown.viewBlocks(
    h,
    { blocks: options.blocks },
    {
      views: {
        Image: (builder, image) =>
          remoteImages ? Markdown.defaultViews.Image(builder, image) : BlockedImage(builder, image),
        Heading: (builder, heading, content) =>
          Markdown.defaultViews.Heading(builder, { ...heading, level: shifted(heading.level, headingShift) }, content),
        Link: (builder, link, content) =>
          builder.a
            .attrs({ href: link.url, title: Option.getOrUndefined(link.title), rel: "noopener noreferrer nofollow" })
            .children(content),
        CodeBlock: (builder, code, index) => {
          const request = requestFor(code, !isStillStreaming(index))

          return CodeView.render(builder, {
            key: `${options.keyPrefix}code-${index}`,
            props: request,
            fallback: () => CodeView.fallback(builder, request)
          })
        }
      }
    }
  )
}

const PlainText = <M>(h: Html.H<M>, text: string) => h.p.style({ whiteSpace: "pre-wrap" }).children(text)

const Pieces = <M>(
  h: Html.H<M>,
  options: {
    readonly pieces: ReadonlyArray<Piece>
    readonly streaming: boolean
    readonly presentation: Presentation
  }
): ReadonlyArray<View.Content<M, CodeView>> =>
  options.pieces.flatMap((piece, index) =>
    Piece.match(piece, {
      Parsed: ({ blocks }) =>
        Blocks(h, {
          blocks,
          streaming: options.streaming && index === options.pieces.length - 1,
          keyPrefix: `${index}-`,
          presentation: options.presentation
        }),
      Plain: ({ text }) => [PlainText(h, text)]
    })
  )

export const MarkdownBlockProps = Schema.Struct({
  chunk: Chunk,
  streaming: Schema.Boolean,
  ...Presentation.fields
})

const RenderingView = <M>(
  h: Html.H<M>,
  props: typeof MarkdownBlockProps.Type
): ReadonlyArray<View.Content<M, CodeView>> =>
  Rendering.match(props.chunk.rendering, {
    Whole: ({ blocks }) => Blocks(h, { blocks, streaming: props.streaming, keyPrefix: "", presentation: props }),
    Paragraphs: ({ pieces }) => Pieces(h, { pieces, streaming: props.streaming, presentation: props }),
    Plain: ({ text }) => [PlainText(h, text)]
  })

export const MarkdownBlock = Html.component({
  name: "MarkdownBlock",
  props: MarkdownBlockProps,
  model: Schema.Struct({}),
  message: Schema.Never
}).make({
  init: () => ({}),
  update: {},
  view: (h) => h.div.children(RenderingView(h, h.props))
})
