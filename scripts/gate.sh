#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -f .git && ! -e client/node_modules && -d ../../client/node_modules ]]; then
  ln -sfn ../../../client/node_modules client/node_modules
fi
npm test
npm run build
if [[ -f client/package.json ]]; then
  npm --prefix client run build
fi
