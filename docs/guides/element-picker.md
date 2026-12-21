---
title: Element Picker & Context Comments
description: Point at live UI elements with Alt+Shift+Click, launch the interactive picker overlay, and pin inline notes with Ctrl+Alt+Shift+Click.
---

# Element Picker & Context Comments

Point your AI assistant directly at live UI elements inside your running Tauri app instead of describing selectors or pasting screenshots manually.

## Shortcut Summary

| Shortcut | Mode | Retrieval Call |
|---|---|---|
| `Alt+Shift+Click` | Passive pointer capture | `tauri_inspect(op: "pointed")` |
| `Ctrl+Alt+Shift+Click` | Inline comment popover | `tauri_diagnose(op: "comments", params: { action: "list" })` |
| AI-initiated overlay | Interactive picker | `tauri_inspect(op: "select")` or `/select` |

## 1. Point at an Element (`Alt+Shift+Click`)

Hold **`Alt+Shift`** and click any element in your app window. A highlight briefly flashes around it and stores:

- Tag name, `id`, and CSS class list
- Generated CSS selector and XPath
- Bounding box (`x`, `y`, `width`, `height`)
- HTML attributes and truncated text content
- Key computed CSS styles
- Ancestor parent chain

Retrieve the pointed element plus a cropped PNG screenshot:

```json
{
  "name": "tauri_inspect",
  "arguments": {
    "op": "pointed",
    "params": { "windowId": "main" }
  }
}
```

## 2. Interactive Picker (`tauri_inspect(op: "select")`)

When you want the AI to prompt you to click something, it opens a translucent overlay that highlights elements as your cursor moves. Press **`Escape`** or click **`X`** to cancel.

```json
{
  "name": "tauri_inspect",
  "arguments": {
    "op": "select",
    "params": {
      "timeout": 60000,
      "windowId": "main"
    }
  }
}
```

In clients that support MCP prompts, you can also run `/select`.

## 3. Pin Inline Context Comments (`Ctrl+Alt+Shift+Click`)

Hold **`Ctrl+Alt+Shift`** and click any element to open an **inline floating note popover** inside the app (no native `window.prompt()` popup):

- Type a short note describing the bug or visual change.
- Press **`Enter`** to save or **`Esc`** to cancel.
- Pin multiple notes across the page before asking your AI to review them in one pass.

### List open comments

```json
{
  "name": "tauri_diagnose",
  "arguments": {
    "op": "comments",
    "params": { "action": "list" }
  }
}
```

### Add a comment programmatically

```json
{
  "name": "tauri_diagnose",
  "arguments": {
    "op": "comments",
    "params": {
      "action": "add",
      "selector": ".header-cta",
      "text": "Align vertically with the logo"
    }
  }
}
```

### Resolve or clear comments

```json
{
  "name": "tauri_diagnose",
  "arguments": {
    "op": "comments",
    "params": { "action": "resolve", "id": "c1" }
  }
}
```

```json
{
  "name": "tauri_diagnose",
  "arguments": {
    "op": "comments",
    "params": { "action": "clear" }
  }
}
```

## Troubleshooting

- **Shortcut does nothing**: Confirm the bridge session is active (`tauri_session(op: "connect", params: { action: "status" })`) and that your app window has keyboard focus.
- **Popover doesn't appear inside a nested iframe**: Some sandboxed iframes restrict script access; use `tauri_inspect(op: "select")` on the parent window or inspect via `tauri_inspect(op: "snapshot")`.
- **No element returned by `pointed`**: Click an element while holding `Alt+Shift` first before calling `tauri_inspect(op: "pointed")`.
