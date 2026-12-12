import { Layer } from "effect"
import { Case } from "effect/ui/testing"
import { PersistentThreadId } from "../../protocol/ThreadId.ts"
import { ghostThreadId, ownerLayer, threadId, threadOnServer } from "./samples.ts"
import { ThreadProbeApp } from "./ThreadProbe.ts"

export const ThreadOwnerCases = Case.make(ThreadProbeApp, {
  connected: { props: { threadId }, layer: Layer.effectDiscard(threadOnServer).pipe(Layer.provideMerge(ownerLayer)) },
  missingThread: { props: { threadId: PersistentThreadId.make("no-such-thread") }, layer: ownerLayer },
  ghost: { props: { threadId: ghostThreadId }, layer: ownerLayer }
})
