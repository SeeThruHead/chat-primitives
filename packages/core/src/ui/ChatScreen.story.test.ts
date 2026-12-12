import { assert, describe, it } from "@effect/vitest"
import { Effect, Option } from "effect"
import { Story } from "effect/ui/testing"
import { CommandId, type MessageId } from "../protocol/Ids.ts"
import * as ReferenceThread from "../protocol/testing/ReferenceThread.ts"
import type { SendMode } from "../protocol/Rpcs.ts"
import type { ThreadState } from "../protocol/ThreadState.ts"
import * as Connection from "../sync/Connection.ts"
import { Intent } from "../sync/Intent.ts"
import { ThreadOwner, ThreadOwnerMessage } from "../sync/ThreadOwner.ts"
import * as ThreadSession from "../sync/ThreadSession.ts"
import { ChatScreen, ChatScreenEvents, ChatScreenMessage, connectionText } from "./ChatScreen.ts"
import * as EditDraft from "./EditDraft.ts"
import { LiveAnnouncer, LiveAnnouncerMessage } from "./LiveAnnouncer.ts"
import { answered, followedUp, followUpId, promptId, streaming, threadId } from "./testing/chat.ts"

const viewer = ReferenceThread.person

const sessionOf = (thread: ThreadState): ThreadSession.ThreadSession => ({ ...ThreadSession.make(threadId), thread })

const said = ({
  text,
  mode,
  parentId
}: {
  readonly text: string
  readonly mode: typeof SendMode.Type
  readonly parentId: MessageId | null
}) =>
  ThreadOwnerMessage.Intended({
    intent: Intent.cases.Send.make({ parts: [{ type: "text", text }], mode, parentId })
  })

const firstReply = Option.getOrThrow(
  Option.fromNullOr(followedUp.conversation.messages[followUpId]?.message.parentId ?? null)
)

const opened = Effect.map(Story.make(ChatScreen, { threadId, viewer }), (s) =>
  s.shared(ThreadOwner, ThreadSession.make(threadId))
)

describe("ChatScreen", () => {
  it.effect("queues a plain send and steers when the person chose to", () =>
    Effect.gen(function* () {
      const s = yield* opened

      s.send(ChatScreenMessage.Composed({ text: "Hi", mode: "send" }))
        .sent(ThreadOwner, said({ text: "Hi", mode: "queue", parentId: null }))
        .send(ChatScreenMessage.Composed({ text: "Faster", mode: "steer" }))
        .sent(ThreadOwner, said({ text: "Faster", mode: "steer", parentId: null }))
    })
  )

  it.effect("passes the person's other intents to the thread", () =>
    Effect.gen(function* () {
      const s = yield* opened
      const stop = Intent.cases.Stop.make({ queue: "hold" })

      s.send(ChatScreenMessage.Asked({ intent: stop })).sent(ThreadOwner, ThreadOwnerMessage.Intended({ intent: stop }))
    })
  )

  it.effect("discards an unsent message on the device", () =>
    Effect.gen(function* () {
      const s = yield* opened
      const commandId = CommandId.make(ReferenceThread.uuidAt(9))

      s.send(ChatScreenMessage.Discarded({ commandId })).sent(
        ThreadOwner,
        ThreadOwnerMessage.DiscardedUnsent({ commandId })
      )
    })
  )

  it.effect("says the reply once the turn that was open ends", () =>
    Effect.gen(function* () {
      const s = yield* opened

      s.shared(ThreadOwner, sessionOf(streaming))
        .shared(ThreadOwner, sessionOf(answered))
        .sent(LiveAnnouncer, LiveAnnouncerMessage.Announced({ phrase: "Blue" }))
    })
  )

  it.effect("edits a follow-up prompt into a new version under the same reply", () =>
    Effect.gen(function* () {
      const s = yield* opened

      s.shared(ThreadOwner, sessionOf(followedUp))
        .send(ChatScreenMessage.EditStarted({ messageId: followUpId }))
        .check((current) => assert.strictEqual(current.model.editing?.text, "Why blue?"))
        .send(ChatScreenMessage.EditTyped({ text: "Why not red?" }))
        .send(ChatScreenMessage.EditSaved())
        .sent(ThreadOwner, said({ text: "Why not red?", mode: "queue", parentId: firstReply }))
        .check((current) => assert.isNull(current.model.editing))
    })
  )

  it.effect("keeps a blank edit open and drops edits nobody started", () =>
    Effect.gen(function* () {
      const s = yield* opened

      s.shared(ThreadOwner, sessionOf(followedUp))
        .send(ChatScreenMessage.EditTyped({ text: "ignored" }))
        .send(ChatScreenMessage.EditSaved())
        .check((current) => assert.isNull(current.model.editing))
        .send(ChatScreenMessage.EditStarted({ messageId: promptId }))
        .check((current) => assert.isNull(current.model.editing))
        .send(ChatScreenMessage.EditStarted({ messageId: followUpId }))
        .send(ChatScreenMessage.EditTyped({ text: "  " }))
        .send(ChatScreenMessage.EditSaved())
        .check((current) => assert.strictEqual(current.model.editing?.text, "  "))
        .send(ChatScreenMessage.EditCancelled())
        .check((current) => assert.isNull(current.model.editing))
    })
  )

  it.effect("passes forks and quotes up to the app", () =>
    Effect.gen(function* () {
      const s = yield* opened

      s.send(ChatScreenMessage.Forked({ messageId: promptId }))
        .emitted(ChatScreenEvents.ForkRequested({ messageId: promptId }))
        .send(ChatScreenMessage.Quoted({ messageId: promptId, text: "Name a colour" }))
        .emitted(ChatScreenEvents.QuoteRequested({ messageId: promptId, text: "Name a colour" }))
    })
  )
})

describe("EditDraft.ofMessage", () => {
  it("has nothing to edit for the opening prompt, which no reply comes before", () => {
    assert.isTrue(Option.isNone(EditDraft.ofMessage(answered, promptId)))
  })

  it("starts from a follow-up's text, under the reply it followed", () => {
    assert.deepStrictEqual(
      EditDraft.ofMessage(followedUp, followUpId),
      Option.some({ messageId: followUpId, parentId: firstReply, text: "Why blue?" })
    )
  })
})

describe("ChatScreen.connectionText", () => {
  it("says every connection state in words", () => {
    const states: ReadonlyArray<Connection.Connection> = [
      Connection.Connection.cases.Connecting.make({}),
      Connection.Connection.cases.Live.make({}),
      Connection.Connection.cases.Offline.make({ attempt: 1, reason: "closed" }),
      Connection.Connection.cases.Resyncing.make({}),
      Connection.Connection.cases.Missing.make({})
    ]

    assert.deepStrictEqual(states.map(connectionText), [
      "Connecting",
      "Connected",
      "Offline, reconnecting",
      "Catching up",
      "This thread no longer exists"
    ])
  })
})
