import { Layer, Option } from "effect"
import { Case } from "effect/ui/testing"
import { Initiator } from "../../protocol/Actor.ts"
import { ChoiceId, RequestId, ToolCallId, UserId } from "../../protocol/Ids.ts"
import { RequestResponse, RequestStatus, Resolution } from "../../protocol/Requests.ts"
import { permissionBody } from "../../protocol/testing/ReferenceThread.ts"
import { PersistentThreadId } from "../../protocol/ThreadId.ts"
import { ApprovalCard } from "../ApprovalCard.ts"
import * as Branches from "../Branches.ts"
import { BranchNav } from "../BranchNav.ts"
import { CopiedTexts } from "../Clipboard.ts"
import { Composer, draftsLayerMemory } from "../Composer.ts"
import { CopyText, MessageActions } from "../MessageActions.ts"
import * as ThreadDirectory from "../ThreadDirectory.ts"
import { ThreadList } from "../ThreadList.ts"
import * as ToolCall from "../ToolCall.ts"
import { noBodies, ToolCallCard } from "../ToolCallCard.ts"
import { propsOf, TurnControls } from "../TurnControls.ts"
import { promptId, regenerated, stoppedHoldingQueue, streaming, streamingWithQueue } from "./chat.ts"
import { budget, oldNotes, privateChat, recipes, trip, upserted } from "./threads.ts"

export const MessageActionsCases = Case.make(MessageActions, {
  prompt: {
    props: { messageId: promptId, text: "Name a colour", canEdit: true, canRegenerate: false, canFork: true },
    layer: CopyText.layer.pipe(Layer.provideMerge(CopiedTexts.layerMemory))
  }
})

const newestReply = Option.getOrThrow(Option.fromNullOr(regenerated.conversation.activeLeaf))

export const BranchNavCases = Case.make(BranchNav, {
  secondOfTwo: { props: Option.getOrThrow(Branches.positionOf(regenerated.conversation, newestReply)) }
})

const lookup = {
  toolCallId: ToolCallId.make("call-1"),
  tool: { name: "GetMonth", server: "budget", via: { server: "router", name: "call_tool" }, presentation: "generic" }
} as const

export const ToolCallCardCases = Case.make(ToolCallCard(noBodies), {
  streamingInput: {
    props: { ...lookup, stage: ToolCall.Stage.cases.StreamingParams.make({ paramsText: '{"month":"20' }) }
  },
  running: {
    props: {
      ...lookup,
      stage: ToolCall.Stage.cases.Running.make({
        params: { month: "2026-12" },
        progress: Option.some("3 of 9 accounts")
      })
    }
  },
  succeeded: {
    props: {
      ...lookup,
      stage: ToolCall.Stage.cases.Succeeded.make({ params: { month: "2026-12" }, result: { spent: 1200 } })
    }
  },
  failed: {
    props: {
      ...lookup,
      stage: ToolCall.Stage.cases.Failed.make({ params: { month: "2026-12" }, error: "Budget offline" })
    }
  }
})

const requestId = RequestId.make("request-1")
const viewer = UserId.make("sth")

export const ApprovalCardCases = Case.make(ApprovalCard, {
  open: {
    props: {
      requestId,
      permission: {
        ...permissionBody,
        rememberChoices: [{ id: ChoiceId.make("always"), label: "Always for this tool" }]
      },
      status: RequestStatus.cases.Open.make({}),
      viewer
    }
  },
  allowedOnPhone: {
    props: {
      requestId,
      permission: permissionBody,
      status: RequestStatus.cases.Resolved.make({
        resolution: Resolution.cases.Responded.make({
          response: RequestResponse.cases.Allow.make({ remember: null }),
          by: { initiator: Initiator.cases.Person.make({ userId: viewer }), device: "phone", channel: "screen" }
        })
      }),
      viewer
    }
  }
})

const threadId = PersistentThreadId.make("chat-sample")

export const ComposerCases = Case.make(Composer, {
  idle: { props: { threadId, running: false, attachments: [] }, layer: draftsLayerMemory },
  whileRunning: {
    props: { threadId, running: true, attachments: [{ id: "f1", name: "receipts.csv" }] },
    layer: draftsLayerMemory
  }
})

export const TurnControlsCases = Case.make(TurnControls, {
  replying: { props: propsOf(streaming) },
  replyingWithQueue: { props: propsOf(streamingWithQueue) },
  stoppedHoldingQueue: { props: propsOf(stoppedHoldingQueue) },
  finished: { props: propsOf(regenerated) }
})

export const ThreadListCases = Case.make(ThreadList, {
  threads: {
    props: {
      threads: ThreadDirectory.shown(ThreadDirectory.replay([budget, recipes, trip, oldNotes].map(upserted)), false),
      ghosts: [privateChat],
      selected: recipes.id
    }
  }
})
