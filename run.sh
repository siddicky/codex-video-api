#!/bin/sh
# Runs the video API: "./run.sh serve" (default), "./run.sh login", "./run.sh status".
# Set BLOOD to another blood binary.
cd "$(dirname "$0")"
if [ -z "$BLOOD" ]; then
  BLOOD="$HOME/.local/bin/blood"
  [ -f "$BLOOD" ] || BLOOD=blood
fi
exec "$BLOOD" run -- "$@"
