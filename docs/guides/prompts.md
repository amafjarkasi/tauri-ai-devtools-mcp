---
title: Using Prompts (Slash Commands)
description: Learn how to use MCP prompts to run guided, multi-step workflows for common Tauri development tasks.
head:
  - - meta
    - name: keywords
      content: tauri prompts, slash commands, mcp workflows, ai debugging, guided workflows
---

# Using Prompts (Slash Commands)

[Prompts](https://modelcontextprotocol.io/specification/2025-06-18/server/prompts) are pre-built templates that guide your AI assistant through multi-step workflows. In MCP clients like Claude Desktop, Cursor, and VS Code, these appear as **slash commands** you can invoke directly.

::: warning Client support
Some MCP clients do not support prompts yet (for example, [Windsurf](https://codeium.mintlify.app/windsurf/cascade/mcp#general-information)). If slash commands are unavailable in your editor, ask the AI in plain language or see the [Getting Started guide](/guides/getting-started).
:::

## What Are Prompts?

While **tools** are individual actions the AI can take (like taking a screenshot or clicking a button), **prompts** are complete workflows that combine multiple tools into a guided experience.

| Aspect | Tools | Prompts |
|--------|-------|---------|
| **Control** | AI-controlled | User-controlled |
| **Scope** | Single action | Multi-step workflow |
| **Invocation** | AI decides when to use | You type a slash command |
| **Example** | `tauri_inspect(op: "screenshot")` | `/fix-webview-errors` |

## Available Prompts

| Command | Arguments | Summary |
|---|---|---|
| `/setup` | None | Install and configure `tauri-plugin-mcp-bridge` in a Tauri v2 project. |
| `/select` | `message` (optional) | Visually pick an element in your running app and share its metadata and screenshot. |
| `/fix-webview-errors` | None | Connect to your running app, collect webview errors, locate source files, and propose fixes. |

### `/setup`

Sets up `tauri-plugin-mcp-bridge` in your Tauri v2 project.

1. Adds `tauri-plugin-mcp-bridge` to `src-tauri/Cargo.toml` under `[target.'cfg(debug_assertions)'.dependencies]`.
2. Registers the plugin in `src-tauri/src/lib.rs` (or `main.rs`).
3. Enables `withGlobalTauri` in `src-tauri/tauri.conf.json`.
4. Adds the required plugin permissions to your capabilities file.

**Usage:**

```text
/setup
```

### `/select`

Opens a visual picker overlay in your running Tauri app so you can point at an element and discuss it with the AI.

1. Ensures an active bridge session (`tauri_session(op: "connect")`).
2. Activates the highlight overlay (`tauri_inspect(op: "select")`).
3. Click any element to send its selector, computed styles, parent chain, and a cropped PNG screenshot to the AI.

**Prerequisites:** App running in dev mode with `tauri-plugin-mcp-bridge` and `withGlobalTauri: true`.

**Example:**

```text
You: /select this button should be green instead of blue

AI:  Selected <button class="btn-primary"> (.action-bar > button.btn-primary)
     Current color: rgb(59, 130, 246)
     Updating the stylesheet rule to green...
```

::: warning Claude Code argument quirks
Due to upstream issues in Claude Code (`#5597` and `#14210`), optional prompt arguments may require at least one character or truncate multi-word values. Invoke `/select` without an argument and describe the change in regular chat instead.
:::

### `/fix-webview-errors`

Finds and fixes JavaScript errors in your Tauri app's webview.

1. Connects to your running Tauri app (`tauri_session(op: "connect")`).
2. Reads console logs and errors (`tauri_logs(op: "read", params: { source: "console" })`).
3. Parses stack traces and locates the matching source files.
4. Proposes concrete fixes for each error and cleans up the session.

**Prerequisites:** App running in dev mode with `tauri-plugin-mcp-bridge` and `withGlobalTauri: true`.

**Example:**

```text
You: /fix-webview-errors

AI:  Connected on port 9223. Found 2 console errors:
     1. TypeError: Cannot read property 'map' of undefined (UserList.vue:42)
     2. ReferenceError: fetchUsers is not defined (App.vue:15)
     Locating source files and preparing fixes...
```

## How to Use Prompts

### In Claude Desktop

Type the command in the chat input:

```text
/fix-webview-errors
```

### In VS Code / Cursor

Use the command in the Copilot or AI chat panel:

```text
/fix-webview-errors
```

::: tip Prompt Discovery
Most MCP clients will show available prompts when you type `/`. Look for prompts from the "tauri" server.
:::

## When to Use Prompts vs. Direct Requests

### Use a Prompt When:

- You want a **guided, structured workflow**
- You're debugging and want **comprehensive analysis**
- You want the AI to follow **best practices** automatically
- You're not sure which tools to use

### Use Direct Requests When:

- You need a **quick, one-off action** ("take a screenshot")
- You want **specific control** over what happens
- You're doing something the prompts don't cover
- You want to **combine tools** in a custom way

## Troubleshooting

### Prompt Not Found

If your AI assistant doesn't recognize the slash command:

1. **Verify the MCP server is loaded** - Ask "What Tauri tools are available?"
2. **Restart your AI assistant** - MCP servers are loaded at startup
3. **Check your configuration** - Ensure the tauri MCP server is configured correctly

### Session Connection Failed

If the prompt can't connect to your app:

1. **Is your app running?** - Start it with `tauri dev`
2. **Is the MCP bridge plugin installed?** - Check your `Cargo.toml`
3. **Is `withGlobalTauri` enabled?** - Check your `tauri.conf.json`
4. **Is port 9223 available?** - The bridge uses this port by default

### No Errors Found

If the prompt reports no errors but something is wrong:

1. **Reproduce the issue** - Trigger the error while the session is active
2. **Check the browser console manually** - Some errors may not be captured
3. **Try a direct request** - Ask the AI to "get console logs" directly

## Creating Custom Workflows

While built-in prompts cover common scenarios, you can always ask your AI to perform similar workflows manually:

> "Connect to my Tauri app, check for console errors, and help me debug any issues you find"

This gives you the same result with more flexibility to customize the process.

## See Also

- [API Reference: Prompts](/api/prompts) - Technical details and full prompt specifications
- [Getting Started](/guides/getting-started) - Initial setup guide
- [UI Automation Tools](/api/ui-automation) - Tools used by debugging prompts
