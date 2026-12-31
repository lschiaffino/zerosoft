/**
 * CRM: varios contactos y varias empresas por lead, como en HubSpot (un lead de una cuenta grande suele tener a quien
 * pidió la demo, a quien decide y a la empresa madre). `crm_leads.contact_id` y `crm_leads.company_id` son los
 * principales; `crm_lead_contacts` y `crm_lead_companies` guardan los demás. Agregar el primero lo deja como
 * principal; quitar el principal asciende al más antiguo de los otros. Mismo modelo que los contactos y las empresas
 * de un ticket (lib/crm-ticket-contacts.ts). Server-only.
 */
import { getDb, type Db } from './db';
import { CrmRefError } from './crm-refs';
import { assertAssocLimit } from './crm-assoc-limits';
import { updateLead } from './crm-leads';
import { scopeAnd, type OwnerScope } from './crm-visibility';
import { LEAD_ASSOC_MAX } from './crm-lead-assoc-shared';

export { LEAD_ASSOC_MAX };

export type LeadAssocKind = 'contact' | 'company';

export interface LeadAssocRecord {
  id: string;
  name: string;
  /** El email del contacto o el dominio de la empresa ('' si no tiene). */
  meta: string;
  /** El principal del lead (el de la columna Contacto o Empresa de la lista). */
  primary: boolean;
}

const KIND = {
  contact: {
    link: 'crm_lead_contacts',
    col: 'contact_id',
    target: 'crm_contacts',
    name: "NULLIF(trim(COALESCE(x.first_name, '') || ' ' || COALESCE(x.last_name, '')), '')",
    meta: 'x.email',
    input: 'contactId',
    invalid: 'invalid_contact',
    tooMany: 'lead_too_many_contacts',
  },
  company: {
    link: 'crm_lead_companies',
    col: 'company_id',
    target: 'crm_companies',
    name: "NULLIF(trim(x.name), '')",
    meta: 'x.domain',
    input: 'companyId',
    invalid: 'invalid_company',
    tooMany: 'lead_too_many_companies',
  },
} as const;

interface LeadRef {
  id: string;
  contact_id: string | null;
  company_id: string | null;
}

async function leadRef(workspaceId: string, leadId: string, db: Db): Promise<LeadRef | null> {
  return ((await db.prepare('SELECT id, contact_id, company_id FROM crm_leads WHERE id = ? AND user_id = ?').get(leadId, workspaceId)) as LeadRef | undefined) ?? null;
}

/**
 * Los contactos (o las empresas) del lead: el principal primero y después los demás, del más antiguo al más nuevo.
 * Con `scope`, solo los que la persona ve; `hidden` cuenta los que no (se muestran como registros privados, sin datos).
 */
export async function listLeadAssoc(
  workspaceId: string,
  leadId: string,
  kind: LeadAssocKind,
  scope?: OwnerScope,
  db: Db = getDb(),
): Promise<{ records: LeadAssocRecord[]; hidden: number }> {
  const lead = await leadRef(workspaceId, leadId, db);
  if (!lead) return { records: [], hidden: 0 };
  const k = KIND[kind];
  const primaryId = lead[k.col] ?? '';
  const visible = scopeAnd('x', scope);
  const sql = (extra: string) => `
    SELECT x.id, ${k.name} AS name, ${k.meta} AS meta
    FROM ${k.target} x
    LEFT JOIN ${k.link} lx ON lx.${k.col} = x.id AND lx.lead_id = ? AND lx.user_id = ?
    WHERE x.user_id = ? AND (x.id = ? OR lx.lead_id IS NOT NULL)${extra}`;
  const args = [leadId, workspaceId, workspaceId, primaryId];
  const rows = (await db.prepare(`${sql(visible.sql)} ORDER BY (x.id = ?) DESC, lx.created_at ASC, lx.rowid ASC`).all(...args, ...visible.args, primaryId)) as Array<{
    id: string;
    name: string | null;
    meta: string | null;
  }>;
  let hidden = 0;
  if (visible.sql) {
    const all = (await db.prepare(`SELECT COUNT(*) AS n FROM (${sql('')})`).get(...args)) as { n: number };
    hidden = Math.max(0, Number(all.n) - rows.length);
  }
  return {
    records: rows.map((r) => ({ id: r.id, name: r.name || r.meta || '', meta: r.meta ?? '', primary: r.id === lead[k.col] })),
    hidden,
  };
}

/**
 * Asocia un contacto (o una empresa) al lead. Sin principal, queda como principal; si ya está asociado no cambia
 * nada. Devuelve null si el lead no existe. Quien llama ya revisó que la persona ve el lead y el registro.
 */
export async function addLeadAssoc(
  workspaceId: string,
  leadId: string,
  kind: LeadAssocKind,
  recordId: string,
  db: Db = getDb(),
): Promise<{ added: boolean; primary: boolean } | null> {
  const lead = await leadRef(workspaceId, leadId, db);
  if (!lead) return null;
  const k = KIND[kind];
  if (!(await db.prepare(`SELECT 1 FROM ${k.target} WHERE id = ? AND user_id = ?`).get(recordId, workspaceId))) throw new CrmRefError(k.invalid);
  const primaryId = lead[k.col];
  if (primaryId === recordId) return { added: false, primary: true };
  const already = await db.prepare(`SELECT 1 FROM ${k.link} WHERE lead_id = ? AND ${k.col} = ? AND user_id = ?`).get(leadId, recordId, workspaceId);
  if (already && primaryId) return { added: false, primary: false };
  // Un vínculo nuevo respeta los límites por par de Ajustes › Datos (lib/crm-assoc-limits.ts).
  if (!already) await assertAssocLimit(workspaceId, { type: 'lead', id: leadId }, { type: kind, id: recordId }, db);
  if (!primaryId) {
    await db.prepare(`DELETE FROM ${k.link} WHERE lead_id = ? AND ${k.col} = ? AND user_id = ?`).run(leadId, recordId, workspaceId);
    await updateLead(workspaceId, leadId, { [k.input]: recordId }, db);
    return { added: true, primary: true };
  }
  // Cuenta solo los que siguen existiendo (uno borrado no ocupa lugar).
  const count = (await db
    .prepare(`SELECT COUNT(*) AS n FROM ${k.link} lx JOIN ${k.target} x ON x.id = lx.${k.col} AND x.user_id = lx.user_id WHERE lx.lead_id = ? AND lx.user_id = ?`)
    .get(leadId, workspaceId)) as { n: number };
  if (Number(count.n) + 1 >= LEAD_ASSOC_MAX) throw new CrmRefError(k.tooMany);
  const res = await db
    .prepare(`INSERT INTO ${k.link} (lead_id, ${k.col}, user_id) VALUES (?, ?, ?) ON CONFLICT(lead_id, ${k.col}) DO NOTHING`)
    .run(leadId, recordId, workspaceId);
  return { added: Number(res.changes ?? 0) > 0, primary: false };
}

/**
 * Quita un contacto (o una empresa) del lead. Si era el principal, asciende el más antiguo de los demás (o el lead
 * queda sin ninguno). Devuelve si había algo que quitar; null si el lead no existe.
 */
export async function removeLeadAssoc(workspaceId: string, leadId: string, kind: LeadAssocKind, recordId: string, db: Db = getDb()): Promise<boolean | null> {
  const lead = await leadRef(workspaceId, leadId, db);
  if (!lead) return null;
  const k = KIND[kind];
  if (lead[k.col] !== recordId) {
    const res = await db.prepare(`DELETE FROM ${k.link} WHERE lead_id = ? AND ${k.col} = ? AND user_id = ?`).run(leadId, recordId, workspaceId);
    return Number(res.changes ?? 0) > 0;
  }
  const next = (await db
    .prepare(
      `SELECT lx.${k.col} AS id FROM ${k.link} lx JOIN ${k.target} x ON x.id = lx.${k.col} AND x.user_id = lx.user_id
       WHERE lx.lead_id = ? AND lx.user_id = ? ORDER BY lx.created_at ASC, lx.rowid ASC LIMIT 1`,
    )
    .get(leadId, workspaceId)) as { id: string } | undefined;
  if (next) await db.prepare(`DELETE FROM ${k.link} WHERE lead_id = ? AND ${k.col} = ? AND user_id = ?`).run(leadId, next.id, workspaceId);
  await updateLead(workspaceId, leadId, { [k.input]: next?.id ?? null }, db);
  return true;
}

/**
 * Deja como principal a un contacto (o una empresa) que ya está asociado al lead; el que era principal pasa a ser
 * uno de los demás. Devuelve false si no está asociado; null si el lead no existe.
 */
export async function setPrimaryLeadAssoc(workspaceId: string, leadId: string, kind: LeadAssocKind, recordId: string, db: Db = getDb()): Promise<boolean | null> {
  const lead = await leadRef(workspaceId, leadId, db);
  if (!lead) return null;
  const k = KIND[kind];
  const primaryId = lead[k.col];
  if (primaryId === recordId) return true;
  const res = await db.prepare(`DELETE FROM ${k.link} WHERE lead_id = ? AND ${k.col} = ? AND user_id = ?`).run(leadId, recordId, workspaceId);
  if (!Number(res.changes ?? 0)) return false;
  if (primaryId) {
    await db.prepare(`INSERT INTO ${k.link} (lead_id, ${k.col}, user_id) VALUES (?, ?, ?) ON CONFLICT(lead_id, ${k.col}) DO NOTHING`).run(leadId, primaryId, workspaceId);
  }
  await updateLead(workspaceId, leadId, { [k.input]: recordId }, db);
  return true;
}

/**
 * Fusión de contactos o empresas: los leads del que se descarta pasan al que queda, como principal o como uno de los
 * demás, sin repetirlo. Corre dentro de la transacción de la fusión.
 */
export async function moveLeadAssoc(workspaceId: string, kind: LeadAssocKind, dropId: string, keepId: string, db: Db): Promise<void> {
  const k = KIND[kind];
  await db.prepare(`UPDATE crm_leads SET ${k.col} = ? WHERE ${k.col} = ? AND user_id = ?`).run(keepId, dropId, workspaceId);
  await db.prepare(`UPDATE OR IGNORE ${k.link} SET ${k.col} = ? WHERE ${k.col} = ? AND user_id = ?`).run(keepId, dropId, workspaceId);
  await db.prepare(`DELETE FROM ${k.link} WHERE ${k.col} = ? AND user_id = ?`).run(dropId, workspaceId);
  await db
    .prepare(`DELETE FROM ${k.link} WHERE ${k.col} = ? AND user_id = ? AND lead_id IN (SELECT id FROM crm_leads WHERE ${k.col} = ? AND user_id = ?)`)
    .run(keepId, workspaceId, keepId, workspaceId);
}
