# chat-primitives: notes for agents

## Commands

Run everything through package scripts or moon, never a tool binary directly.

- `bun run check` runs `moon run :check` (format, lint, typecheck, tests with 100% coverage) for every project.
- In one package: `bun run --cwd packages/core check`, or `typecheck`, `lint`, `test`, `format:fix`.
- `bun run check:packages` builds both packages, packs them, installs the tarballs into a scratch consumer under `~/tmp` (or `$RUNNER_TEMP`) and imports every exported subpath from `dist` with Node.
- `bun run workbench` starts the DevTools workbench (`apps/workbench`), which loads the `Case`s re-exported from `apps/workbench/src/cases.ts`.

## Layout

- `packages/core`: `@chat-primitives/core`, one package with subpath exports (`./protocol`, `./protocol/testing`, `./ui`, `./ui/testing`). Depends on `effect` only.
- `packages/highlight`: the Lezer `CodeHighlight` Layer, split out because its grammars are a heavy dependency.
- `packages/lint`: the house oxlint rules (no loops, no mutation, no comments and the rest) and their fixtures.
- `apps/workbench`: Vite plus `@effect/ui-devtools`.
- `tools`: the commit-msg hook that refuses AI attribution.

## Where code lives

- Gitea `sth/chat-primitives` is the only place to push. CI runs there.
- GitHub `SeeThruHead/chat-primitives` is a public projection synced from Gitea. Never push to it: anything pushed there is overwritten. It is in the daily secret scan, and a finding takes the mirror down, so never commit a secret.

## Releasing

- `@chat-primitives/core` and `@chat-primitives/highlight` publish to the Gitea npm registry (`https://gitea.sthloc.vip/api/packages/sth/npm/`) and always share one version. Consumers route the scope with one `.npmrc` line: `@chat-primitives:registry=https://gitea.sthloc.vip/api/packages/sth/npm/`.
- Each export has a `bun` condition pointing at `src` (workspace use, no build step) and `types`/`default` conditions pointing at `dist`. `tsconfig.base.json` and the vitest and vite configs add the `bun` condition so the workspace resolves `src`.
- To release: bump `version` in both package.json files on main, then push a tag `v<version>`. `.gitea/workflows/release.yml` checks the tag matches, runs `check` and `check:packages`, and publishes the tarballs with the `NPM_PUBLISH_TOKEN` Actions secret (OpenBao `operator/gitea/chat-primitives-publish-token`, scope `write:package`).

## Rules reviewers check

- Functional style: no loops, no mutation, no `let`, guard clauses over nested ifs, no comments.
- Pure functions live in the module of the type they are about, data-last with `dual` where Effect does that.
- Schema at every boundary; tagged unions for states; branded types for domain values.
- Settled markdown chunks must stay reference-stable. The property tests in `MarkdownStreamState.test.ts` guard this; keep them passing.
- Components are tested through `Case`s, Scenes, Plays and Stories by role and accessible name, never by snapshots.
- No AI attribution in commits or files; the commit-msg hook and `tools/attribution.test.ts` enforce it.
