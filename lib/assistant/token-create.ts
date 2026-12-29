/**
 * Crear el token de una tarjeta del asistente. Es el ÚNICO lugar donde el
 * asistente termina en una credencial, y solo corre desde el clic de la
 * persona en "Crear token" (POST /api/assistant/actions/<id> con
 * decision 'create_token', mismo origen, con su sesión de ese momento).
 *
 * Qué garantiza:
 * - El modelo no participa: lo que se crea sale de lo que la persona dejó en
 *   la tarjeta (nombre, apps, lectura o escritura, vencimiento), nunca de un
 *   tool call. Solo puede achicar las apps que la tarjeta mostró, no sumar.
 * - Las mismas reglas que Ajustes › API: la key actúa como la persona, solo
 *   con scopes de apps que tiene, se guarda su sha256, queda en la lista de
 *   Ajustes para revocarla y en el registro de seguridad (api_key.create).
 * - El valor del token se devuelve una vez, a quien hizo el clic. No se guarda
 *   en la acción, ni en la charla, ni en el registro del asistente: ahí queda
 *   solo el nombre, el prefijo, los permisos y el vencimiento.
 * - Una conexión del MCP no entra (las credenciales se crean en la web).
 */
import { z } from 'zod';
import { createApiKey } from '../api-auth';
import { recordSecurityEvent } from '../account-security';
import { logCalActivity } from '../calendar-activity';
import { delegatedIdentity } from '../mcp/identity';
import { rateLimit } from '../rate-limit';
import { realUserId, type SessionUser } from '../session';
import { cleanLine } from '../workspace';
import { actionView, type ActionView } from './engine';
import { canUseTool, toolCtx } from './registry';
import { audit, claimAction, finishAction, getAction, type AssistantOwner } from './store';
import { allowedTokenResources, tokenResourceLabel, tokenTools, tokenTranslator } from './tools-token';
import { TOKEN_EXPIRY_DAYS, TOKEN_MAX_RESOURCES, TOKEN_NAME_MAX, TOKEN_RESOURCES, TOKEN_TOOL, tokenScopes, type TokenCardChoice } from './token-card';

export type TokenCreateError = 'not_found' | 'not_pending' | 'forbidden' | 'invalid_body' | 'scope_not_allowed' | 'rate_limited' | 'failed';

/** Tokens por persona y hora desde tarjetas (crear de más se hace en Ajustes, a mano). */
export const TOKEN_CREATE_LIMIT = 10;
export const TOKEN_SETTINGS_HREF = '/app/settings/api';

const choiceSchema = z.object({
  name: z.string().trim().min(1).max(TOKEN_NAME_MAX),
  resources: z
    .array(z.enum(TOKEN_RESOURCES as unknown as [string, ...string[]]))
    .min(1)
    .max(TOKEN_MAX_RESOURCES),
  write: z.boolean(),
  expiresDays: z.number().refine((n) => (TOKEN_EXPIRY_DAYS as readonly number[]).includes(n)),
});

/**
 * ¿El pedido viene de una página de este mismo sitio? Un POST de un navegador
 * siempre trae Origin: sin él, o con otro host, no se crea nada (un formulario
 * o un fetch desde otro sitio no puede apretar el botón por la persona).
 */
export function sameOriginRequest(req: Request): boolean {
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return false;
  if (!(req.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) return false;
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (!origin || origin === 'null' || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function createTokenFromCard(opts: {
  user: SessionUser;
  locale: string;
  id: string;
  choice: unknown;
}): Promise<{ action: ActionView; token: string } | { error: TokenCreateError; action?: ActionView }> {
  // Una conexión del MCP (o una key con acceso al MCP) nunca crea credenciales.
  if (delegatedIdentity()) return { error: 'forbidden' };
  const ctx = toolCtx(opts.user, opts.locale);
  const owner: AssistantOwner = { workspaceId: ctx.workspaceId, personId: ctx.personId };
  const action = await getAction(owner, opts.id);
  if (!action || action.tool !== TOKEN_TOOL) return { error: 'not_found' };
  if (action.status !== 'pending') return { error: 'not_pending', action: actionView(action) };

  const parsed = choiceSchema.safeParse(opts.choice);
  if (!parsed.success) return { error: 'invalid_body', action: actionView(action) };
  const choice: TokenCardChoice = { ...parsed.data, name: cleanLine(parsed.data.name, TOKEN_NAME_MAX), resources: [...new Set(parsed.data.resources)] };
  if (!choice.name) return { error: 'invalid_body', action: actionView(action) };

  const denied = async (outcome: string, error: TokenCreateError) => {
    await audit({ owner, conversationId: action.conversation_id, tool: TOKEN_TOOL, kind: 'denied', input: auditInput(choice), outcome });
    return { error, action: actionView(action) };
  };
  // La sesión de ahora: si entre la propuesta y el clic quedó como guest, no crea.
  if (!canUseTool(opts.user, tokenTools[0])) return denied('forbidden', 'forbidden');
  // Solo lo que la tarjeta mostró: desde el navegador se puede sacar una app, no sumar otra.
  const proposed = Array.isArray(action.input.resources) ? (action.input.resources as unknown[]).map(String) : [];
  if (choice.resources.some((r) => !proposed.includes(r))) return denied('resource_not_on_card', 'scope_not_allowed');
  // Y solo apps que la persona tiene hoy (lo mismo que mira Ajustes › API).
  const allowed = await allowedTokenResources(ctx, choice.resources);
  if (!allowed) return denied('forbidden', 'forbidden');
  if (allowed.length < choice.resources.length) return denied('app_not_allowed', 'scope_not_allowed');
  const scopes = tokenScopes(choice.resources, choice.write);
  // Apps que solo tienen ":run" (agentes, robots, flujos): sin "Permitir cambios" no queda nada que dar.
  if (!scopes.length) return denied('no_scopes', 'scope_not_allowed');

  const limit = await rateLimit(`assistant:token-create:${ctx.personId}`, TOKEN_CREATE_LIMIT, 3600);
  if (!limit.ok) return denied('rate_limited', 'rate_limited');

  // Compare-and-set: un doble clic o dos pestañas no crean dos tokens.
  if (!(await claimAction(owner, action.id, 'running'))) {
    return { error: 'not_pending', action: actionView((await getAction(owner, action.id))!) };
  }
  const expiresAt = new Date(Date.now() + choice.expiresDays * 86_400_000).toISOString();
  let created: { id: string; key: string };
  try {
    // Nunca con acceso al MCP: eso se elige a propósito en Ajustes.
    created = await createApiKey(opts.user.id, choice.name, realUserId(opts.user), scopes, false, expiresAt);
  } catch {
    await finishAction(action.id, 'failed', { ok: false, error: 'failed' });
    await audit({ owner, conversationId: action.conversation_id, tool: TOKEN_TOOL, kind: 'execute', input: auditInput(choice), outcome: 'failed' });
    return { error: 'failed', action: actionView((await getAction(owner, action.id))!) };
  }
  const prefix = created.key.slice(0, 10);
  const t = tokenTranslator(opts.locale);
  // Lo que queda guardado y lo único que después lee el modelo: nombre, prefijo, permisos y vencimiento.
  await finishAction(action.id, 'done', {
    ok: true,
    message: t(choice.write ? 'createdWrite' : 'createdRead', {
      name: choice.name,
      prefix,
      apps: choice.resources.map(tokenResourceLabel).join(', '),
      date: expiresAt.slice(0, 10),
    }),
    href: TOKEN_SETTINGS_HREF,
  });
  await recordSecurityEvent({
    userId: realUserId(opts.user),
    teamId: opts.user.workspace?.id ?? null,
    action: 'api_key.create',
    target: choice.name,
    meta: { id: created.id, scopes, mcp: false, expires_at: expiresAt, via: 'assistant' },
  });
  if (scopes.some((s) => s.startsWith('cal:'))) {
    await logCalActivity(opts.user.id, realUserId(opts.user), 'api.key_created', { type: 'api_key', id: created.id, summary: choice.name });
  }
  await audit({ owner, conversationId: action.conversation_id, tool: TOKEN_TOOL, kind: 'execute', input: auditInput(choice), outcome: `done: key ${created.id} (${prefix}…)` });
  return { action: actionView((await getAction(owner, action.id))!), token: created.key };
}

function auditInput(choice: TokenCardChoice): Record<string, unknown> {
  return { name: choice.name, resources: choice.resources, write: choice.write, expiresDays: choice.expiresDays };
}
