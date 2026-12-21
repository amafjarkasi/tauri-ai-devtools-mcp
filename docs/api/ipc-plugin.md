---
title: IPC & Plugin Tools
description: Invoke Tauri IPC commands, monitor and inspect IPC traffic, emit events, inspect backend state, hanging calls, and channel stats.
---

# IPC & Plugin Tools

Direct access to Tauri's Inter-Process Communication layer through `tauri-plugin-mcp-bridge`. All operations are exposed under **`tauri_ipc`**.

| Operation | Legacy Tool | Summary |
|---|---|---|
| `invoke` | `ipc_execute_command` | Execute a Tauri command directly. |
| `monitor` | `ipc_monitor` | Start, stop, clear, or inspect stats for the IPC monitor. |
| `captured` | `ipc_get_captured` | Retrieve captured IPC commands and events. |
| `emit` | `ipc_emit_event` | Emit a custom event into the Tauri event system. |
| `state` | `ipc_get_backend_state` | Read app metadata, windows, and `bridge.capabilities`. |
| `hanging` | `diagnostics_extra` | List IPC invocations still pending past threshold. |
| `channels` | `diagnostics_extra` | Read streaming `Channel` throughput and event counts. |

---

## Execute Command

**Consolidated:** `tauri_ipc(op: "invoke")` · **Legacy:** `ipc_execute_command`

Execute any registered Tauri IPC command directly.

| Name | Type | Required | Description |
|---|---|---|---|
| `command` | `string` | Yes | IPC command name to invoke. |
| `args` | `object \| string` | No | Command arguments keyed by parameter name (JSON string also accepted). |
| `windowId` | `string` | No | Target window label (defaults to `'main'`). |

```json
{
  "name": "tauri_ipc",
  "arguments": {
    "op": "invoke",
    "params": {
      "command": "greet",
      "args": { "name": "World" }
    }
  }
}
```

Returns the JSON-serialized command result.

---

## IPC Monitor

**Consolidated:** `tauri_ipc(op: "monitor")` · **Legacy:** `ipc_monitor`

Control the in-memory IPC ring buffer (capped at 2,000 events).

| Name | Type | Required | Description |
|---|---|---|---|
| `action` | `'start' \| 'stop' \| 'clear' \| 'stats'` | Yes | Monitor control action. |
| `windowId` | `string` | No | Target window label (defaults to `'main'`). |

```json
{
  "name": "tauri_ipc",
  "arguments": {
    "op": "monitor",
    "params": { "action": "start" }
  }
}
```

Use `"action": "stats"` to inspect total captured count, command frequency, and buffer status without pulling payloads. Use `"action": "clear"` to reset the ring buffer before reproducing a bug.

---

## Get Captured Traffic

**Consolidated:** `tauri_ipc(op: "captured")` · **Legacy:** `ipc_get_captured`

Retrieve captured IPC calls and events from the monitor.

| Name | Type | Required | Description |
|---|---|---|---|
| `filter` | `string` | No | Filter entries by command or event name. |
| `windowId` | `string` | No | Target window label (defaults to `'main'`). |

```json
{
  "name": "tauri_ipc",
  "arguments": {
    "op": "captured",
    "params": { "filter": "greet" }
  }
}
```

Returns an array of events with timestamps, command/event names, arguments, responses, and optional `trace_id`.

---

## Emit Event

**Consolidated:** `tauri_ipc(op: "emit")` · **Legacy:** `ipc_emit_event`

Emit a custom event into the Tauri event bus to test frontend listeners.

| Name | Type | Required | Description |
|---|---|---|---|
| `eventName` | `string` | Yes | Event name to emit. |
| `payload` | `any` | No | Event payload data. |

```json
{
  "name": "tauri_ipc",
  "arguments": {
    "op": "emit",
    "params": {
      "eventName": "user-action",
      "payload": { "action": "button-clicked" }
    }
  }
}
```

---

## Backend State

**Consolidated:** `tauri_ipc(op: "state")` · **Legacy:** `ipc_get_backend_state`

Retrieve app metadata, Tauri version, OS/arch environment, open windows, live buffer counts, and `bridge.capabilities` (the 25 WebSocket commands supported by the connected Rust plugin).

```json
{
  "name": "tauri_ipc",
  "arguments": {
    "op": "state",
    "params": {}
  }
}
```

```json
{
  "app": {
    "name": "My Tauri App",
    "identifier": "com.example.myapp",
    "version": "1.0.0"
  },
  "tauri": {
    "version": "2.9.3"
  },
  "environment": {
    "debug": true,
    "os": "macos",
    "arch": "aarch64",
    "family": "unix"
  },
  "windows": [
    {
      "label": "main",
      "title": "My App",
      "focused": true,
      "visible": true
    }
  ],
  "window_count": 1,
  "bridge": {
    "capabilities": ["execute_js", "ipc_monitor", "get_backend_state", "..."]
  },
  "timestamp": 1732654123456
}
```

---

## Hanging IPC Calls

**Consolidated:** `tauri_ipc(op: "hanging")` · **Legacy:** `diagnostics_extra(action: "hanging_ipc")`

Inspect in-flight IPC invocations tracked by `window.__MCP_PENDING_IPC__` that have not resolved yet. Useful for diagnosing deadlocked Rust commands or stalled async handlers.

```json
{
  "name": "tauri_ipc",
  "arguments": {
    "op": "hanging",
    "params": { "minAgeMs": 3000 }
  }
}
```

---

## Channel Stats

**Consolidated:** `tauri_ipc(op: "channels")` · **Legacy:** `diagnostics_extra(action: "channel_stats")`

Return counters and throughput metrics for Tauri v2 streaming `Channel` instances tracked via `window.__MCP_CHANNEL_STATS__`.

```json
{
  "name": "tauri_ipc",
  "arguments": {
    "op": "channels",
    "params": {}
  }
}
```
