import { assert, describe, it } from "@effect/vitest"
import { Effect, Option } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import * as Branches from "./Branches.ts"
import { MessageListEvents } from "./MessageList.ts"
import { answered, followUpId, promptId, regenerated, rewordedPromptId } from "./testing/chat.ts"
import { inPromptRow, prompts } from "./testing/locators.ts"
import { MessageListCases, refusedRow } from "./testing/MessageList.cases.ts"

const versions = HtmlLocator.role("group", { name: "Versions" })

const edit = HtmlLocator.role("button", { name: "Edit" })

const refusedCommandId = Option.getOrThrow(Option.fromNullOr(refusedRow.unsent)).commandId

const newestReply = () => Option.getOrThrow(Option.fromNullOr(regenerated.conversation.activeLeaf))

describe("MessageList", () => {
  it.effect("shows the prompt and the newest reply with its versions", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MessageListCases.regenerated)

      yield* play.expect(HtmlLocator.role("feed", { name: "Conversation" })).toHaveAttribute("aria-busy", "false")
      yield* play.expect(HtmlLocator.role("article", { name: "Message from You" })).toHaveText(/Name a colour/)
      yield* play.expect(HtmlLocator.role("article", { name: "Message from Assistant" })).toHaveText(/Green/)
      yield* play.expect(versions).toHaveText(/2 of 2/)
      yield* play.expect(HtmlLocator.role("button", { name: "Regenerate" })).toHaveCount(1)
      yield* play.expect(edit).toHaveCount(1)
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("offers to edit the opening prompt and steps between its root versions", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MessageListCases.rewordedAtRoot)
      const firstAnswer = Option.getOrThrow(Option.fromNullOr(answered.conversation.activeLeaf))

      yield* play.expect(prompts).toHaveText(/Name a shape/)
      yield* play.expect(inPromptRow("Name a shape", versions)).toHaveText(/2 of 2/)
      yield* play.click(inPromptRow("Name a shape", edit))
      yield* play.click(inPromptRow("Name a shape", HtmlLocator.role("button", { name: "Previous version" })))

      assert.deepStrictEqual(play.root.emitted, [
        MessageListEvents.EditRequested({ messageId: rewordedPromptId }),
        MessageListEvents.SelectedBranch({ leafId: firstAnswer })
      ])
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("passes the reader's requests up from each row", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MessageListCases.regenerated)
      const firstReply = Option.getOrThrow(Branches.positionOf(regenerated.conversation, newestReply())).previous

      yield* play.click(HtmlLocator.role("button", { name: "Previous version" }))
      yield* play.click(HtmlLocator.role("button", { name: "Regenerate" }))

      assert.deepStrictEqual(play.root.emitted, [
        ...(firstReply === null ? [] : [MessageListEvents.SelectedBranch({ leafId: firstReply })]),
        MessageListEvents.RegenerateRequested({ messageId: newestReply() })
      ])
      assert.isNotNull(firstReply)
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("offers to edit a follow-up prompt, which has a reply to branch from", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MessageListCases.followedUp)

      yield* play.click(inPromptRow("Why blue?", edit))

      assert.deepStrictEqual(play.root.emitted, [MessageListEvents.EditRequested({ messageId: followUpId })])
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("says whether each unsent message is on its way or refused, and lets the reader discard it", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MessageListCases.unsent)
      const discard = HtmlLocator.role("button", { name: "Discard unsent message" })

      yield* play
        .expect(HtmlLocator.role("feed"))
        .toHaveText(/On its way.*Sending.*Not allowed.*Not sent: SendRejected/)
      yield* play.expect(HtmlLocator.role("group", { name: "Message actions" })).toBeAbsent()
      yield* play.click(Locator.inside(Locator.and(Locator.tag("p"), Locator.text("Not sent")), discard))

      assert.deepStrictEqual(play.root.emitted, [MessageListEvents.DiscardRequested({ commandId: refusedCommandId })])
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("forks and quotes from a row", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MessageListCases.streaming)

      yield* play.click(HtmlLocator.role("button", { name: "Fork" }))
      yield* play.click(HtmlLocator.role("button", { name: "Quote" }))

      assert.deepStrictEqual(play.root.emitted, [
        MessageListEvents.ForkRequested({ messageId: promptId }),
        MessageListEvents.QuoteRequested({ messageId: promptId, text: "Name a colour" })
      ])
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("marks the list busy while a reply streams and offers no actions on it", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MessageListCases.streaming)

      yield* play.expect(HtmlLocator.role("feed", { name: "Conversation" })).toHaveAttribute("aria-busy", "true")
      yield* play.expect(HtmlLocator.role("button", { name: "Regenerate" })).toBeAbsent()
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("passes each row's language to its message", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MessageListCases.inFrench)

      yield* play.expect(HtmlLocator.role("article")).toHaveAttribute("lang", "fr")
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("keeps only the headings of rows past the threshold", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MessageListCases.olderRowsAsStubs)

      yield* play.expect(HtmlLocator.role("heading", { name: "Plan", level: 2 })).toExist()
      yield* play.expect(HtmlLocator.role("heading", { name: "Steps", level: 3 })).toExist()
      yield* play.expect(Locator.text("First this.")).toBeAbsent()
      yield* play.expect(Locator.text("not a heading")).toBeAbsent()
      yield* play.expect(HtmlLocator.role("article")).toHaveCount(2)
    }).pipe(Effect.provide(TestHost.layer()))
  )
})
