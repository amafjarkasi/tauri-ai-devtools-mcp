# Element Picker & Context Comments

Two shortcuts let you point your AI assistant directly at live UI elements inside your running Tauri app:

## Point at an Element (`Alt+Shift+Click`)

Hold **`Alt+Shift`** and click any element in the app window. A green border briefly flashes around it and stores full metadata (CSS selector, XPath, text, attributes, bounding rect, computed styles, parent chain).

Then ask your assistant to read it:

```json
{
  "name": "tauri_inspect",
  "arguments": { "op": "pointed" }
}
```

You can also trigger picker mode from the AI side:

```json
{
  "name": "tauri_inspect",
  "arguments": { "op": "select" }
}
```

## Pin a Context Comment (`Ctrl+Alt+Shift+Click`)

Hold **`Ctrl+Alt+Shift`** and click any element to open an **inline floating note popover** (no `window.prompt()` popup):

- Type a short description of the bug or requested change.
- Press **`Enter`** to save or **`Esc`** to cancel.

List, add, resolve, or clear pinned comments via `tauri_diagnose`:

```json
{
  "name": "tauri_diagnose",
  "arguments": {
    "op": "comments",
    "params": { "action": "list" }
  }
}
```

Resolve a comment once fixed:

```json
{
  "name": "tauri_diagnose",
  "arguments": {
    "op": "comments",
    "params": { "action": "resolve", "id": "c1" }
  }
}
```
