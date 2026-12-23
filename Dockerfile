FROM rust:bookworm AS builder
WORKDIR /app

ENV CARGO_PROFILE_RELEASE_LTO=thin
ENV CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16

RUN rustup target add wasm32-unknown-unknown

COPY Cargo.toml Cargo.lock ./
COPY crates ./crates

RUN WB_VER=$(awk '/^name = "wasm-bindgen"$/{f=1;next} f && /^version = /{gsub(/"/,"",$3); print $3; exit}' Cargo.lock) \
    && [ -n "$WB_VER" ] || WB_VER=0.2.130 \
    && echo "Installing wasm-bindgen-cli ${WB_VER}" \
    && cargo install wasm-bindgen-cli --version "=${WB_VER}" --locked

RUN cargo build --release --target wasm32-unknown-unknown -p instar-client \
    && cargo build --release -p instar-server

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