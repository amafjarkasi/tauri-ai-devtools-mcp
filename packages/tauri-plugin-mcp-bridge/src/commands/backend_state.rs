//! Backend state retrieval.

use crate::debug_hooks::SharedDebugHookRegistry;
use crate::log_buffer::global_log_buffer;
use crate::mock_registry::SharedDialogMockRegistry;
use crate::monitor::{current_timestamp, IPCMonitorState};
use serde_json::Value;
use tauri::{command, AppHandle, Manager, Runtime};

/// Retrieves comprehensive backend application state.
///
/// Returns detailed metadata about the running Tauri application including
/// app identity, configuration, environment, and window information.
///
/// # Returns
///
/// * `Ok(Value)` - JSON object containing:
///   - `app`: Application metadata (name, identifier, version)
///   - `tauri`: Tauri framework version
///   - `environment`: Runtime environment info (debug mode, OS, arch)
///   - `windows`: List of window labels and their states
///   - `cwd`: Current working directory of the host process (string or null)
///   - `bridge`: MCP Bridge plugin version
///   - `timestamp`: Current timestamp in milliseconds
#[command]
pub async fn get_backend_state<R: Runtime>(app: AppHandle<R>) -> Result<Value, String> {
    let config = app.config();

    // Get window information
    let windows: Vec<Value> = app
        .webview_windows()
        .iter()
        .map(|(label, window)| {
            let is_focused = window.is_focused().unwrap_or(false);
            let is_visible = window.is_visible().unwrap_or(false);
            let title = window.title().unwrap_or_default();

            serde_json::json!({
                "label": label,
                "title": title,
                "focused": is_focused,
                "visible": is_visible,
            })
        })
        .collect();

    // Host-process CWD. Lets MCP clients disambiguate concurrent Tauri
    // instances running from different worktrees or checkouts (bundle id
    // is identical across them).
    let cwd: Option<String> = std::env::current_dir()
        .ok()
        .map(|p| p.display().to_string());

    let ipc_event_count = app
        .try_state::<IPCMonitorState>()
        .and_then(|s| s.lock().ok().map(|m| m.events.len()))
        .unwrap_or(0);
    let rust_hook_count = app
        .try_state::<SharedDebugHookRegistry>()
        .map(|s| s.len())
        .unwrap_or(0);
    let dialog_mocks_pending = app
        .try_state::<SharedDialogMockRegistry>()
        .map(|s| s.total_pending())
        .unwrap_or(0);
    let rust_log_count = global_log_buffer().len();

    Ok(serde_json::json!({
        "app": {
            "name": config.product_name.clone().unwrap_or_else(|| "Unknown".to_string()),
            "identifier": config.identifier.clone(),
            "version": config.version.clone().unwrap_or_else(|| "0.0.0".to_string()),
        },
        "tauri": {
            "version": tauri::VERSION,
        },
        "environment": {
            "debug": cfg!(debug_assertions),
            "os": std::env::consts::OS,
            "arch": std::env::consts::ARCH,
            "family": std::env::consts::FAMILY,
        },
        "windows": windows,
        "window_count": windows.len(),
        "cwd": cwd,
        "bridge": {
            "pluginVersion": env!("CARGO_PKG_VERSION"),
            "rustLogCount": rust_log_count,
            "ipcEventCount": ipc_event_count,
            "rustHookCount": rust_hook_count,
            "dialogMocksPending": dialog_mocks_pending,
            "capabilities": [
                "invoke_tauri",
                "list_windows",
                "list_monitors",
                "get_backend_state",
                "get_window_info",
                "execute_js",
                "capture_native_screenshot",
                "resize_window",
                "set_window_state",
                "register_script",
                "remove_script",
                "clear_scripts",
                "get_scripts",
                "get_rust_logs",
                "clear_rust_logs",
                "record_rust_log",
                "record_sidecar_log",
                "get_telemetry",
                "get_ipc_stats",
                "clear_ipc_events",
                "app_control",
                "list_rust_hooks",
                "call_rust_hook",
                "dialog_mock",
                "native_trigger"
            ],
        },
        "timestamp": current_timestamp(),
    }))
}
