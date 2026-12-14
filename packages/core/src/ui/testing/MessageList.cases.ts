import { Layer } from "effect"
import { Case } from "effect/ui/testing"
import { AgentId, CommandId, MessageId } from "../../protocol/Ids.ts"
import { Author } from "../../protocol/Message.ts"
import * as ReferenceThread from "../../protocol/testing/ReferenceThread.ts"
import { CopiedTexts } from "../Clipboard.ts"
import { CopyText } from "../MessageActions.ts"
import { ContentPart } from "../MessageContent.ts"
import { defaultFullRows, MessageList } from "../MessageList.ts"
import { ToolCallView } from "../ToolCallCard.ts"
import { type Row, rowsOf } from "../Transcript.ts"
import { followedUp, regenerated, rewordedAtRoot, streaming } from "./chat.ts"
import * as KeywordHighlight from "./KeywordHighlight.ts"

const planText = "# Plan\n\n```md\n# not a heading\n```\n\n## Steps\n\nFirst this."

const planRow: Row = {
  messageId: MessageId.make("plan"),
  author: Author.cases.Agent.make({ agentId: AgentId.make("assistant") }),
  content: [ContentPart.cases.Text.make({ text: planText })],
  streaming: false,
  text: planText,
  position: null,
  canEdit: false,
  canRegenerate: true,
  unsent: null
}

const unsentRow = (input: { readonly n: number; readonly text: string; readonly rejection: string | null }): Row => ({
  messageId: MessageId.make(ReferenceThread.uuidAt(4000 + input.n)),
  author: Author.cases.Person.make({ userId: ReferenceThread.person }),
  content: [ContentPart.cases.Text.make({ text: input.text })],
  streaming: false,
  text: input.text,
  position: null,
  canEdit: false,
  canRegenerate: false,
  unsent: { commandId: CommandId.make(ReferenceThread.uuidAt(5000 + input.n)), rejection: input.rejection }
})

export const sendingRow = unsentRow({ n: 1, text: "On its way", rejection: null })

export const refusedRow = unsentRow({ n: 2, text: "Not allowed", rejection: "SendRejected" })

export const messageListLayer = Layer.mergeAll(
  KeywordHighlight.codeViewLayer,
  ToolCallView.layerGeneric,
  CopyText.layer.pipe(Layer.provideMerge(CopiedTexts.layerMemory))
)

const layer = messageListLayer

export const MessageListCases = Case.make(MessageList, {
  regenerated: { props: { rows: rowsOf(regenerated), fullRows: defaultFullRows, headingShift: 2 }, layer },
  streaming: { props: { rows: rowsOf(streaming), fullRows: defaultFullRows, headingShift: 2 }, layer },
  inFrench: { props: { rows: [{ ...planRow, lang: "fr" }], fullRows: defaultFullRows, headingShift: 1 }, layer },
  olderRowsAsStubs: {
    props: { rows: [planRow, ...rowsOf(regenerated)], fullRows: 2, headingShift: 1 },
    layer
  },
  followedUp: { props: { rows: rowsOf(followedUp), fullRows: defaultFullRows, headingShift: 2 }, layer },
  rewordedAtRoot: { props: { rows: rowsOf(rewordedAtRoot), fullRows: defaultFullRows, headingShift: 2 }, layer },
  unsent: {
    props: { rows: [sendingRow, refusedRow], fullRows: defaultFullRows, headingShift: 2 },
    layer
  }
})
