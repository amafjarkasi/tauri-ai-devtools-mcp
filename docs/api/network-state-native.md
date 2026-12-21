---
title: Network, State & Native Tools
description: Complete parameter and usage reference for tauri_network, tauri_state, and tauri_native.
---

# Network, State & Native Tools

Reference for runtime network mocking/capture (`tauri_network`), deterministic storage/clock/file control (`tauri_state`), and OS-level dialog mocks, triggers, accessibility, and mobile bridge operations (`tauri_native`).

---

## `tauri_network`

Monitors `fetch`, `XHR`, and `WebSocket` traffic (500-entry ring buffer with W3C `traceparent` header injection), stubs responses, classifies errors, and exports/replays HAR 1.2 files.

| Operation (`op`) | Legacy Tool | Summary |
|---|---|---|
| `monitor` | `network_monitor` | Start, stop, clear, or read captured requests. |
| `mock` | `advanced_debug` | Add, list, remove, or clear response stubs. |
| `classify` | `diagnostics_extra` | Classify failed requests as `CORS`, `CSP_BLOCKED`, `TIMEOUT`, or `ASSET_SCOPE_DENIED`. |
| `har_export` | `diagnostics_extra` | Export captured traffic as HAR 1.2 JSON. |
| `har_replay` | `diagnostics_extra` | Replay requests from a previously exported HAR file. |

### `monitor`

```json
{
  "name": "tauri_network",
  "arguments": {
    "op": "monitor",
    "params": {
      "action": "list",
      "filter": "/api/",
      "status": 500,
      "limit": 50
    }
  }
}
```

Supported `action` values: `'start'`, `'stop'`, `'list'`, `'clear'`.

### `mock`

```json
{
  "name": "tauri_network",
  "arguments": {
    "op": "mock",
    "params": {
      "action": "add",
      "urlPattern": "/api/v1/profile",
      "method": "GET",
      "status": 503,
      "delayMs": 250,
      "body": { "error": "temporarily_unavailable" }
    }
  }
}
```

Supported `action` values: `'add'`, `'list'`, `'remove'`, `'clear'`.

### `classify`

```json
{
  "name": "tauri_network",
  "arguments": {
    "op": "classify",
    "params": {}
  }
}
```

Groups failed calls by root cause (`CORS`, `CSP_BLOCKED`, `TIMEOUT`, `ASSET_SCOPE_DENIED`, or generic network error) with suggested fixes.

### `har_export` / `har_replay`

```json
{
  "name": "tauri_network",
  "arguments": {
    "op": "har_export",
    "params": { "filePath": "./tmp/session.har" }
  }
}
```

```json
{
  "name": "tauri_network",
  "arguments": {
    "op": "har_replay",
    "params": { "filePath": "./tmp/session.har" }
  }
}
```

---

## `tauri_state`

Inspects storage, snapshots/restores browser state, controls fake clocks, seeds fixtures, uploads files, and simulates OS file drops.

| Operation (`op`) | Legacy Tool | Summary |
|---|---|---|
| `storage` | `inspect_storage` | Read/write/clear `localStorage`, `sessionStorage`, cookies, app paths, and config. |
| `snapshot` | `advanced_debug` | Save, list, restore, or delete named storage snapshots. |
| `clock` | `advanced_debug` | Freeze, advance, or reset `Date.now()`. |
| `seed` | `dev_accelerator` | Populate storage or app state with deterministic fixture data. |
| `upload` | `dev_accelerator` | Attach a local file to an `<input type="file">`. |
| `drop` | `dev_accelerator` | Simulate dragging and dropping local file paths onto a target selector. |

### `storage`

```json
{
  "name": "tauri_state",
  "arguments": {
    "op": "storage",
    "params": {
      "action": "get",
      "scope": "localStorage"
    }
  }
}
```

Supported `scope` values: `'localStorage'`, `'sessionStorage'`, `'cookies'`, `'all'`.

### `snapshot`

```json
{
  "name": "tauri_state",
  "arguments": {
    "op": "snapshot",
    "params": {
      "action": "save",
      "name": "logged-in-admin"
    }
  }
}
```

Supported `action` values: `'save'`, `'restore'`, `'list'`, `'delete'`.

### `clock`

```json
{
  "name": "tauri_state",
  "arguments": {
    "op": "clock",
    "params": {
      "action": "freeze",
      "iso": "2026-12-31T23:59:50.000Z"
    }
  }
}
```

Advance time with `{ "action": "advance", "ms": 60000 }`, or restore real time with `{ "action": "reset" }`.

### `upload` / `drop`

```json
{
  "name": "tauri_state",
  "arguments": {
    "op": "upload",
    "params": {
      "selector": "input[type='file']",
      "filePath": "/path/to/report.csv"
    }
  }
}
```

```json
{
  "name": "tauri_state",
  "arguments": {
    "op": "drop",
    "params": {
      "selector": ".dropzone",
      "filePaths": ["/path/to/image.png"]
    }
  }
}
```

---

## `tauri_native`

Controls native OS integration that normally blocks automated testing: dialog mocks, Tauri native event triggers, OS accessibility tree inspection, and Android/iOS bridge helpers.

| Operation (`op`) | Legacy Tool | Summary |
|---|---|---|
| `control` | `native_mock_and_trigger` | Mock dialogs (`open`, `save`, `ask`, `confirm`, `message`) or trigger native events. |
| `a11y` | `advanced_debug` | Read the OS-level accessibility tree for the app window. |
| `mobile` | — | Run `adb_reverse`, `adb_clear_data`, `adb_devices`, or `ios_list`. |

### `control` — Mock Native Dialogs

Queue a one-shot response (or pass `persistent: true` to reuse it):

```json
{
  "name": "tauri_native",
  "arguments": {
    "op": "control",
    "params": {
      "action": "mock_dialog",
      "dialogType": "confirm",
      "response": true,
      "persistent": false
    }
  }
}
```

Supported `dialogType` values: `'open'`, `'save'`, `'ask'`, `'confirm'`, `'message'`.

### `control` — Native Event Triggers

Supported triggers: `'deep_link'`, `'menu_event'`, `'tray_event'`, `'single_instance'`, `'global_shortcut'`, `'updater_mock'`.

```json
{
  "name": "tauri_native",
  "arguments": {
    "op": "control",
    "params": {
      "action": "native_trigger",
      "trigger": "deep_link",
      "payload": { "url": "myapp://items/42" }
    }
  }
}
```

### `a11y`

```json
{
  "name": "tauri_native",
  "arguments": {
    "op": "a11y",
    "params": {}
  }
}
```

### `mobile`

See [Mobile Development](/api/mobile-development) for full ADB and iOS simulator parameters and `--read-only` guards.
