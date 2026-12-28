/**
 * Quién corre flows sobre issues y quién sigue el chat de una corrida
 * (lib/track-flows, lib/flow-run-chat). Server-only.
 *
 * - Admins y owners: todos los flows.
 * - Demás miembros (no invitados de Track): los flows que un admin marcó
 *   "Los miembros lo pueden correr desde Track" (member_runnable).
 * - Invitados de Track y roles de solo lectura: ninguno.
 */
import type { FlowFlowRow } from './db';
import type { SessionUser } from './session';
import type { FlowRunViewer } from './flow';
import { roleAtLeast } from './roles';
import { isGuest } from './track-access';
import { trackWorkspaceId } from './track-labels';
import type { RunChatAccess } from './flow-run-chat';

export type FlowRunScope = 'all' | 'members' | null;

// Lo mismo que canEditFlows / runViewer de lib/flow-http, sin cargar el motor de Flow en estas rutas.
type Who = Pick<SessionUser, 'id' | 'role' | 'actingUser'>;
const personOf = (user: Who) => user.actingUser?.id ?? user.id;
const isAdmin = (user: Who) => roleAtLeast(user.role, 'admin');

/** Quién mira las corridas (los datos, solo quien los capturó). */
export function runChatViewer(user: Who): FlowRunViewer {
  return { personId: personOf(user), admin: isAdmin(user) };
}

/** 'all' (admins), 'members' (solo los flows marcados para miembros) o null. */
export async function flowRunScope(user: Who & Pick<SessionUser, 'team'>): Promise<FlowRunScope> {
  if (isAdmin(user)) return 'all';
  if (!roleAtLeast(user.role, 'member')) return null;
  if (await isGuest(trackWorkspaceId(user.team?.id ?? null, user.id), personOf(user))) return null;
  return 'members';
}

/** ¿Con ese alcance se puede correr el flow? */
export function scopeCanRun(scope: FlowRunScope, flow: Pick<FlowFlowRow, 'member_runnable'>): boolean {
  return scope === 'all' || (scope === 'members' && Number(flow.member_runnable) === 1);
}

/** Quién mira el chat de una corrida y si puede escribirle (correr el flow). */
export async function runChatAccess(user: SessionUser): Promise<RunChatAccess> {
  const scope = await flowRunScope(user);
  return { viewer: runChatViewer(user), canRun: (flow) => scopeCanRun(scope, flow) };
}
