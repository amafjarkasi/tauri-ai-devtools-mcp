//! Registry for custom Rust backend debug hooks.
//!
//! Lets Tauri applications expose safe, discoverable diagnostic hooks (e.g.
//! dumping `tauri::State`, seeding fixtures, or triggering internal workflows)
//! that MCP clients can list and invoke over the bridge.

use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

/// Handler signature for a Rust debug hook.
pub type DebugHookFn = Arc<dyn Fn(Value) -> Result<Value, String> + Send + Sync>;

/// Registered Rust debug hook entry.
pub struct DebugHookEntry {
    pub name: String,
    pub description: String,
    pub handler: DebugHookFn,
}

/// Metadata returned when listing registered debug hooks.
#[derive(Debug, Clone, Serialize)]
pub struct DebugHookInfo {
    pub name: String,
    pub description: String,
}

/// Thread-safe registry of custom Rust debug hooks.
#[derive(Default)]
pub struct DebugHookRegistry {
    hooks: Mutex<HashMap<String, DebugHookEntry>>,
}

impl DebugHookRegistry {
    pub fn new() -> Self {
        Self {
            hooks: Mutex::new(HashMap::new()),
        }
    }

    pub fn register<F>(&self, name: impl Into<String>, description: impl Into<String>, handler: F)
    where
        F: Fn(Value) -> Result<Value, String> + Send + Sync + 'static,
    {
        let name_str = name.into();
        let entry = DebugHookEntry {
            name: name_str.clone(),
            description: description.into(),
            handler: Arc::new(handler),
        };
        if let Ok(mut guard) = self.hooks.lock() {
            guard.insert(name_str, entry);
        }
    }

    pub fn list(&self) -> Vec<DebugHookInfo> {
        let Ok(guard) = self.hooks.lock() else {
            return Vec::new();
        };
        let mut items: Vec<DebugHookInfo> = guard
            .values()
            .map(|h| DebugHookInfo {
                name: h.name.clone(),
                description: h.description.clone(),
            })
            .collect();
        items.sort_by(|a, b| a.name.cmp(&b.name));
        items
    }

    pub fn call(&self, name: &str, args: Value) -> Result<Value, String> {
        let handler = {
            let guard = self
                .hooks
                .lock()
                .map_err(|_| "Debug hook registry lock poisoned".to_string())?;
            guard
                .get(name)
                .map(|entry| entry.handler.clone())
                .ok_or_else(|| format!("Rust debug hook not found: {name}"))?
        };
        handler(args)
    }

    pub fn len(&self) -> usize {
        self.hooks.lock().map(|g| g.len()).unwrap_or(0)
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

pub type SharedDebugHookRegistry = Arc<DebugHookRegistry>;

pub fn create_shared_hook_registry() -> SharedDebugHookRegistry {
    Arc::new(DebugHookRegistry::new())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn register_list_and_call_hooks() {
        let reg = DebugHookRegistry::new();
        reg.register("echo", "Echoes args", |args| Ok(args));
        let listed = reg.list();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].name, "echo");
        let res = reg.call("echo", serde_json::json!({ "ok": true })).unwrap();
        assert_eq!(res["ok"], true);
        assert!(reg.call("missing", serde_json::json!({})).is_err());
    }
}
