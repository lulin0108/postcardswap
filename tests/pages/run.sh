#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
if ! command -v "${MAGICK:-magick}" >/dev/null 2>&1; then
  export MAGICK=convert
fi
node tests/pages/export.cjs
node tests/pages/delivery.cjs
node tests/pages/recovery.cjs
node tests/pages/vault.cjs
node tests/pages/reader.cjs
node tests/pages/save-race.cjs
