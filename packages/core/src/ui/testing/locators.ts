import { HtmlLocator } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"

export const prompts = HtmlLocator.role("article", { name: "Message from You" })

const isPromptSaying =
  (text: string) =>
  (node: Locator.Node): boolean =>
    node.attrs?.["aria-label"] === "Message from You" && Locator.textOf(node).includes(text)

export const promptRow = (text: string): Locator.Locator =>
  Locator.make(`the row of the prompt saying ${text}`, (root) =>
    Locator.elements(root).filter((node) => (node.children ?? []).some(isPromptSaying(text)))
  )

export const inPromptRow = (text: string, locator: Locator.Locator): Locator.Locator =>
  Locator.inside(promptRow(text), locator)
