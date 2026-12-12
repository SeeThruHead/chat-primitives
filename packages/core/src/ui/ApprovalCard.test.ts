import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { AgentId, ChoiceId, RequestId, UserId } from "../protocol/Ids.ts"
import { RequestResponse, RequestStatus, Resolution } from "../protocol/Requests.ts"
import { Initiator } from "../protocol/Actor.ts"
import { permissionBody } from "../protocol/testing/ReferenceThread.ts"
import {
  answeredBy,
  ApprovalCard,
  ApprovalCardEvents,
  type ApprovalCardProps,
  outcomeText,
  propsOf
} from "./ApprovalCard.ts"
import { awaitingApproval } from "./testing/chat.ts"

const requestId = RequestId.make("request-1")
const me = UserId.make("sth")
const always = ChoiceId.make("always")

const open: ApprovalCardProps = {
  requestId,
  permission: { ...permissionBody, rememberChoices: [{ id: always, label: "Always for this tool" }] },
  status: RequestStatus.cases.Open.make({}),
  viewer: me
}

const card = HtmlLocator.role("group", { name: "Read the budget" })
const button = (name: string) => HtmlLocator.role("button", { name })

const personOnPhone = {
  initiator: Initiator.cases.Person.make({ userId: me }),
  device: "phone",
  channel: "screen"
} as const

describe("ApprovalCard.propsOf", () => {
  it("gives a card for each permission request in the thread, and none for other kinds", () => {
    assert.deepStrictEqual(
      propsOf({ requests: awaitingApproval.requests, viewer: me }).map((props) => [
        props.permission.title,
        props.status._tag,
        props.viewer
      ]),
      [["Read the budget", "Open", me]]
    )
  })
})

describe("ApprovalCard", () => {
  it.effect("allows once by default and names the real tool", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(ApprovalCard, open)

      s.expect(card)
        .toHaveText(/Tool GetMonth on budget/)
        .expect(HtmlLocator.role("radio", { name: "Just this once" }))
        .toBeChecked()
        .click(button("Allow"))
        .emitted(
          ApprovalCardEvents.Responded({ requestId, response: RequestResponse.cases.Allow.make({ remember: null }) })
        )
    })
  )

  it.effect("remembers the chosen scope when allowing", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(ApprovalCard, open)

      s.click(HtmlLocator.role("radio", { name: "Always for this tool" }))
        .expect(HtmlLocator.role("radio", { name: "Always for this tool" }))
        .toBeChecked()
        .click(button("Allow"))
        .emitted(
          ApprovalCardEvents.Responded({ requestId, response: RequestResponse.cases.Allow.make({ remember: always }) })
        )
    })
  )

  it.effect("denies, with deny first when the tool asks to default to it", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(ApprovalCard, {
        ...open,
        permission: {
          ...permissionBody,
          defaultToDeny: true,
          actionLabel: "Read it",
          reason: "Needed for totals",
          description: "Reads one month"
        }
      })

      s.expect(HtmlLocator.role("radio", { name: "Just this once" }))
        .toHaveCount(0)
        .expect(card)
        .toHaveText(/Reads one month.*Needed for totals.*Deny.*Read it/s)
        .click(button("Deny"))
        .emitted(
          ApprovalCardEvents.Responded({ requestId, response: RequestResponse.cases.Deny.make({ interrupt: false }) })
        )
    })
  )

  it.effect("shows who answered and offers no buttons once answered", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(ApprovalCard, {
        ...open,
        status: RequestStatus.cases.Resolved.make({
          resolution: Resolution.cases.Responded.make({
            response: RequestResponse.cases.Allow.make({ remember: null }),
            by: personOnPhone
          })
        })
      })

      s.expect(card)
        .toHaveText(/Allowed by you on phone/)
        .expect(button("Allow"))
        .toHaveCount(0)
    })
  )
})

const by = (initiator: Initiator) => ({ initiator, device: null, channel: "screen" }) as const

describe("outcomeText", () => {
  it("describes every way a request can end", () => {
    const deny = RequestResponse.cases.Deny.make({ interrupt: true })

    assert.deepStrictEqual(
      [
        outcomeText(RequestStatus.cases.Open.make({}), me),
        outcomeText(RequestStatus.cases.Withdrawn.make({ reason: "timeout" }), me),
        outcomeText(
          RequestStatus.cases.Resolved.make({
            resolution: Resolution.cases.Responded.make({
              response: deny,
              by: { ...by(Initiator.cases.Person.make({ userId: UserId.make("kim") })), channel: "voice" }
            })
          }),
          me
        ),
        outcomeText(
          RequestStatus.cases.Resolved.make({
            resolution: Resolution.cases.SecretProvided.make({ by: by(Initiator.cases.System.make({})) })
          }),
          null
        ),
        outcomeText(RequestStatus.cases.Resolved.make({ resolution: Resolution.cases.Completed.make({}) }), null)
      ],
      [
        "Waiting for your answer",
        "No longer needed (timeout)",
        "Denied by kim by voice",
        "Answered by the system",
        "Answered"
      ]
    )
    assert.deepStrictEqual(
      [
        Initiator.cases.Agent.make({ agentId: AgentId.make("helper") }),
        Initiator.cases.App.make({ toolCallId: permissionBody.toolCallId, serverName: "budget" }),
        Initiator.cases.Schedule.make({ scheduleId: "daily" }),
        Initiator.cases.Trigger.make({ triggerId: "hook" }),
        Initiator.cases.Import.make({ source: "archive" })
      ].map((initiator) => answeredBy(by(initiator), me)),
      ["agent helper", "app budget", "a schedule", "a trigger", "an import"]
    )
  })
})
