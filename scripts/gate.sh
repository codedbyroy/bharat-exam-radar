#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm test
npm run build
if [[ -f client/package.json ]]; then
  npm --prefix client run build
fi
