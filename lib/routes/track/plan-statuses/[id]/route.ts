import { NextRequest, NextResponse } from 'next/server';
import { planningContext, readJson } from '@/lib/track-planning-http';
import { archivePlanStatus, getPlanStatusIn, listPlanStatuses, planStatusWorkspace, reorderPlanStatuses, updatePlanStatus } from '@/lib/track-plan-statuses';
import { planStatusUpdateSchema } from '@/lib/track-planning-schema';
import { invalidBody, notFound, trackError, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

/**
 * Renombrar, recolorear, reordenar ({ order: ids del mismo alcance }) o
 * archivar ({ archived: true }: sus projects pasan a otro de la misma
 * categoría) un estado de project. Solo admins. Devuelve la lista entera.
 */
export async function PATCH(req: NextRequest, props: Props) {
  const { id } = await props.params;
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  if (!ctx.admin) return trackError(403, 'forbidden');
  const ws = planStatusWorkspace(ctx.scope);
  const status = await getPlanStatusIn(ws, id);
  if (!status || status.archived_at) return notFound();
  const parsed = planStatusUpdateSchema.safeParse(await readJson(req));
  if (!parsed.success) return invalidBody(parsed.error);
  const { name, color, order, archived } = parsed.data;
  if (name !== undefined || color !== undefined) await updatePlanStatus(ws, id, { name, color });
  if (order) await reorderPlanStatuses(ws, status.project_id, order);
  if (archived) {
    const res = await archivePlanStatus(ws, id);
    if (!res.ok) return trackError(400, res.error);
  }
  return NextResponse.json({ rows: await listPlanStatuses(ws) });
}
