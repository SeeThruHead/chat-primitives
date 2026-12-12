import { Schema, String } from "effect"

export const Language = Schema.String.check(Schema.isPattern(/^[a-z0-9_+#.-]+$/)).pipe(Schema.brand("Language"))

export type Language = typeof Language.Type

export const fromFenceInfo = (info: string) => Language.makeOption(String.toLowerCase(String.trim(info)))
