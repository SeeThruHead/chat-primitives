#!/usr/bin/env bash
set -euo pipefail

root="$(git rev-parse --show-toplevel)"
scratch_base="${RUNNER_TEMP:-$HOME/tmp}"
mkdir -p "$scratch_base"
consumer="${1:-$(mktemp -d "$scratch_base/chat-primitives-packages.XXXXXX")}"
tarballs="$consumer/tarballs"
mkdir -p "$tarballs"

bun run --cwd "$root/packages/chat-primitives" build
bun run --cwd "$root/packages/highlight" build
(cd "$root/packages/chat-primitives" && bun pm pack --quiet --destination "$tarballs")
(cd "$root/packages/highlight" && bun pm pack --quiet --destination "$tarballs")

cd "$consumer"
printf '{ "name": "chat-primitives-consumer", "private": true, "type": "module" }\n' > package.json
npm install --no-audit --no-fund --loglevel=error "$tarballs"/chat-primitives-*.tgz "$tarballs"/chat-primitives-highlight-*.tgz
node "$root/tools/probe-exports.ts" "$consumer" chat-primitives @chat-primitives/highlight

echo "tarballs: $tarballs"
