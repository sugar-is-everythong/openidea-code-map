#!/usr/bin/env bash
# Builds both halves: the pages into web/ and the wasm into dist/plugin.wasm.
set -euo pipefail
cd "$(dirname "$0")"
(cd web-src && pnpm install --frozen-lockfile && pnpm build)
cargo build --release --target wasm32-wasip2
mkdir -p dist
cp target/wasm32-wasip2/release/code_map.wasm dist/plugin.wasm
echo "built: web/ + dist/plugin.wasm"
