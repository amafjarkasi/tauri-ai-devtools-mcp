//! Ring-buffer collector for Rust backend logs and panics.
//!
//! Stores structured log entries in memory so MCP clients can inspect Rust-side
//! logs, errors, and panics alongside webview console logs.

use crate::monitor::current_timestamp;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::sync::{Arc, Mutex, OnceLock};

pub const DEFAULT_MAX_LOG_ENTRIES: usize = 1000;

/// A single captured Rust backend log entry.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RustLogEntry {
    pub timestamp: u64,
    pub level: String,
    pub target: String,
    pub message: String,
    #[serde(default)]
    pub trace_id: Option<String>,
}

/// Thread-safe ring buffer of Rust backend logs.
pub struct RustLogBuffer {
    entries: Mutex<VecDeque<RustLogEntry>>,
    max_entries: usize,
}

impl Default for RustLogBuffer {
    fn default() -> Self {
        Self::new(DEFAULT_MAX_LOG_ENTRIES)
    }
}

impl RustLogBuffer {
    pub fn new(max_entries: usize) -> Self {
        Self {
            entries: Mutex::new(VecDeque::with_capacity(max_entries.min(256))),
            max_entries: max_entries.max(1),
        }
    }

    pub fn push(&self, level: &str, target: &str, message: &str) {
        self.push_with_trace(level, target, message, None);
    }

    pub fn push_with_trace(&self, level: &str, target: &str, message: &str, trace_id: Option<String>) {
        let entry = RustLogEntry {
            timestamp: current_timestamp(),
            level: level.to_lowercase(),
            target: target.to_string(),
            message: message.to_string(),
            trace_id,
        };
        if let Ok(mut guard) = self.entries.lock() {
            if guard.len() >= self.max_entries {
                guard.pop_front();
            }
            guard.push_back(entry);
        }
    }

    pub fn query(
        &self,
        level: Option<&str>,
        filter: Option<&str>,
        since: Option<u64>,
        limit: usize,
    ) -> Vec<RustLogEntry> {
        let Ok(guard) = self.entries.lock() else {
            return Vec::new();
        };

        let level_lower = level.map(|s| s.to_lowercase());
        let filter_lower = filter.map(|s| s.to_lowercase());

        let mut matched: Vec<RustLogEntry> = guard
            .iter()
            .filter(|entry| {
                if let Some(ref lvl) = level_lower {
                    if entry.level != *lvl {
                        return false;
                    }
                }
                if let Some(since_ts) = since {
                    if entry.timestamp < since_ts {
                        return false;
                    }
                }
                if let Some(ref f) = filter_lower {
                    let hay_msg = entry.message.to_lowercase();
                    let hay_target = entry.target.to_lowercase();
                    if !hay_msg.contains(f) && !hay_target.contains(f) {
                        return false;
                    }
                }
                true
            })
            .cloned()
            .collect();

        if matched.len() > limit {
            matched = matched.split_off(matched.len() - limit);
        }
        matched
    }

    pub fn clear(&self) -> usize {
        if let Ok(mut guard) = self.entries.lock() {
            let count = guard.len();
            guard.clear();
            count
        } else {
            0
        }
    }

    pub fn len(&self) -> usize {
        self.entries.lock().map(|g| g.len()).unwrap_or(0)
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

pub type SharedRustLogBuffer = Arc<RustLogBuffer>;

static GLOBAL_LOG_BUFFER: OnceLock<SharedRustLogBuffer> = OnceLock::new();
static PANIC_HOOK_INSTALLED: OnceLock<()> = OnceLock::new();

/// Returns the global shared Rust log buffer, initializing it if needed.
pub fn global_log_buffer() -> SharedRustLogBuffer {
    GLOBAL_LOG_BUFFER
        .get_or_init(|| Arc::new(RustLogBuffer::default()))
        .clone()
}

/// Records a structured log entry in the global Rust log buffer.
pub fn record_log(level: &str, target: &str, message: &str) {
    global_log_buffer().push(level, target, message);
}

/// Installs a panic hook that records panics into the global Rust log buffer
/// before delegating to the previously installed panic hook.
pub fn install_panic_hook() {
    PANIC_HOOK_INSTALLED.get_or_init(|| {
        let prev = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |info| {
            let location = info
                .location()
                .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
                .unwrap_or_else(|| "unknown location".to_string());
            let payload = if let Some(s) = info.payload().downcast_ref::<&str>() {
                (*s).to_string()
            } else if let Some(s) = info.payload().downcast_ref::<String>() {
                s.clone()
            } else {
                "non-string panic payload".to_string()
            };
            record_log("error", "PANIC", &format!("Panic at {location}: {payload}"));
            prev(info);
        }));
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ring_buffer_respects_capacity_and_filters() {
        let buf = RustLogBuffer::new(3);
        buf.push("info", "APP", "first");
        buf.push("error", "DB", "boom");
        buf.push("warn", "UI", "slow");
        buf.push("error", "IPC", "timeout");

        assert_eq!(buf.len(), 3);
        let errs = buf.query(Some("error"), None, None, 10);
        assert_eq!(errs.len(), 2);
        let filtered = buf.query(None, Some("timeout"), None, 10);
        assert_eq!(filtered.len(), 1);
        assert_eq!(filtered[0].target, "IPC");
        assert_eq!(buf.clear(), 3);
        assert!(buf.is_empty());
    }
}
