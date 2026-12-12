# chat-primitives

Small, composable chat UI pieces built on [Effect UI](https://effect.website) (`effect/ui`, Effect 4.2).
Each piece is an ordinary Effect UI component or a pure function on a Schema type, so an app can use
one without taking the rest.

## Packages

| Package                      | Import                                   | What it holds                                                                                                                                                                                                            |
| ---------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@chat-primitives/core`      | `@chat-primitives/core/protocol`         | The frozen v2 chat protocol: Schema types for threads, messages, runs and files, and the RPC groups a backend serves                                                                                                     |
|                              | `@chat-primitives/core/protocol/testing` | `ReferenceBackend`, the `ContractHarness` and `ContractSuite` a backend runs to prove it speaks the protocol                                                                                                             |
|                              | `@chat-primitives/core/ui`               | `MarkdownStream`, `MarkdownBlock`, `CodeBlock`, the `CodeHighlight` service and `CodeView` feature, and the pure modules they sit on (`MarkdownChunks`, `MarkdownRendering`, `MarkdownStreamState`, `Token`, `Language`) |
|                              | `@chat-primitives/core/ui/testing`       | `Case`s for every component, a toy keyword highlighter and sample sources, for your own Plays and the workbench                                                                                                          |
| `@chat-primitives/highlight` | `@chat-primitives/highlight`             | `LezerHighlight`: a real highlighter for JavaScript, TypeScript, JSX, TSX, JSON and Python, built on Lezer grammars                                                                                                      |
|                              | `@chat-primitives/highlight/testing`     | `Case`s that render through the Lezer highlighter                                                                                                                                                                        |

The highlighter lives in its own package so the Lezer grammars are only installed by apps that want them.
`@chat-primitives/core` itself depends on `effect` alone.

## Installing

Both packages are on the Gitea npm registry. Route the scope there with one line in `.npmrc`:

```ini
@chat-primitives:registry=https://gitea.sthloc.vip/api/packages/sth/npm/
```

```sh
bun add effect@4.2.1 @chat-primitives/core @chat-primitives/highlight
```

## Streaming markdown

`MarkdownStream` takes `{ source, complete }` and is re-rendered as the source grows. It splits the
source into chunks that can only grow at the end: once a chunk is followed by a finished line that
starts a new block, it is settled, and its `MarkdownBlock` receives the same props object on every
later render, so Effect UI never re-renders it. Only the last chunk changes while text arrives.

Each chunk is rendered by the first rung of this ladder that parses cleanly: the whole chunk as
markdown, then each paragraph on its own, then plain text. There is no cache: the ladder is a pure
function of the chunk's source, and settled chunks are kept by reference in the component's model.

Code blocks render through `CodeView`, a feature whose Layer decides the highlighter:

```ts
import { MarkdownStream } from "@chat-primitives/core/ui"
import { Component } from "effect/ui"
import { LezerHighlight } from "@chat-primitives/highlight"

const Reply = MarkdownStream.pipe(Component.provide(LezerHighlight.codeViewLayer))
```

`CodeView.layerPlain` renders code without colour. Highlighting only covers finished lines while a
fence is still open; the line being typed stays plain until it ends.

## Highlighting

`CodeHighlight.highlight({ code, language, complete })` returns `Token`s (`{ kind, text }`), where
`kind` is one of a small fixed set (`keyword`, `string`, `comment`, `function`, `type` and so on).
`CodeBlock` turns them into `span.tok-<kind>` elements inside `pre > code`, so a stylesheet decides the
colours. Any grammar `(code, language) => Tokens` becomes a service with `CodeHighlight.fromGrammar`.

## Development

Requires [Bun](https://bun.sh) 1.4.

```sh
bun install
bun run check      # format, lint, typecheck and test every project through moon
bun run workbench  # Effect UI DevTools workbench at http://localhost:5173/__workbench/
```

The workbench shows every exported `Case` one at a time, with the Effect UI DevTools inspector.

## Licence

MIT
