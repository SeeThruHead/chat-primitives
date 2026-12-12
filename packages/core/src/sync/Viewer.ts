import { Context, Layer } from "effect"
import type { Actor } from "../protocol/Actor.ts"

export class Viewer extends Context.Service<Viewer, { readonly actor: Actor }>()("chat-primitives/sync/Viewer") {
  static readonly layer = (actor: Actor) => Layer.succeed(Viewer, Viewer.of({ actor }))
}
