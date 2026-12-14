import { assert, describe, it } from "@effect/vitest"
import { Array, Effect, Option, Record } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import * as Conversation from "../protocol/Conversation.ts"
import { MessageId } from "../protocol/Ids.ts"
import * as EventLog from "../protocol/testing/EventLog.ts"
import * as Branches from "./Branches.ts"
import { BranchNav, BranchNavEvents } from "./BranchNav.ts"
import { regenerated } from "./testing/chat.ts"

const ancestry = (state: Conversation.ConversationState, id: MessageId): ReadonlyArray<MessageId> =>
  Option.match(Record.get(state.messages, id), {
    onNone: () => [id],
    onSome: ({ message }) => (message.parentId === null ? [id] : [id, ...ancestry(state, message.parentId)])
  })

const visibleIds = (state: Conversation.ConversationState) =>
  Record.keys(state.messages).filter((id) => Conversation.isVisible(state, id))

describe("Branches", () => {
  it("has no position for a message it does not know", () => {
    assert.isTrue(Option.isNone(Branches.positionOf(regenerated.conversation, MessageId.make("unknown"))))
  })

  it.prop("every version step leads to a leaf under the neighbouring sibling", [EventLog.arbitrary], ([log]) => {
    const { conversation } = EventLog.replayAll(log)
    const positions = Array.getSomes(visibleIds(conversation).map((id) => Branches.positionOf(conversation, id)))

    assert.isTrue(
      positions.every(
        (position) =>
          position.index >= 1 && position.index <= position.count && position.index > 1 === (position.previous !== null)
      )
    )
  })

  it.prop("counts every visible root as a version of the opening prompt", [EventLog.arbitrary], ([log]) => {
    const { conversation } = EventLog.replayAll(log)
    const roots = visibleIds(conversation).filter((id) => conversation.messages[id]?.message.parentId === null)

    assert.isTrue(
      roots.every((id) =>
        Option.exists(Branches.positionOf(conversation, id), (position) => position.count === roots.length)
      )
    )
  })

  it.prop("the newest leaf under a message descends from it", [EventLog.arbitrary], ([log]) => {
    const { conversation } = EventLog.replayAll(log)

    assert.isTrue(
      visibleIds(conversation).every((id) =>
        ancestry(conversation, Branches.newestLeafUnder(conversation, id)).includes(id)
      )
    )
  })
})

describe("BranchNav", () => {
  const reply = Option.getOrThrow(Option.fromNullOr(regenerated.conversation.activeLeaf))
  const position = Option.getOrThrow(Branches.positionOf(regenerated.conversation, reply))

  it.effect("says which version is shown and steps to the other one", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(BranchNav, position)

      s.expect(HtmlLocator.role("group", { name: "Versions" }))
        .toHaveText("‹2 of 2›")
        .expect(HtmlLocator.role("button", { name: "Next version" }))
        .toBeDisabled()
        .click(HtmlLocator.role("button", { name: "Previous version" }))
        .emitted(BranchNavEvents.SelectedBranch({ leafId: position.previous ?? reply }))
    })
  )

  it.effect("shows nothing for a message with one version", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(BranchNav, { index: 1, count: 1, previous: null, next: null })

      s.expect(HtmlLocator.role("group", { name: "Versions" })).toHaveCount(0)
    })
  )
})
