#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null; then
  echo "Node.js is not installed. Download the LTS version from https://nodejs.org and open this file again."
  exit 1
fi
exec node scripts/obs-setup.ts --ask
