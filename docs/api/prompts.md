---
title: Prompts (Slash Commands)
description: Built-in MCP prompt templates for setting up the bridge plugin, fixing webview errors, and visually selecting elements.
---

# Prompts (Slash Commands)

MCP [prompts](https://modelcontextprotocol.io/specification/2025-06-18/server/prompts) are user-invoked workflow templates. In clients such as Claude Desktop, Claude Code, and Cursor, they appear as slash commands.

::: warning Client support
Some MCP clients do not yet support prompts (for example, Windsurf). If slash commands are unavailable in your client, ask the AI in plain language using the steps listed below or see [Getting Started](/guides/getting-started#manual-prompt-instructions).
:::

## Available Prompts

| Command | Arguments | Summary |
|---|---|---|
| `/setup` | None | Install and configure `tauri-plugin-mcp-bridge` in a Tauri v2 project. |
| `/fix-webview-errors` | None | Connect to a running app, inspect webview errors, locate source files, and propose fixes. |
| `/select` | `message` (optional) | Activate the visual element picker and return metadata plus a cropped screenshot. |

---

## `/setup`

Guides the AI through adding `tauri-plugin-mcp-bridge` to a Tauri project:

1. Adds the crate to `src-tauri/Cargo.toml`.
2. Registers the plugin in `src-tauri/src/lib.rs` (or `main.rs`).
3. Enables `withGlobalTauri` in `src-tauri/tauri.conf.json`.
4. Adds the required plugin permissions to your capabilities file.

```text
/setup
```

| Step | Tool Used | Purpose |
|---|---|---|
| 1 | `tauri_session(op: "setup")` | Load current setup instructions and version details. |
| 2 | Editor file tools | Apply configuration changes after asking permission. |

---

## `/fix-webview-errors`

Runs a full webview debugging loop against your running Tauri app:

1. Connects to the running app via the MCP bridge.
2. Pulls console errors and warnings.
3. Analyzes stack traces and locates matching source files.
4. Proposes concrete fixes for each error.
5. Stops the session when finished.

```text
/fix-webview-errors
```

::: warning Prerequisites
Your Tauri app must be running with `tauri-plugin-mcp-bridge` registered and `withGlobalTauri: true` enabled in `tauri.conf.json`.
:::

| Step | Tool Used | Purpose |
|---|---|---|
| 1 | `tauri_session(op: "connect")` | Connect to the running app. |
| 2 | `tauri_logs(op: "read")` | Retrieve JS console errors and warnings. |
| 3 | Code search tools | Map stack traces to project files. |
| 4 | `tauri_session(op: "connect")` | Clean up the session. |

---

## `/select`

Opens a visual picker overlay inside the running app. Click an element to send its DOM metadata, computed styles, parent chain, and a cropped PNG screenshot to the AI.

```text
/select
```

```text
/select this button should be green instead of blue
```

| Argument | Required | Description |
|---|---|---|
| `message` | No | Context or change request for the selected element. |

::: warning Claude Code argument quirks
Due to upstream issues in Claude Code (`anthropics/claude-code#5597` and `#14210`), optional prompt arguments may require at least one character or truncate multi-word values. Run `/select` with no argument and describe what you want in regular chat instead.
:::

| Step | Tool Used | Purpose |
|---|---|---|
| 1 | `tauri_session(op: "connect")` | Ensure an active bridge session. |
| 2 | `tauri_inspect(op: "select")` | Display picker overlay and capture element + screenshot. |

::: tip Passive alternative
You can also point at elements anytime with **Alt+Shift+Click** (or pin an inline note with **Ctrl+Alt+Shift+Click**) and retrieve them later with `tauri_inspect(op: "pointed")` or `tauri_diagnose(op: "comments")`. See [Element Picker](/guides/element-picker).
:::

## Prompts vs. Direct Tools

| Use Case | Recommended |
|---|---|
| Install the bridge plugin in a project | `/setup` |
| Guided JS error triage across files | `/fix-webview-errors` |
| Point at a specific UI element and discuss it | `/select` |
| Single screenshot or DOM snapshot | `tauri_inspect(op: "screenshot" \| "snapshot")` |
| Automated click, form fill, or wait step | `tauri_ui(op: "interact" \| "keyboard" \| "wait")` |
