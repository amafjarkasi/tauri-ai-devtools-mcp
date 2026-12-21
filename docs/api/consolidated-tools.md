---
title: Consolidated Tools (12)
description: Complete reference for the 12 default domain tools exposed by tauri-ai-devtools-mcp, including operations, routing, schema lookup, and field projection.
---

# Consolidated Tools (12)

By default, `tauri-ai-devtools-mcp` exposes **12 domain tools** (~1,737 tokens/turn, an 87.6% reduction compared to the 33 flat legacy tools).

Every tool uses the same envelope:

```json
{
  "op": "operation_name",
  "params": {}
}
```

If `op` is omitted, each tool falls back to its default operation listed below.

::: info Backward compatibility
All 33 legacy tool names remain directly callable. Pass `--legacy-tools` (or set `TAURI_MCP_LEGACY_TOOLS=1`) to advertise the flat 33-tool list instead.
:::

## Tool Reference

| Tool | Default `op` | Access | Operations (`op`) | Summary |
|---|---|---|---|---|
| `tauri_session` | `connect` | Read/Write | `connect`, `tasks`, `search`, `schema`, `devices`, `setup` | Connect to apps, manage MCP tasks, list mobile devices, fetch setup steps, search tools, and look up Zod schemas. |
| `tauri_window` | `window` | Read/Write | `window`, `app` | List, inspect, resize, move, focus, theme, zoom, or create windows; list monitors, navigate, reload, clear cache, toggle DevTools, and manage `tauri dev`. |
| `tauri_ui` | `interact` | Read/Write | `interact`, `keyboard`, `wait`, `batch` | Click, scroll, swipe, type, clear, submit, press keys, fill forms, drag-and-drop, wait for DOM/network/IPC conditions, and run multi-step batches. |
| `tauri_inspect` | `snapshot` | Read-only | `find`, `snapshot`, `screenshot`, `select`, `pointed`, `a11y_audit` | Find elements, take accessibility or structure snapshots, capture screenshots, run the element picker, read pointed elements, and audit accessibility. |
| `tauri_eval` | `hook` | Read/Write | `js`, `hook` | Execute JavaScript in the webview (`--no-js-eval` disables `js`) or invoke registered JS/Rust debug hooks. |
| `tauri_logs` | `read` | Read-only | `read`, `dedup`, `stack`, `sidecar` | Read JS, Rust, Android, iOS, and OS logs; deduplicate repeated lines, resolve stack frames, and record sidecar output. |
| `tauri_ipc` | `state` | Read/Write | `invoke`, `monitor`, `captured`, `emit`, `state`, `hanging`, `channels` | Call Tauri commands, start/stop/clear/stats IPC monitor, read captured traffic, emit events, inspect backend state, hanging calls, and channel stats. |
| `tauri_network` | `monitor` | Read/Write | `monitor`, `mock`, `har_export`, `har_replay`, `classify` | Monitor fetch/XHR/WebSocket traffic, install mocks, export or replay HAR files, and classify CORS/CSP/timeout/asset-scope errors. |
| `tauri_state` | `storage` | Read/Write | `storage`, `snapshot`, `clock`, `seed`, `upload`, `drop` | Inspect storage/cookies/app paths/config, snapshot/restore app state, control fake clocks, seed fixtures, upload files, and simulate file drops. |
| `tauri_native` | `control` | Read/Write | `control`, `a11y`, `mobile` | Mock native dialogs, trigger deep links/menu/tray/shortcuts/single-instance/updater, inspect OS accessibility tree, and run mobile ADB/iOS bridge ops. |
| `tauri_record` | `session` | Read/Write | `session`, `flow`, `walkthrough`, `trace_export` | Record keyframes, DOM replay, `.webm` video, user flows, walkthroughs, and flight traces. |
| `tauri_diagnose` | `bundle` | Read/Write | `bundle`, `workflow`, `doctor`, `capabilities`, `updater`, `sql`, `bundle_audit`, `telemetry`, `diff_save`, `diff_baseline`, `diff_png`, `pr_packet`, `lab`, `trace`, `comments`, `heal` | Capture debug bundles, run composite workflows, static Tauri audits, PNG pixel diffs, PR proof packets, HUD/black-box/CSS lab, comments, and selector healing. |

## Field Projection

Pass `fields` inside `params` on any consolidated tool to return only selected keys from JSON object or array responses:

```json
{
  "name": "tauri_ipc",
  "arguments": {
    "op": "state",
    "params": {
      "fields": ["app", "windows", "bridge"]
    }
  }
}
```

::: tip Token efficiency
Combine `fields` with `--compact` (strips empty/null values) or `--format toon` (compact TOON serialization) to minimize response token usage. See [Flags, Resources & Hooks](/guides/flags-and-resources).
:::

## Progressive Schema Lookup

Because the 12-tool surface keeps advertised JSON schemas small, fetch the full Zod-derived schema for any underlying legacy tool on demand with `tauri_session`:

```json
{
  "name": "tauri_session",
  "arguments": {
    "op": "schema",
    "params": { "name": "network_monitor" }
  }
}
```

The response includes `name`, `description`, and the full JSON `inputSchema`. If the tool name is unknown, it returns the list of available tool names.

## Safety Guards

| Flag | Effect on consolidated tools |
|---|---|
| `--read-only` | Blocks any op routed to a write/mutating tool (`readOnlyHint: false`) and blocks `adb_clear_data` / `adb_reverse` on `tauri_native(op: "mobile")`. |
| `--no-js-eval` | Blocks `tauri_eval(op: "js")` (`webview_execute_js`). |
| `--slim` | Advertises a reduced tool list paired with `search_tools`. |
| `--legacy-tools` | Advertises the 33 flat legacy tools instead of the 12 domain tools. |

## Related Reference

- [Legacy Overview (33)](/api/) — full mapping of original tool categories
- [UI Automation](/api/ui-automation) — windows, sessions, logs, snapshots, element picker
- [WebView Interaction](/api/webview-interaction) — interact, keyboard, wait, screenshot, JS eval
- [IPC & Plugin](/api/ipc-plugin) — commands, monitor, events, backend state, hanging calls
- [Network, State & Native](/api/network-state-native) — mocks, HAR, storage, clock, file drops, dialog mocks, triggers
- [Recording & Diagnostics](/api/recording-diagnostics) — session recording, debug bundles, audits, PNG diffs, comments
- [Mobile Development](/api/mobile-development) — devices, ADB reverse/clear, iOS simulators
- [Prompts (Slash Commands)](/api/prompts) — `/setup`, `/fix-webview-errors`, `/select`
