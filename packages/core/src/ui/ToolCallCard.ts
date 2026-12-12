import { Layer, Option, Record, Schema } from "effect"
import { Feature, type View } from "effect/ui"
import { Html } from "effect/ui/html"
import type { Presentation, ToolIdentity } from "../protocol/MessagePart.ts"
import { pretty } from "./Display.ts"
import * as ToolCall from "./ToolCall.ts"

export type ToolBody = <M>(h: Html.H<M>, call: ToolCall.ToolCall) => View.Content<M>

export type ToolBodies = {
  readonly tools: Record<string, ToolBody>
  readonly presentations: Partial<Record<typeof Presentation.Type, ToolBody>>
}

export const noBodies: ToolBodies = { tools: {}, presentations: {} }

const Labelled = <M>(h: Html.H<M>, label: string, value: unknown) =>
  h.div.children(h.p.children(label), h.pre.children(pretty(value)))

export const genericBody: ToolBody = (h, call) =>
  h.div.children(
    ...ToolCall.Stage.match(call.stage, {
      StreamingParams: ({ paramsText }) => [h.pre.attr("aria-label", "Input so far").children(paramsText)],
      Running: ({ params, progress }) => [
        Labelled(h, "Input", params),
        ...Option.match(progress, { onNone: () => [], onSome: (value) => [Labelled(h, "Progress", value)] })
      ],
      Succeeded: ({ params, result }) => [Labelled(h, "Input", params), Labelled(h, "Result", result)],
      Failed: ({ params, error }) => [Labelled(h, "Input", params), Labelled(h, "Error", error)],
      Denied: ({ params, message }) => [Labelled(h, "Input", params), h.p.children(message ?? "Denied")],
      Interrupted: ({ params }) => [Labelled(h, "Input", params)]
    })
  )

const keysFor = (tool: ToolIdentity): ReadonlyArray<string> =>
  tool.server === undefined ? [tool.name] : [`${tool.server}/${tool.name}`, tool.name]

export const bodyFor = (bodies: ToolBodies, tool: ToolIdentity): ToolBody =>
  Option.firstSomeOf([
    ...keysFor(tool).map((key) => Record.get(bodies.tools, key)),
    Option.fromUndefinedOr(bodies.presentations[tool.presentation])
  ]).pipe(Option.getOrElse(() => genericBody))

const routedNote = (tool: ToolIdentity): ReadonlyArray<string> =>
  tool.via === undefined ? [] : [`through ${tool.via.server}`]

export const ToolCallFrame = <M>(
  h: Html.H<M>,
  options: { readonly call: ToolCall.ToolCall; readonly body: ToolBody }
) =>
  h.div
    .attrs({ role: "group", "aria-label": `Tool ${ToolCall.displayName(options.call.tool)}` })
    .children(
      h.p.children(
        h.strong.children(ToolCall.displayName(options.call.tool)),
        ...routedNote(options.call.tool).map((note) => h.span.children(` ${note}`)),
        h.span.attr("data-stage", options.call.stage._tag).children(` ${ToolCall.statusText(options.call.stage)}`)
      ),
      options.body(h, options.call)
    )

export const ToolCallCard = (bodies: ToolBodies) =>
  Html.component({
    name: "ToolCallCard",
    props: ToolCall.ToolCall,
    model: Schema.Struct({}),
    message: Schema.Never
  }).make({
    init: () => ({}),
    update: {},
    view: (h) => ToolCallFrame(h, { call: h.props, body: bodyFor(bodies, h.props.tool) })
  })

export class ToolCallView extends Feature.Service<ToolCallView>()("chat-primitives/ui/ToolCallView", {
  props: ToolCall.ToolCall
}) {
  static readonly layer = (bodies: ToolBodies): Layer.Layer<ToolCallView> => ToolCallView.toLayer(ToolCallCard(bodies))

  static readonly layerGeneric = ToolCallView.layer(noBodies)

  static readonly fallback = <M>(h: Html.H<M>, call: ToolCall.ToolCall) => ToolCallFrame(h, { call, body: genericBody })
}
