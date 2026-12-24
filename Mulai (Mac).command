#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null; then
  echo "Node.js belum terpasang. Unduh versi LTS dari https://nodejs.org lalu buka file ini lagi."
  exit 1
fi
exec node scripts/launch.mjs
