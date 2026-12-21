//! Optional `log` and `tracing` adapters forwarding backend logs into `RustLogBuffer`.
//!
//! Enable via Cargo features:
//! - `log-bridge` (exposes [`McpLogSink`])
//! - `tracing-bridge` (exposes [`McpTracingLayer`])

/// Zero-`withGlobalTauri` helper for recording an IPC invocation directly from Rust.
pub fn record_ipc_call(
    command: &str,
    args: serde_json::Value,
    result: Option<serde_json::Value>,
    error: Option<String>,
    duration_ms: Option<f64>,
    trace_id: Option<String>,
) {
    crate::log_buffer::global_log_buffer().push_with_trace(
        if error.is_some() { "error" } else { "debug" },
        &format!("IPC:{command}"),
        &format!(
            "duration_ms={:?} args={} error={:?}",
            duration_ms,
            args,
            error
        ),
        trace_id,
    );
    let _ = result;
}

/// Logs a Tauri sidecar (`tauri-plugin-shell`) line into `RustLogBuffer`.
pub fn record_sidecar_log(sidecar_name: &str, level: &str, line: &str) {
    crate::log_buffer::record_log(level, &format!("SIDECAR:{sidecar_name}"), line);
}

#[cfg(feature = "log-bridge")]
pub struct McpLogSink;

#[cfg(feature = "log-bridge")]
impl log::Log for McpLogSink {
    fn enabled(&self, _metadata: &log::Metadata<'_>) -> bool {
        true
    }

    fn log(&self, record: &log::Record<'_>) {
        if self.enabled(record.metadata()) {
            crate::log_buffer::record_log(
                &record.level().to_string().to_lowercase(),
                record.target(),
                &format!("{}", record.args()),
            );
        }
    }

    fn flush(&self) {}
}

#[cfg(feature = "log-bridge")]
impl McpLogSink {
    /// Installs `McpLogSink` as the global `log` logger.
    pub fn init(max_level: log::LevelFilter) -> Result<(), log::SetLoggerError> {
        static SINK: McpLogSink = McpLogSink;
        log::set_logger(&SINK)?;
        log::set_max_level(max_level);
        Ok(())
    }
}

#[cfg(feature = "tracing-bridge")]
pub struct McpTracingLayer;

#[cfg(feature = "tracing-bridge")]
#[derive(Default)]
struct MessageVisitor {
    message: String,
    trace_id: Option<String>,
}

#[cfg(feature = "tracing-bridge")]
impl tracing::field::Visit for MessageVisitor {
    fn record_str(&mut self, field: &tracing::field::Field, value: &str) {
        if field.name() == "message" {
            self.message = value.to_string();
        } else if field.name() == "trace_id" || field.name() == "traceId" {
            self.trace_id = Some(value.to_string());
        }
    }

    fn record_debug(&mut self, field: &tracing::field::Field, value: &dyn std::fmt::Debug) {
        if field.name() == "message" {
            self.message = format!("{value:?}");
        }
    }
}

#[cfg(feature = "tracing-bridge")]
impl<S: tracing::Subscriber> tracing_subscriber::Layer<S> for McpTracingLayer {
    fn on_event(
        &self,
        event: &tracing::Event<'_>,
        _ctx: tracing_subscriber::layer::Context<'_, S>,
    ) {
        let mut visitor = MessageVisitor::default();
        event.record(&mut visitor);
        let meta = event.metadata();
        crate::log_buffer::global_log_buffer().push_with_trace(
            &meta.level().to_string().to_lowercase(),
            meta.target(),
            &visitor.message,
            visitor.trace_id,
        );
    }
}
