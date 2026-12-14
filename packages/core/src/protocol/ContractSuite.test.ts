import { assert, describe, it } from "@effect/vitest"
import { Array, Effect, Layer, Option, Schema, Struct } from "effect"
import { identity } from "effect/Function"
import { type RpcClientError, RpcTest } from "effect/rpc"
import * as Conversation from "./Conversation.ts"
import * as Run from "./Run.ts"
import type { GhostBranching } from "./ServerInfo.ts"
import type * as ThreadState from "./ThreadState.ts"
import * as Usage from "./Usage.ts"
import {
  type ContractClient,
  ContractHarness,
  ContractRpcs,
  ContractSuite,
  EventLog,
  type Harness,
  ReferenceBackend,
  type ReferenceBackendOptions,
  ReferenceHandlers,
  ReferenceThread
} from "./testing/index.ts"

const ghostModes: ReadonlyArray<GhostBranching> = ["refused", "full"]

const servedLogs: ReadonlyArray<{ readonly label: string; readonly options: ReferenceBackendOptions }> = [
  { label: "full log", options: {} },
  { label: "previews compacted", options: { servedLog: EventLog.compact } }
]

Array.forEach(ghostModes, (ghostBranching) =>
  Array.forEach(servedLogs, ({ label, options }) =>
    describe(`reference backend, ghost branching ${ghostBranching}, ${label}`, () => {
      Array.forEach(ContractSuite.checks, (check) =>
        it.effect(`${check.rule}: ${check.name}`, () =>
          check.run.pipe(Effect.provide(ReferenceHandlers.harness(ghostBranching, options)))
        )
      )
    })
  )
)

const overFallibleTransport = Layer.effect(
  ContractHarness,
  Effect.gen(function* () {
    const reference = yield* ContractHarness
    const client: ContractClient<RpcClientError.RpcClientError> = yield* RpcTest.makeClient(ContractRpcs)
    const harness: Harness<RpcClientError.RpcClientError> = { ...reference, client, reconnect: Effect.succeed(client) }

    return ContractHarness.of(harness)
  })
).pipe(Layer.provide(Layer.provideMerge(ReferenceHandlers.handlers, ReferenceHandlers.harness("refused"))))

describe("a harness whose transport can fail", () => {
  Array.forEach(ContractSuite.checks, (check) =>
    it.effect(`${check.rule}: ${check.name}`, () => check.run.pipe(Effect.provide(overFallibleTransport)))
  )
})

const checkNamed = (name: string) =>
  Option.getOrThrow(Array.findFirst(ContractSuite.checks, (check) => check.name === name))

const violationOf = (input: { readonly name: string; readonly backend: Layer.Layer<ContractHarness> }) =>
  checkNamed(input.name).run.pipe(Effect.provide(input.backend), Effect.flip)

const endTurn = (state: ThreadState.ThreadState): ReferenceThread.Decision =>
  Option.match(ReferenceThread.openTurn(state), {
    onNone: () => identity<ReferenceThread.Draft>,
    onSome: ({ turnId }) =>
      ReferenceThread.push(
        Run.TurnEnded.make({ turnId, outcome: Run.TurnOutcome.cases.Completed.make({}), usage: Usage.empty })
      )
  })

const endsTurnsWithOpenPreviews = Layer.effect(
  ContractHarness,
  Effect.gen(function* () {
    const harness = yield* ContractHarness
    const backend = yield* ReferenceBackend

    return ContractHarness.of({
      ...harness,
      agent: {
        ...harness.agent,
        finishTurn: (threadId) =>
          backend
            .transact({
              threadId,
              origin: ReferenceThread.agentOrigin,
              plan: (state) => Effect.succeed(endTurn(state))
            })
            .pipe(Effect.orDie, Effect.asVoid)
      }
    })
  })
).pipe(Layer.provide(ReferenceHandlers.harness("refused")))

const retractsAnyMessage = Layer.effect(
  ContractHarness,
  Effect.gen(function* () {
    const harness = yield* ContractHarness
    const backend = yield* ReferenceBackend

    return ContractHarness.of({
      ...harness,
      agent: {
        ...harness.agent,
        supersede: (threadId, messageIds) =>
          backend
            .transact({
              threadId,
              origin: ReferenceThread.agentOrigin,
              plan: () =>
                Effect.succeed(
                  Array.match(messageIds, {
                    onEmpty: () => identity<ReferenceThread.Draft>,
                    onNonEmpty: (retracted) =>
                      ReferenceThread.push(
                        Conversation.MessagesRetracted.make({ messageIds: retracted, reason: "superseded" })
                      )
                  })
                )
            })
            .pipe(Effect.orDie, Effect.asVoid)
      }
    })
  })
).pipe(Layer.provide(ReferenceHandlers.harness("refused")))

const repeatsEverySeq = ReferenceHandlers.harness("refused", {
  servedLog: (stored) => stored.flatMap((event) => [event, event])
})

const stopIgnoresHold = Layer.effect(
  ContractHarness,
  Effect.gen(function* () {
    const harness = yield* ContractHarness

    return ContractHarness.of({
      ...harness,
      client: {
        ...harness.client,
        stop: (payload, options) => harness.client.stop({ ...payload, queue: "continue" }, options)
      }
    })
  })
).pipe(Layer.provide(ReferenceHandlers.harness("refused")))

const sendIgnoresRootBranch = Layer.effect(
  ContractHarness,
  Effect.gen(function* () {
    const harness = yield* ContractHarness

    return ContractHarness.of({
      ...harness,
      client: {
        ...harness.client,
        send: (payload, options) => harness.client.send(Struct.omit(payload, ["branch"]), options)
      }
    })
  })
).pipe(Layer.provide(ReferenceHandlers.harness("refused")))

const restartKeepsGhosts = Layer.effect(
  ContractHarness,
  Effect.map(ContractHarness, (harness) => ContractHarness.of({ ...harness, restart: Effect.void }))
).pipe(Layer.provide(ReferenceHandlers.harness("refused")))

const isViolationOf = (rule: string) => (error: unknown) =>
  Schema.is(ContractSuite.ContractViolation)(error) && error.rule === rule

describe("the contract suite catches a broken backend", () => {
  it.effect("a turn that ends with its preview still open", () =>
    Effect.gen(function* () {
      const error = yield* violationOf({
        name: "the log keeps the turn, queue and retraction rules",
        backend: endsTurnsWithOpenPreviews
      })
      assert.isTrue(isViolationOf("S5")(error))
    })
  )

  it.effect("a retraction of a message from an earlier turn", () =>
    Effect.gen(function* () {
      const error = yield* violationOf({
        name: "a retraction outside the open turn is dropped",
        backend: retractsAnyMessage
      })
      assert.isTrue(isViolationOf("S9")(error))
    })
  )

  it.effect("a log that repeats a seq", () =>
    Effect.gen(function* () {
      const error = yield* violationOf({
        name: "the log keeps the turn, queue and retraction rules",
        backend: repeatsEverySeq
      })
      assert.isTrue(isViolationOf("S2")(error))
    })
  )

  it.effect("a resume that repeats a seq", () =>
    Effect.gen(function* () {
      const error = yield* violationOf({
        name: "subscribe resumes exactly from every cursor",
        backend: repeatsEverySeq
      })
      assert.isTrue(isViolationOf("S2")(error))
    })
  )

  it.effect("a stop with hold that starts the queue anyway", () =>
    Effect.gen(function* () {
      const error = yield* violationOf({
        name: "stop with hold keeps the queue until resumeQueue",
        backend: stopIgnoresHold
      })
      assert.isTrue(isViolationOf("S6")(error))
    })
  )

  it.effect("a send that ignores branch root and continues the active leaf", () =>
    Effect.gen(function* () {
      const error = yield* violationOf({
        name: "a root send adds a root sibling and moves the leaf, and no parentId continues the leaf",
        backend: sendIgnoresRootBranch
      })
      assert.isTrue(isViolationOf("S23")(error))
    })
  )

  it.effect("a ghost thread that survives a restart", () =>
    Effect.gen(function* () {
      const error = yield* violationOf({
        name: "a ghost thread is gone after a restart",
        backend: restartKeepsGhosts
      })
      assert.isTrue(isViolationOf("S10")(error))
    })
  )
})
