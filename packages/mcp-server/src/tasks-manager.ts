import { randomUUID } from 'node:crypto';
import type { Server } from '@modelcontextprotocol/sdk/server/index.js';

export type TaskStatus = 'working' | 'input_required' | 'completed' | 'failed' | 'cancelled';

export interface ManagedTask {
   taskId: string;
   status: TaskStatus;
   statusMessage: string;
   createdAt: string;
   lastUpdatedAt: string;
   ttl: number;
   pollInterval: number;
   label: string;
   result?: unknown;
   error?: string;
   cancelFn?: () => void;
}

const DEFAULT_TTL_MS = 10 * 60 * 1000;
const DEFAULT_POLL_MS = 1000;

export class TaskManager {
   private tasks = new Map<string, ManagedTask>();
   private server: Server | null = null;

   attachServer(server: Server): void {
      this.server = server;
   }

   createTask(label: string, runner: (signal: { cancelled: boolean }) => Promise<unknown>, onCancel?: () => void): ManagedTask {
      const now = new Date().toISOString();

      const taskId = `task_${randomUUID().slice(0, 12)}`;

      const signal = { cancelled: false };

      const task: ManagedTask = {
         taskId,
         status: 'working',
         statusMessage: `Started: ${label}`,
         createdAt: now,
         lastUpdatedAt: now,
         ttl: DEFAULT_TTL_MS,
         pollInterval: DEFAULT_POLL_MS,
         label,
         cancelFn: () => {
            signal.cancelled = true;
            onCancel?.();
         },
      };

      this.tasks.set(taskId, task);
      this.emitStatus(task);

      runner(signal)
         .then((result) => {
            if (signal.cancelled || task.status === 'cancelled') {
               return;
            }
            task.status = 'completed';
            task.statusMessage = `Completed: ${label}`;
            task.result = result;
            task.lastUpdatedAt = new Date().toISOString();
            this.emitStatus(task);
         })
         .catch((err: unknown) => {
            if (signal.cancelled || task.status === 'cancelled') {
               return;
            }
            task.status = 'failed';
            task.error = err instanceof Error ? err.message : String(err);
            task.statusMessage = `Failed: ${task.error}`;
            task.lastUpdatedAt = new Date().toISOString();
            this.emitStatus(task);
         });

      return task;
   }

   getTask(taskId: string): ManagedTask | undefined {
      return this.tasks.get(taskId);
   }

   listTasks(): ManagedTask[] {
      return Array.from(this.tasks.values()).sort((a, b) => { return b.createdAt.localeCompare(a.createdAt); });
   }

   cancelTask(taskId: string): ManagedTask | undefined {
      const task = this.tasks.get(taskId);

      if (!task) {
         return undefined;
      }
      if (task.status === 'working' || task.status === 'input_required') {
         task.cancelFn?.();
         task.status = 'cancelled';
         task.statusMessage = `Cancelled: ${task.label}`;
         task.lastUpdatedAt = new Date().toISOString();
         this.emitStatus(task);
      }
      return task;
   }

   toProtocolTask(task: ManagedTask): {
      taskId: string;
      status: TaskStatus;
      statusMessage: string;
      createdAt: string;
      lastUpdatedAt: string;
      ttl: number;
      pollInterval: number;
   } {
      return {
         taskId: task.taskId,
         status: task.status,
         statusMessage: task.statusMessage,
         createdAt: task.createdAt,
         lastUpdatedAt: task.lastUpdatedAt,
         ttl: task.ttl,
         pollInterval: task.pollInterval,
      };
   }

   private emitStatus(task: ManagedTask): void {
      if (!this.server) {
         return;
      }
      this.server.notification({
         method: 'notifications/tasks/status',
         params: this.toProtocolTask(task),
      }).catch(() => { /* ignore if client does not support task notifications */ });
   }
}

export const globalTaskManager = new TaskManager();
