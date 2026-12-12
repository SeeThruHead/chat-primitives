import { Context, Effect, Layer, Ref, Schema } from "effect"

export class ClipboardRefused extends Schema.TaggedError<ClipboardRefused, { readonly brand: unique symbol }>(
  "@chat-primitives/ui/ClipboardRefused"
)("ClipboardRefused", {}) {}

export class Clipboard extends Context.Service<
  Clipboard,
  { readonly write: (text: string) => Effect.Effect<void, ClipboardRefused> }
>()("chat-primitives/ui/Clipboard") {
  static readonly layerFrom = (writeText: (text: string) => Promise<void>) =>
    Layer.succeed(
      Clipboard,
      Clipboard.of({
        write: (text) => Effect.tryPromise({ try: () => writeText(text), catch: () => new ClipboardRefused() })
      })
    )
}

export class CopiedTexts extends Context.Service<CopiedTexts, { readonly all: Effect.Effect<ReadonlyArray<string>> }>()(
  "chat-primitives/ui/CopiedTexts"
) {
  static readonly layerMemory = Layer.effectContext(
    Effect.gen(function* () {
      const copied = yield* Ref.make<ReadonlyArray<string>>([])
      const clipboard = Clipboard.of({ write: (text) => Ref.update(copied, (texts) => [...texts, text]) })

      return Context.make(Clipboard, clipboard).pipe(Context.add(CopiedTexts, CopiedTexts.of({ all: Ref.get(copied) })))
    })
  )
}
