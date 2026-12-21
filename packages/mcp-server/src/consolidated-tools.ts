import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { TOOL_MAP, type ToolResult, type ToolAnnotations } from './tools-registry.js';
import { projectJsonFields } from './toon.js';
import { runBundleAudit, runA11yAudit, runMobileBridge } from './driver/final-additions.js';

export interface ConsolidatedToolDef {
   name: string;
   description: string;
   schema: z.ZodSchema;
   annotations: ToolAnnotations;
   routes: Record<string, { tool: string; inject?: Record<string, unknown> }>;
   defaultOp?: string;
}

const BaseSchema = z.object({
   op: z.string().describe('Operation name'),
   params: z.record(z.unknown()).optional().default({}).describe('Operation arguments'),
});

function makeTool(
   name: string,
   description: string,
   routes: Record<string, { tool: string; inject?: Record<string, unknown> }>,
   annotations: ToolAnnotations,
   defaultOp?: string
): ConsolidatedToolDef {
   return { name, description, schema: BaseSchema, annotations, routes, defaultOp };
}

export const CONSOLIDATED_TOOLS: ConsolidatedToolDef[] = [
   makeTool(
      'tauri_session',
      'Connect/manage sessions, tasks, devices, setup, tool search, and schemas. ops: connect, tasks, search, schema, devices, setup.',
      {
         connect: { tool: 'driver_session' },
         tasks: { tool: 'manage_tasks' },
         search: { tool: 'search_tools' },
         schema: { tool: '__get_tool_schema__' },
         devices: { tool: 'list_devices' },
         setup: { tool: 'get_setup_instructions' },
      },
      { title: 'Tauri Session & Discovery', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      'connect'
   ),
   makeTool(
      'tauri_window',
      'Manage windows, monitors, navigation, reload, cache, DevTools, and tauri dev lifecycle. ops: window, app.',
      {
         window: { tool: 'manage_window' },
         app: { tool: 'app_control' },
      },
      { title: 'Tauri Window & Lifecycle', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      'window'
   ),
   makeTool(
      'tauri_ui',
      'Drive UI actions: interact (click/fill/drag/select), keyboard, wait, batch. ops: interact, keyboard, wait, batch.',
      {
         interact: { tool: 'webview_interact' },
         keyboard: { tool: 'webview_keyboard' },
         wait: { tool: 'webview_wait_for' },
         batch: { tool: 'dev_lab', inject: { mode: 'batch_actions' } },
      },
      { title: 'Tauri UI Automation', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      'interact'
   ),
   makeTool(
      'tauri_inspect',
      'Inspect DOM, visuals, and accessibility. ops: find, snapshot, screenshot, select, pointed, a11y_audit.',
      {
         find: { tool: 'webview_find_element' },
         snapshot: { tool: 'webview_dom_snapshot' },
         screenshot: { tool: 'webview_screenshot' },
         select: { tool: 'webview_select_element' },
         pointed: { tool: 'webview_get_pointed_element' },
         a11y_audit: { tool: '__a11y_audit__' },
      },
      { title: 'Tauri DOM & Visual Inspector', readOnlyHint: true, openWorldHint: false },
      'snapshot'
   ),
   makeTool(
      'tauri_eval',
      'Run webview JS or call custom JS/Rust debug hooks. ops: js, hook.',
      {
         js: { tool: 'webview_execute_js' },
         hook: { tool: 'app_debug_hook' },
      },
      { title: 'Tauri Eval & Debug Hooks', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      'hook'
   ),
   makeTool(
      'tauri_logs',
      'Read JS/Rust/OS logs, deduplicate, resolve stack frames, or record sidecar output. ops: read, dedup, stack, sidecar.',
      {
         read: { tool: 'read_logs' },
         dedup: { tool: 'dev_accelerator', inject: { action: 'dedup_logs' } },
         stack: { tool: 'diagnostics_extra', inject: { action: 'resolve_stack_trace' } },
         sidecar: { tool: 'diagnostics_extra', inject: { action: 'record_sidecar_log' } },
      },
      { title: 'Tauri Logs & Stacks', readOnlyHint: true, openWorldHint: false },
      'read'
   ),
   makeTool(
      'tauri_ipc',
      'Invoke commands, monitor IPC, emit events, inspect backend state, hanging calls, and channels. ops: invoke, monitor, captured, emit, state, hanging, channels.',
      {
         invoke: { tool: 'ipc_execute_command' },
         monitor: { tool: 'ipc_monitor' },
         captured: { tool: 'ipc_get_captured' },
         emit: { tool: 'ipc_emit_event' },
         state: { tool: 'ipc_get_backend_state' },
         hanging: { tool: 'diagnostics_extra', inject: { action: 'hanging_ipc' } },
         channels: { tool: 'diagnostics_extra', inject: { action: 'channel_stats' } },
      },
      { title: 'Tauri IPC & Channels', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      'state'
   ),
   makeTool(
      'tauri_network',
      'Monitor/stub fetch/XHR/WS, classify CORS/CSP errors, and export/replay HAR. ops: monitor, mock, har_export, har_replay, classify.',
      {
         monitor: { tool: 'network_monitor' },
         mock: { tool: 'advanced_debug', inject: { domain: 'network_mock' } },
         har_export: { tool: 'diagnostics_extra', inject: { action: 'har_export' } },
         har_replay: { tool: 'diagnostics_extra', inject: { action: 'har_replay' } },
         classify: { tool: 'diagnostics_extra', inject: { action: 'classify_network_errors' } },
      },
      { title: 'Tauri Network & HAR', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      'monitor'
   ),
   makeTool(
      'tauri_state',
      'Storage, cookies, app paths, config, snapshots, clock, fixtures, file uploads, drag-drop. ops: storage, snapshot, clock, seed, upload, drop.',
      {
         storage: { tool: 'inspect_storage' },
         snapshot: { tool: 'advanced_debug', inject: { domain: 'state_snapshot' } },
         clock: { tool: 'advanced_debug', inject: { domain: 'clock' } },
         seed: { tool: 'dev_accelerator', inject: { action: 'seed_store' } },
         upload: { tool: 'dev_accelerator', inject: { action: 'file_upload' } },
         drop: { tool: 'dev_accelerator', inject: { action: 'drag_drop_files' } },
      },
      { title: 'Tauri State, Clock & Files', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      'storage'
   ),
   makeTool(
      'tauri_native',
      'Mock dialogs, trigger deep links/menu/tray/shortcut/single-instance/updater, clipboard, OS a11y, mobile bridge. ops: control, a11y, mobile.',
      {
         control: { tool: 'native_mock_and_trigger' },
         a11y: { tool: 'advanced_debug', inject: { domain: 'native_a11y', action: 'tree' } },
         mobile: { tool: '__mobile_bridge__' },
      },
      { title: 'Tauri Native OS Controls', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      'control'
   ),
   makeTool(
      'tauri_record',
      'Record keyframes, DOM replay, .webm video, user flows, walkthroughs, and flight traces. ops: session, flow, walkthrough, trace_export.',
      {
         session: { tool: 'session_recorder' },
         flow: { tool: 'advanced_debug', inject: { domain: 'recorder' } },
         walkthrough: { tool: 'dev_lab', inject: { mode: 'walkthrough' } },
         trace_export: { tool: 'dev_accelerator', inject: { action: 'export_flight_trace' } },
      },
      { title: 'Tauri Session Recording', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      'session'
   ),
   makeTool(
      'tauri_diagnose',
      'Bundles, composites, doctor, ACL/updater/SQL audits, diffing, HUD, black box, CSS, chaos. ops: bundle, workflow, doctor, capabilities, updater, sql, telemetry, diff_baseline, diff_save, diff_png, pr_packet, lab, trace, comments, heal.',
      {
         bundle: { tool: 'capture_debug_bundle' },
         workflow: { tool: 'composite_workflow' },
         doctor: { tool: 'diagnostics_extra', inject: { action: 'tauri_doctor' } },
         capabilities: { tool: 'diagnostics_extra', inject: { action: 'validate_capabilities' } },
         updater: { tool: 'diagnostics_extra', inject: { action: 'updater_check' } },
         sql: { tool: 'diagnostics_extra', inject: { action: 'sql_audit' } },
         bundle_audit: { tool: '__bundle_audit__' },
         telemetry: { tool: 'diagnostics_extra', inject: { action: 'telemetry' } },
         diff_save: { tool: 'dev_accelerator', inject: { action: 'screenshot_save_baseline' } },
         diff_baseline: { tool: 'dev_accelerator', inject: { action: 'screenshot_diff' } },
         diff_png: { tool: 'diagnostics_extra', inject: { action: 'pixel_diff_png' } },
         pr_packet: { tool: 'dev_accelerator', inject: { action: 'pr_proof_packet' } },
         lab: { tool: 'dev_lab' },
         trace: { tool: 'advanced_debug', inject: { domain: 'trace' } },
         comments: { tool: 'advanced_debug', inject: { domain: 'comments' } },
         heal: { tool: 'advanced_debug', inject: { domain: 'heal_selector', action: 'find' } },
      },
      { title: 'Tauri Diagnostics & Workflows', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      'bundle'
   ),
];

export const CONSOLIDATED_TOOL_MAP = new Map(CONSOLIDATED_TOOLS.map((t) => { return [ t.name, t ]; }));

export async function dispatchConsolidatedTool(
   def: ConsolidatedToolDef,
   rawArgs: unknown,
   guards: { noJsEval?: boolean; readOnly?: boolean }
): Promise<ToolResult> {
   const parsed = BaseSchema.parse(rawArgs ?? {});

   const op = parsed.op || def.defaultOp || '';

   const route = def.routes[op];

   if (!route) {
      throw new Error(`Unknown op "${op}" for ${def.name}. Available: ${Object.keys(def.routes).join(', ')}`);
   }

   if (route.tool === '__bundle_audit__') {
      const p = parsed.params || {};

      return await runBundleAudit(String(p.projectDir || process.cwd()));
   }
   if (route.tool === '__a11y_audit__') {
      const p = parsed.params || {};

      return await runA11yAudit(
         typeof p.windowId === 'string' ? p.windowId : undefined,
         typeof p.appIdentifier === 'string' || typeof p.appIdentifier === 'number' ? p.appIdentifier : undefined
      );
   }
   if (route.tool === '__mobile_bridge__') {
      const p = parsed.params || {};

      if (guards.readOnly && (p.mobileAction === 'adb_clear_data' || p.mobileAction === 'adb_reverse')) {
         throw new Error(`Mobile action "${String(p.mobileAction)}" is blocked in --read-only mode`);
      }
      return await runMobileBridge({
         mobileAction: (p.mobileAction as 'adb_reverse' | 'adb_clear_data' | 'adb_devices' | 'ios_list') || 'adb_devices',
         packageId: typeof p.packageId === 'string' ? p.packageId : undefined,
         port: typeof p.port === 'number' ? p.port : 9223,
      });
   }

   // Progressive schema retrieval (mcp-compressor pattern)
   if (route.tool === '__get_tool_schema__') {
      const targetName = String((parsed.params || {}).name || '');

      const found = TOOL_MAP.get(targetName);

      if (!found) {
         return JSON.stringify({ error: `Tool not found: ${targetName}`, available: Array.from(TOOL_MAP.keys()) });
      }
      return JSON.stringify({
         name: found.name,
         description: found.description,
         inputSchema: zodToJsonSchema(found.schema),
      });
   }

   const target = TOOL_MAP.get(route.tool);

   if (!target) {
      throw new Error(`Internal routing error: missing tool "${route.tool}"`);
   }
   if (guards.noJsEval && target.name === 'webview_execute_js') {
      throw new Error('webview_execute_js is disabled because server is running with --no-js-eval');
   }
   if (guards.readOnly && target.annotations && target.annotations.readOnlyHint === false) {
      throw new Error(`Operation "${def.name}(${op})" -> "${target.name}" is blocked in --read-only mode`);
   }

   const rawParams = { ...(parsed.params || {}) };

   const fields = Array.isArray(rawParams.fields) ? rawParams.fields.map(String) : null;

   if (fields && route.tool !== 'webview_interact') {
      delete rawParams.fields;
   }

   const mergedArgs = { ...rawParams, ...(route.inject || {}) };

   const result = await target.handler(mergedArgs);

   if (fields && typeof result === 'string' && route.tool !== 'webview_interact') {
      return projectJsonFields(result, fields);
   }
   return result;
}
