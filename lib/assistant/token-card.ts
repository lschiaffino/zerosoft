/**
 * La tarjeta "Nuevo token de API" del asistente (puro: lo usan el servidor y la
 * tarjeta en el navegador).
 *
 * El modelo solo PROPONE un token (nombre, apps, vencimiento) con
 * propose_api_token. El token se crea recién cuando la persona aprieta "Crear
 * token" en la tarjeta, y el valor viaja del servidor a esa tarjeta y a ningún
 * otro lado: no se guarda en la charla, ni en la acción, ni en el registro, ni
 * vuelve al modelo (lib/assistant/token-create.ts).
 */
import { API_SCOPES, isApiScope, SCOPE_APP, type ApiScope } from '../api-scopes';

export const TOKEN_TOOL = 'propose_api_token';

/** Recursos de la API que puede pedir una tarjeta (el prefijo de los scopes: 'inbox', 'crm', 'groups'…). */
export const TOKEN_RESOURCES: readonly string[] = [...new Set(API_SCOPES.map((s) => s.split(':')[0]))];

/** Vencimientos que ofrece la tarjeta, en días. Siempre vence: uno sin vencimiento se crea en Ajustes. */
export const TOKEN_EXPIRY_DAYS = [7, 30, 90, 365] as const;
export const TOKEN_DEFAULT_EXPIRY_DAYS = 90;
export const TOKEN_NAME_MAX = 80;
/** Cuántas apps entran en una tarjeta: un token para "todo" se crea en Ajustes, a propósito. */
export const TOKEN_MAX_RESOURCES = 6;

export function isTokenResource(v: unknown): v is string {
  return typeof v === 'string' && TOKEN_RESOURCES.includes(v);
}

export function tokenExpiryDays(v: unknown): number {
  return (TOKEN_EXPIRY_DAYS as readonly number[]).includes(Number(v)) ? Number(v) : TOKEN_DEFAULT_EXPIRY_DAYS;
}

/**
 * Scopes de un token de la tarjeta. Solo lectura si `write` no está: los
 * `:write` y los `:run` (correr agentes, robots o flujos) piden tildar
 * "Permitir cambios". Nunca da acceso al MCP ni a apps que no se pidieron.
 */
export function tokenScopes(resources: readonly string[], write: boolean): ApiScope[] {
  const wanted = new Set<string>();
  for (const r of resources) {
    if (!isTokenResource(r)) continue;
    wanted.add(`${r}:read`);
    if (write) {
      wanted.add(`${r}:write`);
      wanted.add(`${r}:run`);
    }
  }
  return API_SCOPES.filter((s) => wanted.has(s) && isApiScope(s));
}

/** App del producto de un recurso de la API ('links' → 'link', 'boards' → 'board'). */
export function tokenResourceApp(resource: string): string {
  return SCOPE_APP[resource] ?? resource;
}

/** Lo que la tarjeta necesita para dibujarse (va en ActionView.token; nunca lleva el token). */
export interface TokenCardView {
  name: string;
  resources: string[];
  expiresDays: number;
  /** La charla leyó contenido de otros (mensajes, archivos, páginas) antes de la propuesta. */
  warn: boolean;
}

/** Lo que manda la tarjeta al crear. */
export interface TokenCardChoice {
  name: string;
  resources: string[];
  write: boolean;
  expiresDays: number;
}

/**
 * Herramientas que solo devuelven datos del propio producto (el catálogo, la
 * ayuda, los pedidos de la persona). Cualquier otra trae contenido escrito por
 * otros (un chat, un registro, un archivo, el plan de una tarjeta con nombres
 * de terceros) y marca el turno (ver engine.ts → taint).
 */
export const TRUSTED_TOOLS: ReadonlySet<string> = new Set([
  'find_features',
  'find_operations',
  'get_operation',
  'my_feature_requests',
  'request_feature',
  'report_problem',
  // No leen nada: la propia propuesta del token y la tarjeta que pide permiso para leer chats.
  TOKEN_TOOL,
  'grant_chat_access',
]);

/** ¿Esta herramienta, al correr, mete en el turno contenido escrito por otros? */
export function toolReadsUntrusted(name: string): boolean {
  return !TRUSTED_TOOLS.has(name);
}

/** Estado del turno que mira propose_api_token (lo lleva el motor en ToolCtx.taint). */
export interface TurnTaint {
  /** En este turno ya corrió una herramienta que trae contenido de otros. */
  turn: boolean;
  /** La charla trae contenido de otros de antes (herramientas, adjuntos, texto seleccionado). */
  chat: boolean;
}
