<p align="center">
  <img src="docs/public/logo-mark.svg" alt="Tauri AI DevTools" width="76" height="76" />
</p>

<h1 align="center">Tauri AI DevTools</h1>

<p align="center">
  MCP server and Rust bridge plugin for debugging, inspecting, and automating Tauri v2 apps.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-475569?style=flat-square" alt="License" /></a>
  <a href="https://v2.tauri.app"><img src="https://img.shields.io/badge/tauri-v2-d97706?style=flat-square" alt="Tauri v2" /></a>
  <a href="https://modelcontextprotocol.io"><img src="https://img.shields.io/badge/mcp-stdio-0284c7?style=flat-square" alt="MCP" /></a>
</p>

---

Connects MCP-compatible assistants (Claude Code, Cursor, Windsurf, Zed, Codex, Antigravity) to a running Tauri v2 desktop or mobile app over a local WebSocket. No Playwright, Selenium, or external web drivers required.

Forked from [hypothesi/mcp-server-tauri](https://github.com/hypothesi/mcp-server-tauri) (v0.13.3). Everything upstream works as before, with added coverage for Rust backend logs, window/lifecycle control, network interception, session recording, visual diffing, capability audits, and composite workflows.

## What it covers

- **UI automation:** screenshots, accessibility/structure snapshots (with diff mode), click/hover/drag/scroll, form fills, dropdowns, checkboxes, file uploads, and keyboard input.
- **Rust backend visibility:** in-memory Rust log ring buffer, panic hook, runtime stall watchdog, optional `log` and `tracing` adapters, sidecar log forwarding, and cross-platform system logs (`Get-WinEvent` on Windows, `journalctl` on Linux, `log show` on macOS).
- **Window and app lifecycle:** resize, move, show/hide, minimize/maximize, fullscreen, always-on-top, theme, zoom, create window, monitor listing, URL navigation, reload, cache clear, native DevTools toggle, restart/exit, and managed `tauri dev` start/stop/logs.
- **IPC and network:** command execution, IPC capture with latency stats and hanging-call tracking, `Channel<T>` stream counters, `fetch`/`XHR`/`WebSocket` monitoring, request mocking, W3C `traceparent` propagation, CORS/CSP error classification, and HAR 1.2 export/replay.
- **Testing helpers:** localStorage/sessionStorage/cookie inspection, storage snapshots, frozen `Date.now()`, native dialog mocks, synthetic deep links, menu/tray/shortcut/single-instance triggers, updater mocks, pinned element notes (`Ctrl+Alt+Shift+Click`), keyframe storyboards, DOM mutation replay, and `.webm` recording.
- **MCP protocol support:** Resources and `resources/subscribe`, `resource_link` offloading for large outputs (>30 KB), MCP Tasks, `outputSchema`/`structuredContent`, progressive tool discovery (`--slim`), and an inline dashboard resource (`ui://tauri-mcp/dashboard`).

## Requirements

- Node.js 20+
- Rust 1.90+ and Cargo
- Tauri v2 app (`2.12.2` or newer)

## Quick start

### 1. Build the MCP server

```bash
git clone https://github.com/amafjarkasi/tauri-ai-devtools-mcp.git
cd tauri-ai-devtools-mcp/packages/mcp-server
npm install
npm run build
```

### 2. Add it to your MCP client

```json
{
  "mcpServers": {
    "tauri": {
      "command": "node",
      "args": ["/absolute/path/to/tauri-ai-devtools-mcp/packages/mcp-server/dist/index.js"]
    }
  }
}
```

### 3. Add the debug plugin to your Tauri app

In `src-tauri/Cargo.toml`:

```toml
[target.'cfg(debug_assertions)'.dependencies]
tauri-plugin-mcp-bridge = { git = "https://github.com/amafjarkasi/tauri-ai-devtools-mcp.git", features = ["log-bridge", "tracing-bridge"] }
```

In `src-tauri/src/lib.rs`:

```rust
let mut builder = tauri::Builder::default();

#[cfg(debug_assertions)]
{
    builder = builder.plugin(
        tauri_plugin_mcp_bridge::Builder::new()
            .bind_address("127.0.0.1")
            .capture_panics(true)
            .build(),
    );
}
```

Because it sits behind `#[cfg(debug_assertions)]`, the plugin is excluded from release builds.

## CLI flags

Pass flags in the MCP config `args` array, or set the corresponding environment variable:

| Flag | Env var | Behavior |
|---|---|---|
| `--format toon` | `TAURI_MCP_FORMAT=toon` | Compress JSON tool outputs into compact TOON format to reduce response tokens. |
| `--legacy-tools` | `TAURI_MCP_LEGACY_TOOLS=1` | Expose all 33 flat legacy tools instead of the 12 consolidated `tauri_*` domain tools. |
| `--slim` | `TAURI_MCP_SLIM=1` | Start with only the `core` toolset (when used with `--legacy-tools`). |
| `--read-only` | `TAURI_MCP_READ_ONLY=1` | Reject tools where `readOnlyHint` is `false`. |
| `--no-js-eval` | `TAURI_MCP_NO_JS_EVAL=1` | Disable `webview_execute_js`. |

## Examples

Once your app is running with `tauri dev`, you can ask your assistant to:

- Connect to the running app, take a screenshot, and list any JS or Rust errors.
- Fill out the login form, submit it, wait for `/dashboard`, and check the snapshot diff.
- Mock `/api/sync` with a 500 response and 2s delay to verify the error state.
- Resize the window across mobile/tablet/desktop in light and dark mode and report horizontal overflow.
- Audit `src-tauri/tauri.conf.json` and `src-tauri/capabilities/*.json` for missing `core:` prefixes, CSP gaps, or deprecated plugins.
- Run a before/after `ship_readiness_check` and generate a Markdown walkthrough of a recorded flow.

## Tools

By default, the server exposes **12 consolidated domain tools** (~1,737 tokens/turn instead of ~14,032 for the 33 flat tools). Every tool accepts `{ op, params }`, and all 33 legacy tool names still work transparently for backward compatibility.

| Tool | Operations (`op`) |
|---|---|
| `tauri_session` | `connect`, `tasks`, `search`, `devices`, `setup` |
| `tauri_window` | `window`, `app` |
| `tauri_ui` | `interact`, `keyboard`, `wait`, `batch` |
| `tauri_inspect` | `find`, `snapshot`, `screenshot`, `select`, `pointed` |
| `tauri_eval` | `js`, `hook` |
| `tauri_logs` | `read`, `dedup`, `stack`, `sidecar` |
| `tauri_ipc` | `invoke`, `monitor`, `captured`, `emit`, `state`, `hanging`, `channels` |
| `tauri_network` | `monitor`, `mock`, `har_export`, `har_replay`, `classify` |
| `tauri_state` | `storage`, `snapshot`, `clock`, `seed`, `upload`, `drop` |
| `tauri_native` | `control`, `a11y` |
| `tauri_record` | `session`, `flow`, `walkthrough`, `trace_export` |
| `tauri_diagnose` | `bundle`, `workflow`, `doctor`, `capabilities`, `updater`, `sql`, `telemetry`, `diff_save`, `diff_baseline`, `diff_png`, `pr_packet`, `lab`, `trace`, `comments`, `heal` |

<details>
<summary>Legacy flat tool names (33 tools, also available via <code>--legacy-tools</code>)</summary>

| Tool | Purpose |
|---|---|
| `driver_session` | Connect, disconnect, or check status for one or more running apps (CWD-aware). |
| `webview_screenshot` | Capture viewport screenshot (PNG/JPEG, optional resize or save to disk). |
| `webview_dom_snapshot` | Accessibility or structure YAML snapshot (`diff`, `interactiveOnly`, `maxDepth`). |
| `webview_find_element` | Query elements by CSS, XPath, text, or ref ID with bounds and computed styles. |
| `webview_interact` | `click`, `double-click`, `right-click`, `hover`, `scroll`, `swipe`, `focus`, `fill_form`, `select_option`, `check`, `uncheck`, `drag_and_drop`. |
| `webview_keyboard` | Type text or dispatch key events with modifiers. |
| `webview_wait_for` | Wait for `selector`, `text`, `gone`, `url`, `network-idle`, `dom-mutation`, or `ipc-event`. |
| `webview_execute_js` | Evaluate JS inside the webview with optional timeout. |
| `webview_select_element` | Activate the interactive element picker and return metadata + screenshot. |
| `webview_get_pointed_element` | Fetch metadata for the element last `Alt+Shift+Click`ed. |
| `manage_window` | `list`, `info`, `resize`, `move`, `focus`, `show`, `hide`, `close`, `minimize`, `unminimize`, `maximize`, `unmaximize`, `fullscreen`, `exit_fullscreen`, `always_on_top`, `not_always_on_top`, `set_theme`, `set_zoom`, `create`, `monitors`. |
| `read_logs` | Read `console`, `rust`, `all` (merged JS + Rust), `android`, `ios`, or `system` logs. |
| `search_tools` | Search tools by keyword or enable toolsets in `--slim` mode. |
| `list_devices` | List Android devices/emulators and booted iOS simulators. |
| `get_setup_instructions` | Return plugin setup steps. |

</details>

<details>
<summary>IPC, lifecycle, storage, and native tools</summary>

| Tool | Purpose |
|---|---|
| `app_control` | `navigate`, `back`, `forward`, `reload`, `hard_reload`, `clear_browsing_data`, `devtools_open/close/status`, `restart`, `exit`, `launch_dev`, `stop_dev`, `dev_status`, `dev_logs`. |
| `ipc_execute_command` | Invoke a Tauri command via `window.__TAURI_INTERNALS__.invoke`. |
| `ipc_monitor` / `ipc_get_captured` | Start, stop, clear, view stats, or read captured IPC calls (JS-side capture requires `withGlobalTauri: true`). |
| `ipc_emit_event` | Emit a custom Tauri event. |
| `ipc_get_backend_state` | App metadata, Tauri version, OS, CWD, and live bridge counts. |
| `network_monitor` | Capture, filter, and clear `fetch`, `XHR`, and `WebSocket` traffic. |
| `inspect_storage` | Read/write `local_storage`, `session_storage`, and `cookies`, or inspect `app_paths` and `runtime_config`. |
| `app_debug_hook` | List and invoke custom hooks on JS (`window.__MCP_BRIDGE__`) or Rust (`Builder::register_debug_hook`). |
| `native_mock_and_trigger` | Queue dialog mocks (`open`, `save`, `ask`, `confirm`, `message`), trigger `deep_link`, `menu_event`, `tray_event`, `single_instance`, `global_shortcut`, `updater_mock`, and read/write the clipboard. |

</details>

<details>
<summary>Diagnostics, recording, and composite workflows</summary>

| Tool | Purpose |
|---|---|
| `capture_debug_bundle` | Single call returning backend state, IPC stats, perf metrics, failed network calls, JS + Rust logs, snapshot, and screenshot. |
| `composite_workflow` | `act_and_verify`, `repro_and_diagnose`, `responsive_audit`, `edit_reload_verify`, `leak_check`, `ship_readiness_check`. |
| `advanced_debug` | `trace`, `comments`, `recorder` (CLI/Vitest export), `network_mock`, `clock`, `state_snapshot`, `native_a11y`, `heal_selector`. |
| `dev_lab` | `hud`, `black_box`, `heatmap`, `chaos_monkey`, `responsive_audit`, `ipc_contract_check`, `css_scratchpad`, `ghost_overlay`, `multi_sync`, `walkthrough`, `batch_actions`, `parse_dev_errors`. |
| `session_recorder` | `keyframes` (HTML storyboard), `dom_replay` (mutation stream), `video` (`.webm` via `MediaRecorder` + `check_ffmpeg`). |
| `dev_accelerator` | `screenshot_save_baseline`, `screenshot_diff`, `file_upload`, `drag_drop_files`, `dedup_logs`, `seed_store`, `export_flight_trace`, `pr_proof_packet`. |
| `diagnostics_extra` | `tauri_doctor`, `hanging_ipc`, `channel_stats`, `updater_check`, `classify_network_errors`, `sql_audit`, `validate_capabilities`, `resolve_stack_trace`, `har_export`, `har_replay`, `telemetry`, `record_sidecar_log`, `pixel_diff_png`. |
| `manage_tasks` | List, inspect, cancel, or start async MCP tasks (`capture_debug_bundle`). |

</details>

## Custom hooks

Optional Rust Cargo features on `tauri-plugin-mcp-bridge`:

- `log-bridge` — forwards `log` crate records into `RustLogBuffer`.
- `tracing-bridge` — forwards `tracing` events (and optional `trace_id`) into `RustLogBuffer`.
- `devtools` — enables programmatic DevTools toggling outside debug builds.

Register custom hooks on either side to avoid brittle eval snippets:

```rust
tauri_plugin_mcp_bridge::Builder::new()
    .register_debug_hook("health", "Return quick backend status", |_args| {
        Ok(serde_json::json!({ "status": "ok" }))
    })
    .build()
```

```ts
window.__MCP_BRIDGE__?.register('seedDemo', async (count = 10) => {
  return { seeded: count };
}, 'Populate the UI with sample records');
```

## MCP resources

Exposed for hosts that support `resources/list` and `resources/subscribe`:

- `tauri://app/logs/rust`
- `tauri://app/logs/console`
- `tauri://app/snapshot/accessibility`
- `tauri://app/ipc/stats`
- `tauri://app/ipc/captured`
- `tauri://app/perf/metrics`
- `tauri://app/config/runtime`
- `ui://tauri-mcp/dashboard`

Outputs over 30 KB are stored at `tauri://output/{id}` and returned as a `resource_link`.

## Development

```bash
cd packages/mcp-server
npm run build
npm run test:unit

cd ../tauri-plugin-mcp-bridge
cargo test --lib
```

## License

MIT. Original project by [hypothesi](https://github.com/hypothesi/mcp-server-tauri).

TAURI is a registered trademark of The Tauri Programme within the Commons Conservancy. This project is not affiliated with or endorsed by The Tauri Programme.
