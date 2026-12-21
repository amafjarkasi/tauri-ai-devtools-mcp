//! IPC monitoring and event capture.
//!
//! This module provides functionality to monitor and capture Tauri IPC events,
//! including command invocations, arguments, results, and timing information.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

const MAX_IPC_EVENTS: usize = 2000;

/// Represents a captured IPC event.
///
/// Each event records a Tauri command invocation with its arguments, result,
/// any errors, and execution timing. Events are captured when IPC monitoring
/// is enabled.
///
/// # Fields
///
/// * `timestamp` - Unix timestamp in milliseconds when the event occurred
/// * `command` - Name of the Tauri command that was invoked
/// * `args` - JSON arguments passed to the command
/// * `result` - Optional JSON result returned by the command
/// * `error` - Optional error message if the command failed
/// * `duration_ms` - Optional execution duration in milliseconds
///
/// # Examples
///
/// ```rust
/// use tauri_plugin_mcp_bridge::monitor::IPCEvent;
/// use serde_json::json;
///
/// let event = IPCEvent {
///     timestamp: 1234567890,
///     command: "greet".to_string(),
///     args: json!({"name": "World"}),
///     result: Some(json!({"message": "Hello, World!"})),
///     error: None,
///     duration_ms: Some(5.2),
///     trace_id: None,
/// };
/// ```
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IPCEvent {
    pub timestamp: u64,
    pub command: String,
    pub args: serde_json::Value,
    pub result: Option<serde_json::Value>,
    pub error: Option<String>,
    pub duration_ms: Option<f64>,
    #[serde(default)]
    pub trace_id: Option<String>,
}

/// IPC monitor for capturing Tauri command invocations.
///
/// The monitor can be enabled or disabled and maintains a list of captured
/// events. When enabled, it records all IPC events that occur. Events are
/// cleared when monitoring is restarted.
///
/// # Thread Safety
///
/// This struct is typically wrapped in `Arc<Mutex<IPCMonitor>>` to allow
/// safe concurrent access from multiple threads.
///
/// # Examples
///
/// ```rust
/// use tauri_plugin_mcp_bridge::monitor::IPCMonitor;
///
/// let mut monitor = IPCMonitor::new();
/// monitor.start();
/// // ... capture events ...
/// monitor.stop();
/// let events = monitor.get_events();
/// ```
pub struct IPCMonitor {
    pub enabled: bool,
    pub events: Vec<IPCEvent>,
}

impl Default for IPCMonitor {
    fn default() -> Self {
        Self::new()
    }
}

impl IPCMonitor {
    /// Creates a new IPC monitor in the disabled state.
    ///
    /// # Returns
    ///
    /// A new `IPCMonitor` with monitoring disabled and an empty event list.
    ///
    /// # Examples
    ///
    /// ```rust
    /// use tauri_plugin_mcp_bridge::monitor::IPCMonitor;
    ///
    /// let monitor = IPCMonitor::new();
    /// assert!(!monitor.enabled);
    /// ```
    pub fn new() -> Self {
        Self {
            enabled: false,
            events: Vec::new(),
        }
    }

    /// Starts IPC monitoring and clears previous events.
    ///
    /// Enables the monitor and clears any previously captured events.
    /// After calling this method, all subsequent IPC calls will be captured.
    ///
    /// # Examples
    ///
    /// ```rust
    /// use tauri_plugin_mcp_bridge::monitor::IPCMonitor;
    ///
    /// let mut monitor = IPCMonitor::new();
    /// monitor.start();
    /// assert!(monitor.enabled);
    /// ```
    pub fn start(&mut self) {
        self.enabled = true;
        self.events.clear();
    }

    /// Stops IPC monitoring.
    ///
    /// Disables the monitor, preventing new events from being captured.
    /// Previously captured events remain available.
    ///
    /// # Examples
    ///
    /// ```rust
    /// use tauri_plugin_mcp_bridge::monitor::IPCMonitor;
    ///
    /// let mut monitor = IPCMonitor::new();
    /// monitor.start();
    /// monitor.stop();
    /// assert!(!monitor.enabled);
    /// ```
    pub fn stop(&mut self) {
        self.enabled = false;
    }

    /// Adds an IPC event to the monitor if monitoring is enabled.
    ///
    /// Events are only added when the monitor is enabled. If disabled,
    /// the event is silently ignored.
    ///
    /// # Arguments
    ///
    /// * `event` - The IPC event to add
    ///
    /// # Examples
    ///
    /// ```rust
    /// use tauri_plugin_mcp_bridge::monitor::{IPCMonitor, IPCEvent};
    /// use serde_json::json;
    ///
    /// let mut monitor = IPCMonitor::new();
    /// monitor.start();
    ///
    /// let event = IPCEvent {
    ///     timestamp: 1234567890,
    ///     command: "test".to_string(),
    ///     args: json!({}),
    ///     result: None,
    ///     error: None,
    ///     duration_ms: None,
    ///     trace_id: None,
    /// };
    ///
    /// monitor.add_event(event);
    /// assert_eq!(monitor.get_events().len(), 1);
    /// ```
    pub fn add_event(&mut self, event: IPCEvent) {
        if self.enabled {
            if self.events.len() >= MAX_IPC_EVENTS {
                self.events.remove(0);
            }
            self.events.push(event);
        }
    }

    /// Clears all captured IPC events without stopping the monitor.
    pub fn clear(&mut self) -> usize {
        let count = self.events.len();
        self.events.clear();
        count
    }

    /// Returns aggregate latency and error stats across captured IPC events.
    pub fn stats(&self) -> serde_json::Value {
        let total = self.events.len();
        let errors = self.events.iter().filter(|e| e.error.is_some()).count();
        let mut durations: Vec<f64> = self
            .events
            .iter()
            .filter_map(|e| e.duration_ms)
            .collect();
        durations.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));

        let avg_ms = if durations.is_empty() {
            0.0
        } else {
            durations.iter().sum::<f64>() / durations.len() as f64
        };
        let p95_ms = if durations.is_empty() {
            0.0
        } else {
            let idx = ((durations.len() as f64) * 0.95).ceil() as usize;
            durations[idx.saturating_sub(1).min(durations.len() - 1)]
        };
        let max_ms = durations.last().copied().unwrap_or(0.0);

        let mut by_cmd: HashMap<&str, (usize, usize, f64)> = HashMap::new();
        for ev in &self.events {
            let entry = by_cmd.entry(ev.command.as_str()).or_insert((0, 0, 0.0));
            entry.0 += 1;
            if ev.error.is_some() {
                entry.1 += 1;
            }
            if let Some(d) = ev.duration_ms {
                if d > entry.2 {
                    entry.2 = d;
                }
            }
        }
        let mut slowest: Vec<serde_json::Value> = by_cmd
            .into_iter()
            .map(|(cmd, (count, errs, max_d))| {
                serde_json::json!({
                    "command": cmd,
                    "count": count,
                    "errors": errs,
                    "maxDurationMs": max_d
                })
            })
            .collect();
        slowest.sort_by(|a, b| {
            b["maxDurationMs"]
                .as_f64()
                .unwrap_or(0.0)
                .partial_cmp(&a["maxDurationMs"].as_f64().unwrap_or(0.0))
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        slowest.truncate(10);

        serde_json::json!({
            "enabled": self.enabled,
            "total": total,
            "errors": errors,
            "avgDurationMs": avg_ms,
            "p95DurationMs": p95_ms,
            "maxDurationMs": max_ms,
            "topSlowest": slowest
        })
    }

    /// Returns a copy of all captured events.
    ///
    /// # Returns
    ///
    /// A vector containing clones of all captured IPC events.
    ///
    /// # Examples
    ///
    /// ```rust
    /// use tauri_plugin_mcp_bridge::monitor::IPCMonitor;
    ///
    /// let monitor = IPCMonitor::new();
    /// let events = monitor.get_events();
    /// assert_eq!(events.len(), 0);
    /// ```
    pub fn get_events(&self) -> Vec<IPCEvent> {
        self.events.clone()
    }
}

/// Type alias for thread-safe IPC monitor state.
///
/// This type wraps `IPCMonitor` in an `Arc<Mutex<>>` to allow safe
/// concurrent access from multiple threads. It's used as Tauri managed
/// state to share the monitor across command handlers.
pub type IPCMonitorState = Arc<Mutex<IPCMonitor>>;

/// Returns the current Unix timestamp in milliseconds.
///
/// # Returns
///
/// The number of milliseconds since the Unix epoch (January 1, 1970).
///
/// # Examples
///
/// ```rust
/// use tauri_plugin_mcp_bridge::monitor::current_timestamp;
///
/// let timestamp = current_timestamp();
/// assert!(timestamp > 0);
/// ```
pub fn current_timestamp() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as u64
}
