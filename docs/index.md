---
layout: home
title: Tauri AI DevTools
titleTemplate: false
description: MCP server and Rust bridge plugin for Tauri v2 development, debugging, and UI automation.

hero:
  name: Tauri AI DevTools
  text: MCP server for Tauri v2
  tagline: Inspect UI, read JS and Rust logs, monitor IPC and network traffic, record sessions, and run composite audits from any MCP client.
  image:
    src: /logo-mark.svg
    alt: Tauri AI DevTools
  actions:
    - theme: brand
      text: Consolidated Tools
      link: /api/consolidated-tools
    - theme: alt
      text: Flags & Resources
      link: /guides/flags-and-resources
    - theme: alt
      text: GitHub
      link: https://github.com/amafjarkasi/tauri-ai-devtools-mcp
features:
  - title: 12 Consolidated Tools
    details: Exposes 12 domain tools (~1,737 tokens/turn, down 87.6% from 33 flat tools) while keeping all 33 legacy names routable.
  - title: Rust & JS Observability
    details: In-memory Rust log ring buffer, panic hook, runtime stall watchdog, sidecar logs, optional log/tracing bridges, and OS logs.
  - title: Full Lifecycle & Window Control
    details: Resize, move, hide/show, theme, zoom, create windows, list monitors, navigate, reload, toggle DevTools, and manage tauri dev.
  - title: IPC, Network & HAR
    details: IPC latency stats, hanging-call tracking, Channel counters, fetch/XHR/WebSocket mocks, traceparent propagation, CORS classification, and HAR 1.2.
  - title: Session Recording & Visual Diff
    details: Keyframe HTML storyboards, DOM mutation replay, WebView .webm recording, and pure-Node red-highlighted PNG pixel diffs.
  - title: Token Efficiency
    details: Supports --format toon, --compact, fields projection, 12 KB resource_link offloading, duplicate log collapsing, and interactiveOnly snapshots.
---

## Quick start

```bash
git clone https://github.com/amafjarkasi/tauri-ai-devtools-mcp.git
cd tauri-ai-devtools-mcp/packages/mcp-server
npm install
npm run build
```

Add the server to your MCP client config:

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

Add the debug-only plugin to `src-tauri/Cargo.toml`:

```toml
[target.'cfg(debug_assertions)'.dependencies]
tauri-plugin-mcp-bridge = { git = "https://github.com/amafjarkasi/tauri-ai-devtools-mcp.git", features = ["log-bridge", "tracing-bridge"] }
```

Register it in `src-tauri/src/lib.rs`:

```rust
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

## Agent-Readable Docs

This site publishes an [`llms.txt`](/llms.txt) bundle via `vitepress-plugin-llms` so AI agents can ingest the documentation in a single fetch.
