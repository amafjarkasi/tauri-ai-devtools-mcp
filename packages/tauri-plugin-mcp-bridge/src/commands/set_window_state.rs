//! Full window state management (desktop) with clear mobile errors.

use serde_json::Value;
use tauri::{AppHandle, Runtime};

#[cfg(desktop)]
use super::list_windows::resolve_window;
#[cfg(desktop)]
use tauri::{LogicalPosition, PhysicalPosition, Theme, WebviewUrl, WebviewWindowBuilder};

/// Applies a window state action with optional extra arguments.
#[cfg(desktop)]
pub async fn set_window_state<R: Runtime>(
    app: AppHandle<R>,
    window_id: Option<String>,
    action: &str,
    options: &Value,
) -> Result<Value, String> {
    if action == "create" {
        let label = options
            .get("windowId")
            .or_else(|| options.get("label"))
            .and_then(|v| v.as_str())
            .ok_or_else(|| "Missing 'windowId' for create action".to_string())?;
        let url_str = options
            .get("url")
            .and_then(|v| v.as_str())
            .unwrap_or("index.html");
        let title = options
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or(label);
        let width = options
            .get("width")
            .and_then(|v| v.as_f64())
            .unwrap_or(800.0);
        let height = options
            .get("height")
            .and_then(|v| v.as_f64())
            .unwrap_or(600.0);

        let webview_url = if url_str.starts_with("http://") || url_str.starts_with("https://") {
            let parsed = tauri::Url::parse(url_str)
                .map_err(|e| format!("Invalid URL '{url_str}': {e}"))?;
            WebviewUrl::External(parsed)
        } else {
            WebviewUrl::App(url_str.into())
        };

        WebviewWindowBuilder::new(&app, label, webview_url)
            .title(title)
            .inner_size(width, height)
            .build()
            .map_err(|e| format!("Failed to create window '{label}': {e}"))?;

        return Ok(serde_json::json!({
            "action": "create",
            "windowId": label,
            "url": url_str,
            "title": title,
            "width": width,
            "height": height
        }));
    }

    let window = resolve_window(&app, window_id)?;
    let label = window.label().to_string();

    match action {
        "focus" => window.set_focus().map_err(|e| e.to_string())?,
        "minimize" => window.minimize().map_err(|e| e.to_string())?,
        "unminimize" => window.unminimize().map_err(|e| e.to_string())?,
        "maximize" => window.maximize().map_err(|e| e.to_string())?,
        "unmaximize" => window.unmaximize().map_err(|e| e.to_string())?,
        "show" => window.show().map_err(|e| e.to_string())?,
        "hide" => window.hide().map_err(|e| e.to_string())?,
        "close" => window.close().map_err(|e| e.to_string())?,
        "fullscreen" => window.set_fullscreen(true).map_err(|e| e.to_string())?,
        "exit_fullscreen" => window.set_fullscreen(false).map_err(|e| e.to_string())?,
        "always_on_top" => window.set_always_on_top(true).map_err(|e| e.to_string())?,
        "not_always_on_top" => window.set_always_on_top(false).map_err(|e| e.to_string())?,
        "move" => {
            let x = options
                .get("x")
                .and_then(|v| v.as_f64())
                .ok_or_else(|| "Missing 'x' coordinate for move action".to_string())?;
            let y = options
                .get("y")
                .and_then(|v| v.as_f64())
                .ok_or_else(|| "Missing 'y' coordinate for move action".to_string())?;
            let logical = options
                .get("logical")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            if logical {
                window
                    .set_position(LogicalPosition::new(x, y))
                    .map_err(|e| e.to_string())?;
            } else {
                window
                    .set_position(PhysicalPosition::new(x as i32, y as i32))
                    .map_err(|e| e.to_string())?;
            }
            return Ok(serde_json::json!({
                "action": "move",
                "windowId": label,
                "x": x,
                "y": y,
                "logical": logical
            }));
        }
        "set_theme" => {
            let theme_str = options
                .get("theme")
                .and_then(|v| v.as_str())
                .unwrap_or("system");
            let theme = match theme_str.to_lowercase().as_str() {
                "dark" => Some(Theme::Dark),
                "light" => Some(Theme::Light),
                "system" | "auto" => None,
                other => return Err(format!("Unknown theme '{other}'. Use light, dark, or system.")),
            };
            window.set_theme(theme).map_err(|e| e.to_string())?;
            return Ok(serde_json::json!({
                "action": "set_theme",
                "windowId": label,
                "theme": theme_str
            }));
        }
        "set_zoom" => {
            let scale = options
                .get("scale")
                .and_then(|v| v.as_f64())
                .ok_or_else(|| "Missing 'scale' for set_zoom action (e.g. 1.0, 1.25)".to_string())?;
            window.set_zoom(scale).map_err(|e| e.to_string())?;
            return Ok(serde_json::json!({
                "action": "set_zoom",
                "windowId": label,
                "scale": scale
            }));
        }
        "devtools_open" | "devtools_close" | "devtools_status" => {
            let sub = action.trim_start_matches("devtools_");
            return super::app_control::devtools_action(app, Some(label), sub).await;
        }
        _ => return Err(format!("Unknown window state action: {action}")),
    }

    Ok(serde_json::json!({
        "action": action,
        "windowId": label
    }))
}

#[cfg(mobile)]
const MOBILE_UNSUPPORTED: &str =
    "Desktop window state actions are not supported on mobile platforms (Android/iOS).";

#[cfg(mobile)]
pub async fn set_window_state<R: Runtime>(
    _app: AppHandle<R>,
    _window_id: Option<String>,
    _action: &str,
    _options: &Value,
) -> Result<Value, String> {
    Err(MOBILE_UNSUPPORTED.to_string())
}
