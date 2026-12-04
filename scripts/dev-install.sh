#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

EXT_UUID="nasu-island@nhatnam201104.github.io"
DRY_RUN=0
STAGING_DIR=""
INSTALL_EXTENSION=1
INSTALL_DAEMON=1
DISABLE_HIDETOPBAR=0

usage() {
  cat <<'EOF'
Usage: ./scripts/dev-install.sh [OPTIONS]

Install nasuIsland GNOME Shell 50 extension and (when cargo is available) nasu-daemon locally.

Options:
  --dry-run               Print planned actions without writing files or changing system state
  --staging-dir <path>    Install into a staging directory instead of $HOME (safe for CI/testing)
  --extension-only        Install only the GNOME Shell extension package
  --daemon-only           Build and install only nasu-daemon and its systemd user unit
  --disable-hidetopbar    Explicitly disable conflicting hidetopbar@mathieu.bidon.ca extension
  -h, --help              Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    --staging-dir)
      if [[ $# -lt 2 || -z "$2" ]]; then
        echo "[dev-install] ERROR: --staging-dir requires a non-empty path." >&2
        exit 2
      fi
      STAGING_DIR="$2"
      shift 2
      ;;
    --extension-only)
      INSTALL_EXTENSION=1
      INSTALL_DAEMON=0
      shift
      ;;
    --daemon-only)
      INSTALL_EXTENSION=0
      INSTALL_DAEMON=1
      shift
      ;;
    --disable-hidetopbar)
      DISABLE_HIDETOPBAR=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "[dev-install] ERROR: Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [[ "$INSTALL_EXTENSION" -eq 0 && "$INSTALL_DAEMON" -eq 0 ]]; then
  echo "[dev-install] ERROR: Nothing to install (--extension-only and --daemon-only are mutually exclusive)." >&2
  exit 2
fi

if [[ -n "$STAGING_DIR" ]]; then
  EXT_DIR="$STAGING_DIR"
  BIN_DIR="${NASU_BIN_DIR:-$STAGING_DIR/bin}"
  SYSTEMD_DIR="${NASU_SYSTEMD_DIR:-$STAGING_DIR/systemd/user}"
else
  EXT_DIR="${NASU_EXT_DIR:-$HOME/.local/share/gnome-shell/extensions/$EXT_UUID}"
  BIN_DIR="${NASU_BIN_DIR:-$HOME/.local/bin}"
  SYSTEMD_DIR="${NASU_SYSTEMD_DIR:-$HOME/.config/systemd/user}"
fi

DAEMON_BIN_PATH="$BIN_DIR/nasu-daemon"
SYSTEMD_UNIT_PATH="$SYSTEMD_DIR/nasu-island.service"

run_cmd() {
  if [[ "$DRY_RUN" -eq 1 ]]; then
    printf '[dev-install][dry-run]'
    printf ' %q' "$@"
    printf '\n'
  else
    "$@"
  fi
}

compile_po_catalog() {
  local lang="$1"
  local po_file="$ROOT_DIR/po/${lang}.po"
  local out_dir="$EXT_DIR/locale/${lang}/LC_MESSAGES"
  local out_mo="$out_dir/nasu-island.mo"

  if [[ ! -f "$po_file" ]]; then
    echo "[dev-install] ERROR: Missing translation catalog: $po_file" >&2
    exit 1
  fi

  run_cmd mkdir -p "$out_dir"

  if command -v msgfmt >/dev/null 2>&1; then
    run_cmd msgfmt -c -o "$out_mo" "$po_file"
  elif [[ "${NASU_REQUIRE_MSGFMT:-0}" == "1" ]]; then
    echo "[dev-install] ERROR: GNU 'msgfmt' is required (install the 'gettext' package)." >&2
    exit 1
  elif command -v node >/dev/null 2>&1; then
    echo "[dev-install] WARN: GNU 'msgfmt' not found; compiling ${lang}.po via Node.js GNU MO fallback (install 'gettext' for msgfmt -c)."
    run_cmd node "$ROOT_DIR/scripts/compile-po.mjs" "$po_file" "$out_mo"
  else
    echo "[dev-install] ERROR: Neither 'msgfmt' (gettext) nor 'node' is available to compile ${po_file}." >&2
    exit 1
  fi
}

install_extension_pkg() {
  echo "==> [dev-install] Building and installing GNOME Shell 50 extension -> $EXT_DIR"

  if ! command -v npm >/dev/null 2>&1; then
    echo "[dev-install] ERROR: 'npm' not found in PATH." >&2
    exit 1
  fi
  if ! command -v glib-compile-schemas >/dev/null 2>&1; then
    echo "[dev-install] ERROR: 'glib-compile-schemas' not found in PATH (install libglib2.0-dev-bin / glib2)." >&2
    exit 1
  fi

  run_cmd npm run build

  run_cmd mkdir -p "$EXT_DIR/schemas"
  run_cmd cp -f "$ROOT_DIR/dist/extension.js" "$EXT_DIR/extension.js"
  run_cmd cp -f "$ROOT_DIR/dist/prefs.js" "$EXT_DIR/prefs.js"
  run_cmd cp -f "$ROOT_DIR/dist/metadata.json" "$EXT_DIR/metadata.json"
  run_cmd cp -f "$ROOT_DIR/dist/stylesheet.css" "$EXT_DIR/stylesheet.css"
  run_cmd cp -f \
    "$ROOT_DIR/dist/schemas/org.gnome.shell.extensions.nasu-island.gschema.xml" \
    "$EXT_DIR/schemas/org.gnome.shell.extensions.nasu-island.gschema.xml"

  # Compile schema directly inside destination directory (never inside repo schemas/).
  run_cmd glib-compile-schemas --strict "$EXT_DIR/schemas"

  compile_po_catalog "vi"
  compile_po_catalog "en"

  echo "[dev-install] Extension package ready at: $EXT_DIR"
}

install_daemon_pkg() {
  echo "==> [dev-install] Checking Rust toolchain for nasu-daemon"

  if ! command -v cargo >/dev/null 2>&1; then
    echo "[dev-install] WARN: 'cargo' is not installed on this machine; skipping Rust daemon build."
    echo "[dev-install] To install Rust officially (user-space, no sudo):"
    echo "    curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"
    echo "[dev-install] After installing Rust, run:"
    echo "    ./scripts/dev-install.sh --daemon-only"
    if [[ "$INSTALL_EXTENSION" -eq 0 ]]; then
      echo "[dev-install] ERROR: --daemon-only requested but 'cargo' is missing." >&2
      exit 1
    fi
    return 0
  fi

  run_cmd cargo build --release --manifest-path "$ROOT_DIR/daemon/Cargo.toml" --locked
  run_cmd mkdir -p "$BIN_DIR" "$SYSTEMD_DIR"
  run_cmd cp -f "$ROOT_DIR/daemon/target/release/nasu-daemon" "$DAEMON_BIN_PATH"
  run_cmd chmod +x "$DAEMON_BIN_PATH"

  local unit_src="$ROOT_DIR/daemon/systemd/nasu-island.service"
  if [[ ! -f "$unit_src" ]]; then
    echo "[dev-install] ERROR: Missing systemd unit template: $unit_src" >&2
    exit 1
  fi

  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[dev-install][dry-run] write $SYSTEMD_UNIT_PATH (ExecStart=$DAEMON_BIN_PATH)"
  else
    awk -v bin="$DAEMON_BIN_PATH" '/^ExecStart=/ { print "ExecStart=" bin; next } { print }' \
      "$unit_src" > "$SYSTEMD_UNIT_PATH"
  fi

  echo "[dev-install] Daemon installed at: $DAEMON_BIN_PATH"
  echo "[dev-install] Systemd user unit installed at: $SYSTEMD_UNIT_PATH"
  if [[ -z "$STAGING_DIR" ]]; then
    echo "[dev-install] Enable daemon when ready:"
    echo "    systemctl --user daemon-reload && systemctl --user enable --now nasu-island.service"
  fi
}

check_gnome_extension_conflicts() {
  if ! command -v gnome-extensions >/dev/null 2>&1; then
    echo "[dev-install] INFO: 'gnome-extensions' CLI not found; skipping live extension conflict check."
    return 0
  fi

  local enabled_list
  enabled_list="$(gnome-extensions list --enabled 2>/dev/null || true)"

  if printf '%s\n' "$enabled_list" | grep -qx 'hidetopbar@mathieu.bidon.ca'; then
    if [[ "$DISABLE_HIDETOPBAR" -eq 1 ]]; then
      echo "[dev-install] Disabling conflicting extension hidetopbar@mathieu.bidon.ca (explicit --disable-hidetopbar)"
      run_cmd gnome-extensions disable hidetopbar@mathieu.bidon.ca
    else
      echo "[dev-install] WARN: Conflicting extension 'hidetopbar@mathieu.bidon.ca' is currently enabled."
      echo "[dev-install] Disable it before enabling nasuIsland (not changed automatically):"
      echo "    gnome-extensions disable hidetopbar@mathieu.bidon.ca"
    fi
  fi

  if printf '%s\n' "$enabled_list" | grep -qx 'liquid-glass@thinkingcoding1231.gmail.com'; then
    echo "[dev-install] INFO: 'liquid-glass@thinkingcoding1231.gmail.com' is enabled (compatible, no conflict)."
  fi
}

if [[ "$INSTALL_EXTENSION" -eq 1 ]]; then
  install_extension_pkg
fi

if [[ "$INSTALL_DAEMON" -eq 1 ]]; then
  install_daemon_pkg
fi

check_gnome_extension_conflicts

echo "[dev-install] Done."
