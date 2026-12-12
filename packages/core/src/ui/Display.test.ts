import { assert, describe, it } from "@effect/vitest"
import { pretty } from "./Display.ts"

describe("Display.pretty", () => {
  it("shows text as is, data as indented JSON, and anything else as plain text", () => {
    assert.deepStrictEqual(
      [pretty("ls -la"), pretty({ month: "2026-12" }), pretty(10n)],
      ["ls -la", '{\n  "month": "2026-12"\n}', "10"]
    )
  })
})
