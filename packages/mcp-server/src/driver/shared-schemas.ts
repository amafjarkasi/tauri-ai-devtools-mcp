import { z } from 'zod';

/**
 * Shared Zod field definitions to avoid duplicating verbose schema metadata across tools.
 */
export const WindowIdField = z.string().optional().describe('Window label (default: "main")');

export const AppIdentifierField = z.union([ z.string(), z.number() ]).optional()
   .describe('App port or bundle ID');

export const SelectorStrategyField = z.enum([ 'css', 'xpath', 'text' ]).default('css')
   .describe('Selector strategy: css, xpath, or text');

export const BaseTargetSchema = z.object({
   windowId: WindowIdField,
   appIdentifier: AppIdentifierField,
});
