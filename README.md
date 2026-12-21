<div align="center">

<img src="docs/public/logo.svg" alt="tauri-mcp-pro" width="110" height="110" />

# tauri-mcp-pro

**Full-control Model Context Protocol (MCP) server & Rust bridge plugin for Tauri v2 development, debugging, profiling, session replay, and AI-driven automation.**

[![License: MIT](https://img.shields.io/badge/License-MIT-8b5cf6.svg?style=flat-square)](LICENSE)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-FFC131?style=flat-square&logo=tauri&logoColor=white)](https://v2.tauri.app)
[![MCP Spec](https://img.shields.io/badge/MCP-2025--2026-0ea5e9?style=flat-square)](https://modelcontextprotocol.io)
[![Rust](https://img.shields.io/badge/Rust-1.90%2B-e6522c?style=flat-square&logo=rust)](https://www.rust-lang.org)
[![Node](https://img.shields.io/badge/Node-20%2B-339933?style=flat-square&logo=node.js)](https://nodejs.org)

</div>

---

> Forked and massively expanded from [`hypothesi/mcp-server-tauri`](https://github.com/hypothesi/mcp-server-tauri) (v0.13.3). Retains full upstream compatibility while adding modern MCP protocol capabilities, Rust backend observability, full window/lifecycle control, 3-layer session recording, composite workflows, and developer accelerators.

## Why `tauri-mcp-pro`?

Standard web automation MCPs cannot see inside Tauri's Rust core, native windows, IPC layer, or desktop lifecycle. `tauri-mcp-pro` closes every gap so AI coding agents (**Claude Code, Cursor, Windsurf, Zed, Codex, Antigravity**) and human developers share one closed-loop control plane over running Tauri v2 apps.

### Highlights
- **Full App, Window & DevTools Control** — navigate, reload, hard-reload, clear browsing data, toggle native DevTools, launch/stop/tail `cargo tauri dev`, move/resize/theme/zoom/create windows, and list monitors.
- **Rust Backend Observability** — ring-buffer `RustLogBuffer`, automatic panic hook, runtime stall watchdog, optional `log-bridge` / `tracing-bridge` Cargo features, sidecar log ingestion, and cross-platform `system` logs (Windows `Get-WinEvent`, Linux `journalctl`, macOS `log show`).
- **Modern MCP Protocol (2025–2026)** — `resources` + `resources/subscribe` (`notifications/resources/updated`), `resource_link` offloading for huge outputs, MCP Tasks (`io.modelcontextprotocol/tasks`), MCP Apps inline HTML dashboard (`ui://tauri-mcp/dashboard`), strict `outputSchema` / `structuredContent`, progressive `--slim` tool discovery (`search_tools`), and elicitation helpers.
- **3-Layer Session Recording Stack** — AI-ready **keyframe storyboards** (HTML contact sheet), **`rrweb`-style DOM mutation replay**, and **WebView `.webm` video clips**.
- **Single-Call Composite Workflows** — `act_and_verify`, `repro_and_diagnose`, `responsive_audit`, `edit_reload_verify`, `leak_check`, and `ship_readiness_check`.
- **Advanced Agentic Debugging** — W3C `traceparent` / `trace_id` propagation across `fetch` → IPC → Rust logs, pinned human/agent context comments (`Ctrl+Alt+Shift+Click`), deterministic clock & network stubbing, HAR 1.2 export/replay, state time-travel snapshots, selector healing, chaos monkey fuzzing, live CSS scratchpad, ghost design overlays, HUD overlay, and crash black-box recorder.

---

## Architecture

```mermaid
flowchart LR
    Agent["AI Agent / Developer CLI"] -->|MCP stdio / JSON-RPC| Server["@hypothesi/tauri-mcp-server"]
    Server -->|WebSocket :9223| Bridge["tauri-plugin-mcp-bridge (Rust)"]
    Server -.->|launch_dev / stop_dev| DevProc["cargo tauri dev (stdout/stderr)"]

    subgraph ServerBox["MCP Server Capabilities"]
        Tools["30+ Consolidated Tools + --slim"]
        Res["Resources + Subscriptions + MCP App UI"]
        Tasks["MCP Tasks + outputSchema + resource_link"]
    end

    subgraph RustBox["Rust Bridge Plugin"]
        Logs["RustLogBuffer + Panic Hook + Watchdog"]
        Win["Window / Monitor / DevTools / App Control"]
        Hooks["Rust Debug Hooks + Dialog Mocks + Triggers"]
        IPC["IPCMonitor (cap, stats, trace_id)"]
    end

    Bridge -->|eval + events| WV["Tauri WebView (bridge.js)"]
    subgraph WebViewBox["bridge.js (All Windows)"]
        Net["fetch / XHR / WS + Mock Stubs + traceparent"]
        Rec["DOM Replay + MediaRecorder + Black Box"]
        Dev["HUD + Heatmap + CSS Scratchpad + Ghost"]
        App["window.__MCP_BRIDGE__ + Comments + Snapshots"]
    end
```

---

## Complete Tool Matrix

### Core UI, Automation & IPC (Enhanced)
| Tool | Capabilities |
|---|---|
| `driver_session` | Connect/disconnect/status across single or multiple concurrent apps (CWD-aware routing) |
| `webview_find_element` | CSS/XPath/text/ref lookup with geometry, attributes, visibility, computed styles |
| `webview_interact` | `click`, `double-click`, `long-press`, `scroll`, `swipe`, `focus`, `hover`, `right-click`, **`select_option`, `check`, `uncheck`, `fill_form`, `drag_and_drop`** |
| `webview_keyboard` | `type`, `press`, `down`, `up` with modifiers & disambiguation |
| `webview_wait_for` | `selector`, `text`, **`gone`, `url`, `network-idle`, `dom-mutation`**, `ipc-event` |
| `webview_dom_snapshot` | Accessibility & structure YAML snapshots with **`diff`, `interactiveOnly`, `maxDepth`** |
| `webview_screenshot` | Native cross-platform capture with scale factor & `maxWidth` |
| `webview_execute_js` | Async JS eval with layered timeout diagnostics (disable via `--no-js-eval`) |
| `webview_select_element` / `webview_get_pointed_element` | Visual element picker (`Alt+Shift+Click`) with annotated screenshot |
| `manage_window` | `list`, `info`, `resize`, `focus`, `minimize`, `maximize`, **`unminimize`, `unmaximize`, `show`, `hide`, `close`, `fullscreen`, `exit_fullscreen`, `always_on_top`, `not_always_on_top`, `move`, `set_theme`, `set_zoom`, `create`, `monitors`** |
| `read_logs` | `console`, **`rust`**, **`all`** (merged JS+Rust), `android`, `ios`, cross-platform **`system`** |
| `ipc_execute_command` / `ipc_monitor` / `ipc_get_captured` / `ipc_emit_event` / `ipc_get_backend_state` | IPC execution, monitoring (**`clear`, `stats`**, `windowId`), event emission, live backend counts |

### Consolidated Power Tools (New)
| Tool | Toolset | What It Covers |
|---|---|---|
| `app_control` | `core` | `navigate`, `back`, `forward`, `reload`, `hard_reload`, `clear_browsing_data`, `devtools_open/close/status`, `restart`, `exit`, `launch_dev`, `stop_dev`, `dev_status`, `dev_logs` |
| `network_monitor` | `network` | Capture/filter/clear `fetch()`, `XMLHttpRequest`, and `WebSocket` traffic (`errorsOnly`, `traceId`) |
| `inspect_storage` | `storage` | `local_storage`, `session_storage`, `cookies` (`list`/`get`/`set`/`remove`/`clear`), plus `app_paths` & `runtime_config` |
| `app_debug_hook` | `hooks` | Discover and call custom hooks on JS (`window.__MCP_BRIDGE__`) or Rust (`Builder::register_debug_hook`) |
| `native_mock_and_trigger` | `native` | Mock native dialogs (`open`/`save`/`ask`/`confirm`/`message`), trigger `deep_link`/`menu_event`/`tray_event`, read/write OS clipboard |
| `capture_debug_bundle` | `diagnostics` | One-shot backend state + IPC stats + perf metrics + failed network + JS/Rust logs + snapshot + screenshot (linked to MCP App UI `ui://tauri-mcp/dashboard`) |
| `advanced_debug` | `diagnostics` | `trace` (W3C `traceparent`), `comments` (`Ctrl+Alt+Shift+Click`), `recorder` (export CLI/Vitest), `network_mock`, `clock`, `state_snapshot`, `native_a11y` (Windows UIA / macOS System Events), `heal_selector` |
| `dev_lab` | `diagnostics` | `hud`, `black_box`, `heatmap`, `chaos_monkey`, `responsive_audit`, `ipc_contract_check`, `css_scratchpad`, `ghost_overlay`, `multi_sync`, `walkthrough`, `batch_actions`, `parse_dev_errors` |
| `composite_workflow` | `diagnostics` | Single-call workflows: `act_and_verify`, `repro_and_diagnose`, `responsive_audit`, `edit_reload_verify`, `leak_check`, `ship_readiness_check` |
| `session_recorder` | `diagnostics` | 3-layer recording: `keyframes` (HTML storyboard), `dom_replay` (mutation stream), `video` (WebView `.webm` + `check_ffmpeg`) |
| `dev_accelerator` | `diagnostics` | `screenshot_save_baseline`/`screenshot_diff`, `file_upload`, `drag_drop_files`, `dedup_logs`, `seed_store`, `export_flight_trace`, `pr_proof_packet` |
| `diagnostics_extra` | `diagnostics` | `validate_capabilities`, `resolve_stack_trace`, `har_export`/`har_replay`, `telemetry` (Rust watchdog), `record_sidecar_log`, `pixel_diff_png` |
| `manage_tasks` | `tasks` | MCP Tasks (`list`, `get`, `cancel`, `start_debug_bundle`) |
| `search_tools` | `core` | Progressive tool discovery + `enableToolset` in `--slim` mode |

---

## MCP Resources & Apps
- `tauri://app/logs/rust` — live Rust backend logs & panics
- `tauri://app/logs/console` — live WebView JS console logs
- `tauri://app/snapshot/accessibility` — compact interactive accessibility tree
- `tauri://app/config/runtime` — active Tauri config & CSP metadata
- `tauri://app/ipc/stats` — aggregate IPC latency/error metrics
- `tauri://app/ipc/captured` — captured IPC events
- `tauri://app/perf/metrics` — WebView DOM, viewport, heap, long-task metrics
- `ui://tauri-mcp/dashboard` — **MCP Apps** interactive HTML dev dashboard widget (`text/html;profile=mcp-app`)

All resources support `resources/subscribe` with change-detection notifications (`notifications/resources/updated`). Large tool outputs (>30,000 chars) are automatically returned as `resource_link` URIs (`tauri://output/{id}`).

---

## CLI Flags & Safety Modes
| Flag | Env Var | Effect |
|---|---|---|
| `--slim` | `TAURI_MCP_SLIM=1` | Start with only the `core` toolset; dynamically activate others via `search_tools(enableToolset: ...)` |
| `--read-only` | `TAURI_MCP_READ_ONLY=1` | Block all tools where `readOnlyHint` is `false` |
| `--no-js-eval` | `TAURI_MCP_NO_JS_EVAL=1` | Disable `webview_execute_js` |

---

## Quick Start

### 1. Build the MCP Server
```bash
git clone https://github.com/amafjarkasi/tauri-mcp-pro.git
cd tauri-mcp-pro/packages/mcp-server
npm install
npm run build
```

### 2. Configure Your AI Assistant
```json
{
  "mcpServers": {
    "tauri-mcp-pro": {
      "command": "node",
      "args": ["/absolute/path/to/tauri-mcp-pro/packages/mcp-server/dist/index.js"]
    }
  }
}
```
Append `"--slim"`, `"--read-only"`, or `"--no-js-eval"` to `args` as needed.

### 3. Add the Rust Bridge Plugin (Debug Builds Only)
```toml
# src-tauri/Cargo.toml
[target.'cfg(debug_assertions)'.dependencies]
tauri-plugin-mcp-bridge = { git = "https://github.com/amafjarkasi/tauri-mcp-pro.git", features = ["log-bridge", "tracing-bridge"] }
```

Optional Cargo features:
- `devtools` — allow native DevTools control even in non-debug builds
- `log-bridge` — exposes `McpLogSink` to forward `log` crate records into `RustLogBuffer`
- `tracing-bridge` — exposes `McpTracingLayer` to forward `tracing` events & `trace_id` into `RustLogBuffer`

```rust
// src-tauri/src/lib.rs
let mut builder = tauri::Builder::default();

#[cfg(debug_assertions)]
{
    builder = builder.plugin(
        tauri_plugin_mcp_bridge::Builder::new()
            .bind_address("127.0.0.1")
            .capture_panics(true)
            .register_debug_hook("ping_state", "Health check", |args| {
                Ok(serde_json::json!({ "ok": true, "args": args }))
            })
            .build(),
    );
}
```

### 4. Register Custom Frontend Debug Hooks (Optional)
```ts
window.__MCP_BRIDGE__?.register('seedDemo', async (count = 10) => {
  // populate app store
  return { seeded: count };
}, 'Seeds demo items into the UI store');
```

---

## Development & Verification
```bash
# TypeScript MCP Server
cd packages/mcp-server
npm run build
npm run test:unit

# Rust Bridge Plugin
cd ../tauri-plugin-mcp-bridge
cargo test --lib
```

## License
MIT © Original work by [`hypothesi`](https://github.com/hypothesi/mcp-server-tauri); extended in `tauri-mcp-pro`.

TAURI® is a registered trademark of The Tauri Programme within the Commons Conservancy. Not affiliated with or endorsed by The Tauri Programme.
