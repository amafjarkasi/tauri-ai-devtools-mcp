# Flags, Resources & Custom Hooks

## CLI Flags

Pass flags in the MCP client `args` array, or set the matching environment variable:

| Flag | Env var | Behavior |
|---|---|---|
| `--format toon` | `TAURI_MCP_FORMAT=toon` | Encode JSON tool outputs in compact TOON format (YAML-style nesting + tabular arrays). |
| `--compact` | `TAURI_MCP_COMPACT=1` | Strip `null`, `undefined`, empty strings/arrays/objects, and whitespace from JSON outputs. |
| `--legacy-tools` | `TAURI_MCP_LEGACY_TOOLS=1` | Expose all 33 flat legacy tools instead of the 12 consolidated `tauri_*` tools. |
| `--slim` | `TAURI_MCP_SLIM=1` | Start with only the `core` toolset when used with `--legacy-tools`. |
| `--read-only` | `TAURI_MCP_READ_ONLY=1` | Reject tools where `readOnlyHint` is `false`. |
| `--no-js-eval` | `TAURI_MCP_NO_JS_EVAL=1` | Disable `webview_execute_js`. |

## MCP Resources

Exposed for hosts supporting `resources/list` and `resources/subscribe`:

- `tauri://app/logs/rust` — Rust backend logs and panics
- `tauri://app/logs/console` — WebView JavaScript console logs
- `tauri://app/snapshot/accessibility` — interactive accessibility tree
- `tauri://app/ipc/stats` — IPC latency and error aggregates
- `tauri://app/ipc/captured` — captured IPC events
- `tauri://app/perf/metrics` — viewport, DOM count, heap, long tasks, network errors
- `tauri://app/config/runtime` — active Tauri config and CSP metadata
- `ui://tauri-mcp/dashboard` — interactive inline MCP Apps dashboard widget (`text/html;profile=mcp-app`)

Tool text outputs exceeding **12 KB** are stored at `tauri://output/{id}` and returned as a `resource_link`.

## MCP Tasks

Long-running work is exposed via `tasks/list`, `tasks/get`, `tasks/cancel`, and `tasks/result` (and via `tauri_session(op: "tasks")`).

## Optional Cargo Features

In `tauri-plugin-mcp-bridge`:

- `log-bridge` — exposes `McpLogSink` to forward `log` crate records into `RustLogBuffer`.
- `tracing-bridge` — exposes `McpTracingLayer` to forward `tracing` events (and optional `trace_id`) into `RustLogBuffer`.
- `devtools` — enables programmatic DevTools control outside debug builds.

## Custom Debug Hooks

Register app-specific helpers instead of brittle eval snippets:

```rust
tauri_plugin_mcp_bridge::Builder::new()
    .register_debug_hook("health", "Return quick backend status", |_args| {
        Ok(serde_json::json!({ "status": "ok" }))
    })
    .build()
```

```ts
window.__MCP_BRIDGE__?.register('seedDemo', async (count = 10) => {
  return { seeded: count };
}, 'Populate the UI with sample records');
```

Invoke them via `tauri_eval(op: "hook", params: { action: "list" | "call", layer: "all" | "js" | "rust", name: "..." })`.
