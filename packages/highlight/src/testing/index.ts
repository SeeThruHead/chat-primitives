import { CodeBlock, Language, MarkdownStream } from "@chat-primitives/core/ui"
import { Samples } from "@chat-primitives/core/ui/testing"
import { Case } from "effect/ui/testing"
import * as LezerHighlight from "../LezerHighlight.ts"

export const LezerCodeBlockCases = Case.make(CodeBlock(LezerHighlight.codeHighlight), {
  typescript: {
    props: { code: Samples.typescriptSource, language: Language.Language.makeOption("ts"), complete: true }
  },
  streamingPython: {
    props: { code: Samples.pythonStreaming, language: Language.Language.makeOption("python"), complete: false }
  },
  json: {
    props: {
      code: '{\n  "ok": true,\n  "count": 3\n}\n',
      language: Language.Language.makeOption("json"),
      complete: true
    }
  }
})

export const LezerMarkdownStreamCases = Case.make(MarkdownStream, {
  complete: { props: { source: Samples.reply, complete: true }, layer: LezerHighlight.codeViewLayer },
  midCodeBlock: {
    props: { source: Samples.reply.slice(0, Samples.reply.indexOf("export const answer") + 12), complete: false },
    layer: LezerHighlight.codeViewLayer
  }
})
