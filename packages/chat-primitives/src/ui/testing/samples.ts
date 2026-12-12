import { Array, Schema } from "effect"

export const ParsableFragment = Schema.Literals([
  "# A heading\n",
  "Some *emphasis*, **strong** and `inline code`.\n",
  "plain line\n",
  "\n",
  "\n\n",
  "- item one\n",
  "- item two\n",
  "* star item\n",
  "- [ ] a task\n",
  "1. first\n",
  "2. second\n",
  "> quoted\n",
  "  continued\n",
  "    indented code\n",
  "```ts\nconst x = 1\n\nconst y = 2\n```\n",
  "~~~\nraw\n\n~~~\n",
  "| a | b |\n| - | - |\n| 1 | 2 |\n",
  "---\n",
  "[a link](https://example.com)\n",
  "```py\nprint(1)\n"
])

export const Fragment = Schema.Union([
  ParsableFragment,
  Schema.Literals(["<b>raw html</b>\n", "::directive\n"]),
  Schema.String
])

export const Cuts = Schema.Array(Schema.Int)

export const prefixesAt = (source: string, cuts: ReadonlyArray<number>): ReadonlyArray<string> =>
  Array.dedupe(cuts.map((cut) => Math.abs(cut) % (source.length + 1)).toSorted((a, b) => a - b)).map((end) =>
    source.slice(0, end)
  )

export const reply = [
  "# Streaming a reply",
  "",
  "Here is a short answer with **bold** text and a [link](https://example.com).",
  "",
  "- first point",
  "- second point",
  "",
  "```ts",
  "const greet = (name: string) => `Hello, ${name}`",
  "",
  'export const answer = greet("Ada")',
  "```",
  "",
  "| Step | Note |",
  "| - | - |",
  "| 1 | parse |",
  "",
  "That is all."
].join("\n")

export const typescriptSource = [
  'import { Effect } from "effect"',
  "",
  "// Greets someone after a pause",
  "export const greet = (name: string) =>",
  '  Effect.as(Effect.sleep("1 second"), `Hello, ${name}`)',
  ""
].join("\n")

export const pythonStreaming = "def total(items):\n    return sum(item.price for item in items)\nprint(tot"

export const asRead = (text: string): string => text.replaceAll(/\s+/g, " ").trim()
