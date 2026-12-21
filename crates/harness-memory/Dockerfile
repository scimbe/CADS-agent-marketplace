# Minimal runtime image for the marketplace#39 harness-memory service. Build the release binary
# on the host first (`cargo build --release -p harness-memory`), then this Dockerfile just
# packages it -- no in-container Rust toolchain. Mirrors crates/registry/Dockerfile's pattern.
# Base pinned by digest (debian:bookworm-slim); bump tag and digest together. `apt-get upgrade`
# picks up Debian security fixes published after the base image was cut.
FROM debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c
RUN apt-get update && apt-get upgrade -y --no-install-recommends && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY target/release/harness-memory /usr/local/bin/harness-memory
ENTRYPOINT ["/usr/local/bin/harness-memory"]
