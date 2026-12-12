# chat-primitives: notes for agents

## Commands

Run everything through package scripts or moon, never a tool binary directly.

- `bun run check` runs `moon run :check` (format, lint, typecheck, tests with 100% coverage) for every project.
- In one package: `bun run --cwd packages/chat-primitives check`, or `typecheck`, `lint`, `test`, `format:fix`.
- `bun run workbench` starts the DevTools workbench (`apps/workbench`), which loads the `Case`s re-exported from `apps/workbench/src/cases.ts`.

## Layout

- `packages/chat-primitives`: one package with subpath exports (`./ui`, `./ui/testing`). Depends on `effect` only.
- `packages/highlight`: the Lezer `CodeHighlight` Layer, split out because its grammars are a heavy dependency.
- `packages/lint`: the house oxlint rules (no loops, no mutation, no comments and the rest) and their fixtures.
- `apps/workbench`: Vite plus `@effect/ui-devtools`.
- `tools`: the commit-msg hook that refuses AI attribution.

## Where code lives

- Gitea `sth/chat-primitives` is the only place to push. CI runs there.
- GitHub `SeeThruHead/chat-primitives` is a public projection synced from Gitea. Never push to it: anything pushed there is overwritten. It is in the daily secret scan, and a finding takes the mirror down, so never commit a secret.

## Rules reviewers check

- Functional style: no loops, no mutation, no `let`, guard clauses over nested ifs, no comments.
- Pure functions live in the module of the type they are about, data-last with `dual` where Effect does that.
- Schema at every boundary; tagged unions for states; branded types for domain values.
- Settled markdown chunks must stay reference-stable. The property tests in `MarkdownStreamState.test.ts` guard this; keep them passing.
- Components are tested through `Case`s, Scenes, Plays and Stories by role and accessible name, never by snapshots.
- No AI attribution in commits or files; the commit-msg hook and `tools/attribution.test.ts` enforce it.
