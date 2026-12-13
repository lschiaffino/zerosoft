import { NextRequest, NextResponse } from 'next/server';
import { alertPatchSchema } from '@/lib/analytics/types';
import { AlertWebhookUrlError, deleteAlert, getAlert, listAlertChecks, sendAlertWebhookTest, updateAlert } from '@/lib/analytics/alerts';
import { aError, analyticsActor, isResponse, readJson, recordProject } from '@/lib/analytics/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const actor = await analyticsActor(req, 'read');
  if (isResponse(actor)) return actor;
  const { id } = await ctx.params;
  const project = await recordProject(actor, 'analytics_alerts', id);
  if (isResponse(project)) return project;
  // Con la alerta va su historial: los últimos chequeos del cron, el más nuevo primero.
  const [alert, checks] = await Promise.all([getAlert(project.id, id), listAlertChecks(project.id, id)]);
  return NextResponse.json({ alert, checks });
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const actor = await analyticsActor(req, 'write');
  if (isResponse(actor)) return actor;
  const { id } = await ctx.params;
  const project = await recordProject(actor, 'analytics_alerts', id);
  if (isResponse(project)) return project;
  const parsed = alertPatchSchema.safeParse(await readJson(req));
  if (!parsed.success) return aError(400, 'invalid_input');
  try {
    return NextResponse.json({ alert: await updateAlert(project.id, id, parsed.data) });
  } catch (err) {
    if (err instanceof AlertWebhookUrlError) return aError(400, err.code);
    throw err;
  }
}

/** Manda un mensaje de prueba al webhook de la alerta. 200 con { ok, error? }: un webhook que falla no es un error del pedido. */
export async function POST(req: NextRequest, ctx: Ctx) {
  const actor = await analyticsActor(req, 'write');
  if (isResponse(actor)) return actor;
  const { id } = await ctx.params;
  const project = await recordProject(actor, 'analytics_alerts', id);
  if (isResponse(project)) return project;
  const res = await sendAlertWebhookTest(project.id, id);
  if (res === 'not_found') return aError(404, 'not_found');
  if (res === 'no_webhook') return aError(400, 'no_webhook');
  return NextResponse.json({ ...res, alert: await getAlert(project.id, id) });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const actor = await analyticsActor(req, 'write');
  if (isResponse(actor)) return actor;
  const { id } = await ctx.params;
  const project = await recordProject(actor, 'analytics_alerts', id);
  if (isResponse(project)) return project;
  await deleteAlert(project.id, id);
  return NextResponse.json({ ok: true });
}
