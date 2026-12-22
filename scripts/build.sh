#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export RUSTFLAGS="--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}/registry/src=/crates --remap-path-prefix=$PWD=/ziye"
cargo build --locked --release --target wasm32-unknown-unknown
wasm-bindgen --target no-modules --no-typescript --out-dir extension --out-name core --remove-name-section target/wasm32-unknown-unknown/release/ziye.wasm
