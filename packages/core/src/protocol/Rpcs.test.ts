import { assert, describe, it } from "@effect/vitest"
import { Context, Option, PrimaryKey, Schema } from "effect"
import { ClusterSchema } from "effect/cluster"
import { CommandId, MessageId } from "./Ids.ts"
import * as Rpcs from "./Rpcs.ts"
import { PersistentThreadId } from "./ThreadId.ts"
import * as Reference from "./testing/ReferenceThread.ts"

const commandId = Reference.uuidAt(1)

const rpcOf = (group: typeof Rpcs.ThreadCommands, tag: string) => Option.fromUndefinedOr(group.requests.get(tag))

const isPersisted = (group: typeof Rpcs.ThreadCommands, tag: string): Option.Option<boolean> =>
  Option.map(rpcOf(group, tag), (rpc) => Context.get(rpc.annotations, ClusterSchema.Persisted))

const commandTags = [...Rpcs.ThreadCommands.requests.keys()]

const keyOf = (tag: string, encoded: unknown): Option.Option<string> =>
  Option.flatMap(rpcOf(Rpcs.ThreadCommands, tag), (rpc) => {
    const payload: unknown = Schema.decodeUnknownSync(rpc.payloadSchema)(encoded)

    return PrimaryKey.isPrimaryKey(payload) ? Option.some(PrimaryKey.value(payload)) : Option.none()
  })

const encodedSend = {
  commandId,
  threadId: "thread-1",
  messageId: Reference.uuidAt(2),
  parts: [{ type: "text", text: "hi" }],
  mode: "queue",
  settings: {}
}

const decodesWith =
  (schema: Schema.Decoder<unknown>) =>
  (encoded: unknown): boolean =>
    Option.isSome(Schema.decodeUnknownOption(schema)(encoded))

const sendWith = (parent: Rpcs.SendParent): Rpcs.SendTurn => ({
  ...Rpcs.parentFields(parent),
  commandId: CommandId.make(commandId),
  threadId: PersistentThreadId.make("thread-1"),
  messageId: MessageId.make(Reference.uuidAt(2)),
  parts: [{ type: "text", text: "hi" }],
  mode: "queue",
  settings: {}
})

describe("Rpcs", () => {
  it("keys send by its commandId, so a redelivered send is stored once", () => {
    assert.deepStrictEqual(keyOf("send", encodedSend), Option.some(commandId))
    assert.deepStrictEqual(keyOf("resumeQueue", { commandId, threadId: "thread-1" }), Option.some(commandId))
  })

  it("refuses a send that names a parent and a root branch, at the rpc's decode boundary and in the outbox", () => {
    const rooted = { ...encodedSend, branch: "root" }
    const parented = { ...encodedSend, parentId: Reference.uuidAt(3) }
    const both = { ...parented, branch: "root" }

    assert.deepStrictEqual([encodedSend, rooted, parented, both].map(decodesWith(Rpcs.SendTurnPayload)), [
      true,
      true,
      true,
      false
    ])
    assert.isFalse(decodesWith(Rpcs.SendTurn)(both))
  })

  it("reads where a send goes from its fields and writes the fields back", () => {
    const edited = MessageId.make(Reference.uuidAt(3))
    const leaf = MessageId.make(Reference.uuidAt(9))
    const underEdited = Rpcs.SendParent.cases.Message.make({ parentId: edited })
    const parents = [Rpcs.afterActiveLeaf, Rpcs.atRoot, underEdited]

    assert.deepStrictEqual(parents.map(sendWith).map(Rpcs.parentOf), parents)
    assert.deepStrictEqual(parents.map(Rpcs.parentIdGiven(leaf)), [leaf, null, edited])
    assert.deepStrictEqual([Rpcs.siblingUnder(null), Rpcs.siblingUnder(edited)], [Rpcs.atRoot, underEdited])
  })

  it("persists every thread command in the Cluster group except provideSecret", () => {
    commandTags
      .filter((tag) => tag !== "provideSecret")
      .forEach((tag) => assert.deepStrictEqual(isPersisted(Rpcs.PersistedThreadCommands, tag), Option.some(true), tag))
    assert.deepStrictEqual(isPersisted(Rpcs.PersistedThreadCommands, "provideSecret"), Option.some(false))
  })

  it("persists nothing in the plain group the ghost entity uses", () => {
    commandTags.forEach((tag) => assert.deepStrictEqual(isPersisted(Rpcs.ThreadCommands, tag), Option.some(false), tag))
  })

  it("serves the whole command group from both entities and every group from ChatRpcs", () => {
    assert.deepStrictEqual([...Rpcs.ThreadEntity.protocol.requests.keys()], commandTags)
    assert.deepStrictEqual([...Rpcs.GhostThreadEntity.protocol.requests.keys()], commandTags)
    assert.includeMembers(
      [...Rpcs.ChatRpcs.requests.keys()],
      [
        ...commandTags,
        "subscribe",
        "snapshot",
        "listThreads",
        "search",
        "beginUpload",
        "fileAccess",
        "listGrants",
        "serverInfo",
        "present"
      ]
    )
  })
})
