import { Option, Schema } from "effect"
import { Html } from "effect/ui/html"
import { Case } from "effect/ui/testing"
import { CodeBlock, CodeView } from "../CodeBlock.ts"
import { HighlightRequest } from "../CodeHighlight.ts"
import { Language } from "../Language.ts"
import * as KeywordHighlight from "./KeywordHighlight.ts"
import { pythonStreaming, typescriptSource } from "./samples.ts"

const typescript = { code: typescriptSource, language: Language.makeOption("ts"), complete: true }

export const CodeBlockCases = Case.make(CodeBlock(KeywordHighlight.codeHighlight), {
  typescript: { props: typescript },
  streamingPython: {
    props: { code: pythonStreaming, language: Language.makeOption("python"), complete: false }
  },
  unknownLanguage: {
    props: {
      code: "IDENTIFICATION DIVISION.\nPROGRAM-ID. HELLO.",
      language: Language.makeOption("cobol"),
      complete: true
    }
  },
  noLanguage: {
    props: { code: "plain text in a fence", language: Option.none(), complete: true }
  }
})

const Snippet = Html.component({
  name: "Snippet",
  props: HighlightRequest,
  model: Schema.Struct({}),
  message: Schema.Never
}).make({
  init: () => ({}),
  update: {},
  view: (h) => CodeView.render(h, { key: "code", props: h.props, fallback: () => CodeView.fallback(h, h.props) })
})

export const CodeViewCases = Case.make(Snippet, {
  keywords: { props: typescript, layer: KeywordHighlight.codeViewLayer },
  plain: { props: typescript, layer: CodeView.layerPlain }
})
