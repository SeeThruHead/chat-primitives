import { Array, DateTime, Order, Record, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { type Actor, Initiator } from "../protocol/Actor.ts"
import { ChoiceId, RequestId, UserId } from "../protocol/Ids.ts"
import {
  RequestBody,
  type RequestEntry,
  RequestResponse,
  type RequestsState,
  RequestStatus,
  Resolution
} from "../protocol/Requests.ts"
import { pretty } from "./Display.ts"
import * as ToolCall from "./ToolCall.ts"

export const ApprovalCardProps = Schema.Struct({
  requestId: RequestId,
  permission: RequestBody.cases.Permission,
  status: RequestStatus,
  viewer: Schema.NullOr(UserId)
})

export type ApprovalCardProps = typeof ApprovalCardProps.Type

export const ApprovalCardMessage = UiSchema.TaggedEnum({
  ChoseRemember: { choice: Schema.NullOr(ChoiceId) },
  ClickedAllow: {},
  ClickedDeny: {}
})

export const ApprovalCardEvents = UiSchema.TaggedEnum({
  Responded: { requestId: RequestId, response: RequestResponse }
})

const ApprovalModel = Schema.Struct({ remember: Schema.NullOr(ChoiceId) })

type ApprovalModel = typeof ApprovalModel.Type

const whoFor = (initiator: Initiator, viewer: UserId | null): string =>
  Initiator.match(initiator, {
    Person: ({ userId }) => (userId === viewer ? "you" : userId),
    Agent: ({ agentId }) => `agent ${agentId}`,
    App: ({ serverName }) => `app ${serverName}`,
    Schedule: () => "a schedule",
    Trigger: () => "a trigger",
    Import: () => "an import",
    System: () => "the system"
  })

const throughWhat = (actor: Actor): string => {
  if (actor.channel === "voice") return " by voice"
  if (actor.device === null) return ""

  return ` on ${actor.device}`
}

export const answeredBy = (actor: Actor, viewer: UserId | null): string =>
  `${whoFor(actor.initiator, viewer)}${throughWhat(actor)}`

const verdictOf = (response: RequestResponse): string => (RequestResponse.guards.Allow(response) ? "Allowed" : "Denied")

export const outcomeText = (status: RequestStatus, viewer: UserId | null): string =>
  RequestStatus.match(status, {
    Open: () => "Waiting for your answer",
    Withdrawn: ({ reason }) => `No longer needed (${reason})`,
    Resolved: ({ resolution }) =>
      Resolution.match(resolution, {
        Responded: ({ response, by }) => `${verdictOf(response)} by ${answeredBy(by, viewer)}`,
        SecretProvided: ({ by }) => `Answered by ${answeredBy(by, viewer)}`,
        Completed: () => "Answered"
      })
  })

const byOpening = Order.mapInput(DateTime.Order, (entry: RequestEntry) => entry.request.openedAt)

const cardOf =
  (viewer: UserId | null) =>
  (entry: RequestEntry): ReadonlyArray<ApprovalCardProps> =>
    RequestBody.guards.Permission(entry.request.body)
      ? [{ requestId: entry.request.id, permission: entry.request.body, status: entry.status, viewer }]
      : []

export const propsOf = ({
  requests,
  viewer
}: {
  readonly requests: RequestsState
  readonly viewer: UserId | null
}): ReadonlyArray<ApprovalCardProps> => Array.sort(Record.values(requests.entries), byOpening).flatMap(cardOf(viewer))

const respond = (props: ApprovalCardProps, response: RequestResponse) =>
  ApprovalCardEvents.Responded({ requestId: props.requestId, response })

export const ApprovalCard = Html.component({
  name: "ApprovalCard",
  props: ApprovalCardProps,
  model: ApprovalModel,
  message: ApprovalCardMessage,
  events: ApprovalCardEvents
}).make({
  init: (): ApprovalModel => ({ remember: null }),
  update: {
    ChoseRemember: (_, { choice }) => ({ remember: choice }),
    ClickedAllow: ($) => $.emit(respond($.props, RequestResponse.cases.Allow.make({ remember: $.model.remember }))),
    ClickedDeny: ($) => $.emit(respond($.props, RequestResponse.cases.Deny.make({ interrupt: false })))
  },
  view: (h, model) => {
    const { permission, status, viewer } = h.props
    const open = RequestStatus.guards.Open(status)
    const radio = (label: string, choice: ChoiceId | null) =>
      h.label.children(
        h.input
          .attrs({ type: "radio", name: `remember-${h.props.requestId}` })
          .checked(model.remember === choice)
          .on("click", ApprovalCardMessage.ChoseRemember({ choice })),
        ` ${label}`
      )
    const rememberChoices =
      permission.rememberChoices.length === 0
        ? []
        : [
            h.fieldset.children(
              h.legend.children("Remember"),
              radio("Just this once", null),
              ...permission.rememberChoices.map((choice) => radio(choice.label, choice.id))
            )
          ]
    const allow = h.button
      .attr("type", "button")
      .on("click", ApprovalCardMessage.ClickedAllow())
      .children(permission.actionLabel ?? "Allow")
    const deny = h.button.attr("type", "button").on("click", ApprovalCardMessage.ClickedDeny()).children("Deny")
    const buttons = permission.defaultToDeny ? [deny, allow] : [allow, deny]
    const answers = open ? [...rememberChoices, ...buttons] : []

    return h.div
      .attrs({ role: "group", "aria-label": permission.title })
      .children(
        h.p.children(h.strong.children(permission.title)),
        h.p.children(`Tool ${ToolCall.displayName(permission.tool)}`),
        ...(permission.description === undefined ? [] : [h.p.children(permission.description)]),
        ...(permission.reason === undefined ? [] : [h.p.children(permission.reason)]),
        h.pre.attr("aria-label", "Input").children(pretty(permission.input)),
        h.p.attr("data-status", status._tag).children(outcomeText(status, viewer)),
        ...answers
      )
  }
})
