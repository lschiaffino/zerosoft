/**
 * CRM: "te asignaron un registro". Cuando alguien cambia el responsable de un
 * contacto, una empresa o un deal y el nuevo es otra persona, a esa persona le
 * llega un aviso (evento `assigned` de lib/crm-notify-prefs.ts: bandeja y, si
 * lo prendió, email). Quien se asigna algo a sí mismo no recibe nada. Server-only.
 */
import { getDb } from './db';
import { localized } from './notification-copy';
import { createCrmNotification } from './crm-notify-prefs';

export type OwnerEntity = 'contact' | 'company' | 'deal';

const TABLE: Record<OwnerEntity, string> = { contact: 'crm_contacts', company: 'crm_companies', deal: 'crm_deals' };
const PATH: Record<OwnerEntity, string> = { contact: 'contacts', company: 'companies', deal: 'deals' };
const COPY = { contact: 'recordAssignedContact', company: 'recordAssignedCompany', deal: 'recordAssignedDeal' } as const;

/** El responsable actual de un registro del workspace (undefined si no existe). */
export async function recordOwner(workspaceId: string, entity: OwnerEntity, id: string): Promise<string | null | undefined> {
  const row = (await getDb().prepare(`SELECT owner_id FROM ${TABLE[entity]} WHERE id = ? AND user_id = ?`).get(id, workspaceId)) as
    | { owner_id: string | null }
    | undefined;
  return row ? row.owner_id : undefined;
}

async function recordName(workspaceId: string, entity: OwnerEntity, id: string): Promise<string> {
  if (entity === 'contact') {
    const c = (await getDb().prepare('SELECT first_name, last_name, email FROM crm_contacts WHERE id = ? AND user_id = ?').get(id, workspaceId)) as
      | { first_name: string; last_name: string; email: string }
      | undefined;
    return c ? `${c.first_name} ${c.last_name}`.trim() || c.email : '';
  }
  const r = (await getDb().prepare(`SELECT name FROM ${TABLE[entity]} WHERE id = ? AND user_id = ?`).get(id, workspaceId)) as { name: string } | undefined;
  return r?.name ?? '';
}

/**
 * Avisa al nuevo responsable si cambió y no es quien hizo el cambio. Nunca
 * lanza: el aviso no frena el guardado.
 */
export async function notifyOwnerAssigned(opts: {
  workspaceId: string;
  entity: OwnerEntity;
  recordId: string;
  before: string | null | undefined;
  after: string | null | undefined;
  actor: { id: string; name?: string | null; email?: string | null };
}): Promise<boolean> {
  const { workspaceId, entity, recordId, before, after, actor } = opts;
  if (!after || after === before || after === actor.id) return false;
  try {
    const title = await recordName(workspaceId, entity, recordId);
    const row = await createCrmNotification('assigned', {
      userId: after,
      type: 'crm_assigned',
      title: localized(COPY[entity], { actor: actor.name?.trim() || actor.email || undefined, title }),
      href: `/app/crm/${PATH[entity]}/${recordId}`,
      sourceType: `crm_${entity}`,
      sourceId: recordId,
      meta: { actorId: actor.id, entity, recordId },
    });
    return !!row;
  } catch {
    return false;
  }
}
