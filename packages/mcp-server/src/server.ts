import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
   CallToolRequestSchema,
   ListToolsRequestSchema,
   ListPromptsRequestSchema,
   GetPromptRequestSchema,
   ListResourcesRequestSchema,
   ReadResourceRequestSchema,
   SubscribeRequestSchema,
   UnsubscribeRequestSchema,
   GetTaskRequestSchema,
   ListTasksRequestSchema,
   CancelTaskRequestSchema,
   GetTaskPayloadRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { zodToJsonSchema } from 'zod-to-json-schema';

import { TOOLS, TOOL_MAP, ToolResult, ToolContent, ToolsetName } from './tools-registry.js';
import { CONSOLIDATED_TOOLS, CONSOLIDATED_TOOL_MAP, dispatchConsolidatedTool } from './consolidated-tools.js';
import { PROMPTS, PROMPT_MAP } from './prompts-registry.js';
import {
   STATIC_RESOURCES,
   readResourceByUri,
   ResourceSubscriptionManager,
   createResourceLink,
} from './resources-registry.js';
import { globalTaskManager } from './tasks-manager.js';
import { maybeEncodeJsonAsToon, compactJsonText } from './toon.js';
import { createMcpLogger } from './logger.js';
import { closeBridgeSocketsForShutdown } from './driver/plugin-client.js';

/* eslint-disable no-process-exit */

const serverLogger = createMcpLogger('SERVER');

const SHUTDOWN_TIMEOUT_MS = 1000;
const RESOURCE_LINK_THRESHOLD_CHARS = 12000;

function exitAfterClosingBridgeSockets(): void {
   const exit = (): never => { return process.exit(0); };

   // A bridge that never acknowledges Close must not keep the stdio process alive.
   setTimeout(exit, SHUTDOWN_TIMEOUT_MS).unref();
   closeBridgeSocketsForShutdown().then(exit, exit);
}

export interface McpServerInfo {
   name: string;
   version: string;
   slim?: boolean;
   readOnly?: boolean;
   noJsEval?: boolean;
   legacyTools?: boolean;
   outputFormat?: 'json' | 'toon';
   compact?: boolean;
}

export interface CliToolDefinition {
   name: string;
   description: string;
   inputSchema: Record<string, unknown>;
}

export function getCliToolDefinitions(): CliToolDefinition[] {
   return TOOLS.map((tool) => {
      return {
         name: tool.name,
         description: tool.description,
         inputSchema: zodToJsonSchema(tool.schema) as Record<string, unknown>,
      };
   });
}

function toolResultToContent(
   toolName: string,
   result: ToolResult,
   outputFormat: 'json' | 'toon' = 'json',
   compact = false
): Array<{ type: string; text?: string; data?: string; mimeType?: string; uri?: string; name?: string; description?: string }> {
   const wrapLargeText = (rawText: string): Array<{
      type: string; text?: string; uri?: string; name?: string; mimeType?: string; description?: string;
   }> => {
      const compacted = compact ? compactJsonText(rawText) : rawText;

      const text = outputFormat === 'toon' ? maybeEncodeJsonAsToon(compacted) : compacted;

      if (text.length > RESOURCE_LINK_THRESHOLD_CHARS) {
         const link = createResourceLink(`${toolName}-output`, text);

         return [
            { type: 'text', text: text.slice(0, 1200) + `\n\n...[truncated; full output (${text.length} chars) linked below]` },
            link,
         ];
      }
      return [ { type: 'text', text } ];
   };

   if (typeof result === 'string') {
      return wrapLargeText(result);
   }

   if (Array.isArray(result)) {
      return result.flatMap((item) => { return item.type === 'text' ? wrapLargeText(item.text) : [ contentToMcp(item) ]; });
   }

   return result.type === 'text' ? wrapLargeText(result.text) : [ contentToMcp(result) ];
}

function contentToMcp(content: ToolContent): { type: string; text?: string; data?: string; mimeType?: string } {
   if (content.type === 'text') {
      return { type: 'text', text: content.text };
   }

   return { type: 'image', data: content.data, mimeType: content.mimeType };
}

function tryParseStructured(result: ToolResult): Record<string, unknown> | undefined {
   if (typeof result !== 'string') {
      return undefined;
   }
   try {
      const parsed: unknown = JSON.parse(result);

      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
         return parsed as Record<string, unknown>;
      }
   } catch{
      // Not JSON; skip structuredContent
   }
   return undefined;
}

export function createMcpServer(info: McpServerInfo): Server {
   const enabledToolsets = new Set<ToolsetName>(
      info.slim
         ? [ 'core' ]
         : [ 'core', 'network', 'storage', 'hooks', 'native', 'diagnostics', 'tasks' ]
   );

   const server = new Server(
      {
         name: info.name,
         version: info.version,
      },
      {
         capabilities: {
            tools: { listChanged: true },
            prompts: {},
            resources: { subscribe: true, listChanged: true },
            tasks: { list: {}, cancel: {} },
         },
      }
   );

   const subscriptions = new ResourceSubscriptionManager(server);

   globalTaskManager.attachServer(server);

   const shutdown = (): void => {
      subscriptions.stop();
      exitAfterClosingBridgeSockets();
   };

   server.onerror = (error) => {
      const message = error instanceof Error ? error.message : String(error);

      if (message.includes('broken pipe') || message.includes('EPIPE')) {
         shutdown();
         return;
      }

      serverLogger.error(message);
   };

   server.onclose = shutdown;

   // Tools (12 consolidated domain tools by default; --legacy-tools exposes all 33)
   server.setRequestHandler(ListToolsRequestSchema, async () => {
      if (!info.legacyTools) {
         return {
            tools: CONSOLIDATED_TOOLS.map((tool) => {
               return {
                  name: tool.name,
                  description: tool.description,
                  inputSchema: zodToJsonSchema(tool.schema) as Record<string, unknown>,
                  annotations: tool.annotations,
               };
            }),
         };
      }

      const visible = TOOLS.filter((tool) => {
         return enabledToolsets.has(tool.toolset ?? 'core');
      });

      return {
         tools: visible.map((tool) => {
            const def: Record<string, unknown> = {
               name: tool.name,
               description: tool.description,
               inputSchema: zodToJsonSchema(tool.schema) as Record<string, unknown>,
               annotations: tool.annotations,
            };

            if (tool.outputSchema) {
               def.outputSchema = zodToJsonSchema(tool.outputSchema) as Record<string, unknown>;
            }
            if (tool._meta) {
               def._meta = tool._meta;
            }
            return def;
         }),
      };
   });

   server.setRequestHandler(CallToolRequestSchema, async (request) => {
      try {
         const consolidated = CONSOLIDATED_TOOL_MAP.get(request.params.name);

         if (consolidated) {
            const output = await dispatchConsolidatedTool(consolidated, request.params.arguments, {
               noJsEval: info.noJsEval,
               readOnly: info.readOnly,
            });

            return { content: toolResultToContent(consolidated.name, output, info.outputFormat, info.compact) };
         }

         const tool = TOOL_MAP.get(request.params.name);

         if (!tool) {
            throw new Error(`Unknown tool: ${request.params.name}`);
         }

         if (info.noJsEval && tool.name === 'webview_execute_js') {
            throw new Error('webview_execute_js is disabled because server is running with --no-js-eval');
         }

         if (info.readOnly && tool.annotations && tool.annotations.readOnlyHint === false) {
            throw new Error(`Tool "${tool.name}" is blocked because server is running in --read-only mode`);
         }

         const output = await tool.handler(request.params.arguments);

         // Support dynamic toolset activation in --slim mode
         if (tool.name === 'search_tools' && request.params.arguments && typeof request.params.arguments === 'object') {
            const enable = (request.params.arguments as { enableToolset?: ToolsetName }).enableToolset;

            if (enable && !enabledToolsets.has(enable)) {
               enabledToolsets.add(enable);
               server.notification({ method: 'notifications/tools/list_changed' }).catch(() => { /* ignore */ });
            }
         }

         const response: Record<string, unknown> = {
            content: toolResultToContent(tool.name, output, info.outputFormat, info.compact),
         };

         if (tool.outputSchema) {
            const structured = tryParseStructured(output);

            if (structured) {
               response.structuredContent = structured;
            }
         }

         return response;
      } catch(error: unknown) {
         const message = error instanceof Error ? error.message : String(error);

         return {
            content: [ { type: 'text', text: `Error: ${message}` } ],
            isError: true,
         };
      }
   });

   // Resources & Subscriptions (including MCP Apps dashboard widget)
   server.setRequestHandler(ListResourcesRequestSchema, async () => {
      return {
         resources: STATIC_RESOURCES.map((r) => {
            return {
               uri: r.uri,
               name: r.name,
               description: r.description,
               mimeType: r.mimeType,
            };
         }),
      };
   });

   server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
      const result = await readResourceByUri(request.params.uri);

      return {
         contents: [ result ],
      };
   });

   server.setRequestHandler(SubscribeRequestSchema, async (request) => {
      subscriptions.subscribe(request.params.uri);
      return {};
   });

   server.setRequestHandler(UnsubscribeRequestSchema, async (request) => {
      subscriptions.unsubscribe(request.params.uri);
      return {};
   });

   // MCP Tasks (io.modelcontextprotocol/tasks)
   server.setRequestHandler(ListTasksRequestSchema, async () => {
      return {
         tasks: globalTaskManager.listTasks().map((t) => { return globalTaskManager.toProtocolTask(t); }),
      };
   });

   server.setRequestHandler(GetTaskRequestSchema, async (request) => {
      const task = globalTaskManager.getTask(request.params.taskId);

      if (!task) {
         throw new Error(`Task not found: ${request.params.taskId}`);
      }
      return globalTaskManager.toProtocolTask(task);
   });

   server.setRequestHandler(CancelTaskRequestSchema, async (request) => {
      const task = globalTaskManager.cancelTask(request.params.taskId);

      if (!task) {
         throw new Error(`Task not found: ${request.params.taskId}`);
      }
      return globalTaskManager.toProtocolTask(task);
   });

   server.setRequestHandler(GetTaskPayloadRequestSchema, async (request) => {
      const task = globalTaskManager.getTask(request.params.taskId);

      if (!task) {
         throw new Error(`Task not found: ${request.params.taskId}`);
      }
      if (task.status === 'failed') {
         return {
            content: [ { type: 'text', text: `Error: ${task.error || 'Task failed'}` } ],
            isError: true,
         };
      }
      if (Array.isArray(task.result)) {
         return { content: task.result };
      }
      return {
         content: [ { type: 'text', text: JSON.stringify(task.result ?? null) } ],
      };
   });

   // Prompts
   server.setRequestHandler(ListPromptsRequestSchema, async () => {
      return {
         prompts: PROMPTS.map((prompt) => {
            return {
               name: prompt.name,
               description: prompt.description,
               arguments: prompt.arguments,
            };
         }),
      };
   });

   server.setRequestHandler(GetPromptRequestSchema, async (request) => {
      const prompt = PROMPT_MAP.get(request.params.name);

      if (!prompt) {
         throw new Error(`Unknown prompt: ${request.params.name}`);
      }

      const args = (request.params.arguments || {}) as Record<string, string>;

      return {
         description: prompt.description,
         messages: prompt.handler(args),
      };
   });

   return server;
}

export async function startStdioServer(info: McpServerInfo): Promise<void> {
   const transport = new StdioServerTransport(),
         server = createMcpServer(info);

   await server.connect(transport);
   const close = (): void => { server.close().catch(exitAfterClosingBridgeSockets); };

   process.stdin.once('end', close);
   process.once('SIGINT', close);
   process.once('SIGTERM', close);
}
