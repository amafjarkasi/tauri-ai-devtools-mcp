# Getting Started

Connect `tauri-ai-devtools-mcp` to your AI coding assistant and add the debug-only plugin to your Tauri v2 app.

## 1. Build the Server

Requires **Node.js 20+**, **Rust 1.90+**, and **Tauri v2 (`2.12.2+`)**.

```bash
git clone https://github.com/amafjarkasi/tauri-ai-devtools-mcp.git
cd tauri-ai-devtools-mcp/packages/mcp-server
npm install
npm run build
```

## 2. Configure Your Client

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
      "args": ["/absolute/path/to/tauri-ai-devtools-mcp/packages/mcp-server/dist/index.js", "--compact"]
    }
  }
}
```

```json [Windsurf]
{
  "mcpServers": {
    "tauri": {
      "command": "node",
      "args": ["/absolute/path/to/tauri-ai-devtools-mcp/packages/mcp-server/dist/index.js", "--format", "toon"]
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

## 3. Add the Rust Bridge Plugin

In `src-tauri/Cargo.toml`:

```toml
[target.'cfg(debug_assertions)'.dependencies]
tauri-plugin-mcp-bridge = { git = "https://github.com/amafjarkasi/tauri-ai-devtools-mcp.git", features = ["log-bridge", "tracing-bridge"] }
```

In `src-tauri/src/lib.rs`:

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

Start your app with `tauri dev` and call `tauri_session(op: "connect")`.
