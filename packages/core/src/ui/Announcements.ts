import { Option, Schema } from "effect"
import { Author, type Message } from "../protocol/Message.ts"
import { TextPart } from "../protocol/MessagePart.ts"
import { TurnOutcome } from "../protocol/Run.ts"
import { type ThreadEvent, ThreadEventBody } from "../protocol/ThreadEvent.ts"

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

export const phraseFor = ({ body }: ThreadEvent): Option.Option<string> => {
  if (ThreadEventBody.guards.MessageSettled(body)) return replyPhrase(body.message)
  if (ThreadEventBody.guards.TurnEnded(body)) return Option.some(outcomePhrase(body.outcome))
  if (ThreadEventBody.guards.RequestOpened(body)) return Option.some("Waiting for your answer")

  return Option.none()
}
