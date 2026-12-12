import { assert, describe, it } from "@effect/vitest"
import { resolve } from "node:path"
import { Effect } from "effect"
import { main, offendingLines } from "./attribution.ts"

const repoRoot = resolve(import.meta.dirname, "..")

const git = (args: ReadonlyArray<string>) =>
  Effect.promise(() =>
    new Response(Bun.spawn(["git", ...args], { cwd: repoRoot, stdout: "pipe", stderr: "ignore" }).stdout).text()
  )

const guardFiles = new Set(["tools/attribution.ts", "tools/attribution.test.ts"])

const trackedText = Effect.gen(function* () {
  const files = (yield* git(["ls-files"]))
    .split("\n")
    .filter((file) => file.length > 0)
    .filter((file) => !guardFiles.has(file))

  return yield* Effect.forEach(files, (file) => Effect.promise(() => Bun.file(`${repoRoot}/${file}`).text()), {
    concurrency: 16
  })
})

describe("AI attribution guard", () => {
  it("flags attribution trailers and footers", () => {
    const message = [
      "Add the topology DSL",
      "",
      "Co-Authored-By: Claude <noreply@anthropic.com>",
      "Generated with Claude Code",
      "Claude-Session: https://claude.ai/code/session_01ABC",
      "https://claude.ai/code/session_01ABC"
    ].join("\n")

    assert.deepStrictEqual(offendingLines(message), message.split("\n").slice(2))
  })

  it("leaves ordinary messages alone", () => {
    assert.deepStrictEqual(offendingLines("Co-authored-by: Shane Keulen <sth@example.com>\nGenerated migrations"), [])
  })

  it.effect("no tracked file carries attribution", () =>
    Effect.gen(function* () {
      const texts = yield* trackedText

      assert.deepStrictEqual(texts.flatMap(offendingLines), [])
    })
  )

  it.effect("no commit message in history carries attribution", () =>
    Effect.gen(function* () {
      const history = yield* git(["log", "--format=%B"])

      assert.deepStrictEqual(offendingLines(history), [])
    })
  )
})

const messageFile = (text: string) =>
  Effect.promise(async () => {
    const path = `${repoRoot}/node_modules/.cache/attribution-${text.length}-${text.charCodeAt(0)}.txt`
    await Bun.write(path, text)

    return path
  })

describe("attribution commit hook", () => {
  it.effect("accepts an ordinary message and rejects one with an AI trailer", () =>
    Effect.gen(function* () {
      const clean = yield* messageFile("Add the topology DSL\n")
      const tainted = yield* messageFile("Add the topology DSL\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n")

      yield* main(["bun", "hook", clean])
      const error = yield* main(["bun", "hook", tainted]).pipe(Effect.flip)

      assert.strictEqual(error._tag, "AttributionFound")
      assert.include(error.message, "Co-Authored-By: Claude")
    })
  )

  it.effect("explains a missing argument and an unreadable file", () =>
    Effect.gen(function* () {
      const usage = yield* main(["bun", "hook"]).pipe(Effect.flip)
      const unreadable = yield* main(["bun", "hook", "/nonexistent/COMMIT_EDITMSG"]).pipe(Effect.flip)

      assert.strictEqual(usage._tag, "Usage")
      assert.include(usage.message, "<commit-message-file>")
      assert.strictEqual(unreadable._tag, "MessageUnreadable")
    })
  )
})
