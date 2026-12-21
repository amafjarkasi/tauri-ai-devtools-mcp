//! Mock response registry for native OS dialogs during automated testing.
//!
//! Stores queued mock responses keyed by dialog kind (`open`, `save`, `ask`,
//! `confirm`, `message`) so dev/test harnesses can deterministically satisfy
//! modal dialogs without blocking automation.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};

/// A queued dialog mock entry.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DialogMockEntry {
    pub kind: String,
    pub response: Value,
    #[serde(default)]
    pub persistent: bool,
}

/// Thread-safe queue of dialog mock responses.
#[derive(Default)]
pub struct DialogMockRegistry {
    queues: Mutex<HashMap<String, VecDeque<DialogMockEntry>>>,
}

impl DialogMockRegistry {
    pub fn new() -> Self {
        Self {
            queues: Mutex::new(HashMap::new()),
        }
    }

    pub fn set(&self, kind: impl Into<String>, response: Value, persistent: bool) {
        let kind_str = kind.into().to_lowercase();
        let entry = DialogMockEntry {
            kind: kind_str.clone(),
            response,
            persistent,
        };
        if let Ok(mut guard) = self.queues.lock() {
            guard.entry(kind_str).or_default().push_back(entry);
        }
    }

    pub fn consume(&self, kind: &str) -> Option<Value> {
        let kind_lower = kind.to_lowercase();
        let mut guard = self.queues.lock().ok()?;
        let queue = guard.get_mut(&kind_lower)?;
        if let Some(front) = queue.front() {
            if front.persistent {
                return Some(front.response.clone());
            }
        }
        queue.pop_front().map(|e| e.response)
    }

    pub fn list(&self) -> HashMap<String, Vec<DialogMockEntry>> {
        let Ok(guard) = self.queues.lock() else {
            return HashMap::new();
        };
        guard
            .iter()
            .map(|(k, v)| (k.clone(), v.iter().cloned().collect()))
            .collect()
    }

    pub fn clear(&self, kind: Option<&str>) -> usize {
        let Ok(mut guard) = self.queues.lock() else {
            return 0;
        };
        if let Some(k) = kind {
            guard
                .remove(&k.to_lowercase())
                .map(|q| q.len())
                .unwrap_or(0)
        } else {
            let total: usize = guard.values().map(|q| q.len()).sum();
            guard.clear();
            total
        }
    }

    pub fn total_pending(&self) -> usize {
        self.queues
            .lock()
            .map(|g| g.values().map(|q| q.len()).sum())
            .unwrap_or(0)
    }
}

pub type SharedDialogMockRegistry = Arc<DialogMockRegistry>;

pub fn create_shared_dialog_mock_registry() -> SharedDialogMockRegistry {
    Arc::new(DialogMockRegistry::new())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn queue_and_persistent_mocks() {
        let reg = DialogMockRegistry::new();
        reg.set("open", serde_json::json!(["/tmp/a.txt"]), false);
        reg.set("confirm", serde_json::json!(true), true);
        assert_eq!(reg.total_pending(), 2);
        assert_eq!(reg.consume("open"), Some(serde_json::json!(["/tmp/a.txt"])));
        assert_eq!(reg.consume("open"), None);
        assert_eq!(reg.consume("confirm"), Some(serde_json::json!(true)));
        assert_eq!(reg.consume("confirm"), Some(serde_json::json!(true)));
        assert_eq!(reg.clear(None), 1);
        assert_eq!(reg.total_pending(), 0);
    }
}
