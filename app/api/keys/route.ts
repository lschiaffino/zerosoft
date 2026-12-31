import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, isWorkspaceAdmin, realUserId } from '@/lib/session';
import { createApiKey, listApiKeys, personAppAccess } from '@/lib/api-auth';
import { API_SCOPES, OPT_IN_SCOPES, scopesForApps } from '@/lib/api-scopes';
import { delegatedIdentity } from '@/lib/mcp/identity';
import { logCalActivity } from '@/lib/calendar-activity';
import { recordSecurityEvent } from '@/lib/account-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Por el MCP (una conexión OAuth o una API key) también se manejan las keys, con estos límites:
 * - solo las de la persona que conectó, aunque sea admin (un agente no ve ni revoca las de otros);
 * - nunca con scopes del Inbox: la bandeja es personal y una key así solo la crea su dueña en Ajustes › API, con su
 *   sesión (si no, una conexión de terceros podría llevarse los mensajes con una key nueva);
 * - nunca más que la conexión: con una API key, solo scopes que esa key ya tiene;
 * - siempre vence (30 días por defecto, 90 como mucho) y queda en el registro de seguridad como creada por el MCP.
 */
const MCP_MAX_DAYS = 90;
const MCP_DEFAULT_DAYS = 30;

const createSchema = z.object({
  name: z.string().min(1).max(80),
  /** Sin scopes = todos (compatibilidad con clientes anteriores). */
  scopes: z.array(z.enum(API_SCOPES)).min(1).max(API_SCOPES.length).optional(),
  /** Puede usar el MCP unificado. Es explícito: sin esto la key sigue solo con la API v1. */
  mcp: z.boolean().optional(),
  /** Días hasta que vence (como mucho 90). Sin esto no vence, salvo por el MCP: ahí vence siempre, a los 30 días por defecto. */
  expiresInDays: z.number().int().min(1).max(MCP_MAX_DAYS).optional(),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  // Admins ven todas las keys del workspace; un member solo las suyas. Por el MCP, siempre solo las propias.
  const onlyMine = isWorkspaceAdmin(user) && !delegatedIdentity() ? undefined : realUserId(user);
  return NextResponse.json({ keys: await listApiKeys(user.id, onlyMine) });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const body: unknown = await req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'bad_request' }, { status: 400 });

  // Acceso por app: una key no puede tener scopes de apps que su creador no tiene.
  const access = await personAppAccess(user.id, realUserId(user));
  if (!access) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const delegated = delegatedIdentity();
  // Por el MCP: sin Inbox, y nunca más de lo que ya tiene la conexión.
  const ceiling = delegated ? API_SCOPES.filter((s) => !OPT_IN_SCOPES.includes(s) && (!delegated.apiScopes || delegated.apiScopes.includes(s))) : API_SCOPES;
  if (delegated && parsed.data.scopes?.some((s) => OPT_IN_SCOPES.includes(s))) {
    return NextResponse.json(
      { error: 'inbox_scope_web_only', message: 'Keys with Inbox access are created only by their owner, in zerosoft: Settings › API.', where: '/app/settings/api' },
      { status: 403 },
    );
  }
  const requested = parsed.data.scopes ?? [...ceiling];
  const allowed = scopesForApps(requested, access.apps).filter((s) => ceiling.includes(s));
  if (parsed.data.scopes && allowed.length < requested.length) {
    return NextResponse.json({ error: 'scope_not_allowed', allowed }, { status: 403 });
  }
  if (!allowed.length) return NextResponse.json({ error: 'scope_not_allowed', allowed }, { status: 403 });
  const days = parsed.data.expiresInDays ?? (delegated ? MCP_DEFAULT_DAYS : null);
  const expiresAt = days ? new Date(Date.now() + days * 86_400_000).toISOString() : null;
  // The full key is returned only in this response; we store its sha256.
  const { id, key, scopes } = await createApiKey(
    user.id,
    parsed.data.name.trim(),
    realUserId(user),
    !delegated && allowed.length === API_SCOPES.length ? '*' : allowed,
    parsed.data.mcp === true,
    expiresAt,
  );
  await recordSecurityEvent({
    userId: realUserId(user),
    teamId: user.workspace?.id ?? null,
    action: 'api_key.create',
    target: parsed.data.name.trim(),
    meta: { id, scopes: !delegated && allowed.length === API_SCOPES.length ? '*' : allowed, mcp: parsed.data.mcp === true, ...(delegated ? { via: 'mcp', expiresAt } : {}) },
  });
  // Keys que pueden usar Cal (API v1 y servidor MCP): quedan en su registro de actividad.
  const calScopes = parsed.data.scopes === undefined || parsed.data.scopes.some((s) => s.startsWith('cal:'));
  if (calScopes) await logCalActivity(user.id, realUserId(user), 'api.key_created', { type: 'api_key', id, summary: parsed.data.name.trim() });
  return NextResponse.json({ id, key, scopes, mcp: parsed.data.mcp === true, expiresAt }, { status: 201 });
}
