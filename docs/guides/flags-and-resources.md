---
title: Flags, Resources & Custom Hooks
description: Reference for CLI flags, environment variables, token-saving formats, MCP live resources, tasks, optional Cargo features, and custom JS/Rust debug hooks.
---

# Flags, Resources & Custom Hooks

Configure output compression, safety guards, live MCP resource subscriptions, background tasks, optional Rust bridge features, and app-specific debug hooks.

## CLI Flags & Environment Variables

Pass flags in your MCP client `args` array, or set the matching environment variable:

| Flag | Env var | Default | Behavior |
|---|---|---|---|
| `--format toon` | `TAURI_MCP_FORMAT=toon` | `json` | Encodes JSON tool outputs in compact TOON format (YAML-style nesting + tabular arrays). |
| `--compact` | `TAURI_MCP_COMPACT=1` | Off | Strips `null`, `undefined`, empty strings/arrays/objects, and pretty whitespace from JSON outputs. |
| `--legacy-tools` | `TAURI_MCP_LEGACY_TOOLS=1` | Off | Advertises all 33 flat legacy tools instead of the 12 consolidated `tauri_*` tools. |
| `--slim` | `TAURI_MCP_SLIM=1` | Off | Starts with only the `core` toolset when combined with `--legacy-tools`; discover others with `search_tools`. |
| `--read-only` | `TAURI_MCP_READ_ONLY=1` | Off | Blocks any operation routed to a tool where `readOnlyHint` is `false`, plus destructive mobile ADB actions (`adb_clear_data`, `adb_reverse`). |
| `--no-js-eval` | `TAURI_MCP_NO_JS_EVAL=1` | Off | Disables `tauri_eval(op: "js")` (`webview_execute_js`). |

### Recommended Configuration Profiles

```json
{
  "token_optimized": ["--compact", "--format", "toon"],
  "read_only_audit": ["--read-only", "--no-js-eval"],
  "legacy_compat": ["--legacy-tools", "--slim"]
}
```

### Measured Payload Comparison

From the repository smoke benchmark against `dist/index.js`:

| Mode | Tools | `tools/list` Payload | Approx. Tokens |
|---|---|---|---|
| `consolidated + json` | 12 | 6,948 B | ~1,737 tok |
| `consolidated + toon` | 12 | 6,948 B | ~1,737 tok (smaller tool responses) |
| `legacy + json` | 33 | 56,144 B | ~14,036 tok |

## MCP Resources

For clients supporting `resources/list` and `resources/subscribe`, the server exposes 8 live resources:

| URI | Description |
|---|---|
| `tauri://app/logs/rust` | Rust backend ring-buffer logs and captured panics (up to 1,000 entries). |
| `tauri://app/logs/console` | WebView JavaScript console logs (up to 1,000 entries). |
| `tauri://app/snapshot/accessibility` | Interactive WAI-ARIA accessibility tree snapshot. |
| `tauri://app/ipc/stats` | IPC latency, call counts, and error aggregates. |
| `tauri://app/ipc/captured` | Captured IPC commands and events (up to 2,000 entries). |
| `tauri://app/perf/metrics` | Viewport size, DOM node count, heap usage, long tasks, and network errors. |
| `tauri://app/config/runtime` | Active Tauri configuration and CSP metadata. |
| `ui://tauri-mcp/dashboard` | Interactive inline MCP Apps dashboard widget (`text/html;profile=mcp-app`). |

### Large Output Offloading (`resource_link`)

When a tool text response exceeds **12 KB**, the full payload is stored in memory under `tauri://output/{id}` and returned as a compact `resource_link`. This keeps oversized DOM dumps, HAR exports, or log buffers from flooding the conversation context.

## MCP Tasks

Long-running operations integrate with the MCP Tasks API (`tasks/list`, `tasks/get`, `tasks/cancel`, `tasks/result`). You can also manage active tasks directly through `tauri_session`:

```json
{
  "name": "tauri_session",
  "arguments": {
    "op": "tasks",
    "params": { "action": "list" }
  }
}
```

## Optional Cargo Features

Enable these features on `tauri-plugin-mcp-bridge` in `src-tauri/Cargo.toml`:

| Feature | Purpose |
|---|---|
| `log-bridge` | Exposes `McpLogSink` to forward standard `log` crate records into `RustLogBuffer`. |
| `tracing-bridge` | Exposes `McpTracingLayer` to forward `tracing` events (including optional `trace_id`) into `RustLogBuffer`. |
| `devtools` | Enables programmatic DevTools open/close/toggle outside default debug feature flags. |

```toml
[target.'cfg(debug_assertions)'.dependencies]
tauri-plugin-mcp-bridge = { git = "https://github.com/amafjarkasi/tauri-ai-devtools-mcp.git", features = ["log-bridge", "tracing-bridge", "devtools"] }
```

## Custom Debug Hooks

Expose app-specific helpers instead of sending fragile inline JavaScript snippets:

### Register in Rust

```rust
tauri_plugin_mcp_bridge::Builder::new()
    .register_debug_hook("health", "Return quick backend status", |_args| {
        Ok(serde_json::json!({ "status": "ok" }))
    })
    .build()
```

### Register in TypeScript / Frontend

```ts
window.__MCP_BRIDGE__?.register(
  'seedDemo',
  async (count = 10) => {
    return { seeded: count };
  },
  'Populate the UI with sample records'
);
```

### List and Call Hooks

```json
{
  "name": "tauri_eval",
  "arguments": {
    "op": "hook",
    "params": { "action": "list", "layer": "all" }
  }
}
```

```json
{
  "name": "tauri_eval",
  "arguments": {
    "op": "hook",
    "params": {
      "action": "call",
      "layer": "js",
      "name": "seedDemo",
      "args": [25]
    }
  }
}
```

Use `"layer": "rust"` to target hooks registered with `Builder::register_debug_hook`.
