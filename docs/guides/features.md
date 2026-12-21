---
title: Features
description: Deep overview of every high-value capability in tauri-ai-devtools-mcp across Rust backend debugging, IPC tracing, UI automation, network mocking, state control, session recording, and static audits.
---

# Features

`tauri-ai-devtools-mcp` combines an MCP server with a debug-only Rust bridge plugin (`tauri-plugin-mcp-bridge`) to give AI coding assistants full runtime visibility and control over Tauri v2 apps — with no Playwright, Selenium, or WebDriver required.

All capabilities are grouped into **12 consolidated `tauri_*` tools** (~1,737 tokens/turn, down 87.6% from the 33 flat legacy tools).

| Area | Primary Tools | Highlights |
|---|---|---|
| Rust & Backend Debugging | `tauri_logs`, `tauri_ipc`, `tauri_diagnose` | In-memory Rust log ring buffer, panic hook, stall watchdog, `log`/`tracing` adapters, hanging IPC detection, streaming `Channel` stats |
| DOM, Visuals & Automation | `tauri_inspect`, `tauri_ui`, `tauri_eval` | `interactiveOnly` YAML snapshots + diffs, 11 UI actions, multi-step batching, element picker, inline `Ctrl+Alt+Shift+Click` notes, `a11y_audit` |
| Window, App & OS Control | `tauri_window`, `tauri_native` | 19 window actions, monitors, DevTools toggle, dialog mocks, deep links, menu/tray/shortcut/single-instance/updater triggers, ADB mobile bridge |
| Network, HAR & State | `tauri_network`, `tauri_state` | `fetch`/XHR/WS capture, mocking, CORS/CSP/asset-scope classifier, HAR 1.2 export/replay, fake clock, storage snapshots, file upload/drop |
| Recording & Proof | `tauri_record`, `tauri_diagnose` | Keyframe storyboards, DOM replay stream, `.webm` video recording, flight traces, pure-Node PNG pixel diff, PR proof packets |
| Audits & AI Ergonomics | `tauri_diagnose`, `tauri_session` | `doctor`, capability/SQL/updater/bundle audits, `fields` projection, progressive `schema` lookup, `--compact`, `--format toon`, 12 KB `resource_link` offloading |

---

## 1. Rust Backend & IPC Observability

Most frontend automation tools stop at the WebView. `tauri-plugin-mcp-bridge` runs inside your Rust process (compiled behind `#[cfg(debug_assertions)]`) so your AI sees both sides of the bridge:

- **Rust Log Ring Buffer (`RustLogBuffer`)**: Captures up to 1,000 backend log lines and panics via `install_panic_hook()`, readable via `tauri_logs(op: "read", params: { source: "rust" | "all" })`.
- **Optional `log` and `tracing` Adapters**: Enable Cargo features `log-bridge` (`McpLogSink`) and `tracing-bridge` (`McpTracingLayer`) to forward structured Rust logs and optional `trace_id` values straight into MCP.
- **Main-Thread Stall Watchdog**: Background heartbeat thread (`StallWatchdog`) detects and logs stalls over 2 seconds, exposed via `tauri_diagnose(op: "telemetry")`.
- **2,000-Event IPC Monitor**: Start, stop, filter, clear, or inspect aggregate stats (`tauri_ipc(op: "monitor" | "captured")`) with optional W3C `trace_id` correlation.
- **Hanging `invoke()` Tracker**: `tauri_ipc(op: "hanging")` reads `window.__MCP_PENDING_IPC__` to pinpoint async Rust commands that never resolve.
- **Streaming `Channel` Metrics**: `tauri_ipc(op: "channels")` tracks message counts and throughput on Tauri v2 `Channel` streams.
- **Direct Command & Event Control**: Invoke any registered command (`tauri_ipc(op: "invoke")`) or emit test events (`tauri_ipc(op: "emit")`) without touching the UI.

## 2. WebView Inspection & Reliable UI Automation

Built for token-efficient AI loops instead of brittle CSS scraping:

- **Compact Accessibility & Structure Snapshots**: `tauri_inspect(op: "snapshot")` defaults to `interactiveOnly: true`, assigns stable `ref=eN` handles, supports `maxDepth`, and can return `diff: true` deltas against the previous snapshot.
- **11 Interaction Actions**: `tauri_ui(op: "interact")` handles `click`, `double-click`, `long-press`, `scroll`, `swipe`, `focus`, `select_option`, `check`, `uncheck`, `fill_form`, and `drag_and_drop`.
- **Keyboard & Smart Waits**: Dispatch typed text or modifier shortcuts (`tauri_ui(op: "keyboard")`) and wait for `selector`, `gone`, `text`, `url`, `ipc-event`, `network-idle`, or `dom-mutation` (`tauri_ui(op: "wait")`).
- **Batched Multi-Step Execution**: Run sequences of clicks, inputs, and waits in one tool call with `tauri_ui(op: "batch")`.
- **Visual Element Picker & Pointing**:
  - `Alt+Shift+Click` captures the element under your cursor for `tauri_inspect(op: "pointed")`.
  - `tauri_inspect(op: "select")` (or `/select`) opens an AI-initiated highlight overlay.
  - `Ctrl+Alt+Shift+Click` opens an **inline floating comment popover** (no native `window.prompt()` dialog) queued for `tauri_diagnose(op: "comments")`.
- **In-Page Accessibility Audit**: `tauri_inspect(op: "a11y_audit")` flags missing names, label issues, heading order, and ARIA problems.

## 3. Window, App Lifecycle & Native OS Control

Full control over the desktop shell and mobile bridges:

- **19 Window Actions (`tauri_window(op: "window")`)**: `list` (cached 3s), `info`, `resize`, `move`, `focus`, `minimize`, `unminimize`, `maximize`, `unmaximize`, `show`, `hide`, `close`, `fullscreen`, `exit_fullscreen`, `always_on_top`, `not_always_on_top`, `set_theme`, `set_zoom`, and `create`.
- **App & DevTools Control (`tauri_window(op: "app")`)**: List monitors, navigate windows, clear browsing data, toggle DevTools programmatically, inspect app paths and runtime config.
- **Dialog Mocking (`tauri_native(op: "control")`)**: Queue or persist mock answers for native `open`, `save`, `ask`, `confirm`, and `message` dialogs so OS pickers never block automated runs.
- **Native Event Triggers**: Simulate `deep_link`, `menu_event`, `tray_event`, `single_instance`, `global_shortcut`, and `updater_mock` events.
- **OS Accessibility Tree**: Inspect native window controls with `tauri_native(op: "a11y")`.
- **Mobile Bridge (`tauri_native(op: "mobile")`)**: Run `adb_reverse`, `adb_clear_data`, `adb_devices`, and `ios_list` directly from MCP (destructive ops blocked in `--read-only` mode).

## 4. Network Monitoring, Mocking & HAR

Debug frontend/API integration without leaving your editor:

- **Unified Traffic Capture**: Monitors `fetch`, `XHR`, and `WebSocket` calls (500-entry ring buffer) with automatic W3C `traceparent` header injection.
- **Deterministic Request Stubbing**: `tauri_network(op: "mock")` intercepts URLs to return custom status codes, headers, delays, or JSON payloads for testing error boundaries and empty states.
- **Error Classifier**: `tauri_network(op: "classify")` distinguishes `CORS`, `CSP_BLOCKED`, `TIMEOUT`, and `ASSET_SCOPE_DENIED` failures instead of reporting generic network errors.
- **HAR 1.2 Export & Replay**: Export captured sessions (`har_export`) and replay them offline (`har_replay`).

## 5. Deterministic State, Time & Files

Eliminate flaky reproduction steps:

- **Storage & Runtime Inspection**: `tauri_state(op: "storage")` inspects `localStorage`, `sessionStorage`, cookies, app paths, and config.
- **State Snapshots**: Save and restore browser storage state between test runs (`tauri_state(op: "snapshot")`).
- **Fake Clock Control**: Freeze, advance, and reset `Date.now()` (`tauri_state(op: "clock")`) to test expiration flows, timers, and token refreshes deterministically.
- **Fixtures, Uploads & File Drops**: Seed test fixtures (`seed`), attach local files to `<input type="file">` (`upload`), and simulate OS drag-and-drop file drops (`drop`).

## 6. 3-Layer Session Recording & Visual Proof

Built for verifying fixes and handing off crisp bug reports:

- **Keyframe Storyboards**: Timestamped visual checkpoints captured across user interactions (`tauri_record(op: "session")`).
- **DOM Replay Stream**: Searchable mutation log for inspecting exact UI state transitions.
- **`.webm` Video Clips**: Lightweight in-webview recording for PR attachments.
- **PR Proof Packet**: `tauri_diagnose(op: "pr_packet")` bundles evidence into a structured verification summary.
- **Pure-Node PNG Pixel Diff**: `tauri_diagnose(op: "diff_png")` compares before/after PNGs using `node:zlib` and outputs a red-highlighted diff image with zero native dependencies.

## 7. Static Audits & Cross-Platform Logs

Works even without attaching to a live GUI window:

- **`doctor` (`tauri_diagnose(op: "doctor")`)**: Checks `tauri.conf.json`, capabilities, CSP settings, plugin setup, and environment versions.
- **Capabilities Audit (`capabilities`)**: Validates permission scopes and flags overly broad or missing entries.
- **SQL & Updater Audits (`sql`, `updater`)**: Static checks for SQL plugin configuration and updater signing/endpoint setup.
- **Bundle Audit (`bundle_audit`)**: Inspects bundle configuration and asset sizes for release readiness.
- **Cross-Platform System Logs**: `tauri_logs(op: "read", params: { source: "system" })` automatically uses `Get-WinEvent` on Windows, `journalctl` on Linux, and `log show` on macOS, plus `android` (logcat) and `ios` (simulator) logs. Consecutive duplicates collapse automatically (`×N`).

## 8. Token Efficiency & Modern MCP 2025–2026 Support

Designed to keep long AI coding sessions fast and inexpensive:

- **12-Tool Consolidated Surface**: Cuts `tools/list` schema overhead from 56,144 B (~14,036 tokens) down to **6,948 B (~1,737 tokens)**. All 33 legacy tool names remain directly callable.
- **Field Projection & Progressive Schema Lookup**: Pass `fields: [...]` inside `params` to trim JSON responses, or call `tauri_session(op: "schema", params: { name: "..." })` for full Zod-derived parameter schemas on demand.
- **Output Compression**: `--compact` strips empty/null values; `--format toon` emits compact TOON encoding.
- **12 KB `resource_link` Offloading**: Oversized text outputs move to `tauri://output/{id}` and return a lightweight link.
- **Live Resources & MCP Apps Widget**: 8 subscribable `tauri://` resources including the inline `ui://tauri-mcp/dashboard` HTML widget.
- **Safety Flags**: `--read-only`, `--no-js-eval`, `--slim`, and `--legacy-tools`.

## Next Steps

- See end-to-end copy-paste workflows in [In-Depth Examples](/guides/examples)
- Review every tool and operation in [Consolidated Tools (12)](/api/consolidated-tools)
- Configure flags, resources, and custom hooks in [Flags, Resources & Hooks](/guides/flags-and-resources)
