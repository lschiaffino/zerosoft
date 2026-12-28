import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { crmError, forbidden, invalidBody, notFound, unauthorized } from '@/lib/crm-http';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import {
  pipelineInWorkspace,
  previewLayoutFor,
  resetLayout,
  resolveCardLayout,
  resolveLeadCardLayout,
  resolvePreviewLayout,
  setCardLayout,
  setLeadCardLayout,
  setPreviewLayout,
} from '@/lib/crm-layouts';
import { isLayoutEntity, isStandardLayoutEntity, MAX_PREVIEW_PROPERTIES, type LayoutEntity } from '@/lib/crm-layouts-shared';
import { getRecordLayoutConfig } from '@/lib/crm-record-layout';
import { getObject } from '@/lib/crm-objects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** ¿La vista de equipo existe en la ficha de ese objeto, en este workspace? */
async function teamViewExists(workspaceId: string, entity: LayoutEntity, viewId: string): Promise<boolean> {
  const config = await getRecordLayoutConfig(workspaceId, entity);
  return config.views.some((v) => v.id === viewId);
}

/** Un objeto de fábrica, o un objeto propio (`obj:<id>`) que es de este workspace. */
async function entityInWorkspace(workspaceId: string, entity: LayoutEntity): Promise<boolean> {
  if (isStandardLayoutEntity(entity)) return true;
  return !!(await getObject(workspaceId, entity.slice(4)));
}

const key = z.string().min(1).max(120);
const putSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('preview'),
    // contacts | companies | deals | leads | obj:<id> (objeto propio del workspace: se mira abajo).
    entity: z.string().min(1).max(80).refine((v) => isLayoutEntity(v)),
    properties: z.array(key).max(MAX_PREVIEW_PROPERTIES + 10),
    sections: z.array(key).max(20),
    // Vista de equipo de la ficha (Ajustes › Datos › Ficha de registro); sin ella, la vista previa por defecto.
    viewId: z.string().min(1).max(64).optional(),
  }),
  z.object({
    kind: z.literal('card'),
    // Deals: por pipeline. Leads: un solo board por workspace (sin pipelineId).
    entity: z.enum(['deals', 'leads']).default('deals'),
    pipelineId: z.string().min(1).max(64).optional(),
    properties: z.array(key).max(20),
  }),
]);

/**
 * GET ?kind=preview&entity=contacts|companies|deals|leads|obj:<id> → la vista previa para
 * quien pregunta (la de la vista de equipo que le toca en la ficha, si tiene una
 * propia). Con &view=<id de vista de equipo> (o vacío: la de por defecto), la de esa vista como se edita en
 * Ajustes (`own`: si tiene una propia; si no, es la de por defecto). GET ?kind=card&pipelineId= → las tarjetas de ese pipeline;
 * GET ?kind=card&entity=leads → las del board de leads.
 * Las propiedades personalizadas que la persona tiene ocultas no salen.
 * `canEdit`: owner/admin (el link "Personalizar").
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const sp = req.nextUrl.searchParams;
  const viewer = sessionFieldViewer(user);
  const canEdit = isWorkspaceAdmin(user);
  if (sp.get('kind') === 'card') {
    if (sp.get('entity') === 'leads') {
      return NextResponse.json({ kind: 'card', entity: 'leads', layout: await resolveLeadCardLayout(viewer), canEdit });
    }
    const pipelineId = sp.get('pipelineId') ?? '';
    if (!pipelineId || !(await pipelineInWorkspace(user.id, pipelineId))) return notFound();
    return NextResponse.json({ kind: 'card', pipelineId, layout: await resolveCardLayout(viewer, pipelineId), canEdit });
  }
  const entity = sp.get('entity');
  if (sp.get('kind') !== 'preview' || !isLayoutEntity(entity)) return crmError(400, 'invalid_input');
  if (!(await entityInWorkspace(user.id, entity))) return notFound();
  // Con &view= (vacío: la de por defecto), la de esa vista tal como se edita en Ajustes.
  if (sp.has('view')) {
    const view = sp.get('view') ?? '';
    if (view && !(await teamViewExists(user.id, entity, view))) return notFound();
    const got = await previewLayoutFor(viewer, entity, view);
    return NextResponse.json({ kind: 'preview', entity, viewId: view || null, layout: got.layout, own: got.own, canEdit });
  }
  return NextResponse.json({ kind: 'preview', entity, layout: await resolvePreviewLayout(viewer, entity), canEdit });
}

/** Guarda la vista previa de un objeto o las tarjetas de un pipeline (owner/admin). */
export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const parsed = putSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const body = parsed.data;
  if (body.kind === 'preview') {
    // El schema ya validó la forma (isLayoutEntity).
    const entity = body.entity as LayoutEntity;
    if (!(await entityInWorkspace(user.id, entity))) return notFound();
    if (body.viewId && !(await teamViewExists(user.id, entity, body.viewId))) return notFound();
    const layout = await setPreviewLayout(user.id, entity, body, undefined, body.viewId ?? '');
    return NextResponse.json({ kind: 'preview', entity, viewId: body.viewId ?? null, layout });
  }
  if (body.entity === 'leads') {
    return NextResponse.json({ kind: 'card', entity: 'leads', layout: await setLeadCardLayout(user.id, body) });
  }
  if (!body.pipelineId) return crmError(400, 'invalid_input');
  const layout = await setCardLayout(user.id, body.pipelineId, body);
  if (!layout) return notFound();
  return NextResponse.json({ kind: 'card', pipelineId: body.pipelineId, layout });
}

/** DELETE ?kind=preview&entity=[&view=] | ?kind=card&pipelineId= | ?kind=card&entity=leads → vuelve a lo de por defecto (owner/admin). */
export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const sp = req.nextUrl.searchParams;
  if (sp.get('kind') === 'card') {
    if (sp.get('entity') === 'leads') {
      await resetLayout(user.id, 'card', 'leads', '');
      return NextResponse.json({ ok: true });
    }
    const pipelineId = sp.get('pipelineId') ?? '';
    if (!pipelineId || !(await pipelineInWorkspace(user.id, pipelineId))) return notFound();
    await resetLayout(user.id, 'card', 'deals', pipelineId);
    return NextResponse.json({ ok: true });
  }
  const entity = sp.get('entity');
  if (sp.get('kind') !== 'preview' || !isLayoutEntity(entity)) return crmError(400, 'invalid_input');
  if (!(await entityInWorkspace(user.id, entity))) return notFound();
  // Con &view=: la vista de equipo deja de tener una propia y vuelve a usar la de por defecto.
  const view = sp.get('view');
  if (view && !(await teamViewExists(user.id, entity, view))) return notFound();
  await resetLayout(user.id, 'preview', entity, view ?? '');
  return NextResponse.json({ ok: true });
}
