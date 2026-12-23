#!/bin/sh
# The game with its film camera, for tools/trailer only:  sh tools/trailer/build.sh
set -e
cd "$(dirname "$0")/../.."
cargo build --profile wasm-dev -p instar-client --target wasm32-unknown-unknown --features film --target-dir target/film
wasm-bindgen --target web --no-typescript --out-dir build/film/pkg --out-name instar \
    target/film/wasm32-unknown-unknown/wasm-dev/instar_client.wasm
