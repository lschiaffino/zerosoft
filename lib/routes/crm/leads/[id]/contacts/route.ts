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

const contactId = z.string().trim().min(1).max(100);
const addSchema = z.object({
  contactId,
  /** true: queda como el contacto principal del lead (el que ya lo era pasa a ser uno de los demás). */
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

async function listContacts(user: SessionUser, id: string, scope: Awaited<ReturnType<typeof sessionScope>>) {
  const { records, hidden } = await listLeadAssoc(user.id, id, 'contact', scope ?? undefined);
  return { contacts: records.map((r) => ({ id: r.id, name: r.name, email: r.meta, primary: r.primary })), hidden };
}

/**
 * Contactos de un lead (varios, como en HubSpot): el principal y los demás.
 * GET → { contacts: [{ id, name, email, primary }], hidden } con los que la persona ve; `hidden` cuenta los que no.
 */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const found = await visibleLead(user, id);
  if (!found) return notFound();
  return NextResponse.json(await listContacts(user, id, found.scope));
}

/** POST { contactId, primary? } asocia un contacto que la persona ve. El primero queda como principal. */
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
  if (!(await canSeeEntity(user.id, 'contact', parsed.data.contactId, found.scope))) return notFound();
  const added = await catchRef(addLeadAssoc(user.id, id, 'contact', parsed.data.contactId));
  if (added instanceof CrmRefError) return crmError(400, added.code);
  if (!added) return notFound();
  if (parsed.data.primary) await setPrimaryLeadAssoc(user.id, id, 'contact', parsed.data.contactId);
  return NextResponse.json(await listContacts(user, id, found.scope), { status: added.added ? 201 : 200 });
}

/** DELETE ?contactId= quita un contacto del lead. Si era el principal, asciende el más antiguo de los demás. */
export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const found = await visibleLead(user, id);
  if (!found) return notFound();
  const denied = await guardLeadEdit(user, id, found.lead.stage_id);
  if (denied) return denied;
  const parsed = contactId.safeParse(req.nextUrl.searchParams.get('contactId') ?? '');
  if (!parsed.success) return invalidBody(parsed.error);
  // Quitar uno que la persona no ve responde como si no estuviera (no confirma el vínculo).
  if (!(await canSeeEntity(user.id, 'contact', parsed.data, found.scope))) return notFound();
  const removed = await removeLeadAssoc(user.id, id, 'contact', parsed.data);
  if (!removed) return notFound();
  return NextResponse.json(await listContacts(user, id, found.scope));
}
