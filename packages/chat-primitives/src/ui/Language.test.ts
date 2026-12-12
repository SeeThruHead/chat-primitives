import { assert, describe, it } from "@effect/vitest"
import { Option } from "effect"
import { fromFenceInfo } from "./Language.ts"

describe("Language.fromFenceInfo", () => {
  it("reads the language from a fence's first word, ignoring case and spaces", () => {
    assert.deepStrictEqual(fromFenceInfo("  TypeScript "), Option.some("typescript"))
  })

  it("has no language for an empty or malformed info word", () => {
    assert.isTrue(Option.isNone(fromFenceInfo("")))
    assert.isTrue(Option.isNone(fromFenceInfo("not a word")))
  })
})
