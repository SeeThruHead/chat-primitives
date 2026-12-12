import { assert, describe, it } from "@effect/vitest"
import { Effect, Predicate } from "effect"
import type { MessageLog } from "effect/ui"
import { TestClock } from "effect/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { MarkdownStreamCases, SlowHighlighterCases } from "./testing/MarkdownStream.cases.ts"
import { MarkdownStreamMessage } from "./MarkdownStream.ts"
import { reply } from "./testing/samples.ts"

const token = (kind: string, text: string) => Locator.and(Locator.className(`tok-${kind}`), Locator.text(text))

const isPropsChange = (entry: MessageLog.Entry): entry is MessageLog.PropsChanged =>
  Predicate.isTagged(entry, "PropsChanged")

const propsChangesOf = (log: ReadonlyArray<MessageLog.Entry>, path: string) =>
  log.filter(isPropsChange).filter((entry) => entry.path === path).length

describe("MarkdownStream", () => {
  it.effect("renders a finished reply with its code highlighted", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MarkdownStreamCases.complete)

      yield* play.expect(HtmlLocator.role("heading", { name: "Streaming a reply" })).toExist()
      yield* play.expect(HtmlLocator.role("figure", { name: "ts code" })).toExist()
      yield* play.expect(token("keyword", "const")).toExist()
      yield* play.expect(token("keyword", "export")).toExist()
      yield* play.expect(HtmlLocator.role("table")).toExist()
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("keeps the code line still streaming plain until its fence closes", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MarkdownStreamCases.midCodeBlock)

      yield* play.expect(token("keyword", "const")).toHaveCount(1)
      yield* play.expect(token("keyword", "export")).toBeAbsent()

      play.root.send(MarkdownStreamMessage.ChangedSource({ source: reply, complete: true }))
      yield* play.expect(token("keyword", "export")).toExist()
      yield* play.expect(token("keyword", "const")).toHaveCount(2)
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("keeps streaming code plain inside a list as well", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MarkdownStreamCases.streamingNestedCode)

      yield* play.expect(HtmlLocator.role("heading", { name: "Notes" })).toExist()
      yield* play.expect(token("keyword", "const")).toExist()
      yield* play.expect(token("keyword", "return")).toBeAbsent()
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("keeps streaming code plain after a paragraph that fell back to text", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MarkdownStreamCases.streamingAfterBrokenParagraph)

      yield* play.expect(Locator.text("- an item with <b>raw html</b>")).toExist()
      yield* play.expect(token("keyword", "const")).toHaveCount(1)
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("never gives a settled block new props while the tail keeps streaming", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(MarkdownStreamCases.justStarted)
      const heading = HtmlLocator.role("heading", { name: "Stream" })

      play.root.send(MarkdownStreamMessage.ChangedSource({ source: "# Stream\n\nfirst words\nand", complete: false }))
      yield* play.expect(heading).toExist()
      const settledBefore = propsChangesOf(play.root.log(), "/MarkdownStream/MarkdownBlock[block-0]")

      play.root.send(
        MarkdownStreamMessage.ChangedSource({
          source: "# Stream\n\nfirst words\nand more\n\n- a list\n",
          complete: false
        })
      )
      play.root.send(
        MarkdownStreamMessage.ChangedSource({
          source: "# Stream\n\nfirst words\nand more\n\n- a list\n- grows",
          complete: true
        })
      )
      yield* play.expect(HtmlLocator.role("listitem")).toHaveCount(2)

      assert.strictEqual(propsChangesOf(play.root.log(), "/MarkdownStream/MarkdownBlock[block-0]"), settledBefore)
      assert.isAbove(propsChangesOf(play.root.log(), "/MarkdownStream/MarkdownBlock[block-1]"), 0)
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("shows code unstyled while the highlighter loads, then highlights it", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(SlowHighlighterCases.loading)

      yield* play.expect(HtmlLocator.role("figure", { name: "ts code" })).toHaveText("const a = 1")
      yield* play.expect(token("keyword", "const")).toBeAbsent()

      yield* TestClock.adjust("2 seconds")
      yield* play.expect(token("keyword", "const")).toExist()
    }).pipe(Effect.provide(TestHost.layer()))
  )

  it.effect("every case mounts", () =>
    Effect.gen(function* () {
      const pieces = yield* HtmlPlay.fromCase(MarkdownStreamCases.streamedInPieces)
      yield* pieces.expect(Locator.text("That is all.")).toExist()
      yield* pieces.expect(HtmlLocator.role("table")).toExist()

      const fallback = yield* HtmlPlay.fromCase(MarkdownStreamCases.rawHtmlFallsBack)
      yield* fallback.expect(Locator.text("<div>raw html is shown as text</div>")).toExist()
    }).pipe(Effect.provide(TestHost.layer()))
  )
})
