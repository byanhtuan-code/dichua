FROM rust:bookworm AS builder
WORKDIR /app

ENV CARGO_PROFILE_RELEASE_LTO=thin \
    CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 \
    CARGO_PROFILE_RELEASE_DEBUG=0 \
    CARGO_INCREMENTAL=0 \
    CARGO_BUILD_JOBS=2

RUN rustup target add wasm32-unknown-unknown

COPY Cargo.toml Cargo.lock ./

RUN set -eux; \
    WB_VER=$(awk '/^name = "wasm-bindgen"$/{f=1;next} f && /^version = /{gsub(/"/,"",$3); print $3; exit}' Cargo.lock); \
    [ -n "$WB_VER" ] || WB_VER=0.2.130; \
    ARCH=$(uname -m); \
    case "$ARCH" in \
      x86_64)  TARGET="x86_64-unknown-linux-musl" ;; \
      aarch64) TARGET="aarch64-unknown-linux-musl" ;; \
      *)       TARGET="" ;; \
    esac; \
    if [ -n "$TARGET" ] \
       && curl -fsSL --retry 3 "https://github.com/wasm-bindgen/wasm-bindgen/releases/download/${WB_VER}/wasm-bindgen-${WB_VER}-${TARGET}.tar.gz" -o /tmp/wb.tar.gz \
       && mkdir -p /tmp/wb \
       && tar -xzf /tmp/wb.tar.gz -C /tmp/wb \
       && BIN=$(find /tmp/wb -type f -name wasm-bindgen | head -n 1) \
       && [ -n "$BIN" ]; then \
      install -m 0755 "$BIN" /usr/local/bin/wasm-bindgen; \
      rm -rf /tmp/wb /tmp/wb.tar.gz; \
    else \
      rm -rf /tmp/wb /tmp/wb.tar.gz; \
      echo "Fallback: cargo install wasm-bindgen-cli ${WB_VER}"; \
      cargo install wasm-bindgen-cli --version "=${WB_VER}" --locked --jobs 2; \
    fi; \
    wasm-bindgen --version

COPY crates ./crates

RUN cargo build --release --jobs 2 --target wasm32-unknown-unknown -p instar-client \
    && cargo build --release --jobs 2 -p instar-server

COPY web ./web
RUN mkdir -p web/pkg \
    && wasm-bindgen --target web --no-typescript --out-name instar --out-dir web/pkg \
       target/wasm32-unknown-unknown/release/instar_client.wasm \
    && gzip -9 -k -f web/pkg/instar_bg.wasm web/pkg/instar.js

FROM debian:bookworm-slim
WORKDIR /app

COPY --from=builder /app/target/release/instar-server ./instar-server
COPY --from=builder /app/web ./web

EXPOSE 8790
CMD ["./instar-server", "--bind", "0.0.0.0", "--root", "web"]
