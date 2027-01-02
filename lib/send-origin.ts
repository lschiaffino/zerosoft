/**
 * Desde dónde sale un mensaje o una reacción propia: la app, la API (con qué key), el MCP, el asistente, un
 * programado, o el teléfono / otro dispositivo. Lo usan los webhooks de "enviado" (lib/inbox/webhooks.ts, los
 * groups.message.sent de Lines) para que un bot reconozca lo suyo y no se conteste a sí mismo.
 *
 * Es solo un AsyncLocalStorage en memoria: ningún header ni parámetro lo prende desde afuera. Lo entran
 * requireApiUser (lib/api-auth.ts), lib/mcp/invoke.ts y los programados (lib/inbox/send.ts).
 */
import { AsyncLocalStorage } from 'node:async_hooks';

export type SentVia = 'app' | 'api' | 'mcp' | 'assistant' | 'scheduled' | 'phone' | 'device';
export const SENT_VIA: readonly SentVia[] = ['app', 'api', 'mcp', 'assistant', 'scheduled', 'phone', 'device'];

export interface SendOrigin {
  via: SentVia;
  /** La credencial que mandó: el id de la API key, o "grant:<id>" para una conexión OAuth del MCP. */
  key?: string;
  /** Nombre del cliente del MCP (lo que puso al conectarse). */
  client?: string;
}

const store = new AsyncLocalStorage<SendOrigin>();

export function runWithSendOrigin<T>(origin: SendOrigin, fn: () => Promise<T>): Promise<T> {
  return store.run(origin, fn);
}

/**
 * Para requireApiUser: tiene que correr antes de su primer await, así lo que sigue en la ruta (que espera a
 * requireApiUser) ve el mismo objeto. Si ya hay uno (MCP, lote) lo devuelve tal cual. La key se completa después
 * de validarla, sobre el mismo objeto.
 */
export function enterApiSendOrigin(): SendOrigin {
  const cur = store.getStore();
  if (cur) return cur;
  const origin: SendOrigin = { via: 'api' };
  store.enterWith(origin);
  return origin;
}

/** El origen de lo que se está mandando ahora; sin nada, la app. */
export function currentSendOrigin(): SendOrigin {
  return store.getStore() ?? { via: 'app' };
}

/** La key de una credencial del MCP: la API key si la hay, si no la conexión OAuth. */
export function mcpCredentialKey(c: { apiKeyId: string | null; grantId: string | null }): string | undefined {
  return c.apiKeyId ?? (c.grantId ? `grant:${c.grantId}` : undefined);
}
