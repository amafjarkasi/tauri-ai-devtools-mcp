---
title: Recording & Diagnostics Tools
description: Complete parameter and usage reference for tauri_record and tauri_diagnose.
---

# Recording & Diagnostics Tools

Reference for 3-layer session recording (`tauri_record`) and static/runtime diagnostics, visual diffing, PR proof packets, HUD/CSS lab, and pinned comments (`tauri_diagnose`).

---

## `tauri_record`

Captures timestamped keyframes, searchable DOM mutation replay streams, `.webm` video clips, user flows, walkthroughs, and flight traces.

| Operation (`op`) | Legacy Tool | Summary |
|---|---|---|
| `session` | `session_recorder` | Start/stop/status/export keyframe, DOM replay, and `.webm` video recordings. |
| `flow` | `advanced_debug` | Record and replay named interaction sequences. |
| `walkthrough` | `dev_lab` | Capture annotated step-by-step UI walkthroughs. |
| `trace_export` | `dev_accelerator` | Export combined flight-trace JSON (logs, IPC, network, UI events). |

### `session`

```json
{
  "name": "tauri_record",
  "arguments": {
    "op": "session",
    "params": {
      "action": "start",
      "video": true,
      "keyframes": true,
      "domReplay": true
    }
  }
}
```

Supported `action` values: `'start'`, `'stop'`, `'status'`, `'export'`.

### `flow`

```json
{
  "name": "tauri_record",
  "arguments": {
    "op": "flow",
    "params": {
      "action": "start",
      "name": "checkout-smoke"
    }
  }
}
```

### `trace_export`

```json
{
  "name": "tauri_record",
  "arguments": {
    "op": "trace_export",
    "params": {
      "filePath": "./tmp/flight-trace.json"
    }
  }
}
```

---

## `tauri_diagnose`

Bundles debugging context, runs composite multi-step workflows, performs static Tauri audits without needing a live GUI, diffs PNG screenshots, and manages inline comments and developer lab overlays.

| Operation (`op`) | Legacy Tool | Summary |
|---|---|---|
| `bundle` | `capture_debug_bundle` | Capture logs, IPC, network, DOM snapshot, screenshot, and backend state in one call. |
| `workflow` | `composite_workflow` | Run composite flows such as `act_and_verify` and `ship_readiness_check`. |
| `doctor` | `diagnostics_extra` | Audit `tauri.conf.json`, capabilities, CSP, plugin setup, and environment versions. |
| `capabilities` | `diagnostics_extra` | Validate Tauri v2 capability JSON files and flag missing/broad permissions. |
| `updater` | `diagnostics_extra` | Check updater endpoint, pubkey, and signing configuration. |
| `sql` | `diagnostics_extra` | Audit SQL plugin configuration and migration setup. |
| `bundle_audit` | — | Inspect bundle config and asset sizes for release readiness. |
| `telemetry` | `diagnostics_extra` | Read stall watchdog metrics, heap, DOM node count, long tasks, and Web Vitals (LCP, CLS, INP, TTFB, FCP). |
| `act_and_verify` | `composite_workflow` | Act on the UI, then verify — now including a **performance correlation**: Web Vitals / long-task / memory / DOM-size captured before and after the interaction, with a computed delta and verdict. |
| `diff_save` | `dev_accelerator` | Save a named screenshot baseline for regression comparisons. |
| `diff_baseline` | `dev_accelerator` | Compare current viewport against a saved baseline. |
| `diff_png` | `diagnostics_extra` | Pure-Node (`node:zlib`) RGBA/RGB PNG pixel diff with red-highlighted output. |
| `pr_packet` | `dev_accelerator` | Generate a structured PR proof summary combining logs, diffs, and recordings. |
| `lab` | `dev_lab` | Control HUD overlay, black box recorder, click heatmap, CSS scratchpad, and ghost overlay. |
| `trace` | `advanced_debug` | Manage W3C trace correlation across frontend and Rust. |
| `comments` | `advanced_debug` | `list`, `add`, `resolve`, or `clear` inline `Ctrl+Alt+Shift+Click` notes. |
| `heal` | `advanced_debug` | Suggest resilient fallback selectors when a locator breaks. |

### `doctor`

```json
{
  "name": "tauri_diagnose",
  "arguments": {
    "op": "doctor",
    "params": {}
  }
}
```

### `bundle_audit`

```json
{
  "name": "tauri_diagnose",
  "arguments": {
    "op": "bundle_audit",
    "params": { "projectDir": "." }
  }
}
```

### `diff_png`

```json
{
  "name": "tauri_diagnose",
  "arguments": {
    "op": "diff_png",
    "params": {
      "beforePath": "./baselines/home.png",
      "afterPath": "./tmp/home-after.png",
      "diffPath": "./tmp/home-diff.png"
    }
  }
}
```

Returns changed pixel count, mismatch percentage, and writes the red-highlighted diff PNG if `diffPath` is provided.

### `comments`

```json
{
  "name": "tauri_diagnose",
  "arguments": {
    "op": "comments",
    "params": { "action": "list" }
  }
}
```

Supported `action` values: `'list'`, `'add'`, `'resolve'`, `'clear'`.

### `bundle`

```json
{
  "name": "tauri_diagnose",
  "arguments": {
    "op": "bundle",
    "params": { "includeScreenshot": true }
  }
}
```

Use `fields` inside `params` (e.g., `"fields": ["errors", "hangingIpc", "telemetry"]`) when you only need a subset of the diagnostic bundle.
