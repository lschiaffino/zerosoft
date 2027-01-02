/**
 * Registros del CRM vistos hace poco, en este navegador, por persona y workspace: solo los ids (nada de nombres), el
 * más nuevo primero. Abrir un contacto, una empresa, un deal, un ticket o un lead no escribe en la base. ⌘K los resuelve al abrirse con
 * /api/crm/recent (lib/crm-recent.ts), con el acceso de ese momento.
 */
import { CRM_RECENT_MAX, type CrmRecentKind, type CrmRecentRef } from '@/lib/crm-recent-shared';

export const CRM_RECENT_URL = '/api/crm/recent';
/** Cuántos muestra ⌘K sin tipear. */
export const CRM_RECENT_CMDK_MAX = 5;

const SEGMENTS: Record<string, CrmRecentKind> = { contacts: 'contact', companies: 'company', deals: 'deal', tickets: 'ticket', leads: 'lead' };
const HREFS: Record<CrmRecentKind, string> = { contact: 'contacts', company: 'companies', deal: 'deals', ticket: 'tickets', lead: 'leads' };
/** Páginas hermanas de la ficha que no son un registro. */
const NOT_RECORDS = new Set(['new', 'duplicates', 'import', 'board', 'settings']);

/** La ficha que muestra `pathname` (sin locale), o null: /app/crm/deals/abc → { kind: 'deal', id: 'abc' }. */
export function crmRecordFromPath(pathname: string): CrmRecentRef | null {
  const m = /^\/app\/crm\/(contacts|companies|deals|tickets|leads)\/([A-Za-z0-9_-]{1,64})\/?$/.exec(pathname);
  if (!m || NOT_RECORDS.has(m[2])) return null;
  return { kind: SEGMENTS[m[1]], id: m[2] };
}

const enc = (r: CrmRecentRef) => `${r.kind}:${r.id}`;

/** La lista guardada (ids "kind:id"), vacía si no hay o no se puede leer. */
export function parseStored(raw: string | null): string[] {
  try {
    const list = JSON.parse(raw ?? '[]') as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string' && /^(contact|company|deal|ticket|lead):[A-Za-z0-9_-]{1,64}$/.test(x)).slice(0, CRM_RECENT_MAX) : [];
  } catch {
    return [];
  }
}

/** `ref` pasa al frente, sin repetirse, hasta el tope. */
export function pushRecentRecord(list: readonly string[], ref: CrmRecentRef, max = CRM_RECENT_MAX): string[] {
  const key = enc(ref);
  return [key, ...list.filter((x) => x !== key)].slice(0, max);
}

const storageKey = (userId: string, workspaceId: string) => `zs.crm.recent.${userId}.${workspaceId}`;

function read(k: string): string | null {
  try {
    return window.localStorage.getItem(k);
  } catch {
    return null;
  }
}

/** Anota la ficha como vista ahora. */
export function rememberRecentRecord(userId: string, workspaceId: string, ref: CrmRecentRef): void {
  const k = storageKey(userId, workspaceId);
  try {
    window.localStorage.setItem(k, JSON.stringify(pushRecentRecord(parseStored(read(k)), ref)));
  } catch {
    /* sin localStorage (modo privado): no hay lista */
  }
}

/** Los guardados como parámetro de /api/crm/recent ("contact:a,deal:b"), o '' si no hay. */
export function recentRecordsParam(userId: string, workspaceId: string): string {
  return parseStored(read(storageKey(userId, workspaceId))).join(',');
}

/** Filas de /api/crm/recent → filas de ⌘K: nombre, el tipo y un dato a la derecha, y el link a la ficha. */
export function recentRecordCmdkItems(
  rows: ReadonlyArray<{ kind: CrmRecentKind; id: string; label: string; meta: string }>,
  kindLabel: (kind: CrmRecentKind) => string = () => '',
  max = CRM_RECENT_CMDK_MAX,
): Array<{ group: 'crmRecent'; label: string; meta: string; href: string }> {
  return rows.slice(0, max).map((r) => ({
    group: 'crmRecent',
    label: r.label,
    // "Deal · USD 1200": el tipo primero, así se distingue un contacto de un deal con el mismo nombre.
    meta: [kindLabel(r.kind), r.meta].filter(Boolean).join(' · '),
    href: `/app/crm/${HREFS[r.kind]}/${encodeURIComponent(r.id)}`,
  }));
}
