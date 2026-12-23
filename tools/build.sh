#!/bin/sh
# Compile the client to WebAssembly and the server to a native binary.
#   sh tools/build.sh [--dev]
set -e
cd "$(dirname "$0")/.."
profile=release
[ "$1" = "--dev" ] && profile=wasm-dev
# Error messages name source files. Which folders those lie in on this computer is nobody's business.
native() { command -v cygpath >/dev/null && cygpath -w "$1" || echo "$1"; }
CARGO_ENCODED_RUSTFLAGS="$(printf '%s\037%s' "--remap-path-prefix=$(native "${CARGO_HOME:-$HOME/.cargo}")=cargo" "--remap-path-prefix=$(native "$PWD")=instar")"
export CARGO_ENCODED_RUSTFLAGS
cargo build --profile $profile -p instar-client --target wasm32-unknown-unknown
wasm-bindgen --target web --no-typescript --out-dir web/pkg --out-name instar \
    target/wasm32-unknown-unknown/$profile/instar_client.wasm
# The server prefers a fresh .gz next to a file.
gzip -9 -k -f web/pkg/instar_bg.wasm
cargo build --release -p instar-server
# The battles behind the title only fit the rules they were fought under.
cargo build --release -p instar-headless
./target/release/headless stage
ls -l web/pkg/instar_bg.wasm web/pkg/instar_bg.wasm.gz | awk '{print $5, $9}'
