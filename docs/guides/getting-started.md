---
title: Getting Started
description: Build the MCP server, configure your AI coding client, install the debug-only Rust bridge plugin, and verify connectivity with your Tauri v2 app.
---

# Getting Started

Connect `tauri-ai-devtools-mcp` to your AI coding assistant and add the debug-only plugin to your Tauri v2 app.

## Prerequisites

- **Node.js** `20+`
- **Rust** `1.90+`
- **Tauri** `v2` (`2.12.2+` recommended)

## 1. Clone and Build the Server

```bash
git clone https://github.com/amafjarkasi/tauri-ai-devtools-mcp.git
cd tauri-ai-devtools-mcp/packages/mcp-server
npm install
npm run build
```

Verify the compiled binary starts cleanly with the bundled smoke test:

```bash
npm run test:smoke
```

Expected output:

```text
SMOKE PASS: consolidated=12, legacy=33, resources=8, guards=ok
```

## 2. Configure Your AI Client

Use the absolute path to `packages/mcp-server/dist/index.js`. On Windows, escape backslashes or use forward slashes.

::: code-group

```json [Claude Code]
{
  "mcpServers": {
    "tauri": {
      "command": "node",
      "args": ["/absolute/path/to/tauri-ai-devtools-mcp/packages/mcp-server/dist/index.js"]
    }
  }
}
```

```json [Cursor]
{
  "mcpServers": {
    "tauri": {
      "command": "node",
      "args": [
        "/absolute/path/to/tauri-ai-devtools-mcp/packages/mcp-server/dist/index.js",
        "--compact"
      ]
    }
  }
}
```

```json [Windsurf]
{
  "mcpServers": {
    "tauri": {
      "command": "node",
      "args": [
        "/absolute/path/to/tauri-ai-devtools-mcp/packages/mcp-server/dist/index.js",
        "--format",
        "toon"
      ]
    }
  }
}
```

```json [Zed]
{
  "context_servers": {
    "tauri": {
      "command": {
        "path": "node",
        "args": ["/absolute/path/to/tauri-ai-devtools-mcp/packages/mcp-server/dist/index.js"]
      }
    }
  }
}
```

```toml [Codex]
[mcp_servers.tauri]
command = "node"
args = ["/absolute/path/to/tauri-ai-devtools-mcp/packages/mcp-server/dist/index.js"]
```

:::

For optional token-saving and safety flags (`--compact`, `--format toon`, `--read-only`, `--no-js-eval`, `--legacy-tools`), see [Flags, Resources & Hooks](/guides/flags-and-resources).

## 3. Add the Rust Bridge Plugin

Add `tauri-plugin-mcp-bridge` under `[target.'cfg(debug_assertions)'.dependencies]` in `src-tauri/Cargo.toml` so it is excluded from release builds:

```toml
[target.'cfg(debug_assertions)'.dependencies]
tauri-plugin-mcp-bridge = { git = "https://github.com/amafjarkasi/tauri-ai-devtools-mcp.git", features = ["log-bridge", "tracing-bridge"] }
```

Register the plugin in `src-tauri/src/lib.rs`:

```rust
let mut builder = tauri::Builder::default();

#[cfg(debug_assertions)]
{
    builder = builder.plugin(
        tauri_plugin_mcp_bridge::Builder::new()
            .bind_address("127.0.0.1")
            .capture_panics(true)
            .build(),
    );
}
```

## 4. Enable `withGlobalTauri` & Capabilities

In `src-tauri/tauri.conf.json`, enable `withGlobalTauri` so the bridge script can communicate with Tauri internals:

```json
{
  "app": {
    "withGlobalTauri": true
  }
}
```

In your capabilities file (usually `src-tauri/capabilities/default.json`), allow the plugin permission:

```json
{
  "permissions": [
    "core:default",
    "mcp-bridge:default"
  ]
}
```

## 5. Run and Verify

1. Start your Tauri app in dev mode: `tauri dev` (or `npm run tauri dev`).
2. Ask your AI assistant to connect and run diagnostics:

```json
{
  "name": "tauri_session",
  "arguments": { "op": "connect", "params": { "action": "start" } }
}
```

```json
{
  "name": "tauri_diagnose",
  "arguments": { "op": "doctor", "params": {} }
}
```

`doctor` checks `tauri.conf.json`, capabilities, CSP configuration, plugin registration, and environment versions.

## Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `MCP_BRIDGE_HOST` | `127.0.0.1` | Default WebSocket host when connecting to remote devices. |
| `MCP_BRIDGE_PORT` | `9223` | Default WebSocket port for the bridge plugin. |
| `TAURI_DEV_HOST` | — | Fallback host (matches Tauri CLI mobile dev variable). |
| `TAURI_MCP_SCREENSHOT_MAX_WIDTH` | — | Default max pixel width for screenshots. |
| `TAURI_MCP_NO_FOREGROUND` | `0` | Set to `1` on macOS to prevent foregrounding occluded windows during screenshots. |

## Troubleshooting

- **Connection refused on port 9223**: Confirm your app is running in debug mode (`tauri dev`), not a release build, and that `mcp-bridge` is registered behind `#[cfg(debug_assertions)]`.
- **Android emulator/device unreachable**: Run `tauri_native(op: "mobile", params: { mobileAction: "adb_reverse", port: 9223 })` to forward the bridge port to `localhost`.
- **Capability error or missing `__TAURI__`**: Check that `withGlobalTauri: true` is set in `tauri.conf.json` and `"mcp-bridge:default"` is listed in `src-tauri/capabilities/default.json`.
- **Want to verify without connecting to a GUI window?** Run `tauri_diagnose(op: "doctor")` or `tauri_diagnose(op: "bundle_audit")` directly against your project directory.

## Next Steps

- Walk through copy-pasteable workflows in [In-Depth Examples](/guides/examples)
- Tune token usage and safety guards in [Flags, Resources & Hooks](/guides/flags-and-resources)
- Browse every tool and operation in [Consolidated Tools (12)](/api/consolidated-tools)
