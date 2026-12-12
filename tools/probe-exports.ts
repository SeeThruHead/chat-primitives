import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join, resolve as resolvePath, sep } from "node:path"
import { argv } from "node:process"
import { pathToFileURL } from "node:url"
import { Array, Console, Effect, Schema } from "effect"

const ExportTarget = Schema.Struct({ types: Schema.String, default: Schema.String })

const Manifest = Schema.Struct({ exports: Schema.Record(Schema.String, ExportTarget) })

type InstalledExport = {
  readonly consumer: string
  readonly specifier: string
  readonly packageDir: string
  readonly target: typeof ExportTarget.Type
}

export class ExportBroken extends Schema.TaggedError<ExportBroken, { readonly brand: unique symbol }>()(
  "ExportBroken",
  { specifier: Schema.String, problem: Schema.String }
) {
  override get message() {
    return `${this.specifier}: ${this.problem}`
  }
}

export class ExportsBroken extends Schema.TaggedError<ExportsBroken, { readonly brand: unique symbol }>()(
  "ExportsBroken",
  { count: Schema.Int }
) {
  override get message() {
    return `${this.count} exported subpath(s) do not import from the packed tarballs`
  }
}

const readManifest = ({ packageName, packageDir }: { readonly packageName: string; readonly packageDir: string }) =>
  Effect.try({
    try: () => readFileSync(join(packageDir, "package.json"), "utf8"),
    catch: (cause) => new ExportBroken({ specifier: packageName, problem: `not installed: ${String(cause)}` })
  }).pipe(Effect.flatMap(Schema.decodeEffect(Schema.fromJsonString(Manifest))))

const installedExports = Effect.fnUntraced(function* ({
  consumer,
  packageName
}: {
  readonly consumer: string
  readonly packageName: string
}) {
  const packageDir = join(consumer, "node_modules", packageName)
  const manifest = yield* readManifest({ packageName, packageDir })
  return Object.entries(manifest.exports).map(([subpath, target]): InstalledExport => ({
    consumer,
    specifier: `${packageName}${subpath.slice(1)}`,
    packageDir,
    target
  }))
})

const resolveFromConsumer = (installed: InstalledExport) =>
  Effect.try({
    try: () => createRequire(join(installed.consumer, "package.json")).resolve(installed.specifier),
    catch: (cause) => new ExportBroken({ specifier: installed.specifier, problem: String(cause) })
  })

const importWithExports = (installed: InstalledExport, resolvedPath: string) =>
  Effect.tryPromise({
    try: (): Promise<object> => import(pathToFileURL(resolvedPath).href),
    catch: (cause) => new ExportBroken({ specifier: installed.specifier, problem: String(cause) })
  }).pipe(
    Effect.filterOrFail(
      (module) => Object.keys(module).length > 0,
      () => new ExportBroken({ specifier: installed.specifier, problem: "imports with no exports" })
    )
  )

const probe = Effect.fnUntraced(function* (installed: InstalledExport) {
  const broken = (problem: string) => new ExportBroken({ specifier: installed.specifier, problem })
  const resolvedPath = yield* resolveFromConsumer(installed)
  const insideDist = resolvedPath.startsWith(join(installed.packageDir, "dist") + sep)
  if (!insideDist) return yield* broken(`resolves outside dist: ${resolvedPath}`)
  const typesShipped = existsSync(join(installed.packageDir, installed.target.types))
  if (!typesShipped) return yield* broken(`missing ${installed.target.types}`)
  yield* importWithExports(installed, resolvedPath)
  yield* Console.log(`ok   ${installed.specifier}`)
})

const reportFailure = (error: ExportBroken) => Console.error(`FAIL ${error.message}`)

const main = Effect.fnUntraced(function* (consumer: string, packageNames: ReadonlyArray<string>) {
  const perPackage = yield* Effect.forEach(packageNames, (packageName) => installedExports({ consumer, packageName }))
  const [, failures] = yield* Effect.partition(Array.flatten(perPackage), probe)
  yield* Effect.forEach(failures, reportFailure, { discard: true })
  if (failures.length > 0) return yield* new ExportsBroken({ count: failures.length })
})

const [consumerArgument = ".", ...packageNames] = argv.slice(2)

await Effect.runPromise(main(resolvePath(consumerArgument), packageNames))
