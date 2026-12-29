import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, isWorkspaceAdmin, realUserId, type SessionUser } from '@/lib/session';
import { canSeeEntity, canSeeOwner, sessionScope } from '@/lib/crm-visibility';
import { getLead } from '@/lib/crm-leads';
import { addLeadAssoc, listLeadAssoc, removeLeadAssoc, setPrimaryLeadAssoc } from '@/lib/crm-lead-assoc';
import { leadChangeBlock } from '@/lib/crm-object-rules';
import { catchRef, crmError, CrmRefError, invalidBody, notFound, unauthorized } from '@/lib/crm-http';
import { guardWrite, sessionViewer } from '@/lib/crm-record-access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const companyId = z.string().trim().min(1).max(100);
const addSchema = z.object({
  companyId,
  /** true: queda como la empresa principal del lead (la que ya lo era pasa a ser una de las demás). */
  primary: z.boolean().optional(),
});

/** El lead si la persona lo ve (visibilidad por owner y equipos); si no, null (404, como si no existiera). */
async function visibleLead(user: SessionUser, id: string) {
  const scope = await sessionScope(user);
  const lead = await getLead(user.id, id, scope);
  if (!lead || !canSeeOwner(scope, lead.owner_id, user.id)) return null;
  return { lead, scope };
}

/** Editar el lead: permiso de edición (CRM › Ajustes › Acceso) y "Limitar quién edita leads en estas etapas". */
async function guardLeadEdit(user: SessionUser, id: string, stageId: string) {
  const denied = await guardWrite(sessionViewer(user), 'edit', 'lead', id);
  if (denied) return denied;
  if (!isWorkspaceAdmin(user) && (await leadChangeBlock(user.id, stageId, null, realUserId(user)))) return crmError(403, 'lead_stage_locked');
  return null;
}

async function listCompanies(user: SessionUser, id: string, scope: Awaited<ReturnType<typeof sessionScope>>) {
  const { records, hidden } = await listLeadAssoc(user.id, id, 'company', scope ?? undefined);
  return { companies: records.map((r) => ({ id: r.id, name: r.name, domain: r.meta, primary: r.primary })), hidden };
}

/**
 * Empresas de un lead (varias, como en HubSpot): la principal y las demás.
 * GET → { companies: [{ id, name, domain, primary }], hidden } con las que la persona ve; `hidden` cuenta las que no.
 */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const found = await visibleLead(user, id);
  if (!found) return notFound();
  return NextResponse.json(await listCompanies(user, id, found.scope));
}

/** POST { companyId, primary? } asocia una empresa que la persona ve. La primera queda como principal. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const found = await visibleLead(user, id);
  if (!found) return notFound();
  const denied = await guardLeadEdit(user, id, found.lead.stage_id);
  if (denied) return denied;
  const parsed = addSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  if (!(await canSeeEntity(user.id, 'company', parsed.data.companyId, found.scope))) return notFound();
  const added = await catchRef(addLeadAssoc(user.id, id, 'company', parsed.data.companyId));
  if (added instanceof CrmRefError) return crmError(400, added.code);
  if (!added) return notFound();
  if (parsed.data.primary) await setPrimaryLeadAssoc(user.id, id, 'company', parsed.data.companyId);
  return NextResponse.json(await listCompanies(user, id, found.scope), { status: added.added ? 201 : 200 });
}

/** DELETE ?companyId= quita una empresa del lead. Si era la principal, asciende la más antigua de las demás. */
export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const found = await visibleLead(user, id);
  if (!found) return notFound();
  const denied = await guardLeadEdit(user, id, found.lead.stage_id);
  if (denied) return denied;
  const parsed = companyId.safeParse(req.nextUrl.searchParams.get('companyId') ?? '');
  if (!parsed.success) return invalidBody(parsed.error);
  // Quitar una que la persona no ve responde como si no estuviera (no confirma el vínculo).
  if (!(await canSeeEntity(user.id, 'company', parsed.data, found.scope))) return notFound();
  const removed = await removeLeadAssoc(user.id, id, 'company', parsed.data);
  if (!removed) return notFound();
  return NextResponse.json(await listCompanies(user, id, found.scope));
}
