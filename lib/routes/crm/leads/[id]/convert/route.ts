import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin, realUserId } from '@/lib/session';
import { leadChangeBlock } from '@/lib/crm-object-rules';
import { getDb } from '@/lib/db';
import { assertPipelineUsable, canSeeOwner, sessionScope } from '@/lib/crm-visibility';
import { convertLead, getLead } from '@/lib/crm-leads';
import { leadConvertSchema } from '@/lib/crm-schema';
import { catchRef, crmError, CrmRefError, defaultPipelineId, invalidBody, notFound, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Convierte el lead en deal (con contacto, empresa, owner y fuente del lead). */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const lead = await getLead(user.id, id);
  const scope = await sessionScope(user);
  if (!lead || !canSeeOwner(scope, lead.owner_id, user.id)) return notFound();
  const parsed = leadConvertSchema.safeParse((await req.json().catch(() => ({}))) ?? {});
  if (!parsed.success) return invalidBody(parsed.error);
  // Un pipeline limitado a otras personas no existe para quien convierte (mismo error que uno que no existe);
  // sin pipeline elegido, el deal va al primero que ve.
  const hiddenPipeline = await catchRef(assertPipelineUsable(parsed.data, scope));
  if (hiddenPipeline instanceof CrmRefError) return crmError(400, hiddenPipeline.code);
  const data = parsed.data.pipelineId ? parsed.data : { ...parsed.data, pipelineId: (await defaultPipelineId(user.id, scope)) ?? undefined };
  // "Limitar quién edita leads en estas etapas": convertir cambia el lead (pasa a calificado).
  if (!isWorkspaceAdmin(user)) {
    const qualified = (await getDb()
      .prepare("SELECT id FROM crm_lead_stages WHERE user_id = ? AND kind = 'qualified' ORDER BY position ASC LIMIT 1")
      .get(user.id)) as { id: string } | undefined;
    if ((await leadChangeBlock(user.id, lead.stage_id, qualified?.id ?? null, realUserId(user))) === 'lead_stage_locked') {
      return crmError(403, 'lead_stage_locked');
    }
  }
  // "Crear deals solo en estas etapas": la cumplen las personas sin rol de admin.
  const res = await catchRef(convertLead(user.id, id, data, undefined, { createRule: !isWorkspaceAdmin(user) }));
  if (res instanceof CrmRefError) return crmError(400, res.code);
  if (!res.ok) {
    if (res.reason === 'not_found') return notFound();
    const conflict = res.reason === 'already_converted' || res.reason === 'lead_disqualified' || res.reason === 'pipeline_rule_create';
    return crmError(conflict ? 409 : 400, res.reason);
  }
  return NextResponse.json({ dealId: res.dealId }, { status: 201 });
}
