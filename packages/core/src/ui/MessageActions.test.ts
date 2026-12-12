import { assert, describe, it, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Clipboard, CopiedTexts } from "./Clipboard.ts"
import { CopyText, MessageActions, MessageActionsEvents, MessageActionsMessage } from "./MessageActions.ts"
import { promptId } from "./testing/chat.ts"

const props = { messageId: promptId, text: "Name a colour", canEdit: true, canRegenerate: false, canFork: true }

const button = (name: string) => HtmlLocator.role("button", { name })

describe("MessageActions", () => {
  it.effect("offers edit and fork on the person's message, not regenerate", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(MessageActions, props)

      s.expect(HtmlLocator.role("group", { name: "Message actions" }))
        .toExist()
        .expect(button("Regenerate"))
        .toHaveCount(0)
        .click(button("Edit"))
        .emitted(MessageActionsEvents.EditRequested({ messageId: promptId }))
        .click(button("Fork"))
        .emitted(MessageActionsEvents.ForkRequested({ messageId: promptId }))
        .click(button("Quote"))
        .emitted(MessageActionsEvents.QuoteRequested({ messageId: promptId, text: "Name a colour" }))
    })
  )

  it.effect("asks for a new answer from a reply", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(MessageActions, { ...props, canEdit: false, canRegenerate: true })

      s.click(button("Regenerate")).emitted(MessageActionsEvents.RegenerateRequested({ messageId: promptId }))
    })
  )

  it.effect("copies the message text and says whether it worked", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(MessageActions, props)

      s.click(button("Copy"))
        .expectExact(CopyText)
        .resolve(CopyText, MessageActionsMessage.Copied({ ok: true }))
        .expect(button("Copied"))
        .toExist()
        .click(button("Copied"))
        .resolve(CopyText, MessageActionsMessage.Copied({ ok: false }))
        .expect(button("Copy failed"))
        .toExist()
    })
  )
})

layer(CopyText.layer.pipe(Layer.provideMerge(CopiedTexts.layerMemory)), { buildPerTest: true })(
  "CopyText",
  (withClipboard) => {
    withClipboard.effect("writes the text to the clipboard", () =>
      Effect.gen(function* () {
        const copied = yield* CopiedTexts

        const result = yield* CopyText.make({ text: "Blue" }).effect
        const texts = yield* copied.all

        assert.deepStrictEqual(result, MessageActionsMessage.Copied({ ok: true }))
        assert.deepStrictEqual(texts, ["Blue"])
      })
    )
  }
)

layer(CopyText.layer.pipe(Layer.provide(Clipboard.layerFrom(() => Promise.reject(new Error("denied"))))))(
  "CopyText without permission",
  (withRefusingClipboard) => {
    withRefusingClipboard.effect("reports that the copy failed instead of failing the command", () =>
      Effect.gen(function* () {
        const result = yield* CopyText.make({ text: "Blue" }).effect

        assert.deepStrictEqual(result, MessageActionsMessage.Copied({ ok: false }))
      })
    )
  }
)
