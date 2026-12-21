//! Main-thread / runtime stall watchdog and basic process telemetry.
//!
//! Spawns a lightweight background thread that updates an atomic heartbeat and
//! logs a warning into `RustLogBuffer` whenever the runtime stalls longer than
//! the configured threshold.

use crate::log_buffer::record_log;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Lightweight stall watchdog handle.
pub struct StallWatchdog {
    started_at_ms: u64,
    last_beat_ms: Arc<AtomicU64>,
    running: Arc<AtomicBool>,
    stall_count: Arc<AtomicU64>,
    max_stall_ms: Arc<AtomicU64>,
}

impl StallWatchdog {
    /// Starts a watchdog that flags stalls exceeding `threshold_ms`.
    pub fn start(threshold_ms: u64) -> Self {
        let now = now_ms();
        let last_beat_ms = Arc::new(AtomicU64::new(now));
        let running = Arc::new(AtomicBool::new(true));
        let stall_count = Arc::new(AtomicU64::new(0));
        let max_stall_ms = Arc::new(AtomicU64::new(0));

        let beat_ref = last_beat_ms.clone();
        let run_ref = running.clone();
        let count_ref = stall_count.clone();
        let max_ref = max_stall_ms.clone();

        std::thread::Builder::new()
            .name("mcp-watchdog".to_string())
            .spawn(move || {
                while run_ref.load(Ordering::Relaxed) {
                    std::thread::sleep(Duration::from_millis(250));
                    let current = now_ms();
                    let last = beat_ref.load(Ordering::Relaxed);
                    let elapsed = current.saturating_sub(last);
                    if elapsed > threshold_ms {
                        count_ref.fetch_add(1, Ordering::Relaxed);
                        max_ref.fetch_max(elapsed, Ordering::Relaxed);
                        record_log(
                            "warn",
                            "WATCHDOG",
                            &format!("Runtime heartbeat stalled for {elapsed}ms (threshold: {threshold_ms}ms)"),
                        );
                        // Reset so we don't spam on the same stall
                        beat_ref.store(current, Ordering::Relaxed);
                    }
                }
            })
            .ok();

        Self {
            started_at_ms: now,
            last_beat_ms,
            running,
            stall_count,
            max_stall_ms,
        }
    }

    /// Marks the runtime heartbeat as alive.
    pub fn beat(&self) {
        self.last_beat_ms.store(now_ms(), Ordering::Relaxed);
    }

    /// Returns lightweight process telemetry snapshot.
    pub fn telemetry(&self) -> serde_json::Value {
        serde_json::json!({
            "pid": std::process::id(),
            "uptimeMs": now_ms().saturating_sub(self.started_at_ms),
            "stallCount": self.stall_count.load(Ordering::Relaxed),
            "maxStallMs": self.max_stall_ms.load(Ordering::Relaxed),
        })
    }
}

impl Drop for StallWatchdog {
    fn drop(&mut self) {
        self.running.store(false, Ordering::Relaxed);
    }
}
