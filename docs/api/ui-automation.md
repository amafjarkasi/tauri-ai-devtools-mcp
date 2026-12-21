---
title: UI Automation Tools
description: Manage sessions and windows, capture DOM snapshots, read JS/Rust/OS logs, find elements, run accessibility audits, and use the element picker.
---

# UI Automation Tools

Core tools for session management, multi-window control, element discovery, structured DOM snapshots, log streaming, and visual element selection across Windows, macOS, and Linux.

| Operation | Legacy Tool | Summary |
|---|---|---|
| `tauri_session(op: "connect")` | `driver_session` | Start, stop, or inspect the bridge session. |
| `tauri_window(op: "window")` | `manage_window` | List, inspect, resize, move, focus, theme, zoom, or create windows. |
| `tauri_inspect(op: "find")` | `webview_find_element` | Find elements via CSS, XPath, text, or `ref=`. |
| `tauri_inspect(op: "snapshot")` | `webview_dom_snapshot` | Capture accessibility or structure YAML snapshots. |
| `tauri_inspect(op: "select")` | `webview_select_element` | Launch the interactive element picker overlay. |
| `tauri_inspect(op: "pointed")` | `webview_get_pointed_element` | Read the last element captured via `Alt+Shift+Click`. |
| `tauri_inspect(op: "a11y_audit")` | — | Run a quick accessibility audit on the active webview. |
| `tauri_logs(op: "read")` | `read_logs` | Read console, Rust, Android, iOS, or OS logs. |

---

## Session Management

**Consolidated:** `tauri_session(op: "connect")` · **Legacy:** `driver_session`

| Name | Type | Required | Description |
|---|---|---|---|
| `action` | `'start' \| 'stop' \| 'status'` | Yes | Session lifecycle action. |
| `host` | `string` | No | Remote host address (falls back to `MCP_BRIDGE_HOST` or `TAURI_DEV_HOST`). |
| `port` | `number` | No | Bridge WebSocket port (default: `9223`, env: `MCP_BRIDGE_PORT`). |

Connection order on `start`:
1. Try `localhost` first (desktop, emulators, simulators).
2. Fall back to the configured `host` if provided.
3. Auto-scan the localhost port range for running apps.
4. Return gracefully in IPC-only mode if no app is reachable.

```json
{
  "name": "tauri_session",
  "arguments": {
    "op": "connect",
    "params": { "action": "start" }
  }
}
```

Checking `action: "status"` returns `connected`, `app`, `identifier` (bundle ID), `host`, and `port`. Use `identifier` to verify you are attached to the intended app before issuing commands.

---

## Multi-Window Support

**Consolidated:** `tauri_window(op: "window")` · **Legacy:** `manage_window`

All webview and inspect operations accept an optional `windowId` (defaults to `'main'`). Supported window actions include `list`, `info`, `resize`, `move`, `focus`, `minimize`, `unminimize`, `maximize`, `unmaximize`, `show`, `hide`, `close`, `fullscreen`, `exit_fullscreen`, `always_on_top`, `not_always_on_top`, `set_theme`, `set_zoom`, and `create`.

::: tip Cached window listing
`list` responses are cached for 3 seconds to avoid redundant bridge round-trips during multi-step workflows.
:::

```json
{
  "name": "tauri_window",
  "arguments": {
    "op": "window",
    "params": { "action": "list" }
  }
}
```

```json
{
  "name": "tauri_window",
  "arguments": {
    "op": "window",
    "params": {
      "action": "resize",
      "windowId": "main",
      "width": 1024,
      "height": 768,
      "logical": true
    }
  }
}
```

---

## Find Element

**Consolidated:** `tauri_inspect(op: "find")` · **Legacy:** `webview_find_element`

| Name | Type | Required | Description |
|---|---|---|---|
| `selector` | `string` | Yes | CSS selector, XPath, text query, or snapshot ref (`ref=e7`). |
| `strategy` | `'css' \| 'xpath' \| 'text'` | No | Selector strategy (default: `'css'`). |
| `windowId` | `string` | No | Target window label (default: `'main'`). |

```json
{
  "name": "tauri_inspect",
  "arguments": {
    "op": "find",
    "params": { "selector": "Submit", "strategy": "text" }
  }
}
```

---

## DOM Snapshot

**Consolidated:** `tauri_inspect(op: "snapshot")` · **Legacy:** `webview_dom_snapshot`

Returns a compact YAML tree with stable `ref=eN` identifiers for use in subsequent `tauri_ui` calls.

| Name | Type | Required | Description |
|---|---|---|---|
| `type` | `'accessibility' \| 'structure'` | Yes | WAI-ARIA 1.3 accessibility tree or tag/id/class structure tree. |
| `selector` | `string` | No | CSS selector to scope the snapshot to a subtree. |
| `interactiveOnly` | `boolean` | No | Filter to interactive elements to save tokens (default: `true`). |
| `maxDepth` | `number` | No | Maximum tree depth to serialize. |
| `diff` | `boolean` | No | Return only changes since the previous snapshot. |
| `windowId` | `string` | No | Target window label (default: `'main'`). |

```yaml
- heading "Page Title" [level=1] [ref=e0]
- main [ref=e1]:
  - textbox "Enter name" [ref=e2]
  - button "Submit" [disabled] [ref=e3]
```

::: warning Ref lifetime
Refs (`ref=e0`, `ref=e1`, ...) are regenerated on every snapshot call. Take a fresh snapshot after major DOM updates.
:::

---

## Read Logs

**Consolidated:** `tauri_logs(op: "read")` · **Legacy:** `read_logs`

Reads webview console logs, Rust backend logs (ring buffer, cap 1,000, including panics), combined logs, mobile logs, and OS logs. Consecutive duplicate lines are automatically collapsed (`×N`).

| Name | Type | Required | Description |
|---|---|---|---|
| `source` | `'console' \| 'rust' \| 'all' \| 'android' \| 'ios' \| 'system'` | Yes | Log source to read. |
| `lines` | `number` | No | Number of lines to return (default: `50`). |
| `filter` | `string` | No | Keyword or regex filter. |
| `since` | `string` | No | ISO timestamp lower bound. |
| `windowId` | `string` | No | Target window for `console` logs (default: `'main'`). |

`system` uses `Get-WinEvent` on Windows, `journalctl` on Linux, and `log show` on macOS.

```json
{
  "name": "tauri_logs",
  "arguments": {
    "op": "read",
    "params": {
      "source": "all",
      "filter": "error|panic|warn",
      "lines": 100
    }
  }
}
```

For post-processing repeated output or resolving minified stack frames, use `tauri_logs(op: "dedup")` and `tauri_logs(op: "stack")`.

---

## Element Picker

**Consolidated:** `tauri_inspect(op: "select")` · **Legacy:** `webview_select_element`

Displays a translucent overlay in the running app. Moving the cursor highlights elements; clicking sends rich metadata (tag, ID, classes, CSS selector, XPath, bounding rect, attributes, computed styles, parent chain) plus a cropped PNG screenshot. Press **Escape** or click **X** to cancel.

| Name | Type | Required | Description |
|---|---|---|---|
| `timeout` | `number` | No | Picker timeout in ms (`5000`–`120000`, default: `60000`). |
| `windowId` | `string` | No | Target window label (default: `'main'`). |

---

## Pointed Element

**Consolidated:** `tauri_inspect(op: "pointed")` · **Legacy:** `webview_get_pointed_element`

Retrieves metadata and a cropped screenshot for the last element the user **Alt+Shift+Click**ed in the running app.

For inline pinned notes, the user can **Ctrl+Alt+Shift+Click** any element to open an inline floating comment popover (no browser `prompt()` dialog) and read the queue via `tauri_diagnose(op: "comments")`.

---

## Accessibility Audit

**Consolidated:** `tauri_inspect(op: "a11y_audit")`

Runs an automated in-page accessibility check covering missing accessible names, duplicate IDs, missing image alt text, positive tabindex, skipped heading levels, and inputs without an associated label. Each issue includes a concrete **`fix`** suggestion (what to add or change), so an agent can go from *detect* to *fix* without guessing — e.g. `missing_labels` suggests adding visible text, an `aria-label`, or a `<label for>`; `skipped_heading_levels` suggests consecutive h1→h2→h3 ordering.

```json
{
  "name": "tauri_inspect",
  "arguments": {
    "op": "a11y_audit",
    "params": { "windowId": "main" }
  }
}
```
