import { Layer } from "effect"
import { Case } from "effect/ui/testing"
import * as ReferenceThread from "../../protocol/testing/ReferenceThread.ts"
import { ownerLayer, threadId, threadOnServer } from "../../sync/testing/samples.ts"
import { ChatScreenApp } from "../ChatScreen.ts"
import { draftsLayerMemory } from "../Composer.ts"
import { messageListLayer } from "./MessageList.cases.ts"

export const chatScreenLayer = Layer.mergeAll(ownerLayer, messageListLayer, draftsLayerMemory)

export const viewer = ReferenceThread.person

export const ChatScreenCases = Case.make(ChatScreenApp, {
  connected: {
    props: { threadId, viewer },
    layer: Layer.effectDiscard(threadOnServer).pipe(Layer.provideMerge(chatScreenLayer))
  }
})
