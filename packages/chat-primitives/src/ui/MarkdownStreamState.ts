import { Option, Schema } from "effect"
import { dual } from "effect/Function"
import * as Chunks from "./MarkdownChunks.ts"
import { Rendering, render } from "./MarkdownRendering.ts"

export const Chunk = Schema.Struct({ source: Schema.String, rendering: Rendering })

export type Chunk = typeof Chunk.Type

export const Tail = Schema.Struct({ chunk: Chunk, fenceOpen: Schema.Boolean })

export const StreamState = Schema.Struct({
  settled: Schema.Array(Chunk),
  tail: Schema.Option(Tail)
})

export type StreamState = typeof StreamState.Type

export type Source = { readonly source: string; readonly complete: boolean }

export const empty: StreamState = { settled: [], tail: Option.none() }

const settledSource = (state: StreamState): string => state.settled.map((chunk) => chunk.source).join("")

const keptFor = (state: StreamState, source: string): StreamState =>
  source.startsWith(settledSource(state)) ? state : empty

type Placement = { readonly previousTail: Option.Option<Chunk>; readonly chunksBefore: number }

const chunkAt =
  (placement: Placement) =>
  (source: string, index: number): Chunk =>
    Option.filter(placement.previousTail, (chunk) => index === 0 && chunk.source === source).pipe(
      Option.getOrElse(() => ({
        source,
        rendering: render({ source, opensDocument: placement.chunksBefore + index === 0 })
      }))
    )

export const advance: {
  (input: Source): (state: StreamState) => StreamState
  (state: StreamState, input: Source): StreamState
} = dual(2, (state: StreamState, input: Source): StreamState => {
  const kept = keptFor(state, input.source)
  const remainder = Chunks.split(input.source.slice(settledSource(kept).length), input.complete)
  const chunkFor = chunkAt({
    previousTail: Option.map(kept.tail, (tail) => tail.chunk),
    chunksBefore: kept.settled.length
  })

  return {
    settled: [...kept.settled, ...remainder.settled.map(chunkFor)],
    tail: Option.map(remainder.tail, (tail) => ({
      chunk: chunkFor(tail.source, remainder.settled.length),
      fenceOpen: tail.fenceOpen
    }))
  }
})

export const start = (input: Source): StreamState => advance(empty, input)
