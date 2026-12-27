import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { deleteDashboard, getCohort, getDashboard, listInsights, setDashboardInsight, transferDashboardTile, updateDashboard } from '@/lib/analytics/records';
import { dashboardSettingsSchema } from '@/lib/analytics/types';
import { aError, analyticsActor, canManageAnalytics, isResponse, readJson, recordProject } from '@/lib/analytics/http';
import { hasActiveShare } from '@/lib/analytics/records-more';
import { toProjectDto } from '@/lib/analytics/projects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** El tablero con sus insights (en orden). */
export async function GET(req: NextRequest, ctx: Ctx) {
  const actor = await analyticsActor(req, 'read');
  if (isResponse(actor)) return actor;
  const { id } = await ctx.params;
  const project = await recordProject(actor, 'analytics_dashboards', id);
  if (isResponse(project)) return project;
  const dashboard = await getDashboard(project.id, id);
  const all = await listInsights(project.id);
  const insights = (dashboard?.insightIds ?? []).map((i) => all.find((x) => x.id === i)).filter(Boolean);
  return NextResponse.json({ dashboard, insights, project: toProjectDto(project) });
}

const patchSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2000).optional(),
  insightIds: z.array(z.string().max(64)).max(50).optional(),
  settings: dashboardSettingsSchema.optional(),
  /** Copiar o mover una tarjeta a otro tablero del proyecto. */
  transfer: z.object({ targetId: z.string().max(64), kind: z.enum(['insight', 'text']), tileId: z.string().max(64), move: z.boolean() }).optional(),
  /** Poner (on) o sacar un insight sobre la lista actual del tablero, desde la pantalla del insight. */
  insight: z.object({ id: z.string().max(64), on: z.boolean() }).optional(),
});

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const actor = await analyticsActor(req, 'write');
  if (isResponse(actor)) return actor;
  const { id } = await ctx.params;
  const project = await recordProject(actor, 'analytics_dashboards', id);
  if (isResponse(project)) return project;
  const parsed = patchSchema.safeParse(await readJson(req));
  if (!parsed.success) return aError(400, 'invalid_input');
  const { transfer, insight, ...patch } = parsed.data;
  // Lo que se ve en un link público lo cambia quien puede publicar.
  if (!canManageAnalytics(actor)) {
    if (await hasActiveShare(project.id, { dashboardId: id })) return aError(403, 'shared_admin_only');
    if (transfer && (await hasActiveShare(project.id, { dashboardId: transfer.targetId }))) return aError(403, 'shared_admin_only');
  }
  if (patch.settings?.cohortId && !(await getCohort(project.id, patch.settings.cohortId))) return aError(400, 'cohort_not_found');
  if (insight) {
    const dashboard = await setDashboardInsight(project.id, id, insight.id, insight.on);
    if (dashboard === 'full') return aError(400, 'dashboard_full');
    if (!dashboard) return aError(404, 'not_found');
    return NextResponse.json({ dashboard });
  }
  if (transfer) {
    const dashboard = await transferDashboardTile(project.id, id, transfer.targetId, { kind: transfer.kind, id: transfer.tileId }, transfer.move);
    if (!dashboard) return aError(404, 'not_found');
    return NextResponse.json({ dashboard });
  }
  return NextResponse.json({ dashboard: await updateDashboard(project.id, id, patch) });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const actor = await analyticsActor(req, 'write');
  if (isResponse(actor)) return actor;
  const { id } = await ctx.params;
  const project = await recordProject(actor, 'analytics_dashboards', id);
  if (isResponse(project)) return project;
  if (!canManageAnalytics(actor) && (await hasActiveShare(project.id, { dashboardId: id }))) return aError(403, 'shared_admin_only');
  await deleteDashboard(project.id, id);
  return NextResponse.json({ ok: true });
}
