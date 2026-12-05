#!/usr/bin/env bash
set -euo pipefail

# Deterministic local quality gate (0 LLM tokens).
# Customize commands for this project as needed.

if [ -f package.json ]; then
  PM="npm"
  command -v pnpm >/dev/null 2>&1 && [ -f pnpm-lock.yaml ] && PM="pnpm"
  node -e '
    const fs = require("fs");
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
    const scripts = pkg.scripts || {};
    const order = ["lint", "typecheck", "test", "build"];
    for (const k of order) {
      if (scripts[k]) console.log(k);
    }
  ' | while read -r script; do
    echo "==> $PM run $script"
    "$PM" run "$script"
  done
  exit 0
fi

if [ -f pyproject.toml ] || [ -f pytest.ini ] || [ -d tests ]; then
  RAN_PY=0
  if command -v ruff >/dev/null 2>&1; then
    echo "==> ruff check"
    ruff check .
    RAN_PY=1
  fi
  if command -v pytest >/dev/null 2>&1; then
    echo "==> pytest"
    pytest -q
    RAN_PY=1
  elif [ -d tests ]; then
    echo "==> python3 -m unittest discover -s tests"
    python3 -m unittest discover -s tests
    RAN_PY=1
  fi
  [ "$RAN_PY" -eq 1 ] && exit 0
fi

if [ -f go.mod ]; then
  echo "==> go test ./..."
  go test ./...
  exit 0
fi

if [ -f Cargo.toml ]; then
  echo "==> cargo test"
  cargo test
  exit 0
fi

echo "No recognized stack gate configured yet; customize scripts/gate.sh."
