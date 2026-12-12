import { Array, Option, Record, Schema } from "effect"
import * as Conversation from "../protocol/Conversation.ts"
import { RequestId, TurnId } from "../protocol/Ids.ts"
import { Author, type Message } from "../protocol/Message.ts"
import { TextPart } from "../protocol/MessagePart.ts"
import * as Requests from "../protocol/Requests.ts"
import { TurnOutcome } from "../protocol/Run.ts"
import { type ThreadEvent, ThreadEventBody } from "../protocol/ThreadEvent.ts"
import type { ThreadState } from "../protocol/ThreadState.ts"

const isText = Schema.is(TextPart)

export const plainText = (message: Message): string =>
  message.parts
    .filter(isText)
    .map((part) => part.text)
    .join("\n")
    .trim()

const replyPhrase = (message: Message): Option.Option<string> =>
  Author.guards.Agent(message.author)
    ? Option.some(plainText(message)).pipe(Option.filter((text) => text !== ""))
    : Option.none()

const outcomePhrase = (outcome: TurnOutcome): string =>
  TurnOutcome.match(outcome, {
    Completed: () => "Response complete",
    Interrupted: () => "Response stopped",
    Failed: ({ message }) => `Response failed: ${message}`,
    LimitReached: ({ limit }) => `Response stopped at the ${limit} limit`,
    RouteRefused: () => "Response not sent: it needs a processing route this thread does not allow"
  })

const waitingPhrase = "Waiting for your answer"

export const phraseFor = ({ body }: ThreadEvent): Option.Option<string> => {
  if (ThreadEventBody.guards.MessageSettled(body)) return replyPhrase(body.message)
  if (ThreadEventBody.guards.TurnEnded(body)) return Option.some(outcomePhrase(body.outcome))
  if (ThreadEventBody.guards.RequestOpened(body)) return Option.some(waitingPhrase)

  return Option.none()
}

export const Cue = Schema.Struct({
  openTurn: Schema.NullOr(TurnId),
  waitingOn: Schema.Array(RequestId),
  afterTurn: Schema.NullOr(Schema.String)
})

export type Cue = typeof Cue.Type

export type CueChange = { readonly before: Cue; readonly after: Cue }

export const silence: Cue = { openTurn: null, waitingOn: [], afterTurn: null }

const lastReply = (state: ThreadState): Option.Option<string> =>
  Array.findLast(Conversation.path(state.conversation), (entry) => Author.guards.Agent(entry.message.author)).pipe(
    Option.flatMap((entry) => replyPhrase(entry.message))
  )

const closingPhrase = (state: ThreadState, outcome: TurnOutcome): string =>
  TurnOutcome.guards.Completed(outcome)
    ? Option.getOrElse(lastReply(state), () => outcomePhrase(outcome))
    : outcomePhrase(outcome)

const openRequests = (state: ThreadState): ReadonlyArray<RequestId> =>
  Record.values(state.requests.entries)
    .filter(Requests.isOpen)
    .map((entry) => entry.request.id)

export const cueOf = (state: ThreadState): Cue => ({
  openTurn: state.run.openTurn?.turnId ?? null,
  waitingOn: openRequests(state),
  afterTurn: state.run.lastOutcome === null ? null : closingPhrase(state, state.run.lastOutcome)
})

const isNewlyWaiting = ({ before, after }: CueChange): boolean =>
  after.waitingOn.some((requestId) => !before.waitingOn.includes(requestId))

const closedTurn = ({ before, after }: CueChange): boolean =>
  before.openTurn !== null && after.openTurn !== before.openTurn

export const spoken = (change: CueChange): Option.Option<string> => {
  if (isNewlyWaiting(change)) return Option.some(waitingPhrase)
  if (!closedTurn(change)) return Option.none()

  return Option.fromNullOr(change.after.afterTurn)
}
