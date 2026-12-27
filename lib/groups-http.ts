/**
 * Groups: helpers de las rutas API (app/api/groups/**). Errores como
 * { error: '<code>' }; la UI los traduce con groups.errors.*.
 */
import { NextResponse } from 'next/server';
import { AiError } from './ai';
import { getCurrentUser, type SessionUser } from './session';
import { roleAtLeast } from './teams';
import { can } from './permissions';
import { limitWrites } from './write-limit';
import { GroupsError, getNumberRow, type NumberRow } from './groups';
import { canManageNumber, numberManager, type NumberManager } from './groups-number-perms';
import { ProviderError } from './groups-provider';
import { canSeeChat, canSeeNumber, groupsViewer, type GroupsViewer } from './groups-access';
import { HubspotError } from './groups-hubspot';

export function groupsError(status: number, error: string): NextResponse {
  return NextResponse.json({ error }, { status });
}

export interface GroupsSession {
  user: SessionUser;
  /** Dueño del workspace (donde viven los datos). */
  ws: string;
  /** Persona real logueada. */
  me: string;
  isAdmin: boolean;
  /**
   * Admin de Lines: admin del workspace o member con `lines.admin`. Abre solo los ajustes de Lines que no
   * salen de Lines (las rutas lo piden con `{ linesAdmin: true }`); el resto sigue con `{ admin: true }`.
   */
  linesAdmin: boolean;
  /** Qué líneas puede agregar y administrar (lib/groups-number-perms.ts). */
  manager: NumberManager;
}

/** Quién mira en este request (acceso por etiqueta y teléfonos ocultos). */
export async function sessionViewer(s: GroupsSession): Promise<GroupsViewer> {
  return groupsViewer(s.ws, s.me, s.user.role);
}

/** Un admin le apagó la IA de Lines a quien pide (Ajustes › Acceso): 403 ai_blocked. Si no, null. */
export function aiBlocked(viewer: GroupsViewer): NextResponse | null {
  return viewer.noAi ? groupsError(403, 'ai_blocked') : null;
}

/** 404 si el chat no existe o la persona no lo puede ver (acceso por etiqueta). */
export async function chatGuard(s: GroupsSession, chatId: string): Promise<{ viewer: GroupsViewer } | NextResponse> {
  const viewer = await sessionViewer(s);
  if (!(await canSeeChat(viewer, chatId))) return groupsError(404, 'not_found');
  return { viewer };
}

/** 404 si la línea no existe o la persona no la puede ver (líneas restringidas). */
export async function lineGuard(s: GroupsSession, numberId: string): Promise<{ viewer: GroupsViewer } | NextResponse> {
  const viewer = await sessionViewer(s);
  if (!(await canSeeNumber(viewer, numberId))) return groupsError(404, 'not_found');
  return { viewer };
}

/** Sesión o respuesta 401. `write` aplica el rate limit de escrituras. */
export async function groupsSession(opts: { write?: boolean; admin?: boolean; linesAdmin?: boolean } = {}): Promise<GroupsSession | NextResponse> {
  const user = await getCurrentUser();
  if (!user) return groupsError(401, 'unauthorized');
  const me = user.actingUser?.id ?? user.id;
  const isAdmin = roleAtLeast(user.role, 'admin');
  const linesAdmin = isAdmin || can(user, 'lines.admin');
  if (opts.admin && !isAdmin) return groupsError(403, 'forbidden');
  if (opts.linesAdmin && !linesAdmin) return groupsError(403, 'forbidden');
  if (opts.write) {
    const limited = await limitWrites('groups', me);
    if (limited) return limited;
  }
  return { user, ws: user.id, me, isAdmin, linesAdmin, manager: numberManager(user) };
}

/**
 * Lo que hace un admin de Lines por capacidad (no admin del workspace) queda en
 * el registro de Miembros, con `via: 'capability'`. Lo de los admins sigue como antes.
 */
export async function auditLinesAdmin(s: GroupsSession, what: string, detail: Record<string, unknown> = {}): Promise<void> {
  if (s.isAdmin) return;
  const team = s.user.workspace;
  // Falla cerrado: sin poder registrarlo, lo que hace un admin de Lines no corre (la ruta responde 500).
  if (!team) throw new Error('lines_admin_audit');
  const { recordAudit } = await import('./workspace-admin');
  await recordAudit({ teamId: team.id, actorId: s.me, targetLabel: 'Lines', action: 'lines.admin', after: { what, ...detail, via: 'capability' } });
}

/**
 * Para administrar una línea (conectar, editar, desconectar, borrar): la fila
 * si quien pide puede, o la respuesta. Sin permiso para administrar líneas,
 * 403; una línea que no existe o que no ve, 404; una que ve pero no es suya, 403.
 */
export async function numberGuard(s: GroupsSession, id: string): Promise<NumberRow | NextResponse> {
  if (!s.manager.canAdd) return groupsError(403, 'forbidden');
  const row = await getNumberRow(s.ws, id);
  if (!row) return groupsError(404, 'not_found');
  if (s.manager.isAdmin) return row;
  if (!(await canSeeNumber(await sessionViewer(s), id))) return groupsError(404, 'not_found');
  return canManageNumber(s.manager, row) ? row : groupsError(403, 'forbidden');
}

/** Error conocido → respuesta. Lo desconocido se loguea sin detalles y es 500. */
export function handleGroupsError(err: unknown): NextResponse {
  if (err instanceof GroupsError) return groupsError(err.status, err.code);
  if (err instanceof ProviderError) return groupsError(502, err.code);
  if (err instanceof HubspotError) return groupsError(err.status, err.code);
  if (err instanceof AiError) return groupsError(err.code === 'ai_disabled' ? 503 : 429, err.code);
  // eslint-disable-next-line no-console
  console.error('[groups] request failed', (err as Error)?.name ?? 'error');
  return groupsError(500, 'server_error');
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const body = await req.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

export const str = (v: unknown, max = 4096): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined);
export const strArr = (v: unknown, max = 2000): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, max) : [];

/** El idioma de la página que pide (cookie NEXT_LOCALE), si es uno de la app. */
export function pageLocale(req: Request): string | undefined {
  const m = /(?:^|;\s*)NEXT_LOCALE=([^;]*)/.exec(req.headers.get('cookie') ?? '');
  const v = m ? m[1].trim() : '';
  return ['en', 'es', 'pt'].includes(v) ? v : undefined;
}
