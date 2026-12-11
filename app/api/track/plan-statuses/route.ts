import { NextRequest, NextResponse } from 'next/server';
import { planningContext, readJson } from '@/lib/track-planning-http';
import { planningClosed } from '@/lib/track-plans';
import { createPlanStatus, listPlanStatuses, planStatusWorkspace, setTeamOwnStatuses, teamParents } from '@/lib/track-plan-statuses';
import { planStatusCreateSchema } from '@/lib/track-planning-schema';
import { invalidBody, notFound, trackError, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Estados de project del workspace y de los teams que tienen los suyos (como
 * Linear), y el padre de cada sub-team (para mostrar de dónde hereda).
 * ?archived=1 suma los archivados.
 */
export async function GET(req: NextRequest) {
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  if (await planningClosed(ctx.scope)) return notFound();
  const ws = planStatusWorkspace(ctx.scope);
  const [rows, parents] = await Promise.all([listPlanStatuses(ws, { includeArchived: req.nextUrl.searchParams.get('archived') === '1' }), teamParents(ws)]);
  return NextResponse.json({ rows, parents, admin: ctx.admin });
}

/**
 * Crear un estado ({ category, name, color?, teamId? }) o cambiar si un team
 * usa estados propios ({ teamMode: 'own' | 'inherit', teamId }). Solo admins.
 */
export async function POST(req: NextRequest) {
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  if (!ctx.admin) return trackError(403, 'forbidden');
  const parsed = planStatusCreateSchema.safeParse(await readJson(req));
  if (!parsed.success) return invalidBody(parsed.error);
  const body = parsed.data;
  if ('teamMode' in body) {
    const res = await setTeamOwnStatuses(ctx.scope, body.teamId, body.teamMode === 'own');
    if (!res.ok) return trackError(400, res.error);
    return NextResponse.json({ rows: res.statuses });
  }
  const res = await createPlanStatus(ctx.scope, { category: body.category, name: body.name, color: body.color ?? null, teamId: body.teamId ?? null });
  if (!res.ok) return trackError(400, res.error);
  return NextResponse.json(res.status, { status: 201 });
}
