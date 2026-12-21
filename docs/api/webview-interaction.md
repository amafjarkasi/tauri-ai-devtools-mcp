---
title: WebView Interaction Tools
description: Interact with Tauri webviews — clicks, form fills, drag-and-drop, keyboard input, wait conditions, screenshots, and JavaScript evaluation.
---

# WebView Interaction Tools

Tools for driving user interactions, waiting on UI or network state, capturing screenshots, and executing JavaScript inside the Tauri webview.

::: tip Structured error surfaces
Interaction failures return a structured, three-part message — **What** happened,
**Why** it happened, and **Next** concrete recovery steps — instead of a generic
"something went wrong". The suggestions are tailored to the failure kind (e.g. an
"element not found" suggests re-running a snapshot, using a role+name selector, or
relying on the tool's self-healing). This helps an AI agent decide whether to
retry, re-target, or escalate without guessing, which keeps agentic build-test-revise
loops moving.
:::

| Operation | Legacy Tool | Summary |
|---|---|---|
| `tauri_ui(op: "interact")` | `webview_interact` | Click, double-click, long-press, scroll, swipe, focus, hover, right-click, type, clear, submit, press a key, select, check/uncheck, fill forms, drag-and-drop. |
| `tauri_ui(op: "keyboard")` | `webview_keyboard` | Type text or dispatch key press/down/up events with modifiers. |
| `tauri_ui(op: "wait")` | `webview_wait_for` | Wait for selectors, disappearances, text, URL, IPC events, network idle, or DOM mutations. |
| `tauri_ui(op: "batch")` | `dev_lab` | Run a sequence of UI steps in a single round-trip. |
| `tauri_inspect(op: "screenshot")` | `webview_screenshot` | Capture viewport screenshots as base64 or save to disk. |
| `tauri_eval(op: "js")` | `webview_execute_js` | Evaluate JavaScript (sync or async) in the webview context. |

---

## Interact

**Consolidated:** `tauri_ui(op: "interact")` · **Legacy:** `webview_interact`

| Name | Type | Required | Description |
|---|---|---|---|
| `action` | `string` | Yes | One of the interaction actions below. |
| `selector` | `string` | No | CSS selector, XPath, text content, or snapshot ref (e.g., `ref=e3`). |
| `strategy` | `'css' \| 'xpath' \| 'text' \| 'role'` | No | Selector strategy (default: `'css'`). `"role"` finds by ARIA role + accessible name (e.g. role `button` named `Login`) — the most resilient strategy. Also accepts an inline `role:button:Login` selector. |
| `nth` | `number` | No | Zero-based index to disambiguate multiple matches. |
| `x`, `y` | `number` | No | Direct viewport coordinates (for coordinate-based interactions). |
| `duration` | `number` | No | Duration in ms (default: `500` for `long-press`, `300` for `swipe`). |
| `scrollX`, `scrollY` | `number` | No | Scroll deltas in pixels (positive = right/down). |
| `fromX`, `fromY`, `toX`, `toY` | `number` | No | Swipe start/end coordinates. |
| `value` | `string` | Varies | Option value/label (`select_option`), text to type (`type`), or key to press (`press_key`). |
| `modifiers` | `string[]` | No | Modifier keys held during a `click` — any of `Shift`, `Control`, `Alt`, `Meta` (e.g. `["Shift"]` for Shift+Click). |
| `attribute` | `string` | For `read` | Attribute name to read (e.g. `href`, `aria-label`); returns just that attribute instead of the full state. |
| `targetSelector` | `string` | For `drag_and_drop` | Destination element selector. |
| `fields` | `object[]` | For `fill_form` | List of `{ selector, value }` pairs to populate in one call. |
| `windowId` | `string` | No | Target window label (default: `'main'`). |

::: tip Actionability, scroll-into-view, self-healing & visual feedback
Selector-based interactions automatically scroll the target into view before
acting, so elements below the fold are reachable without a manual scroll step.
The driver checks Playwright-style actionability before firing — **visible**
(non-empty box, not `visibility:hidden`), **enabled** (not disabled),
**editable** (not readonly, for text actions), **not inert**, **receives
events** (topmost hit target, not obscured by an overlay), and **stable** (not
mid-animation). Issues surface as soft warnings in the result (e.g.
`(warning: element is obscured by another element, mid-animation)`) without
failing coordinate-based interactions.

When a selector finds nothing (the element moved, was renamed, or was
restyled), the driver **self-heals**: it re-anchors the target by treating the
selector as visible text, then as a role + accessible name, then by extracting
meaningful tokens from a CSS-ish selector (e.g. `.submit-button` → an element
named "Submit").

Each result also reports **how confident** the driver is in the resolved target,
so the agent knows when to trust the match or re-verify:

| Resolution | Confidence note |
| --- | --- |
| Direct selector match | *(none — high confidence)* |
| Multiple matches | `(multiple matches; used the first — medium confidence)` |
| Healed by visible text | `(self-healed by visible text — medium confidence)` |
| Healed by role + name | `(self-healed by role + accessible name — medium confidence)` |
| Healed by token | `(self-healed by token match — low confidence; verify with a snapshot or screenshot)` |

A medium/low-confidence match is a cue to confirm the target with a snapshot or
screenshot before acting on it.

Each interaction also briefly **flashes an outline** over the element it acted
on, so a human watching (or the agent, via a follow-up screenshot) can confirm
the right target was hit. The highlight is a temporary overlay that fades out
and never mutates the page's own styles or layout.
:::

### Actions

| Action | Purpose |
|---|---|
| `click` | Single click (mousedown + mouseup + click). |
| `double-click` | Two rapid clicks plus a `dblclick` event. |
| `long-press` | Press held for `duration` ms before release. |
| `hover` | Pointer/mouse enter + move over the element. |
| `right-click` | Context-menu click (`contextmenu` event). |
| `scroll` | Scroll the element (or window) by `scrollX`/`scrollY`. |
| `swipe` | Touch-style swipe from `(fromX, fromY)` to `(toX, toY)`. |
| `focus` | Focus the element without clicking. |
| `type` | Focus and set the element's text (React/Vue/Svelte-compatible). |
| `clear` | Empty an input/textarea/contenteditable's value. |
| `submit` | Press Enter in the element, or click it if it's a submit button. |
| `press_key` | Focus and press a specific key (`Enter`, `Tab`, `ArrowDown`, …). |
| `select_option` | Choose an option in a `<select>` by value or label. |
| `check` / `uncheck` | Set a checkbox/radio to checked/unchecked. |
| `fill_form` | Populate many `{ selector, value }` fields in one call. |
| `read` | Return an element's state as JSON for verification — semantic state (text, value, checked, role/aria-label, geometry) plus Playwright-style actionability signals (visible, enabled, editable, receivesEvents, stable) — or a single `attribute` when given. |
| `drag_and_drop` | Drag the source element onto `targetSelector`. |

```json
{
  "name": "tauri_ui",
  "arguments": {
    "op": "interact",
    "params": {
      "action": "type",
      "selector": "#search",
      "value": "reading"
    }
  }
}
```

```json
{
  "name": "tauri_ui",
  "arguments": {
    "op": "interact",
    "params": {
      "action": "fill_form",
      "fields": [
        { "selector": "#email", "value": "dev@example.com" },
        { "selector": "#password", "value": "hunter2" }
      ]
    }
  }
}
```

```json
{
  "name": "tauri_ui",
  "arguments": {
    "op": "interact",
    "params": {
      "action": "drag_and_drop",
      "selector": "#card-1",
      "targetSelector": "#column-done"
    }
  }
}
```

Shift+Click (modifier keys on a click):

```json
{
  "name": "tauri_ui",
  "arguments": {
    "op": "interact",
    "params": {
      "action": "click",
      "selector": "#file-row",
      "modifiers": ["Shift"]
    }
  }
}
```

Read an element's state to verify it (full state, or a single attribute):

```json
{
  "name": "tauri_ui",
  "arguments": {
    "op": "interact",
    "params": { "action": "read", "selector": "#status", "attribute": "data-state" }
  }
}
```

Find and click by ARIA role + accessible name — the most resilient strategy,
surviving layout, class, and wording changes:

```json
{
  "name": "tauri_ui",
  "arguments": {
    "op": "interact",
    "params": { "action": "click", "selector": "role:button:Submit", "strategy": "role" }
  }
}
```

---

## Keyboard

**Consolidated:** `tauri_ui(op: "keyboard")` · **Legacy:** `webview_keyboard`

| Name | Type | Required | Description |
|---|---|---|---|
| `action` | `'type' \| 'press' \| 'down' \| 'up'` | Yes | Keyboard event type. |
| `selector` | `string` | For `type` | CSS selector or snapshot ref to type into. |
| `text` | `string` | For `type` | Text to input. |
| `key` | `string` | For `press`/`down`/`up` | Key name (e.g., `'Enter'`, `'Escape'`, `'s'`). |
| `modifiers` | `string[]` | No | Any of `['Control', 'Alt', 'Shift', 'Meta']`. |
| `windowId` | `string` | No | Target window label (default: `'main'`). |

```json
{
  "name": "tauri_ui",
  "arguments": {
    "op": "keyboard",
    "params": {
      "action": "press",
      "key": "s",
      "modifiers": ["Control"]
    }
  }
}
```

---

## Wait For

**Consolidated:** `tauri_ui(op: "wait")` · **Legacy:** `webview_wait_for`

| Name | Type | Required | Description |
|---|---|---|---|
| `type` | `string` | Yes | `'selector'`, `'gone'`, `'text'`, `'url'`, `'ipc-event'`, `'network-idle'`, `'dom-mutation'`. |
| `value` | `string` | Usually | Selector/ref, text substring, URL substring, or IPC event/command name. |
| `timeout` | `number` | No | Timeout in ms (default: `5000`). |
| `windowId` | `string` | No | Target window label (default: `'main'`). |

::: tip Resilient waiting
The wait degrades gracefully: a resolver error (e.g. the shared `__MCP__`
resolver not yet loaded, or a bad selector) is treated as "not found yet" and
the wait keeps polling, rather than failing. Polling uses a mild backoff
(100ms early, 250ms later). `ipc-event` resolves when a **new** IPC event
appears (or one matching the given command/event name), tracking a baseline so
it doesn't resolve on an event that was already present.
:::

```json
{
  "name": "tauri_ui",
  "arguments": {
    "op": "wait",
    "params": {
      "type": "network-idle",
      "timeout": 8000
    }
  }
}
```

---

## Screenshot

**Consolidated:** `tauri_inspect(op: "screenshot")` · **Legacy:** `webview_screenshot`

| Name | Type | Required | Description |
|---|---|---|---|
| `format` | `'png' \| 'jpeg'` | No | Image format (default: `'jpeg'`). |
| `quality` | `number` | No | JPEG quality `0`–`100` (default: `80`). |
| `filePath` | `string` | No | Save screenshot to disk instead of returning base64. |
| `maxWidth` | `number` | No | Proportionally downscale images wider than this pixel width. |
| `windowId` | `string` | No | Target window label (default: `'main'`). |
| `allowScreenCapture` | `boolean` | No | Allow OS screen-sharing fallback if native and `html2canvas` fail (default: `false`). |
| `selector` | `string` | No | Scope the capture to a single element (e.g. a dialog or card) instead of the full viewport. Uses `html2canvas`. |

```json
{
  "name": "tauri_inspect",
  "arguments": {
    "op": "screenshot",
    "params": {
      "format": "png",
      "maxWidth": 1000,
      "filePath": "./tmp/check.png"
    }
  }
}
```

Capture just a dialog or card instead of the whole viewport:

```json
{
  "name": "tauri_inspect",
  "arguments": {
    "op": "screenshot",
    "params": {
      "format": "png",
      "selector": "[role='dialog']",
      "filePath": "./tmp/dialog.png"
    }
  }
}
```

Environment variables:
- `TAURI_MCP_SCREENSHOT_MAX_WIDTH` — default `maxWidth` applied when the parameter is omitted.
- `TAURI_MCP_NO_FOREGROUND=1` — prevents macOS native capture from foregrounding an occluded window.

::: tip Visual regression diffing
Pair screenshots with `tauri_diagnose(op: "diff_save")`, `diff_baseline`, and `diff_png` (pure-Node PNG pixel diff generator) to catch layout shifts automatically.
:::

---

## Execute JS

**Consolidated:** `tauri_eval(op: "js")` · **Legacy:** `webview_execute_js`

| Name | Type | Required | Description |
|---|---|---|---|
| `script` | `string` | Yes | JavaScript code to run in the webview context. |
| `args` | `array` | No | Optional arguments passed into the script. |
| `windowId` | `string` | No | Target window label (default: `'main'`). |

Supported forms:
- **Simple expression**: `document.title`
- **Multi-statement with return**: `const x = 5; return x * 2;`
- **Async / await**: `const res = await fetch('/api'); return await res.json();`
- **IIFE**: `(() => document.querySelectorAll('li').length)()`

::: warning Returning functions & safety mode
Bare arrow functions (e.g., `() => 5`) are not JSON-serializable and return `null` — wrap them in an IIFE. Running the server with `--no-js-eval` disables `tauri_eval(op: "js")` entirely.
:::

```json
{
  "name": "tauri_eval",
  "arguments": {
    "op": "js",
    "params": {
      "script": "const res = await fetch('/api/health'); return await res.json();"
    }
  }
}
```
