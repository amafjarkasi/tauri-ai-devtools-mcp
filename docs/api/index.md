---
title: API Reference Overview
description: Overview of tauri-ai-devtools-mcp tools, legacy 33-tool mapping, slash commands, and common development workflows.
---

# API Reference Overview

`tauri-ai-devtools-mcp` ships **12 consolidated domain tools** by default (covering the capabilities of **33 legacy flat tools**) plus **3 MCP prompts** (slash commands) and **8 live resources**.

For the default envelope and complete op matrix, start with [Consolidated Tools (12)](/api/consolidated-tools).

## Legacy-to-Consolidated Mapping

All 33 legacy tool names remain directly callable. Pass `--legacy-tools` to advertise them in `tools/list`.

### Session, Discovery & Setup

| Legacy Tool | Consolidated Call | Reference |
|---|---|---|
| `driver_session` | `tauri_session(op: "connect")` | [UI Automation](/api/ui-automation#session-management) |
| `manage_tasks` | `tauri_session(op: "tasks")` | [Flags & Resources](/guides/flags-and-resources) |
| `search_tools` | `tauri_session(op: "search")` | [Flags & Resources](/guides/flags-and-resources) |
| `list_devices` | `tauri_session(op: "devices")` | [Mobile Development](/api/mobile-development) |
| `get_setup_instructions` | `tauri_session(op: "setup")` | [Getting Started](/guides/getting-started) |

### Windows, UI & Inspection

| Legacy Tool | Consolidated Call | Reference |
|---|---|---|
| `manage_window` | `tauri_window(op: "window")` | [UI Automation](/api/ui-automation#multi-window-support) |
| `app_control` | `tauri_window(op: "app")` | [Consolidated Tools](/api/consolidated-tools) |
| `webview_interact` | `tauri_ui(op: "interact")` | [WebView Interaction](/api/webview-interaction#interact) |
| `webview_keyboard` | `tauri_ui(op: "keyboard")` | [WebView Interaction](/api/webview-interaction#keyboard) |
| `webview_wait_for` | `tauri_ui(op: "wait")` | [WebView Interaction](/api/webview-interaction#wait-for) |
| `webview_find_element` | `tauri_inspect(op: "find")` | [UI Automation](/api/ui-automation#find-element) |
| `webview_dom_snapshot` | `tauri_inspect(op: "snapshot")` | [UI Automation](/api/ui-automation#dom-snapshot) |
| `webview_screenshot` | `tauri_inspect(op: "screenshot")` | [WebView Interaction](/api/webview-interaction#screenshot) |
| `webview_select_element` | `tauri_inspect(op: "select")` | [UI Automation](/api/ui-automation#element-picker) |
| `webview_get_pointed_element` | `tauri_inspect(op: "pointed")` | [UI Automation](/api/ui-automation#pointed-element) |

### Eval, Logs & IPC

| Legacy Tool | Consolidated Call | Reference |
|---|---|---|
| `webview_execute_js` | `tauri_eval(op: "js")` | [WebView Interaction](/api/webview-interaction#execute-js) |
| `app_debug_hook` | `tauri_eval(op: "hook")` | [Consolidated Tools](/api/consolidated-tools) |
| `read_logs` | `tauri_logs(op: "read")` | [UI Automation](/api/ui-automation#read-logs) |
| `ipc_execute_command` | `tauri_ipc(op: "invoke")` | [IPC & Plugin](/api/ipc-plugin#execute-command) |
| `ipc_monitor` | `tauri_ipc(op: "monitor")` | [IPC & Plugin](/api/ipc-plugin#ipc-monitor) |
| `ipc_get_captured` | `tauri_ipc(op: "captured")` | [IPC & Plugin](/api/ipc-plugin#get-captured-traffic) |
| `ipc_emit_event` | `tauri_ipc(op: "emit")` | [IPC & Plugin](/api/ipc-plugin#emit-event) |
| `ipc_get_backend_state` | `tauri_ipc(op: "state")` | [IPC & Plugin](/api/ipc-plugin#backend-state) |

### Network, State, Native, Recording & Diagnostics

| Legacy Tool | Consolidated Call | Reference |
|---|---|---|
| `network_monitor` | `tauri_network(op: "monitor")` | [Consolidated Tools](/api/consolidated-tools) |
| `inspect_storage` | `tauri_state(op: "storage")` | [Consolidated Tools](/api/consolidated-tools) |
| `native_mock_and_trigger` | `tauri_native(op: "control")` | [Consolidated Tools](/api/consolidated-tools) |
| `session_recorder` | `tauri_record(op: "session")` | [Consolidated Tools](/api/consolidated-tools) |
| `capture_debug_bundle` | `tauri_diagnose(op: "bundle")` | [Consolidated Tools](/api/consolidated-tools) |
| `composite_workflow` | `tauri_diagnose(op: "workflow")` | [Consolidated Tools](/api/consolidated-tools) |
| `advanced_debug` | `tauri_network`, `tauri_state`, `tauri_native`, `tauri_record`, `tauri_diagnose` | [Consolidated Tools](/api/consolidated-tools) |
| `dev_lab` | `tauri_ui(op: "batch")`, `tauri_record(op: "walkthrough")`, `tauri_diagnose(op: "lab")` | [Consolidated Tools](/api/consolidated-tools) |
| `dev_accelerator` | `tauri_logs(op: "dedup")`, `tauri_state`, `tauri_record`, `tauri_diagnose` | [Consolidated Tools](/api/consolidated-tools) |
| `diagnostics_extra` | `tauri_logs`, `tauri_ipc`, `tauri_network`, `tauri_diagnose` | [Consolidated Tools](/api/consolidated-tools) |

## Slash Commands (Prompts)

| Command | Purpose |
|---|---|
| `/setup` | Install and verify `tauri-plugin-mcp-bridge` in a Tauri project. |
| `/fix-webview-errors` | Connect to a running app, pull webview errors, locate source files, and propose fixes. |
| `/select` | Open the element picker overlay and return metadata plus a cropped screenshot. |

See [Prompts (Slash Commands)](/api/prompts) for full arguments and client notes.

## Transport Architecture

- **MCP Bridge Plugin (WebSocket, default port `9223`)**: Runs inside your Tauri app (desktop, Android, or iOS) to execute JS, capture screenshots, read logs, monitor IPC/network traffic, and inspect backend state.
- **No external WebDriver required**: Works uniformly on Windows, macOS, and Linux without `tauri-driver` or `WebKitWebDriver`.
- **Static & OS diagnostics**: `tauri_diagnose(op: "doctor" | "capabilities" | "updater" | "sql" | "bundle_audit")` and `read_logs(source: "android" | "ios" | "system")` work directly from the host machine.
