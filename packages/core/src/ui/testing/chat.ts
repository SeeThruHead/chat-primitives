import { Array, Option } from "effect"
import { CommandId, MessageId } from "../../protocol/Ids.ts"
import { afterActiveLeaf, atRoot } from "../../protocol/Rpcs.ts"
import { TurnOutcome } from "../../protocol/Run.ts"
import * as ReferenceThread from "../../protocol/testing/ReferenceThread.ts"
import { PersistentThreadId } from "../../protocol/ThreadId.ts"
import type * as ThreadState from "../../protocol/ThreadState.ts"

export const threadId = PersistentThreadId.make("chat-sample")

export const promptId = MessageId.make(ReferenceThread.uuidAt(2001))

type Step = { readonly origin: ReferenceThread.Origin; readonly decision: ReferenceThread.Decision }

const person = (n: number) => ReferenceThread.personOrigin(CommandId.make(ReferenceThread.uuidAt(3000 + n)))

const play = (steps: ReadonlyArray<Step>): ThreadState.ThreadState =>
  Array.reduce(
    steps,
    ReferenceThread.newThread(threadId).state,
    (state, { origin, decision }) => ReferenceThread.decide(state, origin, decision).state
  )

const agent = (decision: ReferenceThread.Decision): Step => ({ origin: ReferenceThread.agentOrigin, decision })

const completed = TurnOutcome.cases.Completed.make({})

const askedAndAnswered: ReadonlyArray<Step> = [
  {
    origin: person(1),
    decision: ReferenceThread.send({
      id: promptId,
      parts: [{ type: "text", text: "Name a colour" }],
      parent: afterActiveLeaf,
      mode: "queue",
      settings: {}
    })
  },
  agent(ReferenceThread.streamPreview("Blue")),
  agent(ReferenceThread.finishTurn(completed))
]

export const answered: ThreadState.ThreadState = play(askedAndAnswered)

const firstReply = (state: ThreadState.ThreadState): MessageId =>
  Option.getOrElse(Option.fromNullOr(state.conversation.activeLeaf), () => promptId)

export const regenerated: ThreadState.ThreadState = play([
  ...askedAndAnswered,
  { origin: person(2), decision: ReferenceThread.regenerate(firstReply(answered)) },
  agent(ReferenceThread.streamPreview("Green")),
  agent(ReferenceThread.finishTurn(completed))
])

export const streaming: ThreadState.ThreadState = play(askedAndAnswered.slice(0, 2))

export const awaitingApproval: ThreadState.ThreadState = play([
  ...askedAndAnswered.slice(0, 2),
  agent(ReferenceThread.openRequest(ReferenceThread.permissionBody)),
  agent(ReferenceThread.openRequestOfKind("Question"))
])

export const followUpId = MessageId.make(ReferenceThread.uuidAt(2003))

export const followedUp: ThreadState.ThreadState = play([
  ...askedAndAnswered,
  {
    origin: person(5),
    decision: ReferenceThread.send({
      id: followUpId,
      parts: [{ type: "text", text: "Why blue?" }],
      parent: afterActiveLeaf,
      mode: "queue",
      settings: {}
    })
  },
  agent(ReferenceThread.streamPreview("It is calm")),
  agent(ReferenceThread.finishTurn(completed))
])

export const queuedId = MessageId.make(ReferenceThread.uuidAt(2002))

const queuedFollowUp: Step = {
  origin: person(3),
  decision: ReferenceThread.send({
    id: queuedId,
    parts: [{ type: "text", text: "And red?" }],
    parent: afterActiveLeaf,
    mode: "queue",
    settings: {}
  })
}

export const streamingWithQueue: ThreadState.ThreadState = play([...askedAndAnswered.slice(0, 2), queuedFollowUp])

export const stoppedHoldingQueue: ThreadState.ThreadState = play([
  ...askedAndAnswered.slice(0, 2),
  queuedFollowUp,
  { origin: person(4), decision: ReferenceThread.stop("hold") }
])

export const rewordedPromptId = MessageId.make(ReferenceThread.uuidAt(2004))

export const rewordedAtRoot: ThreadState.ThreadState = play([
  ...askedAndAnswered,
  {
    origin: person(6),
    decision: ReferenceThread.send({
      id: rewordedPromptId,
      parts: [{ type: "text", text: "Name a shape" }],
      parent: atRoot,
      mode: "queue",
      settings: {}
    })
  },
  agent(ReferenceThread.streamPreview("Square")),
  agent(ReferenceThread.finishTurn(completed))
])
