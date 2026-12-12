import { Option, Predicate, Schema } from "effect"

const PrettyJson = Schema.fromJsonString(Schema.Unknown, { space: 2 })

export const pretty = (value: unknown): string =>
  Predicate.isString(value)
    ? value
    : Option.getOrElse(Schema.encodeUnknownOption(PrettyJson)(value), () => String(value))
