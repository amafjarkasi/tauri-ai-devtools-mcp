use crate::log_buffer::record_log;

pub fn mcp_log_info(scope: &str, msg: &str) {
    record_log("info", scope, msg);
    println!("[MCP][{scope}][INFO] {msg}");
}

pub fn mcp_log_error(scope: &str, msg: &str) {
    record_log("error", scope, msg);
    eprintln!("[MCP][{scope}][ERROR] {msg}");
}
