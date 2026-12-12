import { Array, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Conversation from "../protocol/Conversation.ts"
import { MessageId } from "../protocol/Ids.ts"
import { Author } from "../protocol/Message.ts"
import { StopQueue } from "../protocol/Rpcs.ts"
import * as ThreadState from "../protocol/ThreadState.ts"

export const Phase = Schema.Literals(["idle", "running", "awaiting-input", "stopped", "failed", "limited", "refused"])

export type Phase = typeof Phase.Type

export const TurnControlsProps = Schema.Struct({
  phase: Phase,
  queued: Schema.Int,
  queueHeld: Schema.Boolean,
  lastReply: Schema.NullOr(MessageId)
})

export type TurnControlsProps = typeof TurnControlsProps.Type

const phases: Readonly<Record<ThreadState.RunStatus["_tag"], Phase>> = {
  Idle: "idle",
  Running: "running",
  AwaitingInput: "awaiting-input",
  Interrupted: "stopped",
  Failed: "failed",
  LimitReached: "limited",
  RouteRefused: "refused"
}

const phaseOf = (status: ThreadState.RunStatus): Phase => phases[status._tag]

const lastReplyOf = (state: ThreadState.ThreadState): MessageId | null =>
  Option.getOrNull(
    Array.findLast(Conversation.path(state.conversation), (entry) => Author.guards.Agent(entry.message.author)).pipe(
      Option.map((entry) => entry.message.id)
    )
  )

export const propsOf = (state: ThreadState.ThreadState): TurnControlsProps => ({
  phase: phaseOf(ThreadState.runStatus(state)),
  queued: state.run.queue.length,
  queueHeld: state.run.queueHeld,
  lastReply: lastReplyOf(state)
})

export const canResume = (props: TurnControlsProps): boolean => props.queueHeld && props.queued > 0

export const isTurnOpen = (phase: Phase): boolean => phase === "running" || phase === "awaiting-input"

export const phaseText = (phase: Phase): string =>
  ({
    idle: "Ready",
    running: "Replying",
    "awaiting-input": "Waiting for your answer",
    stopped: "Stopped",
    failed: "Reply failed",
    limited: "Stopped at a limit",
    refused: "This route was refused"
  })[phase]

export const TurnControlsMessage = UiSchema.TaggedEnum({
  ClickedStop: { queue: StopQueue },
  ClickedResume: {},
  ClickedRegenerate: { messageId: MessageId }
})

export const TurnControlsEvents = UiSchema.TaggedEnum({
  StopRequested: { queue: StopQueue },
  ResumeQueueRequested: {},
  RegenerateRequested: { messageId: MessageId }
})

const stopChoices: ReadonlyArray<readonly [typeof StopQueue.Type, string]> = [
  ["hold", "Stop and hold the queue"],
  ["continue", "Stop, then send the queue"],
  ["clear", "Stop and clear the queue"]
]

export const TurnControls = Html.component({
  name: "TurnControls",
  props: TurnControlsProps,
  model: Schema.Struct({}),
  message: TurnControlsMessage,
  events: TurnControlsEvents
}).make({
  init: () => ({}),
  update: {
    ClickedStop: ($, { queue }) => $.emit(TurnControlsEvents.StopRequested({ queue })),
    ClickedResume: ($) => $.emit(TurnControlsEvents.ResumeQueueRequested()),
    ClickedRegenerate: ($, { messageId }) => $.emit(TurnControlsEvents.RegenerateRequested({ messageId }))
  },
  view: (h) => {
    const { phase, queued, lastReply } = h.props
    const open = isTurnOpen(phase)
    const button = (label: string, message: typeof TurnControlsMessage.Type) =>
      h.button.attr("type", "button").on("click", message).children(label)
    const stops =
      queued === 0
        ? [button("Stop", TurnControlsMessage.ClickedStop({ queue: "hold" }))]
        : stopChoices.map(([queue, label]) => button(label, TurnControlsMessage.ClickedStop({ queue })))
    const resume = canResume(h.props) ? [button(`Send ${queued} queued`, TurnControlsMessage.ClickedResume())] : []
    const regenerate =
      lastReply === null ? [] : [button("Regenerate", TurnControlsMessage.ClickedRegenerate({ messageId: lastReply }))]

    return h.div
      .attrs({ role: "group", "aria-label": "Turn controls" })
      .children(
        h.p.attr("data-phase", phase).children(phaseText(phase)),
        ...(open ? stops : [...resume, ...regenerate])
      )
  }
})
