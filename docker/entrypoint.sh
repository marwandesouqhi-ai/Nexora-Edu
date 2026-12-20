#!/bin/sh
# Installs Linux deps for functions/ only when the named volume is empty, then runs the given command.
set -e
cd /workspace
mkdir -p /workspace/.emulator-data
if [ ! -d functions/node_modules/firebase-admin ]; then
  echo ">> installing functions dependencies (Linux) ..."
  npm --prefix functions ci --no-audit --no-fund
fi
exec "$@"
