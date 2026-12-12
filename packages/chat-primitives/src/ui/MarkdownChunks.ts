import { Option } from "effect"
import { dual } from "effect/Function"

type Fence = { readonly marker: string; readonly length: number }

type ListKind = "bullet" | "ordered" | "none"

type Scan = {
  readonly closed: ReadonlyArray<string>
  readonly current: string
  readonly list: ListKind
  readonly fence: Option.Option<Fence>
  readonly afterBlank: boolean
}

export type Tail = { readonly source: string; readonly fenceOpen: boolean }

export type Split = { readonly settled: ReadonlyArray<string>; readonly tail: Option.Option<Tail> }

const fenceOpener = /^ {0,3}(`{3,}|~{3,})/

const fenceCloser = /^ {0,3}(`{3,}|~{3,})[ \t]*\n?$/

const blank = /^\s*$/

const indented = /^( {2,}|\t)/

const bulletItem = /^ ?[-*+]\s/

const orderedItem = /^ ?\d{1,9}[.)]\s/

const isBlank = (text: string): boolean => blank.test(text)

const listKind = (line: string): ListKind => {
  if (bulletItem.test(line)) return "bullet"
  if (orderedItem.test(line)) return "ordered"

  return "none"
}

const fenceOf = (match: RegExpExecArray | null): Option.Option<Fence> =>
  Option.map(Option.fromNullishOr(match?.[1]), (run) => ({ marker: run.charAt(0), length: run.length }))

const closes = (open: Fence, line: string): boolean =>
  Option.exists(fenceOf(fenceCloser.exec(line)), (fence) => fence.marker === open.marker && fence.length >= open.length)

const nextFence = (fence: Option.Option<Fence>, line: string): Option.Option<Fence> =>
  Option.match(fence, {
    onNone: () => fenceOf(fenceOpener.exec(line)),
    onSome: (open) => (closes(open, line) ? Option.none() : fence)
  })

const continuesChunk = (scan: Scan, line: string): boolean => {
  if (indented.test(line)) return true
  if (scan.list === "none") return false

  return listKind(line) === scan.list
}

const startsChunk = (scan: Scan, line: string): boolean => {
  if (!scan.afterBlank) return false
  if (isBlank(line) || isBlank(scan.current)) return false

  return !continuesChunk(scan, line)
}

const listAfter = (scan: Scan, line: string): ListKind => {
  if (isBlank(scan.current)) return listKind(line)
  if (Option.isSome(scan.fence)) return scan.list
  if (listKind(line) === "none") return scan.list

  return listKind(line)
}

const step = (scan: Scan, line: string): Scan => {
  const startsNew = startsChunk(scan, line)
  const fence = nextFence(scan.fence, line)

  return {
    closed: startsNew ? [...scan.closed, scan.current] : scan.closed,
    current: startsNew ? line : scan.current + line,
    list: startsNew ? listKind(line) : listAfter(scan, line),
    fence,
    afterBlank: Option.isNone(fence) && isBlank(line)
  }
}

const start: Scan = { closed: [], current: "", list: "none", fence: Option.none(), afterBlank: false }

const linesOf = (source: string): ReadonlyArray<string> => source.split(/(?<=\n)/).filter((line) => line !== "")

const unfinishedLine = (source: string, complete: boolean): string =>
  complete ? "" : source.slice(source.lastIndexOf("\n") + 1)

export const split: {
  (complete: boolean): (source: string) => Split
  (source: string, complete: boolean): Split
} = dual(2, (source: string, complete: boolean): Split => {
  const unfinished = unfinishedLine(source, complete)
  const scan = linesOf(source.slice(0, source.length - unfinished.length)).reduce(step, start)
  const tail = scan.current + unfinished

  if (tail === "") return { settled: scan.closed, tail: Option.none() }
  if (complete) return { settled: [...scan.closed, tail], tail: Option.none() }

  return { settled: scan.closed, tail: Option.some({ source: tail, fenceOpen: Option.isSome(scan.fence) }) }
})
