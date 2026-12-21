---
layout: page
title: Tauri AI DevTools
titleTemplate: false
description: MCP server and Rust bridge plugin for Tauri v2 development, debugging, and UI automation.
---

<script setup>
import { ref } from 'vue';
import { withBase } from 'vitepress';

const copied = ref(false);
const installCmd = 'git clone https://github.com/amafjarkasi/tauri-ai-devtools-mcp.git';

async function copyInstall() {
  try {
    await navigator.clipboard.writeText(installCmd);
    copied.value = true;
    setTimeout(() => { copied.value = false; }, 1600);
  } catch {
    copied.value = false;
  }
}
</script>

<div class="td-page">
  <!-- Asymmetric Hero -->
  <section class="td-hero">
    <div class="td-hero-copy">
      <div class="td-eyebrow">
        <span class="td-dot" />
        MCP server &amp; Rust bridge · Tauri v2
      </div>
      <h1 class="td-title">Control your Tauri app from any AI agent.</h1>
      <p class="td-lead">
        Inspect live UI, read JS and Rust logs, track hanging IPC calls, mock network responses,
        and record sessions over a local WebSocket — with no Playwright or Selenium.
      </p>
      <div class="td-actions">
        <a class="td-btn-primary" :href="withBase('/guides/getting-started')">Get started</a>
        <a class="td-btn-secondary" :href="withBase('/api/consolidated-tools')">Browse 12 tools</a>
      </div>
      <button class="td-copy-bar" @click="copyInstall" title="Copy clone command">
        <span class="td-prompt">$</span>
        <code>{{ installCmd }}</code>
        <span class="td-copy-label">{{ copied ? 'Copied' : 'Copy' }}</span>
      </button>
    </div>

    <div class="td-terminal" aria-label="Example MCP tool call">
      <div class="td-term-bar">
        <span class="td-term-dots"><i /><i /><i /></span>
        <span class="td-term-title">mcp · stdio</span>
        <span class="td-term-badge">12 tools · ~1.7k tok</span>
      </div>
      <pre v-pre class="td-term-body"><span class="t-dim">// 1. Audit config, capabilities &amp; engine</span>
<span class="t-key">call</span> <span class="t-fn">tauri_diagnose</span>({ op: <span class="t-str">"doctor"</span> })
<span class="t-dim">→</span> capabilitiesOk: <span class="t-ok">true</span>
  findings: [warn] security.csp is unset
<span class="t-blank"></span><span class="t-dim">// 2. Catch stalled invoke() calls</span>
<span class="t-key">call</span> <span class="t-fn">tauri_ipc</span>({ op: <span class="t-str">"hanging"</span>, params: { thresholdMs: <span class="t-num">3000</span> } })
<span class="t-dim">→</span> totalPending: <span class="t-num">0</span>, hanging: []
<span class="t-blank"></span><span class="t-dim">// 3. Inspect Rust panics + JS errors together</span>
<span class="t-key">call</span> <span class="t-fn">tauri_logs</span>({ op: <span class="t-str">"read"</span>, params: { source: <span class="t-str">"all"</span> } })
<span class="t-dim">→</span> <span class="t-ok">0 errors</span> · deduplicated ×14</pre>
    </div>
  </section>

  <!-- Numbers Strip -->
  <section class="td-stats">
    <div class="td-stat">
      <span class="td-stat-val">12</span>
      <span class="td-stat-lbl">Domain tools (33 legacy aliases)</span>
    </div>
    <div class="td-stat">
      <span class="td-stat-val">87.6%</span>
      <span class="td-stat-lbl">Smaller schema payload per turn</span>
    </div>
    <div class="td-stat">
      <span class="td-stat-val">25</span>
      <span class="td-stat-lbl">Rust WebSocket bridge commands</span>
    </div>
    <div class="td-stat">
      <span class="td-stat-val">0</span>
      <span class="td-stat-lbl">External browser drivers required</span>
    </div>
  </section>

  <!-- Editorial 2-col capability list -->
  <section class="td-section">
    <div class="td-section-head">
      <h2>Built around how Tauri apps actually break.</h2>
      <p>Every capability folds into 12 compact <code>tauri_*</code> tools so long agent sessions stay fast and predictable.</p>
    </div>
    <div class="td-grid">
      <a class="td-item" :href="withBase('/api/ui-automation')">
        <div class="td-item-head">
          <div class="td-item-tags"><code>tauri_inspect</code> <span>/</span> <code>tauri_ui</code></div>
          <span class="td-item-idx">01</span>
        </div>
        <h3>DOM, visuals &amp; interactions</h3>
        <p>Compact <code>interactiveOnly</code> snapshots with diffs, click/fill/drag/select, file uploads, element picker, and <code>a11y_audit</code>.</p>
        <span class="td-item-link">UI automation docs →</span>
      </a>
      <a class="td-item" :href="withBase('/api/ipc-plugin')">
        <div class="td-item-head">
          <div class="td-item-tags"><code>tauri_logs</code> <span>/</span> <code>tauri_ipc</code></div>
          <span class="td-item-idx">02</span>
        </div>
        <h3>Rust backend &amp; IPC tracing</h3>
        <p>In-memory Rust log buffer, panic hook, stall watchdog, latency stats, hanging-call tracking, <code>Channel</code> counters, and <code>log</code>/<code>tracing</code> adapters.</p>
        <span class="td-item-link">IPC &amp; plugin docs →</span>
      </a>
      <a class="td-item" :href="withBase('/api/mobile-development')">
        <div class="td-item-head">
          <div class="td-item-tags"><code>tauri_window</code> <span>/</span> <code>tauri_native</code></div>
          <span class="td-item-idx">03</span>
        </div>
        <h3>Window, app &amp; OS control</h3>
        <p>Resize, move, theme, zoom, monitors, reload, DevTools toggle, managed <code>tauri dev</code>, dialog mocks, deep links, shortcuts, and <code>adb</code> actions.</p>
        <span class="td-item-link">Native &amp; mobile docs →</span>
      </a>
      <a class="td-item" :href="withBase('/api/network-state-native')">
        <div class="td-item-head">
          <div class="td-item-tags"><code>tauri_network</code> <span>/</span> <code>tauri_state</code></div>
          <span class="td-item-idx">04</span>
        </div>
        <h3>Mocks, HAR &amp; deterministic state</h3>
        <p>Intercept <code>fetch</code>/XHR/WS, classify CORS and CSP blocks, export/replay HAR 1.2, freeze <code>Date.now()</code>, and snapshot storage.</p>
        <span class="td-item-link">Network &amp; state docs →</span>
      </a>
      <a class="td-item" :href="withBase('/api/recording-diagnostics')">
        <div class="td-item-head">
          <div class="td-item-tags"><code>tauri_record</code></div>
          <span class="td-item-idx">05</span>
        </div>
        <h3>3-layer session recording</h3>
        <p>Capture timestamped keyframe storyboards, searchable DOM mutation replay streams, and WebView <code>.webm</code> clips for PR proof.</p>
        <span class="td-item-link">Recording docs →</span>
      </a>
      <a class="td-item" :href="withBase('/guides/features')">
        <div class="td-item-head">
          <div class="td-item-tags"><code>tauri_diagnose</code></div>
          <span class="td-item-idx">06</span>
        </div>
        <h3>Audits &amp; composite workflows</h3>
        <p>One-call <code>act_and_verify</code>, <code>ship_readiness_check</code>, <code>doctor</code>, capability checks, PNG pixel diffs, <code>bundle_audit</code>, and inline <code>Ctrl+Alt+Shift+Click</code> notes.</p>
        <span class="td-item-link">All features →</span>
      </a>
    </div>
  </section>

  <!-- Minimal 3-step setup -->
  <section class="td-section td-setup">
    <div class="td-section-head">
      <h2>Up and running in three steps.</h2>
      <p>Debug-only by design: the Rust plugin compiles behind <code>#[cfg(debug_assertions)]</code> and stays out of release builds.</p>
    </div>
    <div class="td-steps">
      <div class="td-step">
        <span class="td-step-num">01</span>
        <h4>Build the server</h4>
        <pre><code>cd packages/mcp-server
npm install && npm run build</code></pre>
      </div>
      <div class="td-step">
        <span class="td-step-num">02</span>
        <h4>Register in MCP config</h4>
        <pre><code>"tauri": {
  "command": "node",
  "args": [".../dist/index.js", "--compact"]
}</code></pre>
      </div>
      <div class="td-step">
        <span class="td-step-num">03</span>
        <h4>Attach the Rust plugin</h4>
        <pre><code>#[cfg(debug_assertions)]
builder = builder.plugin(
  tauri_plugin_mcp_bridge::init()
);</code></pre>
      </div>
    </div>
    <div class="td-bottom-links">
      <a :href="withBase('/guides/features')">All features →</a>
      <a :href="withBase('/guides/getting-started')">Full setup guide →</a>
      <a :href="withBase('/guides/examples')">In-depth examples →</a>
      <a :href="withBase('/guides/flags-and-resources')">CLI flags &amp; resources →</a>
      <a :href="withBase('/llms.txt')">Agent-readable llms.txt →</a>
    </div>
  </section>
</div>
