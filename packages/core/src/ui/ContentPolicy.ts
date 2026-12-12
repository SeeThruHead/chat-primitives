import { Context, Layer, Schema } from "effect"

export const Policy = Schema.Struct({ remoteImages: Schema.Boolean, linkPreviews: Schema.Boolean })

export type Policy = typeof Policy.Type

export const denyRemote: Policy = { remoteImages: false, linkPreviews: false }

export const allowRemote: Policy = { remoteImages: true, linkPreviews: true }

export const ContentPolicy = Context.Reference<Policy>("chat-primitives/ui/ContentPolicy", {
  defaultValue: () => denyRemote
})

export const layer = (policy: Policy) => Layer.succeed(ContentPolicy, policy)

export const layerAllowRemote = layer(allowRemote)
