'use server';

import { getCurrentUser, isWorkspaceAdmin, realUserId } from '@/lib/session';
import { leadChangeBlock } from '@/lib/crm-object-rules';
import { canSeeEntity, canSeeOwner, sessionScope } from '@/lib/crm-visibility';
import { getLead } from '@/lib/crm-leads';
import { addLeadAssoc, removeLeadAssoc, setPrimaryLeadAssoc, type LeadAssocKind } from '@/lib/crm-lead-assoc';
import { CrmRefError } from '@/lib/crm-refs';
import { canWriteRecord, sessionViewer } from '@/lib/crm-record-access';

/**
 * Contactos y empresas del lead (varios, como en HubSpot) desde su ficha y su vista previa (server actions de
 * AssociationPanel). El lead y el registro tienen que verse, y el lead poder editarse: permiso de edición
 * (lib/crm-record-access.ts) y "Limitar quién edita leads en estas etapas". Quitar uno que la persona no ve no hace
 * nada (no confirma el vínculo).
 */
async function change(leadId: string, kind: LeadAssocKind, id: string, op: 'add' | 'remove' | 'primary') {
  const user = await getCurrentUser();
  if (!user) throw new Error('unauthorized');
  const scope = await sessionScope(user);
  const lead = await getLead(user.id, leadId);
  if (!lead || !canSeeOwner(scope, lead.owner_id, user.id)) throw new Error('not_found');
  if (!(await canSeeEntity(user.id, kind, id, scope))) throw new Error('not_found');
  if (!(await canWriteRecord(sessionViewer(user), 'edit', 'lead', leadId))) return { error: 'edit_not_allowed' };
  if (!isWorkspaceAdmin(user) && (await leadChangeBlock(user.id, lead.stage_id, null, realUserId(user)))) return { error: 'lead_stage_locked' };
  try {
    if (op === 'add') await addLeadAssoc(user.id, leadId, kind, id);
    else if (op === 'remove') await removeLeadAssoc(user.id, leadId, kind, id);
    else await setPrimaryLeadAssoc(user.id, leadId, kind, id);
  } catch (e) {
    if (e instanceof CrmRefError) return { error: e.code };
    throw e;
  }
}

export async function addLeadContactAction(leadId: string, contactId: string) {
  return change(leadId, 'contact', contactId, 'add');
}

export async function removeLeadContactAction(leadId: string, contactId: string) {
  return change(leadId, 'contact', contactId, 'remove');
}

export async function primaryLeadContactAction(leadId: string, contactId: string) {
  return change(leadId, 'contact', contactId, 'primary');
}

export async function addLeadCompanyAction(leadId: string, companyId: string) {
  return change(leadId, 'company', companyId, 'add');
}

export async function removeLeadCompanyAction(leadId: string, companyId: string) {
  return change(leadId, 'company', companyId, 'remove');
}

export async function primaryLeadCompanyAction(leadId: string, companyId: string) {
  return change(leadId, 'company', companyId, 'primary');
}
