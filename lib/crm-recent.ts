/**
 * Registros del CRM vistos hace poco (⌘K en el CRM sin tipear, como "Recently viewed" de Salesforce, que en HubSpot
 * piden hace años: su buscador solo recuerda lo abierto desde la búsqueda). El navegador guarda solo los ids
 * (components/crm/recentRecords.ts): abrir un registro no escribe en la base. Al mostrarlos se resuelven acá, con el
 * acceso de ese momento: el workspace de la sesión, la visibilidad por owner/equipo y los pipelines ocultos. Lo
 * borrado o lo que la persona ya no ve no sale. Contactos, empresas, deals, tickets y leads.
 */
import { getDb } from './db';
import { scopeAnd, type OwnerScope } from './crm-visibility';
import { CRM_RECENT_MAX, type CrmRecentKind, type CrmRecentRef, type CrmRecentRow } from './crm-recent-shared';

export { CRM_RECENT_KINDS, CRM_RECENT_MAX, parseRecentRefs, type CrmRecentKind, type CrmRecentRef, type CrmRecentRow } from './crm-recent-shared';

const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ');

/** Una lectura por tipo: los registros de `refs` que la persona ve en su workspace, en el orden pedido. */
export async function listRecentCrmRecords(workspaceId: string, refs: readonly CrmRecentRef[], scope?: OwnerScope): Promise<CrmRecentRow[]> {
  const wanted = refs.slice(0, CRM_RECENT_MAX);
  if (!wanted.length) return [];
  const db = getDb();
  const ids = (kind: CrmRecentKind) => wanted.filter((r) => r.kind === kind).map((r) => r.id);
  const found = new Map<string, CrmRecentRow>();

  const contactIds = ids('contact');
  if (contactIds.length) {
    const s = scopeAnd('c', scope);
    const rows = (await db
      .prepare(`SELECT c.id, c.first_name, c.last_name, c.email FROM crm_contacts c WHERE c.user_id = ? AND c.id IN (${marks(contactIds.length)})${s.sql}`)
      .all(workspaceId, ...contactIds, ...s.args)) as Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null }>;
    for (const r of rows) {
      const name = `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim();
      found.set(`contact:${r.id}`, { kind: 'contact', id: r.id, label: name || r.email || '', meta: name ? (r.email ?? '') : '' });
    }
  }

  const companyIds = ids('company');
  if (companyIds.length) {
    const s = scopeAnd('co', scope);
    const rows = (await db
      .prepare(`SELECT co.id, co.name, co.domain FROM crm_companies co WHERE co.user_id = ? AND co.id IN (${marks(companyIds.length)})${s.sql}`)
      .all(workspaceId, ...companyIds, ...s.args)) as Array<{ id: string; name: string | null; domain: string | null }>;
    for (const r of rows) found.set(`company:${r.id}`, { kind: 'company', id: r.id, label: r.name || r.domain || '', meta: r.name ? (r.domain ?? '') : '' });
  }

  const dealIds = ids('deal');
  if (dealIds.length) {
    const s = scopeAnd('d', scope);
    const rows = (await db
      .prepare(`SELECT d.id, d.name, d.amount, d.currency FROM crm_deals d WHERE d.user_id = ? AND d.id IN (${marks(dealIds.length)})${s.sql}`)
      .all(workspaceId, ...dealIds, ...s.args)) as Array<{ id: string; name: string | null; amount: number | null; currency: string | null }>;
    for (const r of rows) {
      const meta = r.amount != null ? `${r.currency ?? ''} ${r.amount}`.trim() : '';
      found.set(`deal:${r.id}`, { kind: 'deal', id: r.id, label: r.name ?? '', meta });
    }
  }

  // Tickets y leads: el nombre y la etapa, con la misma visibilidad por owner/equipo que su ficha.
  for (const [kind, table, stages] of [
    ['ticket', 'crm_tickets', 'crm_ticket_stages'],
    ['lead', 'crm_leads', 'crm_lead_stages'],
  ] as const) {
    const list = ids(kind);
    if (!list.length) continue;
    const s = scopeAnd('x', scope);
    const rows = (await db
      .prepare(
        `SELECT x.id, x.name, st.name AS stage FROM ${table} x LEFT JOIN ${stages} st ON st.id = x.stage_id AND st.user_id = x.user_id
         WHERE x.user_id = ? AND x.id IN (${marks(list.length)})${s.sql}`,
      )
      .all(workspaceId, ...list, ...s.args)) as Array<{ id: string; name: string | null; stage: string | null }>;
    for (const r of rows) found.set(`${kind}:${r.id}`, { kind, id: r.id, label: r.name ?? '', meta: r.stage ?? '' });
  }

  return wanted.map((r) => found.get(`${r.kind}:${r.id}`)).filter((r): r is CrmRecentRow => Boolean(r && r.label));
}
