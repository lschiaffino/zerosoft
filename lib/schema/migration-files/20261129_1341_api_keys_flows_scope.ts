import type { Migration } from '../migrations';

/**
 * Nuevo scope `flows:run` (API v1 de Flow). Las keys con acceso al MCP guardan
 * la lista explícita de scopes (lib/api-auth.ts createApiKey) y el MCP pide
 * "todos" para las apps sin scope propio (lib/mcp/caller.ts): una key que
 * tenía todos los scopes hasta hoy recibe el nuevo, así no pierde Flow, Rec,
 * Agents ni Robots en el MCP. Las keys con '*' ya lo tienen. Idempotente.
 */
const BEFORE = [
  'crm:read', 'crm:write', 'links:read', 'links:write', 'cal:read', 'cal:write', 'agents:run', 'robots:run',
  'chat:read', 'chat:write', 'groups:read', 'groups:write', 'voice:read', 'voice:write', 'track:read', 'track:write',
  'docs:read', 'docs:write', 'talk:read', 'talk:write', 'boards:read', 'boards:write', 'design:read', 'shop:read',
  'shop:write', 'hiring:read', 'sign:read', 'analytics:read', 'analytics:write', 'bi:read', 'bi:write', 'social:read',
  'social:write', 'people:read', 'books:read', 'books:write', 'forms:read', 'send:read', 'calls:read', 'calls:write',
  'notes:read', 'notes:write',
];

export default {
  id: '20261129_1341_api_keys_flows_scope',
  up: async (c) => {
    const has = BEFORE.map(() => "(' ' || scopes || ' ') LIKE ?").join(' AND ');
    await c.execute({
      sql: `UPDATE api_keys SET scopes = scopes || ' flows:run'
            WHERE scopes IS NOT NULL AND scopes <> '*' AND (' ' || scopes || ' ') NOT LIKE '% flows:run %' AND ${has}`,
      args: BEFORE.map((s) => `% ${s} %`),
    });
  },
} satisfies Migration;
