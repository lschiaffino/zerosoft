/** Tipos y parseo de los registros vistos hace poco (sin base: también los usa el navegador). Ver lib/crm-recent.ts. */
export const CRM_RECENT_KINDS = ['contact', 'company', 'deal', 'ticket', 'lead'] as const;
export type CrmRecentKind = (typeof CRM_RECENT_KINDS)[number];
export interface CrmRecentRef {
  kind: CrmRecentKind;
  id: string;
}
export interface CrmRecentRow extends CrmRecentRef {
  label: string;
  meta: string;
}

/** Cuántos registros se recuerdan y se resuelven como mucho. */
export const CRM_RECENT_MAX = 12;

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** "contact:abc,deal:xyz" → refs válidas, sin repetidos, en orden, hasta el tope. */
export function parseRecentRefs(raw: string | null | undefined): CrmRecentRef[] {
  const out: CrmRecentRef[] = [];
  const seen = new Set<string>();
  for (const part of (raw ?? '').split(',')) {
    const [kind, id, extra] = part.trim().split(':');
    if (extra !== undefined || !id || !SAFE_ID.test(id) || !(CRM_RECENT_KINDS as readonly string[]).includes(kind)) continue;
    const key = `${kind}:${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ kind: kind as CrmRecentKind, id });
    if (out.length >= CRM_RECENT_MAX) break;
  }
  return out;
}
