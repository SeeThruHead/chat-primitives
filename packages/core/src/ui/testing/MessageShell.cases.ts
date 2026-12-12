import { Effect, Layer, Option } from "effect"
import { Component } from "effect/ui"
import { Case } from "effect/ui/testing"
import { AgentId, MessageId, ToolCallId, UserId } from "../../protocol/Ids.ts"
import { Author } from "../../protocol/Message.ts"
import * as ContentPolicy from "../ContentPolicy.ts"
import { ContentPart } from "../MessageContent.ts"
import { MessageShell } from "../MessageShell.ts"
import * as ToolCall from "../ToolCall.ts"
import { ToolCallView } from "../ToolCallCard.ts"
import * as KeywordHighlight from "./KeywordHighlight.ts"

const assistant = Author.cases.Agent.make({ agentId: AgentId.make("assistant") })

const replyText = "# Budget\n\nHere is the chart ![spending chart](https://example.com/chart.png)\n"

const readBudget: ToolCall.ToolCall = {
  toolCallId: ToolCallId.make("call-1"),
  tool: { name: "GetMonth", server: "budget", via: { server: "router", name: "call_tool" }, presentation: "generic" },
  stage: ToolCall.Stage.cases.Succeeded.make({ params: { month: "2026-12" }, result: { spent: 1200 } })
}

const runningBudget: ToolCall.ToolCall = {
  ...readBudget,
  stage: ToolCall.Stage.cases.Running.make({ params: { month: "2026-12" }, progress: Option.none() })
}

const reply = {
  messageId: MessageId.make("reply-1"),
  author: assistant,
  content: [
    ContentPart.cases.Reasoning.make({ text: "Look up December first.", redacted: false }),
    ContentPart.cases.Tool.make({ call: readBudget }),
    ContentPart.cases.Text.make({ text: replyText })
  ],
  streaming: false,
  headingShift: 2
}

const layer = Layer.mergeAll(KeywordHighlight.codeViewLayer, ToolCallView.layerGeneric)

const toolBodiesLoading = Layer.merge(
  KeywordHighlight.codeViewLayer,
  Layer.unwrap(Effect.as(Effect.sleep("2 seconds"), ToolCallView.layerGeneric))
)

export const SlowToolBodiesCases = Case.make(MessageShell.pipe(Component.provide(toolBodiesLoading)), {
  loading: { props: { ...reply, content: [ContentPart.cases.Tool.make({ call: readBudget })] } }
})

export const MessageShellCases = Case.make(MessageShell, {
  reply: { props: reply, layer },
  replyWithRemoteImages: { props: reply, layer: Layer.merge(layer, ContentPolicy.layerAllowRemote) },
  streaming: {
    props: {
      ...reply,
      content: [ContentPart.cases.Tool.make({ call: runningBudget }), ContentPart.cases.Text.make({ text: "# Bud" })],
      streaming: true
    },
    layer
  },
  personInFrench: {
    props: {
      messageId: MessageId.make("prompt-1"),
      author: Author.cases.Person.make({ userId: UserId.make("sth"), name: "Shane" }),
      content: [
        ContentPart.cases.Quote.make({ text: "Here is the chart" }),
        ContentPart.cases.Text.make({ text: "Pourquoi décembre ?" }),
        ContentPart.cases.Attachment.make({ name: "receipts.csv" })
      ],
      lang: "fr",
      streaming: false,
      headingShift: 2
    },
    layer
  },
  notice: {
    props: {
      ...reply,
      author: Author.cases.System.make({}),
      content: [
        ContentPart.cases.Notice.make({ kind: "warning", text: "Switched to a smaller model" }),
        ContentPart.cases.Reasoning.make({ text: "secret", redacted: true })
      ]
    },
    layer
  }
})
