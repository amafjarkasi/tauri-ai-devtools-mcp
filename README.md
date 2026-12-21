<div align="center">

<img src="docs/public/logo-mark.svg" alt="Tauri AI DevTools logo" width="96" height="96" />

<h1>Tauri AI DevTools</h1>

<p><strong>Let your AI assistant see, click, test, and debug your Tauri app — in real time.</strong></p>

<p>
  An MCP server &amp; Rust bridge plugin connecting <strong>Claude Code, Cursor, Windsurf, Zed, Codex, and Antigravity</strong><br/>
  directly to your running <strong>Tauri v2</strong> desktop or mobile app.
</p>

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-8b5cf6?style=flat-square" alt="License: MIT" /></a>
  <a href="https://v2.tauri.app"><img src="https://img.shields.io/badge/Tauri-v2-f59e0b?style=flat-square&logo=tauri&logoColor=white" alt="Tauri v2" /></a>
  <a href="https://modelcontextprotocol.io"><img src="https://img.shields.io/badge/MCP-2025--2026-0ea5e9?style=flat-square" alt="MCP Spec" /></a>
  <img src="https://img.shields.io/badge/Win%20%7C%20macOS%20%7C%20Linux%20%7C%20iOS%20%7C%20Android-334155?style=flat-square" alt="Platforms" />
</p>

<p>
  <a href="#-what-it-does">What It Does</a> ·
  <a href="#-things-you-can-ask-your-ai">Example Prompts</a> ·
  <a href="#-quick-start">Quick Start</a> ·
  <a href="#-full-tool-reference">Full Tool List</a> ·
  <a href="#-safety--speed-flags">Safety Modes</a>
</p>

</div>

---

## 💡 The Problem This Solves

Normally, when you build a Tauri app with an AI assistant, the AI is working **blind**:

| Without `tauri-ai-devtools-mcp` | With `tauri-ai-devtools-mcp` |
|---|---|
| You copy-paste error logs from your terminal over and over | The AI reads **both JavaScript and Rust logs** (and crashes) directly |
| You manually click around after every code edit to check if it worked | The AI **clicks, fills forms, uploads files, reloads, and verifies** automatically |
| You take screenshots and describe what looks broken | The AI **takes screenshots, compares before/after**, and highlights overflowing layouts |
| You struggle to explain which button or card has a bug | **`Ctrl+Alt+Shift+Click`** any element to pin a note straight onto it for the AI |
| Pop-up file pickers and alerts freeze automated tests | Built-in **dialog mocks** let tests glide right past native OS pop-ups |

> **Built on solid foundations:** This project expands on [`hypothesi/mcp-server-tauri`](https://github.com/hypothesi/mcp-server-tauri) (v0.13.3), keeping full compatibility while adding Rust backend logging, full window & app lifecycle control, network monitoring, visual diffing, session recording (storyboard, DOM replay & video), one-call composite workflows, and modern MCP protocol support.

---

## ✨ What It Does

<table>
  <tr>
    <td width="50%">
      <h3>👀 See & Control the UI</h3>
      Take screenshots, read a compact map of every button/input, click, hover, drag-and-drop, fill entire forms in one step, select dropdowns, upload files, and wait for pages or text to change.
    </td>
    <td width="50%">
      <h3>🦀 Watch the Rust Backend</h3>
      Read Rust logs, panics, runtime stall warnings, and sidecar output right alongside frontend console errors — plus inspect active IPC traffic, latency stats, and slow commands.
    </td>
  </tr>
  <tr>
    <td width="50%">
      <h3>🪟 Full App & Window Control</h3>
      Move, resize, minimize, maximize, hide, show, create new windows, switch light/dark mode, zoom, check connected monitors, navigate URLs, reload, clear cache, open DevTools, or start/stop <code>tauri dev</code>.
    </td>
    <td width="50%">
      <h3>🎬 Record & Replay Sessions</h3>
      Capture <b>keyframe storyboards</b> (easy for AI vision), searchable <b>DOM replay timelines</b>, and <b><code>.webm</code> video clips</b> you can drop straight into pull requests.
    </td>
  </tr>
  <tr>
    <td width="50%">
      <h3>🧪 Test Edge Cases Safely</h3>
      Mock slow or failing API calls, freeze the clock, save & restore browser storage snapshots, mock OS file/confirm dialogs, trigger deep links & tray menus, and run controlled fuzz/click stress tests.
    </td>
    <td width="50%">
      <h3>⚡ One-Call Smart Workflows</h3>
      Instead of making 8 separate steps, run single-call checks like <b>"click and verify"</b>, <b>"responsive layout sweep"</b>, <b>"memory leak check"</b>, <b>"ship readiness GO/NO-GO"</b>, and <b>"PR proof packet"</b>.
    </td>
  </tr>
</table>

---

## 💬 Things You Can Ask Your AI

Once connected, you can just talk to your assistant in plain English:

- *"Run `ship_readiness_check` on my app and fix anything that fails."*
- *"Test my login form, wait for the dashboard to load, and show me if any JS or Rust errors happened."*
- *"Check how the settings page looks on small, medium, and large windows in both light and dark mode."*
- *"Pretend `/api/sync` returns a 500 error after a 2-second delay and verify my error banner shows up."*
- *"Reload the app and give me a clean summary of any Rust or TypeScript build errors."*
- *"Look at the note I just pinned with `Ctrl+Alt+Shift+Click` and fix that button's alignment."*
- *"Record my next few clicks and turn them into a repeatable test script and Markdown walkthrough."*
- *"Check my `tauri.conf.json` and capabilities files for missing security settings or overly broad permissions."*

---

## 🏗️ How It Works

No Selenium, Playwright, or extra browser drivers needed. It connects directly to your running Tauri app over a fast local connection (port `9223`):

```mermaid
flowchart LR
    AI["Your AI Assistant<br/>(Claude, Cursor, Windsurf, ...)"] <-->|MCP| Server["tauri-ai-devtools-mcp<br/>(Node.js Server)"]
    Server <-->|Local WebSocket :9223| Plugin["Rust Bridge Plugin<br/>(Debug Builds Only)"]
    Plugin <--> App["Your Running Tauri App<br/>(Window + WebView + Rust Core)"]
```

- **Safe by default:** The Rust plugin is only compiled into **debug builds** (`#[cfg(debug_assertions)]`), so it never ships inside your production app.
- **Multi-window & multi-app aware:** Works smoothly even if you have several windows or multiple git worktrees running at the same time.
- **Browser-origin protection:** Rejects unexpected browser-originated WebSocket connections out of the box.

---

## 🚀 Quick Start

### 1. Clone & Build the Server

You'll need **Node.js 20+** and **Rust 1.90+**.

```bash
git clone https://github.com/amafjarkasi/tauri-ai-devtools-mcp.git
cd tauri-ai-devtools-mcp/packages/mcp-server
npm install
npm run build
```

### 2. Connect Your AI Assistant

Add this to your editor or assistant's MCP config file (for example, Claude Code, Cursor, or Windsurf):

```json
{
  "mcpServers": {
    "tauri": {
      "command": "node",
      "args": ["/absolute/path/to/tauri-ai-devtools-mcp/packages/mcp-server/dist/index.js"]
    }
  }
}
```

> **Tip:** Add `"--slim"` to `args` if you want a smaller starting tool list — the AI can turn extra groups on whenever it needs them.

### 3. Add the Companion Plugin to Your Tauri App (Debug Only)

In your app's `src-tauri/Cargo.toml`:

```toml
[target.'cfg(debug_assertions)'.dependencies]
tauri-plugin-mcp-bridge = { git = "https://github.com/amafjarkasi/tauri-ai-devtools-mcp.git", features = ["log-bridge", "tracing-bridge"] }
```

In your app's `src-tauri/src/lib.rs`:

```rust
let mut builder = tauri::Builder::default();

#[cfg(debug_assertions)]
{
    builder = builder.plugin(
        tauri_plugin_mcp_bridge::Builder::new()
            .bind_address("127.0.0.1") // localhost only
            .capture_panics(true)
            .build(),
    );
}
```

Restart your AI assistant, run `tauri dev`, and ask: **"Connect to my running Tauri app and take a screenshot."** 🎉

---

## 🛡️ Safety & Speed Flags

Add any of these to `args` (or set the matching environment variable):

| Flag | Environment Variable | What It Does |
|---|---|---|
| `--slim` | `TAURI_MCP_SLIM=1` | Starts with only core tools to save context tokens. Extra tool groups activate on demand via `search_tools`. |
| `--read-only` | `TAURI_MCP_READ_ONLY=1` | Prevents the AI from clicking, editing storage, or changing app state — great for safe inspection. |
| `--no-js-eval` | `TAURI_MCP_NO_JS_EVAL=1` | Disables running custom JavaScript (`webview_execute_js`). |

---

## 🧰 Full Tool Reference

<details>
<summary><strong>UI Automation, Logs & Windows (13 core tools)</strong></summary>

| Tool | Plain-English Summary |
|---|---|
| `driver_session` | Start, stop, or check the connection to one or more running Tauri apps |
| `webview_screenshot` | Capture a screenshot (PNG/JPEG, optional resize & file save) |
| `webview_dom_snapshot` | Get a clean map of page structure or interactive elements (supports `diff`, `interactiveOnly`, `maxDepth`) |
| `webview_find_element` | Locate elements by CSS, XPath, text, or ref ID with position, visibility, and styles |
| `webview_interact` | Click, double-click, right-click, hover, scroll, swipe, focus, fill forms, pick dropdowns, toggle checkboxes, drag & drop |
| `webview_keyboard` | Type text or press keys/shortcuts (`Enter`, `Escape`, `Control+A`, etc.) |
| `webview_wait_for` | Wait until an element appears/disappears, text shows up, URL changes, network settles, or DOM updates |
| `webview_execute_js` | Run custom JavaScript inside the app window (optional timeout) |
| `webview_select_element` | Turn on a visual picker so you can click an element to show the AI its details |
| `webview_get_pointed_element` | Read the element you last `Alt+Shift+Click`ed |
| `manage_window` | List, inspect, resize, move, focus, show/hide, minimize/maximize, fullscreen, always-on-top, theme, zoom, create window, list monitors |
| `read_logs` | Read `console` (JS), `rust` (backend/panics), `all` (both), `android`, `ios`, or OS `system` logs |
| `search_tools` | Search tools by keyword or turn on extra tool groups in `--slim` mode |

</details>

<details>
<summary><strong>App Control, Backend & Native OS Tools</strong></summary>

| Tool | Plain-English Summary |
|---|---|
| `app_control` | Navigate, back/forward, reload/hard-reload, clear browsing data, open/close DevTools, restart/exit, and start/stop/tail `tauri dev` |
| `ipc_execute_command` | Call any Tauri backend command directly |
| `ipc_monitor` / `ipc_get_captured` | Record, clear, and view IPC traffic plus latency stats (requires `withGlobalTauri: true` for JS-side capture) |
| `ipc_emit_event` / `ipc_get_backend_state` | Send custom Tauri events and inspect app/bridge status & live counts |
| `network_monitor` | Capture, filter, and inspect `fetch()`, `XHR`, and `WebSocket` calls (including errors & trace IDs) |
| `inspect_storage` | View/edit `localStorage`, `sessionStorage`, and cookies; inspect app directories & runtime config |
| `app_debug_hook` | Discover and call custom helper hooks registered on the frontend (`window.__MCP_BRIDGE__`) or Rust backend |
| `native_mock_and_trigger` | Queue mock answers for OS file/alert dialogs, trigger deep links/menu/tray events, and read/write the clipboard |
| `list_devices` | List connected Android emulators/devices and booted iOS simulators |
| `get_setup_instructions` | Step-by-step guided plugin setup instructions |

</details>

<details>
<summary><strong>Smart Debugging, Recording & One-Call Workflows</strong></summary>

| Tool | Plain-English Summary |
|---|---|
| `capture_debug_bundle` | Grab backend state, IPC stats, perf metrics, failed network calls, JS + Rust logs, page snapshot, and screenshot in **one call** |
| `composite_workflow` | One-call recipes: `act_and_verify`, `repro_and_diagnose`, `responsive_audit`, `edit_reload_verify`, `leak_check`, `ship_readiness_check` |
| `advanced_debug` | Trace IDs (`traceparent`), human/agent context comments (`Ctrl+Alt+Shift+Click`), interaction recorder & CLI/Vitest export, network stubs, frozen clock, state snapshots, native OS accessibility tree, selector healing |
| `dev_lab` | Floating in-app HUD, crash black-box recorder, overflow heatmap, chaos clicker, responsive matrix, IPC drift check, live CSS variable scratchpad, design-overlay ghosting, multi-app sync, Markdown walkthroughs, action batching, compiler error parser |
| `session_recorder` | 3-layer recording: `keyframes` (HTML storyboard), `dom_replay` (mutation stream), `video` (`.webm` clip + `ffmpeg` check) |
| `dev_accelerator` | Baseline screenshot diffing, real `<input type="file">` uploads, native drag-drop simulation, duplicate log collapsing, store fixture seeding, flight-trace export, PR proof packets |
| `diagnostics_extra` | Security/capability audit, JS stack frame parsing, HAR 1.2 export/replay, Rust stall watchdog telemetry, sidecar log forwarding, PNG diffing |
| `manage_tasks` | Track and cancel long-running background tasks (`io.modelcontextprotocol/tasks`) |

</details>

<details>
<summary><strong>Optional Rust Cargo Features & Custom Hooks</strong></summary>

- `log-bridge` — forwards standard Rust `log` crate messages into `read_logs(source: "rust")`.
- `tracing-bridge` — forwards `tracing` events (and optional `trace_id`) into `read_logs(source: "rust")`.
- `devtools` — enables programmatic DevTools toggling outside debug builds.

Register custom Rust or frontend helper hooks so your AI can trigger app-specific shortcuts safely:

```rust
// Rust backend hook
tauri_plugin_mcp_bridge::Builder::new()
    .register_debug_hook("health", "Return quick backend status", |_args| {
        Ok(serde_json::json!({ "status": "ok" }))
    })
    .build()
```

```ts
// Frontend hook
window.__MCP_BRIDGE__?.register('seedDemoData', async (count = 10) => {
  return { seeded: count };
}, 'Populate the UI with sample records');
```

</details>

---

## 🔌 Built-In Live MCP Resources

Hosts that support MCP Resources can read or subscribe to live updates:

- `tauri://app/logs/rust` · `tauri://app/logs/console`
- `tauri://app/snapshot/accessibility`
- `tauri://app/ipc/stats` · `tauri://app/ipc/captured`
- `tauri://app/perf/metrics` · `tauri://app/config/runtime`
- `ui://tauri-mcp/dashboard` *(interactive inline MCP Apps dashboard widget)*

Large tool outputs (over 30,000 characters) are automatically saved to `tauri://output/{id}` and linked via `resource_link` so your AI's context stays clean and fast.

---

## 🧪 Development & Tests

```bash
# Build & test the MCP server (TypeScript)
cd packages/mcp-server
npm run build
npm run test:unit

# Test the Rust bridge plugin
cd ../tauri-plugin-mcp-bridge
cargo test --lib
```

## 📄 License

MIT © Original project by [`hypothesi`](https://github.com/hypothesi/mcp-server-tauri); extended in **tauri-ai-devtools-mcp**.

TAURI® is a registered trademark of The Tauri Programme within the Commons Conservancy. This project is independent and not affiliated with or endorsed by The Tauri Programme.
