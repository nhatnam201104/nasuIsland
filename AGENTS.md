# nasuIsland — Engineering & Agent Guide

Dynamic Island and seamless full-width liquid-glass top bar for **Ubuntu 26.04.1 LTS / GNOME Shell 50.1 (Wayland)** supporting multi-monitor setups (`eDP-1`, `DP-2`).

## Architecture Overview

- `protocol/`: Canonical IPC v1 contract (`protocol/ipc-v1.schema.json`, `protocol/ts/index.ts`, `protocol/fixtures/*.json`) over Unix Domain Socket (`$XDG_RUNTIME_DIR/nasu-island.sock`, NDJSON, `protocolVersion: "1.0"`).
- `extension/`: GNOME Shell 50 ESM extension compiled from TypeScript (`Clutter` / `St` / `Meta` / `Shell`).
- `prefs/`: Independent GTK4 / Libadwaita Settings Hub (`ExtensionPreferences`).
- `daemon/`: Rust Cargo workspace (`crates/nasu-protocol`, `crates/nasu-daemon`, `systemd/nasu-island.service`) for PipeWire audio/FFT, MPRIS2, LRCLIB synced lyrics, UPower, BlueZ, System Pulse, and Downloads/File Tray.
- `schemas/` & `po/`: GSettings schema (`org.gnome.shell.extensions.nasu-island`) and gettext catalogs (`vi`, `en`).

## Canonical Verification Gates (100% Parity with CI)

Every PR must pass the unified fail-closed entrypoint `scripts/ci-local.sh`, which `.github/workflows/ci.yml` invokes directly:

- Full fail-closed local gate (requires `node`, `pnpm`, `glib-compile-schemas`, `cargo`):
  - `./scripts/ci-local.sh`
- **Gate 1 — `hygiene`**:
  - `./scripts/ci-local.sh --hygiene-only`
  - Verifies `extension/metadata.json` (`shell-version` includes `"50"`), `glib-compile-schemas --strict`, tracked secrets/junk, `AGENTS.md` + CI parity + 40-char Action SHA pinning, `protocol/ipc-v1.schema.json` + `protocol/fixtures/*.json`, Aesthetic v3 stylesheet rules, and `po/vi.po` + `po/en.po` (`msgfmt -c -o /dev/null` enforced fail-closed in CI).
- **Gate 2 — `extension-ci`** (Node 22 pinned in `.nvmrc`, `pnpm install --frozen-lockfile`):
  - `./scripts/ci-local.sh --extension-only`
  - Runs:
    - `pnpm typecheck`
    - `pnpm lint`
    - `pnpm build`
    - `pnpm test`
- **Gate 3 — `daemon-ci`** (Rust workspace):
  - `./scripts/ci-local.sh --daemon-only`
  - Runs inside `daemon/`:
    - `cargo fmt --all -- --check`
    - `cargo clippy --workspace --all-targets -- -D warnings`
    - `cargo test --workspace --locked`
- **Aggregator — `ci-gate`**:
  - Fail-closed job in `.github/workflows/ci.yml` requiring `hygiene`, `extension-ci`, and `daemon-ci` to each end with exact status `success`.

## 3-Worker Zero-Conflict File Ownership Matrix

After `PR #1` merges, three parallel workers operate on disjoint paths without touching each other's files:

| Owner | Exclusive Writable Scope | Forbidden To Edit Without Contract PR |
| --- | --- | --- |
| **W1 — Shell / HUD / IPC Client** | `extension/src/shell/**`, `extension/src/nook/**`, `extension/src/activities/**`, `extension/src/hud/**`, `extension/src/ipc/**`, `extension/styles/**`, `extension/tests/shell/**` | `daemon/**`, `extension/src/widgets/**`, `prefs/**`, `po/**`, `protocol/**` |
| **W2 — Rust Core Daemon** | `daemon/crates/nasu-daemon/**`, `daemon/systemd/**`, `daemon/Cargo.toml`, `daemon/Cargo.lock` | `extension/**`, `prefs/**`, `po/**`, `schemas/**`, `protocol/**` |
| **W3 — Widgets / Prefs / i18n** | `extension/src/widgets/**`, `extension/tests/widgets/**`, `prefs/**`, `po/**` | `daemon/**`, `extension/src/{shell,nook,activities,hud,ipc}/**`, `extension/styles/**`, `protocol/**` |
| **Immutable Shared Contracts** | `protocol/**`, `schemas/**`, `extension/src/contracts.ts`, `extension/src/core/lifecycle.ts`, `extension/src/extension.ts`, `.github/workflows/ci.yml`, `scripts/**` | Locked in `PR #1`; changes require coordinated contract PR |

## Mandatory Engineering Ratchets

1. **Strict Import Boundary (`eslint --max-warnings=0`)**:
   - `extension/**` MUST NEVER import `gi://Gtk*`, `gi://Adw*`, `gi://Gdk*`, `gi://Gsk*`, or anything under `prefs/`.
   - `prefs/**` MUST NEVER import `gi://St*`, `gi://Clutter*`, `gi://Meta*`, `gi://Shell*`, `gi://Mtk*`, `resource:///org/gnome/shell/**`, or anything under `extension/`.
   - `protocol/ts/**` MUST remain 100% pure TypeScript with zero `gi://` or `resource://` imports.
2. **Zero Resource Leaks on `disable()`**:
   - Direct `setTimeout` / `setInterval` / `globalThis.setTimeout` / `globalThis.setInterval` are forbidden in `extension/src/**`.
   - Every timer, GObject signal, IPC subscription, and actor cleanup MUST be registered through `LifecycleScope` (`extension/src/core/lifecycle.ts`) so `disable()` guarantees 100% teardown (`activeCount === 0`).
3. **Demand-Driven Sampling (`activeCount`)**:
   - High-frequency daemon samplers (`fft`, `pulse`, etc.) MUST only run while `SubscriptionRegistry::active_count(channel) > 0` and stop completely when `active_count` drops back to `0`.
4. **Aesthetic Ratchet v3 (Neutral Liquid-Glass & Monochrome)**:
   - Top bar defaults to `seamless-full-width`: a single continuous `32 px` liquid-glass bar spanning full monitor width with the Dynamic Island centered inside it.
   - Music / FFT bars and progress track MUST remain flat monochrome over neutral frosted glass.
   - AI-slop multi-color purple/pink/blue neon gradients (`#a855f7`, `#ec4899`, `#8b5cf6`, `linear-gradient(...)`, `radial-gradient(...)`, `conic-gradient(...)`) are strictly forbidden in `extension/styles/**` and rejected by Gate 1 (`hygiene`).
5. **No Shortcuts & Clean Git Hygiene**:
   - Never disable lint/typecheck/tests or commit workaround comments.
   - Never commit `node_modules/`, `dist/`, `target/`, `schemas/gschemas.compiled`, `.env`, keys, or temporary artifacts.
   - All commits include `Co-authored-by: msw-agent <msw-agent@localhost>`.
