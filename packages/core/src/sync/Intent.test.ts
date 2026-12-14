import { assert, describe, it } from "@effect/vitest"
import * as ReferenceThread from "../protocol/testing/ReferenceThread.ts"
import { RequestId } from "../protocol/Ids.ts"
import { afterActiveLeaf, atRoot, QueueEdit, SendParent } from "../protocol/Rpcs.ts"
import { Intent, toCommand } from "./Intent.ts"
import { PendingCommand } from "./Outbox.ts"
import { actor, commandIdAt, messageIdAt, text, threadId } from "./testing/samples.ts"

const minted = { threadId, commandId: commandIdAt(1), messageId: messageIdAt(1), by: actor }

const target = { commandId: commandIdAt(1), threadId }

const requestId = RequestId.make(ReferenceThread.uuidAt(50))

const response = ReferenceThread.responseFor(ReferenceThread.permissionBody)

describe("Intent.toCommand", () => {
  it("sends the person's words with the minted message id, under no branch by default", () => {
    assert.deepStrictEqual(
      toCommand(Intent.cases.Send.make({ parts: [text("hi")], mode: "steer", parent: afterActiveLeaf }), minted),
      PendingCommand.cases.Send.make({
        payload: { ...target, messageId: messageIdAt(1), parts: [text("hi")], mode: "steer", settings: {} }
      })
    )
  })

  it("sends an edit as a new message under the edited message's parent", () => {
    const command = toCommand(
      Intent.cases.Send.make({
        parts: [text("again")],
        mode: "queue",
        parent: SendParent.cases.Message.make({ parentId: messageIdAt(7) })
      }),
      minted
    )

    assert.deepStrictEqual(PendingCommand.guards.Send(command) ? command.payload.parentId : null, messageIdAt(7))
  })

  it("sends an edit of the first message as a new root, with no parent", () => {
    const command = toCommand(Intent.cases.Send.make({ parts: [text("again")], mode: "queue", parent: atRoot }), minted)

    assert.deepStrictEqual(
      command,
      PendingCommand.cases.Send.make({
        payload: {
          ...target,
          messageId: messageIdAt(1),
          parts: [text("again")],
          mode: "queue",
          settings: {},
          branch: "root"
        }
      })
    )
  })

  it("records who answered a request", () => {
    assert.deepStrictEqual(
      toCommand(Intent.cases.Respond.make({ requestId, response }), minted),
      PendingCommand.cases.Respond.make({ payload: { ...target, requestId, response, by: actor } })
    )
  })

  it("carries each other intent's own fields with the minted command id", () => {
    const edit = QueueEdit.cases.Remove.make({ id: messageIdAt(3) })

    assert.deepStrictEqual(
      [
        toCommand(Intent.cases.Create.make({}), minted),
        toCommand(Intent.cases.Regenerate.make({ messageId: messageIdAt(2) }), minted),
        toCommand(Intent.cases.Stop.make({ queue: "hold" }), minted),
        toCommand(Intent.cases.ResumeQueue.make({}), minted),
        toCommand(Intent.cases.EditQueue.make({ edit }), minted),
        toCommand(Intent.cases.SelectBranch.make({ leafId: messageIdAt(4) }), minted)
      ],
      [
        PendingCommand.cases.CreateThread.make({ payload: target }),
        PendingCommand.cases.Regenerate.make({ payload: { ...target, messageId: messageIdAt(2), settings: {} } }),
        PendingCommand.cases.Stop.make({ payload: { ...target, queue: "hold" } }),
        PendingCommand.cases.ResumeQueue.make({ payload: target }),
        PendingCommand.cases.EditQueue.make({ payload: { ...target, edit } }),
        PendingCommand.cases.SelectBranch.make({ payload: { ...target, leafId: messageIdAt(4) } })
      ]
    )
  })
})
