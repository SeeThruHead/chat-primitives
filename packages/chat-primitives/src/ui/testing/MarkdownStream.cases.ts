import { type Duration, Effect, Layer } from "effect"
import { Component } from "effect/ui"
import { Case } from "effect/ui/testing"
import { MarkdownStream, MarkdownStreamMessage } from "../MarkdownStream.ts"
import * as KeywordHighlight from "./KeywordHighlight.ts"
import { reply } from "./samples.ts"

const codeLine = reply.indexOf("export const answer")

const layer = KeywordHighlight.codeViewLayer

export const MarkdownStreamCases = Case.make(MarkdownStream, {
  complete: { props: { source: reply, complete: true }, layer },
  midCodeBlock: { props: { source: reply.slice(0, codeLine + 12), complete: false }, layer },
  streamingNestedCode: {
    props: { source: "# Notes\n> quoted\n- an item\n  ```ts\n  const a = 1\n  return(", complete: false },
    layer
  },
  streamingAfterBrokenParagraph: {
    props: { source: "- an item with <b>raw html</b>\n\n  ```ts\n  const a = 1\n  const", complete: false },
    layer
  },
  justStarted: { props: { source: "# Stream", complete: false }, layer },
  rawHtmlFallsBack: {
    props: { source: "A *fine* paragraph.\n\n<div>raw html is shown as text</div>\n", complete: true },
    layer
  },
  streamedInPieces: {
    props: { source: "", complete: false },
    messages: [
      MarkdownStreamMessage.ChangedSource({ source: reply.slice(0, 40), complete: false }),
      MarkdownStreamMessage.ChangedSource({ source: reply.slice(0, 160), complete: false }),
      MarkdownStreamMessage.ChangedSource({ source: reply, complete: true })
    ],
    layer
  }
})

const highlighterLoadingFor = (duration: Duration.Input) =>
  Layer.unwrap(Effect.as(Effect.sleep(duration), KeywordHighlight.codeViewLayer))

export const SlowHighlighterCases = Case.make(
  MarkdownStream.pipe(Component.provide(highlighterLoadingFor("2 seconds"))),
  { loading: { props: { source: "```ts\nconst a = 1\n```\n", complete: true } } }
)
