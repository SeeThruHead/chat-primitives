import { assert, describe, it } from "@effect/vitest"
import { Arbitrary, Array, Effect, Equal, HashMap, Option, Schema } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { ListCursor } from "../protocol/Ids.ts"
import { ArchiveState, ListAction, ThreadListItem } from "../protocol/ThreadList.ts"
import { PersistentThreadId } from "../protocol/ThreadId.ts"
import * as ThreadDirectory from "./ThreadDirectory.ts"
import { badgesOf, ThreadList, ThreadListEvents } from "./ThreadList.ts"
import { budget, oldNotes, privateChat, recipes, summary, trip, upserted } from "./testing/threads.ts"

const Step = Schema.Union([
  Schema.TaggedStruct("Upsert", {
    pick: Schema.Literals([0, 1, 2, 3]),
    minute: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 60 })),
    pinned: Schema.Boolean,
    archived: Schema.Boolean
  }),
  Schema.TaggedStruct("Remove", { pick: Schema.Literals([0, 1, 2, 3]) })
]).pipe(Schema.toTaggedUnion("_tag"))

type Step = typeof Step.Type

const idOf = (pick: number) => PersistentThreadId.make(`thread-${pick}`)

const itemOf = (step: Step, n: number): typeof ThreadListItem.Type =>
  Step.match(step, {
    Upsert: ({ pick, minute, pinned, archived }) =>
      upserted(
        summary({
          id: idOf(pick),
          title: `Thread ${pick}`,
          minute,
          overrides: {
            pinned,
            archived: archived ? ArchiveState.cases.Archived.make({}) : ArchiveState.cases.Active.make({})
          }
        }),
        n
      ),
    Remove: ({ pick }) =>
      ThreadListItem.cases.ThreadRemoved.make({ cursor: ListCursor.make(`c${n}`), threadId: idOf(pick) })
  })

const steps = Arbitrary.schema(Schema.Array(Step))

const lastStepFor = (log: ReadonlyArray<Step>, pick: number): Option.Option<Step> =>
  Array.findLast(log, (step) => step.pick === pick)

describe("ThreadDirectory", () => {
  it.prop("each thread shows its latest summary, and a removed thread is gone", [steps], ([log]) => {
    const directory = ThreadDirectory.replay(log.map(itemOf))

    const shownMinute = (pick: number) =>
      HashMap.get(directory.summaries, idOf(pick)).pipe(
        Option.map((thread) => thread.lastActivityAt.epochMilliseconds / 60_000)
      )
    const expectedMinute = (pick: number) =>
      lastStepFor(log, pick).pipe(
        Option.flatMap((step) => (Step.guards.Upsert(step) ? Option.some(step.minute) : Option.none()))
      )

    assert.isTrue([0, 1, 2, 3].every((pick) => Equal.equals(shownMinute(pick), expectedMinute(pick))))
  })

  it.prop("pinned threads come first, then the most recently active", [steps], ([log]) => {
    const shown = ThreadDirectory.shown(ThreadDirectory.replay(log.map(itemOf)), true)

    assert.isTrue(
      Array.zip(shown, shown.slice(1)).every(([earlier, later]) => ThreadDirectory.listOrder(earlier, later) <= 0)
    )
  })

  it.prop("archived threads stay out of the list unless asked for", [steps], ([log]) => {
    const directory = ThreadDirectory.replay(log.map(itemOf))
    const active = ThreadDirectory.shown(directory, false)

    assert.isTrue(active.every((thread) => ArchiveState.guards.Active(thread.archived)))
    assert.isTrue(ThreadDirectory.shown(directory, true).length >= active.length)
  })

  it("remembers the cursor of the last item", () => {
    assert.deepStrictEqual(ThreadDirectory.replay([upserted(recipes, 7)]).cursor, ListCursor.make("c7"))
  })
})

describe("ThreadList", () => {
  const props = {
    threads: ThreadDirectory.shown(ThreadDirectory.replay([budget, recipes, trip, oldNotes].map(upserted)), false),
    ghosts: [privateChat],
    selected: recipes.id
  }

  it.effect("shows private threads apart from saved ones, then pinned and recent threads", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(ThreadList, props)

      s.expect(HtmlLocator.role("navigation", { name: "Threads" }))
        .toHaveText(/Private chat · Private, not saved.*Trip plan · Pinned.*Weeknight recipes.*December budget/s)
        .expect(HtmlLocator.role("button", { name: /^Weeknight recipes/ }))
        .toHaveAttribute("aria-current", "page")
        .expect(HtmlLocator.role("button", { name: /^Old notes/ }))
        .toHaveCount(0)
    })
  )

  it.effect("passes selection, new threads and list actions up", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(ThreadList, props)

      s.click(HtmlLocator.role("button", { name: /^December budget/ }))
        .emitted(ThreadListEvents.ThreadSelected({ threadId: budget.id }))
        .click(HtmlLocator.role("button", { name: "New private thread" }))
        .emitted(ThreadListEvents.NewThreadRequested({ ghost: true }))
        .click(HtmlLocator.role("button", { name: "Unpin Trip plan" }))
        .emitted(
          ThreadListEvents.ListActionRequested({
            threadId: trip.id,
            action: ListAction.cases.Pin.make({ pinned: false })
          })
        )
        .click(HtmlLocator.role("button", { name: "Archive Weeknight recipes" }))
        .emitted(
          ThreadListEvents.ListActionRequested({
            threadId: recipes.id,
            action: ListAction.cases.Archive.make({ until: null })
          })
        )
    })
  )

  it.effect("offers to unarchive an archived thread", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(ThreadList, { threads: [oldNotes], ghosts: [], selected: null })

      s.click(HtmlLocator.role("button", { name: "Unarchive Old notes" })).emitted(
        ThreadListEvents.ListActionRequested({ threadId: oldNotes.id, action: ListAction.cases.Unarchive.make({}) })
      )
    })
  )

  it("marks what needs attention", () => {
    assert.deepStrictEqual(badgesOf(budget), ["Unread", "Needs you (1)", "Waiting for you"])
    assert.deepStrictEqual(badgesOf(oldNotes), ["Archived"])
  })
})
