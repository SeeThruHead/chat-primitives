import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { MessageShellCases, SlowToolBodiesCases } from "./testing/MessageShell.cases.ts"

const reply = HtmlLocator.role("article", { name: "Message from Assistant" })

const liveRegions = [Locator.attr("aria-live"), HtmlLocator.role("status"), HtmlLocator.role("log")]

const landmarks = [
  HtmlLocator.role("region"),
  HtmlLocator.role("navigation"),
  HtmlLocator.role("main"),
  HtmlLocator.role("complementary")
]

type Expecting = { readonly expect: (locator: Locator.Locator) => HtmlPlay.Expect }

const noneOf = (play: Expecting, locators: ReadonlyArray<Locator.Locator>) =>
  Effect.forEach(locators, (locator) => play.expect(locator).toBeAbsent(), { discard: true })

describe("MessageShell", () => {
  it.effect("shows a finished reply with its tool call, reasoning and shifted headings", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MessageShellCases.reply)

      yield* play.expect(reply).toHaveAttribute("aria-busy", "false")
      yield* play.expect(HtmlLocator.role("heading", { name: "Budget", level: 3 })).toExist()
      yield* play
        .expect(HtmlLocator.role("group", { name: "Tool GetMonth on budget" }))
        .toHaveText(/through router Done/)
      yield* play.expect(Locator.text("Reasoning")).toExist()
      yield* noneOf(play, liveRegions)
      yield* noneOf(play, landmarks)
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("shows a tool call plainly while the tool bodies are still loading", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(SlowToolBodiesCases.loading)
      const card = HtmlLocator.role("group", { name: "Tool GetMonth on budget" })

      yield* play.expect(card).toHaveText(/Done.*Result/s)
      yield* TestClock.adjust("2 seconds")
      yield* play.expect(card).toHaveText(/Done.*Result/s)
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("does not load images from model output unless the policy allows it", () =>
    Effect.gen(function* () {
      const denied = yield* HtmlPlay.fromCase(MessageShellCases.reply)
      yield* denied.expect(HtmlLocator.role("img", { name: "Image not loaded: spending chart" })).toExist()
      yield* denied.expect(Locator.tag("img")).toBeAbsent()

      const allowed = yield* HtmlPlay.fromCase(MessageShellCases.replyWithRemoteImages)
      yield* allowed.expect(Locator.tag("img")).toHaveCount(1)
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("marks a streaming reply busy without making it a live region", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MessageShellCases.streaming)

      yield* play.expect(reply).toHaveAttribute("aria-busy", "true")
      yield* play.expect(HtmlLocator.role("group", { name: "Tool GetMonth on budget" })).toHaveText(/Running/)
      yield* noneOf(play, liveRegions)
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("carries the message's language and the person's quote and attachment", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MessageShellCases.personInFrench)
      const prompt = HtmlLocator.role("article", { name: "Message from Shane" })

      yield* play.expect(prompt).toHaveAttribute("lang", "fr")
      yield* play.expect(prompt).toHaveText(/Here is the chart.*Pourquoi décembre \?.*Attachment: receipts\.csv/s)
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("shows notices and hides redacted reasoning", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MessageShellCases.notice)
      const notice = HtmlLocator.role("article", { name: "Message from System" })

      yield* play.expect(notice).toHaveText(/Switched to a smaller model.*Reasoning hidden/s)
      yield* play.expect(Locator.text("secret")).toBeAbsent()
    }).pipe(Effect.provide(TestHost.layer()))
  )
})
