#!/bin/sh
# Rebuild every sound:  sh tools/audio/run.sh
# Only some of them:    sh tools/audio/run.sh bite mus_menu
# (needs cargo, and ffmpeg with libopus on PATH; see src/main.rs)
cd "$(dirname "$0")" && exec cargo run --release --quiet -- "$@"
