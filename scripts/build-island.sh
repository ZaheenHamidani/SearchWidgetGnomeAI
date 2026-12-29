#!/usr/bin/env bash
# Install the wasm32-unknown-unknown target with rustup before running.
set -euo pipefail
cd "$(dirname "$0")/../island-panel"
"${ISLAND_RUSTC:-rustc}" --edition 2021 --target wasm32-unknown-unknown \
    --crate-type cdylib -C opt-level=s -C strip=symbols "$@" \
    src/lib.rs -o island.wasm
