---
title: In-Depth Examples
description: Real-world, copy-pasteable workflows using the 12 consolidated tauri_* tools for debugging, UI testing, mocking, recording, and pre-ship audits.
---

# In-Depth Examples

End-to-end workflows showing how to combine the 12 consolidated `tauri_*` tools on real Tauri v2 debugging and QA tasks.

All examples assume your Tauri app is running in dev mode with `tauri-plugin-mcp-bridge` registered (`#[cfg(debug_assertions)]`).

---

## 1. Debug a Hanging `invoke()` Call & Backend Stall

When a button spins forever in your UI, check in-flight IPC calls first, then pull combined Rust and JS logs with duplicate collapsing.

### Step 1: Connect and verify the right app

```json
{
  "name": "tauri_session",
  "arguments": {
    "op": "connect",
    "params": { "action": "start" }
  }
}
```

### Step 2: Check for hanging IPC invocations

```json
{
  "name": "tauri_ipc",
  "arguments": {
    "op": "hanging",
    "params": { "minAgeMs": 3000 }
  }
}
```

### Step 3: Inspect IPC traffic stats and backend telemetry

```json
{
  "name": "tauri_ipc",
  "arguments": {
    "op": "monitor",
    "params": { "action": "stats" }
  }
}
```

```json
{
  "name": "tauri_diagnose",
  "arguments": {
    "op": "telemetry",
    "params": {}
  }
}
```

### Step 4: Pull correlated Rust panics and JS errors

```json
{
  "name": "tauri_logs",
  "arguments": {
    "op": "read",
    "params": {
      "source": "all",
      "filter": "error|panic|timeout|stall",
      "lines": 100
    }
  }
}
```

If a single error repeats hundreds of times, collapse it cleanly with `tauri_logs(op: "dedup")`.

---

## 2. Automate a Login Flow and Catch Visual Regressions

Use `interactiveOnly` snapshots to keep token usage low, fill the whole form in one call, wait for network idle, and compare against a baseline PNG.

### Step 1: Save a baseline screenshot before making UI changes

```json
{
  "name": "tauri_diagnose",
  "arguments": {
    "op": "diff_save",
    "params": { "name": "dashboard-after-login" }
  }
}
```

### Step 2: Snapshot only interactive elements

```json
{
  "name": "tauri_inspect",
  "arguments": {
    "op": "snapshot",
    "params": {
      "type": "accessibility",
      "interactiveOnly": true
    }
  }
}
```

### Step 3: Fill the form in a single round-trip

```json
{
  "name": "tauri_ui",
  "arguments": {
    "op": "interact",
    "params": {
      "action": "fill_form",
      "fields": [
        { "selector": "#email", "value": "dev@example.com" },
        { "selector": "#password", "value": "local-test-password" }
      ]
    }
  }
}
```

### Step 4: Submit, wait for requests to settle, and inspect the diff

```json
{
  "name": "tauri_ui",
  "arguments": {
    "op": "interact",
    "params": { "action": "click", "selector": "button[type='submit']" }
  }
}
```

```json
{
  "name": "tauri_ui",
  "arguments": {
    "op": "wait",
    "params": { "type": "network-idle", "timeout": 8000 }
  }
}
```

```json
{
  "name": "tauri_diagnose",
  "arguments": {
    "op": "diff_png",
    "params": {
      "beforePath": "./baselines/dashboard-after-login.png",
      "afterPath": "./tmp/dashboard-current.png",
      "diffPath": "./tmp/dashboard-diff.png"
    }
  }
}
```

`diff_png` runs in pure Node (`node:zlib`) and highlights changed pixels in red without external binaries.

---

## 3. Mock API Failures & Classify CORS / CSP Blocks

Test error boundaries and retry logic without modifying your backend server.

### Step 1: Start network monitoring

```json
{
  "name": "tauri_network",
  "arguments": {
    "op": "monitor",
    "params": { "action": "start" }
  }
}
```

### Step 2: Stub a 503 response on a specific endpoint

```json
{
  "name": "tauri_network",
  "arguments": {
    "op": "mock",
    "params": {
      "action": "add",
      "urlPattern": "/api/v1/billing/summary",
      "status": 503,
      "body": { "error": "service_unavailable" }
    }
  }
}
```

### Step 3: Trigger the UI action and classify failures

```json
{
  "name": "tauri_network",
  "arguments": {
    "op": "classify",
    "params": {}
  }
}
```

### Step 4: Export a HAR 1.2 archive for sharing or replay

```json
{
  "name": "tauri_network",
  "arguments": {
    "op": "har_export",
    "params": { "filePath": "./tmp/billing-503.har" }
  }
}
```

---

## 4. Test Native Dialogs, Deep Links & System Shortcuts

Native OS file pickers normally block automated tests. Queue a mock response before clicking the button, and trigger Tauri events directly.

### Step 1: Queue a deterministic `open` dialog response

```json
{
  "name": "tauri_native",
  "arguments": {
    "op": "control",
    "params": {
      "action": "mock_dialog",
      "dialogType": "open",
      "response": "/path/to/sample.csv"
    }
  }
}
```

### Step 2: Trigger a deep link event

```json
{
  "name": "tauri_native",
  "arguments": {
    "op": "control",
    "params": {
      "action": "native_trigger",
      "trigger": "deep_link",
      "payload": { "url": "myapp://settings/billing" }
    }
  }
}
```

### Step 3: Verify the app navigated cleanly

```json
{
  "name": "tauri_ui",
  "arguments": {
    "op": "wait",
    "params": { "type": "url", "value": "/settings/billing", "timeout": 4000 }
  }
}
```

---

## 5. Deterministic Clock & Storage Snapshots

Reproduce trial-expiration banners, token refresh windows, or corrupted `localStorage` states reliably.

### Step 1: Save current storage state

```json
{
  "name": "tauri_state",
  "arguments": {
    "op": "snapshot",
    "params": { "action": "save", "name": "before-expiry-test" }
  }
}
```

### Step 2: Freeze and advance `Date.now()`

```json
{
  "name": "tauri_state",
  "arguments": {
    "op": "clock",
    "params": {
      "action": "freeze",
      "iso": "2026-12-31T23:59:50.000Z"
    }
  }
}
```

```json
{
  "name": "tauri_state",
  "arguments": {
    "op": "clock",
    "params": { "action": "advance", "ms": 60000 }
  }
}
```

### Step 3: Restore storage and unfreeze time

```json
{
  "name": "tauri_state",
  "arguments": {
    "op": "snapshot",
    "params": { "action": "restore", "name": "before-expiry-test" }
  }
}
```

```json
{
  "name": "tauri_state",
  "arguments": {
    "op": "clock",
    "params": { "action": "reset" }
  }
}
```

---

## 6. Record a Session & Build a PR Proof Packet

Capture visual keyframes, DOM mutations, and a `.webm` clip while running a bug reproduction flow.

### Step 1: Start recording

```json
{
  "name": "tauri_record",
  "arguments": {
    "op": "session",
    "params": { "action": "start", "video": true }
  }
}
```

### Step 2: Run actions (or a batch sequence)

```json
{
  "name": "tauri_ui",
  "arguments": {
    "op": "batch",
    "params": {
      "steps": [
        { "action": "click", "selector": "#open-modal" },
        { "action": "wait", "type": "selector", "value": ".modal-dialog" },
        { "action": "click", "selector": ".modal-dialog button.confirm" }
      ]
    }
  }
}
```

### Step 3: Stop recording and generate a PR proof packet

```json
{
  "name": "tauri_record",
  "arguments": {
    "op": "session",
    "params": { "action": "stop" }
  }
}
```

```json
{
  "name": "tauri_diagnose",
  "arguments": {
    "op": "pr_packet",
    "params": { "title": "Fix modal confirm race condition" }
  }
}
```

---

## 7. Pre-Ship Static & Accessibility Audit

Run these checks before opening a release PR — `doctor`, `capabilities`, `sql`, `updater`, and `bundle_audit` inspect your project directly without needing a GUI driver.

```json
{
  "name": "tauri_diagnose",
  "arguments": {
    "op": "doctor",
    "params": {}
  }
}
```

```json
{
  "name": "tauri_diagnose",
  "arguments": {
    "op": "capabilities",
    "params": {}
  }
}
```

```json
{
  "name": "tauri_diagnose",
  "arguments": {
    "op": "bundle_audit",
    "params": { "projectDir": "." }
  }
}
```

```json
{
  "name": "tauri_inspect",
  "arguments": {
    "op": "a11y_audit",
    "params": { "windowId": "main" }
  }
}
```

---

## 8. Token-Saving Query Patterns

### Project only the keys you need

```json
{
  "name": "tauri_ipc",
  "arguments": {
    "op": "state",
    "params": {
      "fields": ["app", "windows"]
    }
  }
}
```

### Look up exact parameters on demand

```json
{
  "name": "tauri_session",
  "arguments": {
    "op": "schema",
    "params": { "name": "webview_interact" }
  }
}
```

### Combine with CLI compression flags

```json
{
  "mcpServers": {
    "tauri": {
      "command": "node",
      "args": [
        "/absolute/path/to/tauri-ai-devtools-mcp/packages/mcp-server/dist/index.js",
        "--compact",
        "--format",
        "toon"
      ]
    }
  }
}
```
