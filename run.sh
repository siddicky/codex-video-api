#!/bin/sh
# Runs the video API: "./run.sh serve" (default), "./run.sh login", "./run.sh status".
# Set BLOOD to another blood binary.
cd "$(dirname "$0")"
exec "${BLOOD:-$HOME/.local/bin/blood}" run -- "$@"
