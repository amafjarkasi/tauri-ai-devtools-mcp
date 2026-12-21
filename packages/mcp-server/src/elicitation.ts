import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import type { ElicitRequestFormParams } from '@modelcontextprotocol/sdk/types.js';

export interface ElicitationOutcome {
   action: 'accept' | 'decline' | 'cancel' | 'unsupported';
   content?: Record<string, unknown>;
   message?: string;
}

/**
 * Requests structured user input from an MCP client via elicitation when supported.
 * Falls back cleanly with action: "unsupported" on clients without elicitation capability.
 */
export async function requestUserElicitation(
   server: Server,
   message: string,
   properties: ElicitRequestFormParams['requestedSchema']['properties'],
   required?: string[]
): Promise<ElicitationOutcome> {
   const clientCaps = server.getClientCapabilities();

   if (!clientCaps?.elicitation) {
      return {
         action: 'unsupported',
         message: `Client does not advertise elicitation capability. Prompt user directly: ${message}`,
      };
   }

   try {
      const result = await server.elicitInput({
         message,
         requestedSchema: {
            type: 'object',
            properties,
            required,
         },
      });

      return {
         action: result.action,
         content: result.content as Record<string, unknown> | undefined,
      };
   } catch(error: unknown) {
      return {
         action: 'unsupported',
         message: error instanceof Error ? error.message : String(error),
      };
   }
}
