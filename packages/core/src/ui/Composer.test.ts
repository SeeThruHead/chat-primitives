import { assert, describe, it, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { Component } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { GhostThreadId, PersistentThreadId } from "../protocol/ThreadId.ts"
import {
  Composer,
  ComposerEvents,
  type ComposerProps,
  ComposerMessage,
  LoadDraft,
  SaveDraft,
  submitsOnKey
} from "./Composer.ts"
import { DraftStore } from "./DraftStore.ts"

const threadId = PersistentThreadId.make("thread-1")
const ghost = GhostThreadId.make("ghost_00000000-0000-4000-8000-000000000001")

const message = HtmlLocator.label("Message")
const send = HtmlLocator.role("button", { name: "Send" })

const idle: ComposerProps = { threadId, running: false, attachments: [] }

const opened = Effect.fnUntraced(function* (props: ComposerProps) {
  const s = yield* HtmlScene.make(Composer, props)

  s.expectExact(LoadDraft).resolve(LoadDraft, ComposerMessage.LoadedDraft({ text: "" }))
  return s
})

describe("Composer", () => {
  it.effect("saves the draft as it is typed and sends it on Enter", () =>
    Effect.gen(function* () {
      const s = yield* opened(idle)

      s.expect(send).toBeDisabled()
      s.keydown(message, "Enter").check((current) => assert.deepStrictEqual(current.emitted, []))
      s.type(message, "  hello  ").expectExact(SaveDraft).resolve(SaveDraft, Component.noop)
      s.keydown(message, "Enter")
        .emitted(ComposerEvents.Sent({ text: "hello", mode: "send", attachments: [] }))
        .expectExact(SaveDraft)
        .resolve(SaveDraft, Component.noop)
        .expect(message)
        .toHaveValue("")
    })
  )

  it.effect("does not send while an input method is composing, or on Shift+Enter", () =>
    Effect.gen(function* () {
      const s = yield* opened(idle)

      s.type(message, "にほん").resolve(SaveDraft, Component.noop)
      s.keydown(message, "Enter", { composing: true })
        .expectIgnored()
        .keydown(message, "Enter", { shift: true })
        .expectIgnored()
        .expect(message)
        .toHaveValue("にほん")
    })
  )

  it.effect("queues or steers while a reply is running", () =>
    Effect.gen(function* () {
      const s = yield* opened({ ...idle, running: true })

      s.type(message, "also this").resolve(SaveDraft, Component.noop)
      s.expect(HtmlLocator.role("button", { name: "Queue" })).toExist()
      s.click(HtmlLocator.role("radio", { name: "Steer it now" }))
        .click(HtmlLocator.role("button", { name: "Steer" }))
        .emitted(ComposerEvents.Sent({ text: "also this", mode: "steer", attachments: [] }))
        .resolve(SaveDraft, Component.noop)
    })
  )

  it.effect("sends attachments without text, and asks the host to attach or remove files", () =>
    Effect.gen(function* () {
      const attachments = [{ id: "f1", name: "receipts.csv" }]
      const s = yield* opened({ ...idle, attachments })

      s.click(HtmlLocator.role("button", { name: "Attach" }))
        .emitted(ComposerEvents.AttachRequested())
        .click(HtmlLocator.role("button", { name: "Remove receipts.csv" }))
        .emitted(ComposerEvents.AttachmentRemoved({ id: "f1" }))
        .click(send)
        .emitted(ComposerEvents.Sent({ text: "", mode: "send", attachments }))
        .resolve(SaveDraft, Component.noop)
    })
  )

  it.effect("restores a saved draft without overwriting what is already typed", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Composer, idle)

      s.keepPending(LoadDraft).type(message, "new words").resolve(SaveDraft, Component.noop)
      s.resolve(LoadDraft, ComposerMessage.LoadedDraft({ text: "old words" }))
        .expect(message)
        .toHaveValue("new words")

      const fresh = yield* HtmlScene.make(Composer, idle)
      fresh
        .resolve(LoadDraft, ComposerMessage.LoadedDraft({ text: "old words" }))
        .expect(message)
        .toHaveValue("old words")
    })
  )

  it.effect("never stores the draft of a ghost thread", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Composer, { ...idle, threadId: ghost })

      s.type(message, "off the record")
        .keydown(message, "Enter")
        .emitted(ComposerEvents.Sent({ text: "off the record", mode: "send", attachments: [] }))
      assert.deepStrictEqual(s.pending, [])
    })
  )

  it("submits only on a plain Enter", () => {
    assert.deepStrictEqual(
      [
        { key: "Enter", shift: false, composing: false },
        { key: "Enter", shift: true, composing: false },
        { key: "Enter", shift: false, composing: true },
        { key: "a", shift: false, composing: false }
      ].map(submitsOnKey),
      [true, false, false, false]
    )
  })
})

layer(Layer.mergeAll(LoadDraft.layer, SaveDraft.layer).pipe(Layer.provideMerge(DraftStore.layerMemory)), {
  buildPerTest: true
})("draft commands", (withDrafts) => {
  withDrafts.effect("keep a draft across a reload and forget it once sent", () =>
    Effect.gen(function* () {
      yield* SaveDraft.make({ threadId, text: "half a thought" }).effect
      const restored = yield* LoadDraft.make({ threadId }).effect

      yield* SaveDraft.make({ threadId, text: "" }).effect
      const afterSending = yield* LoadDraft.make({ threadId }).effect

      assert.deepStrictEqual(
        [restored, afterSending],
        [ComposerMessage.LoadedDraft({ text: "half a thought" }), ComposerMessage.LoadedDraft({ text: "" })]
      )
    })
  )
})
