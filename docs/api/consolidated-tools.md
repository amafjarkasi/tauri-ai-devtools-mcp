# Consolidated Tools (12)

By default, `tauri-ai-devtools-mcp` exposes **12 domain tools** (~1,737 tokens/turn, an 87.6% reduction compared to the 33 flat legacy tools).

Every tool accepts:

```json
{
  "op": "operation_name",
  "params": { }
}
```

Pass `fields: ["key1", "key2"]` inside `params` on any consolidated tool to project JSON object/array outputs down to just those keys.

All 33 legacy tool names remain directly callable for backward compatibility. Pass `--legacy-tools` (or `TAURI_MCP_LEGACY_TOOLS=1`) to expose the flat 33-tool list instead.

## Tool Table

| Tool | Operations (`op`) |
|---|---|
| `tauri_session` | `connect`, `tasks`, `search`, `schema`, `devices`, `setup` |
| `tauri_window` | `window`, `app` |
| `tauri_ui` | `interact`, `keyboard`, `wait`, `batch` |
| `tauri_inspect` | `find`, `snapshot`, `screenshot`, `select`, `pointed`, `a11y_audit` |
| `tauri_eval` | `js`, `hook` |
| `tauri_logs` | `read`, `dedup`, `stack`, `sidecar` |
| `tauri_ipc` | `invoke`, `monitor`, `captured`, `emit`, `state`, `hanging`, `channels` |
| `tauri_network` | `monitor`, `mock`, `har_export`, `har_replay`, `classify` |
| `tauri_state` | `storage`, `snapshot`, `clock`, `seed`, `upload`, `drop` |
| `tauri_native` | `control`, `a11y`, `mobile` |
| `tauri_record` | `session`, `flow`, `walkthrough`, `trace_export` |
| `tauri_diagnose` | `bundle`, `workflow`, `doctor`, `capabilities`, `updater`, `sql`, `bundle_audit`, `telemetry`, `diff_save`, `diff_baseline`, `diff_png`, `pr_packet`, `lab`, `trace`, `comments`, `heal` |

## Progressive Schema Lookup

Because the 12-tool surface keeps JSON schemas minimal, you can fetch the full Zod-derived input schema for any underlying tool on demand:

```json
{
  "name": "tauri_session",
  "arguments": {
    "op": "schema",
    "params": { "name": "network_monitor" }
  }
}
```
