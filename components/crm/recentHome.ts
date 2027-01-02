/** Filas del bloque "Recently viewed" del inicio del CRM (components/crm/CrmRecentViewed.tsx). Sin DOM. */
import type { CrmRecentKind, CrmRecentRow } from '@/lib/crm-recent-shared';
import { formatMoney } from '@/lib/crm-money';
import { recentRecordCmdkItems } from './recentRecords';

/** Cuántos muestra el inicio. */
export const CRM_RECENT_HOME_MAX = 6;

export interface CrmRecentHomeItem {
  label: string;
  /** El dato del registro (email, dominio, monto), sin el tipo. */
  meta: string;
  /** El tipo ("Deal"), que va a la derecha. */
  kind: string;
  href: string;
}

/**
 * El monto de un deal como lo muestra el resto del inicio: lib/crm-recent.ts lo manda como "USD 1200" y acá sale
 * "$1,200" (o "US$ 1.200" en es). Cualquier otro dato queda igual.
 */
export function recentMetaDisplay(kind: CrmRecentKind, meta: string, locale: string): string {
  if (kind !== 'deal') return meta;
  const m = /^([A-Za-z]{3}) (-?\d+(?:\.\d+)?)$/.exec(meta);
  return m ? formatMoney(Number(m[2]), m[1], locale) : meta;
}

/** Filas de /api/crm/recent → filas del inicio, en el orden recibido (el más nuevo primero), hasta `max`. */
export function recentHomeItems(
  rows: ReadonlyArray<CrmRecentRow>,
  kindLabel: (kind: CrmRecentKind) => string,
  locale = 'en',
  max = CRM_RECENT_HOME_MAX,
): CrmRecentHomeItem[] {
  return recentRecordCmdkItems(rows, () => '', max).map((item, i) => ({
    label: item.label,
    meta: recentMetaDisplay(rows[i].kind, item.meta, locale),
    kind: kindLabel(rows[i].kind),
    href: item.href,
  }));
}

/** Cuántas filas de carga mostrar: las guardadas ("contact:a,deal:b"), hasta `max`. */
export function recentHomeSkeletonCount(param: string, max = CRM_RECENT_HOME_MAX): number {
  return param ? Math.min(param.split(',').length, max) : 0;
}
