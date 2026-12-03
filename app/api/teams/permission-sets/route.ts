import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { canGiveApps } from '@/lib/permissions';
import { isCapability, parseCapabilities } from '@/lib/capabilities';
import { rateLimit } from '@/lib/rate-limit';
import { isResponse, teamsCtx, teamsError, type TeamsCtx } from '@/lib/teams-http';
import { audit } from '@/lib/workspace-admin';
import { getMembership } from '@/lib/workspace';
import {
  createPermissionSet,
  deletePermissionSet,
  getPermissionSet,
  listPermissionSets,
  MAX_SETS,
  setApps,
  setPermissionSetMembers,
  updatePermissionSet,
  type PermissionSet,
} from '@/lib/permission-sets';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Conjuntos de permisos del workspace activo (lib/permission-sets.ts). Todo es
 * de owner y admins, y un admin solo toca conjuntos con capacidades de apps
 * que puede dar: crear, editar, borrar, asignar y desasignar. Cada cambio
 * queda en el registro de Miembros.
 */
export async function GET() {
  const ctx = await teamsCtx('admin');
  if (isResponse(ctx)) return ctx;
  return NextResponse.json({ sets: await listPermissionSets(ctx.team.id) });
}

const capsSchema = z.array(z.string().max(64).refine(isCapability)).max(200);
const assignSchema = z.object({ people: z.array(z.string().max(128)).max(500), teams: z.array(z.string().max(64)).max(100) });

const postSchema = z.object({
  name: z.string().trim().min(1).max(80),
  caps: capsSchema,
  workspaceId: z.string().max(128).optional(),
});

const patchSchema = z.object({
  id: z.string().max(80),
  name: z.string().trim().min(1).max(80).optional(),
  caps: capsSchema.optional(),
  assign: assignSchema.optional(),
  workspaceId: z.string().max(128).optional(),
});

const deleteSchema = z.object({ id: z.string().max(80), workspaceId: z.string().max(128).optional() });

/** ¿Quien actúa puede dar todas las apps de estas capacidades? (el owner, siempre). */
function canGiveSet(ctx: TeamsCtx, caps: PermissionSet['caps']): boolean {
  return canGiveApps(ctx.user, setApps(caps), []);
}

async function guard(ctx: TeamsCtx, workspaceId: string | undefined): Promise<NextResponse | null> {
  if (workspaceId && workspaceId !== ctx.team.id) return teamsError('wrong_workspace', 409);
  const limit = await rateLimit(`teams:permsets:${ctx.realId}`, 120, 3600);
  return limit.ok ? null : teamsError('rate_limited', 429);
}

export async function POST(req: NextRequest) {
  const ctx = await teamsCtx('admin');
  if (isResponse(ctx)) return ctx;
  const parsed = postSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return teamsError('invalid_input');
  const stop = await guard(ctx, parsed.data.workspaceId);
  if (stop) return stop;
  const caps = parseCapabilities(parsed.data.caps);
  if (!canGiveSet(ctx, caps)) return teamsError('apps_not_yours', 403);
  if ((await listPermissionSets(ctx.team.id)).length >= MAX_SETS) return teamsError('too_many', 400);
  const set = await createPermissionSet(ctx.team.id, parsed.data.name, caps, ctx.realId);
  await audit({ teamId: ctx.team.id, actorId: ctx.realId, targetLabel: set.name, action: 'permset.create', after: { id: set.id, name: set.name, caps } });
  return NextResponse.json({ set }, { status: 201 });
}

/**
 * Cambia nombre, capacidades o a quién está asignado. Asignar: members del
 * workspace (no admins, owner ni guests); quien no cumple, 400. Equipos,
 * todavía no (400). Se valida todo antes de cambiar nada.
 */
export async function PATCH(req: NextRequest) {
  const ctx = await teamsCtx('admin');
  if (isResponse(ctx)) return ctx;
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return teamsError('invalid_input');
  const stop = await guard(ctx, parsed.data.workspaceId);
  if (stop) return stop;
  const cur = await getPermissionSet(ctx.team.id, parsed.data.id);
  if (!cur) return teamsError('not_found', 404);
  // Tocar un conjunto es como dar lo que tiene (antes y después del cambio).
  const nextCaps = parsed.data.caps ? parseCapabilities(parsed.data.caps) : cur.caps;
  if (!canGiveSet(ctx, cur.caps) || !canGiveSet(ctx, nextCaps)) return teamsError('apps_not_yours', 403);
  let people: string[] | null = null;
  let teams: string[] | null = null;
  if (parsed.data.assign) {
    people = [...new Set(parsed.data.assign.people)];
    teams = [...new Set(parsed.data.assign.teams)];
    for (const p of people) {
      const m = await getMembership(ctx.team, p);
      if (!m || m.role !== 'member') return teamsError('not_a_member', 400);
    }
    // Equipos todavía no (lib/permission-sets.ts): a un equipo lo cambia cualquier admin.
    if (teams.length) return teamsError('teams_not_supported', 400);
  }
  if (parsed.data.name !== undefined || parsed.data.caps !== undefined) {
    if (!(await updatePermissionSet(ctx.team.id, cur.id, { name: parsed.data.name, caps: parsed.data.caps ? nextCaps : undefined }, cur.caps))) return teamsError('conflict', 409);
    await audit({ teamId: ctx.team.id, actorId: ctx.realId, targetLabel: parsed.data.name ?? cur.name, action: 'permset.update', before: { name: cur.name, caps: cur.caps }, after: { id: cur.id, name: parsed.data.name ?? cur.name, caps: nextCaps } });
  }
  if (people && teams) {
    // Con las capacidades que se miraron arriba (las nuevas si este pedido las cambió).
    if (!(await setPermissionSetMembers(ctx.team.id, cur.id, people, nextCaps))) return teamsError('conflict', 409);
    await audit({ teamId: ctx.team.id, actorId: ctx.realId, targetLabel: parsed.data.name ?? cur.name, action: 'permset.assign', before: { people: cur.people, teams: cur.teams }, after: { id: cur.id, people, teams } });
  }
  return NextResponse.json({ set: await getPermissionSet(ctx.team.id, cur.id) });
}

export async function DELETE(req: NextRequest) {
  const ctx = await teamsCtx('admin');
  if (isResponse(ctx)) return ctx;
  const parsed = deleteSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return teamsError('invalid_input');
  const stop = await guard(ctx, parsed.data.workspaceId);
  if (stop) return stop;
  const cur = await getPermissionSet(ctx.team.id, parsed.data.id);
  if (!cur) return teamsError('not_found', 404);
  if (!canGiveSet(ctx, cur.caps)) return teamsError('apps_not_yours', 403);
  if (!(await deletePermissionSet(ctx.team.id, cur.id, cur.caps))) return teamsError('conflict', 409);
  await audit({ teamId: ctx.team.id, actorId: ctx.realId, targetLabel: cur.name, action: 'permset.delete', before: { id: cur.id, name: cur.name, caps: cur.caps, people: cur.people, teams: cur.teams } });
  return NextResponse.json({ ok: true });
}
