//! Application lifecycle, navigation, devtools, monitors, and config commands.

use super::list_windows::resolve_window;
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, Runtime, Url};

/// Monitor metadata exposed to MCP clients.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    pub name: Option<String>,
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub scale_factor: f64,
    pub is_primary: bool,
}

/// Lists all available monitors (desktop only).
#[cfg(desktop)]
pub async fn list_monitors<R: Runtime>(app: AppHandle<R>) -> Result<Vec<MonitorInfo>, String> {
    let primary_name = app
        .primary_monitor()
        .ok()
        .flatten()
        .and_then(|m| m.name().map(|n| n.to_string()));
    let primary_pos = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| (m.position().x, m.position().y));

    let monitors = app.available_monitors().map_err(|e| e.to_string())?;
    Ok(monitors
        .into_iter()
        .map(|m| {
            let name = m.name().map(|n| n.to_string());
            let pos = (m.position().x, m.position().y);
            let is_primary = primary_pos == Some(pos) && primary_name == name;
            MonitorInfo {
                name,
                width: m.size().width,
                height: m.size().height,
                x: pos.0,
                y: pos.1,
                scale_factor: m.scale_factor(),
                is_primary,
            }
        })
        .collect())
}

#[cfg(mobile)]
pub async fn list_monitors<R: Runtime>(_app: AppHandle<R>) -> Result<Vec<MonitorInfo>, String> {
    Err("Listing monitors is not supported on mobile platforms.".to_string())
}

/// Navigates a webview window to the given URL.
pub async fn navigate_window<R: Runtime>(
    app: AppHandle<R>,
    window_id: Option<String>,
    url: &str,
) -> Result<Value, String> {
    let window = resolve_window(&app, window_id)?;
    let parsed = Url::parse(url).map_err(|e| format!("Invalid URL '{url}': {e}"))?;
    window.navigate(parsed).map_err(|e| e.to_string())?;
    Ok(serde_json::json!({
        "navigated": true,
        "windowId": window.label(),
        "url": url
    }))
}

/// Clears all browsing data (cookies, cache, storage) for a webview window.
pub async fn clear_browsing_data<R: Runtime>(
    app: AppHandle<R>,
    window_id: Option<String>,
) -> Result<Value, String> {
    let window = resolve_window(&app, window_id)?;
    window
        .clear_all_browsing_data()
        .map_err(|e| format!("Failed to clear browsing data: {e}"))?;
    Ok(serde_json::json!({
        "cleared": true,
        "windowId": window.label()
    }))
}

/// Controls native DevTools on a webview window.
#[cfg(desktop)]
pub async fn devtools_action<R: Runtime>(
    app: AppHandle<R>,
    window_id: Option<String>,
    action: &str,
) -> Result<Value, String> {
    let window = resolve_window(&app, window_id)?;
    let label = window.label().to_string();

    #[cfg(any(debug_assertions, feature = "devtools"))]
    {
        match action {
            "open" => {
                window.open_devtools();
                Ok(serde_json::json!({ "action": "open", "windowId": label, "open": true }))
            }
            "close" => {
                window.close_devtools();
                Ok(serde_json::json!({ "action": "close", "windowId": label, "open": false }))
            }
            "status" => Ok(serde_json::json!({
                "action": "status",
                "windowId": label,
                "open": window.is_devtools_open()
            })),
            _ => Err(format!("Unknown devtools action: {action}")),
        }
    }

    #[cfg(not(any(debug_assertions, feature = "devtools")))]
    {
        let _ = (window, action);
        Err("Native DevTools control is only available in debug builds or with the 'devtools' feature enabled.".to_string())
    }
}

#[cfg(mobile)]
pub async fn devtools_action<R: Runtime>(
    _app: AppHandle<R>,
    _window_id: Option<String>,
    _action: &str,
) -> Result<Value, String> {
    Err("Native DevTools control is not supported on mobile platforms.".to_string())
}

/// Returns resolved Tauri app directory paths.
pub async fn get_app_paths<R: Runtime>(app: AppHandle<R>) -> Result<Value, String> {
    let resolver = app.path();
    let to_str = |r: tauri::Result<std::path::PathBuf>| r.ok().map(|p| p.display().to_string());

    Ok(serde_json::json!({
        "appDataDir": to_str(resolver.app_data_dir()),
        "appConfigDir": to_str(resolver.app_config_dir()),
        "appCacheDir": to_str(resolver.app_cache_dir()),
        "appLocalDataDir": to_str(resolver.app_local_data_dir()),
        "appLogDir": to_str(resolver.app_log_dir()),
        "resourceDir": to_str(resolver.resource_dir()),
        "tempDir": to_str(resolver.temp_dir()),
    }))
}

/// Returns runtime Tauri configuration and security metadata.
pub async fn get_runtime_config<R: Runtime>(app: AppHandle<R>) -> Result<Value, String> {
    let cfg = app.config();
    let windows: Vec<Value> = cfg
        .app
        .windows
        .iter()
        .map(|w| {
            serde_json::json!({
                "label": w.label,
                "title": w.title,
                "width": w.width,
                "height": w.height,
                "resizable": w.resizable,
                "decorations": w.decorations,
                "transparent": w.transparent,
                "alwaysOnTop": w.always_on_top,
                "url": format!("{:?}", w.url),
            })
        })
        .collect();

    Ok(serde_json::json!({
        "productName": cfg.product_name,
        "version": cfg.version,
        "identifier": cfg.identifier,
        "withGlobalTauri": cfg.app.with_global_tauri,
        "security": {
            "csp": cfg.app.security.csp.as_ref().map(|c| format!("{c:?}")),
            "dangerousDisableAssetCspModification": format!("{:?}", cfg.app.security.dangerous_disable_asset_csp_modification),
            "assetProtocolEnabled": cfg.app.security.asset_protocol.enable,
        },
        "configuredWindows": windows,
        "debug": cfg!(debug_assertions),
        "tauriVersion": tauri::VERSION,
    }))
}

/// Emits synthetic native events (deep links, menu events, tray events) for testing.
pub async fn native_trigger<R: Runtime>(
    app: AppHandle<R>,
    kind: &str,
    payload: Value,
) -> Result<Value, String> {
    match kind {
        "deep_link" => {
            let url = payload
                .get("url")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing 'url' in payload for deep_link trigger".to_string())?;
            app.emit("deep-link://new-url", vec![url])
                .map_err(|e| e.to_string())?;
            app.emit("mcp-bridge://deep-link", serde_json::json!({ "url": url }))
                .map_err(|e| e.to_string())?;
            Ok(serde_json::json!({ "triggered": "deep_link", "url": url }))
        }
        "menu_event" => {
            let menu_id = payload
                .get("id")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing 'id' in payload for menu_event trigger".to_string())?;
            app.emit("mcp-bridge://menu-event", serde_json::json!({ "id": menu_id }))
                .map_err(|e| e.to_string())?;
            Ok(serde_json::json!({ "triggered": "menu_event", "id": menu_id }))
        }
        "tray_event" => {
            let tray_id = payload
                .get("id")
                .and_then(|v| v.as_str())
                .unwrap_or("default");
            let event_type = payload
                .get("eventType")
                .and_then(|v| v.as_str())
                .unwrap_or("click");
            app.emit(
                "mcp-bridge://tray-event",
                serde_json::json!({ "id": tray_id, "eventType": event_type }),
            )
            .map_err(|e| e.to_string())?;
            Ok(serde_json::json!({
                "triggered": "tray_event",
                "id": tray_id,
                "eventType": event_type
            }))
        }
        "single_instance" => {
            let args = payload
                .get("args")
                .cloned()
                .unwrap_or_else(|| serde_json::json!([]));
            app.emit(
                "mcp-bridge://single-instance",
                serde_json::json!({ "args": args }),
            )
            .map_err(|e| e.to_string())?;
            Ok(serde_json::json!({ "triggered": "single_instance", "args": args }))
        }
        "global_shortcut" => {
            let shortcut = payload
                .get("shortcut")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing 'shortcut' in payload for global_shortcut trigger".to_string())?;
            app.emit(
                "mcp-bridge://global-shortcut",
                serde_json::json!({ "shortcut": shortcut, "state": "pressed" }),
            )
            .map_err(|e| e.to_string())?;
            Ok(serde_json::json!({ "triggered": "global_shortcut", "shortcut": shortcut }))
        }
        "updater_mock" => {
            let state = payload
                .get("state")
                .and_then(|v| v.as_str())
                .unwrap_or("available");
            app.emit(
                "mcp-bridge://updater-mock",
                serde_json::json!({ "state": state, "payload": payload }),
            )
            .map_err(|e| e.to_string())?;
            Ok(serde_json::json!({ "triggered": "updater_mock", "state": state }))
        }
        _ => Err(format!("Unknown native trigger kind: {kind}")),
    }
}
