#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

MODE="all"
if [[ $# -gt 1 ]]; then
  echo "[ci-local] Usage: ./scripts/ci-local.sh [--all | --hygiene-only | --extension-only | --daemon-only]" >&2
  exit 2
fi

if [[ $# -eq 1 ]]; then
  case "$1" in
    --all) MODE="all" ;;
    --hygiene-only) MODE="hygiene" ;;
    --extension-only) MODE="extension" ;;
    --daemon-only) MODE="daemon" ;;
    *)
      echo "[ci-local] Unknown flag: $1" >&2
      echo "[ci-local] Usage: ./scripts/ci-local.sh [--all | --hygiene-only | --extension-only | --daemon-only]" >&2
      exit 2
      ;;
  esac
fi

run_hygiene() {
  echo "==> [Gate 1] hygiene"
  node scripts/check-hygiene.mjs
}

run_extension() {
  echo "==> [Gate 2] extension-ci"
  if ! command -v pnpm >/dev/null 2>&1; then
    echo "[ci-local] FAIL-CLOSED: pnpm not found in PATH." >&2
    exit 1
  fi
  pnpm typecheck
  pnpm lint
  pnpm build
  pnpm test
}

run_daemon() {
  echo "==> [Gate 3] daemon-ci"
  if ! command -v cargo >/dev/null 2>&1; then
    echo "[ci-local] FAIL-CLOSED: cargo not found in PATH; daemon-ci cannot be skipped." >&2
    echo "[ci-local] Run --hygiene-only / --extension-only locally or verify daemon-ci on GitHub Actions." >&2
    exit 1
  fi
  (
    cd "$ROOT_DIR/daemon"
    cargo fmt --all -- --check
    cargo clippy --workspace --all-targets -- -D warnings
    cargo test --workspace --locked
  )
}

case "$MODE" in
  hygiene)
    run_hygiene
    ;;
  extension)
    run_extension
    ;;
  daemon)
    run_daemon
    ;;
  all)
    run_hygiene
    run_extension
    run_daemon
    ;;
esac

echo "[ci-local] Gate mode '$MODE' passed."
