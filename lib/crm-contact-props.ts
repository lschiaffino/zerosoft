/**
 * CRM: propiedades de fábrica de contacto que HubSpot trae de serie y acá iban
 * como propias (celular, dirección, estado o región, código postal, zona
 * horaria y LinkedIn). Clave de la API → columna de crm_contacts. La parte pura
 * que usan el servidor y el cliente.
 */
export const CONTACT_EXTRA_PROPS = [
  { key: 'mobilePhone', col: 'mobile_phone', input: 'tel' },
  { key: 'streetAddress', col: 'street_address', input: 'text' },
  { key: 'state', col: 'state', input: 'text' },
  { key: 'postalCode', col: 'postal_code', input: 'text' },
  { key: 'timeZone', col: 'time_zone', input: 'timezone' },
  { key: 'linkedinUrl', col: 'linkedin_url', input: 'url' },
] as const;

export type ContactExtraKey = (typeof CONTACT_EXTRA_PROPS)[number]['key'];
export type ContactExtraCol = (typeof CONTACT_EXTRA_PROPS)[number]['col'];

export const CONTACT_EXTRA_KEYS = CONTACT_EXTRA_PROPS.map((p) => p.key) as ContactExtraKey[];
export const CONTACT_EXTRA_COLS = CONTACT_EXTRA_PROPS.map((p) => p.col) as ContactExtraCol[];

/** Clave de la API → columna. */
export const CONTACT_EXTRA_COL_OF = Object.fromEntries(CONTACT_EXTRA_PROPS.map((p) => [p.key, p.col])) as Record<ContactExtraKey, ContactExtraCol>;

/**
 * Una zona horaria IANA con su nombre canónico ("america/new_york" →
 * "America/New_York"), '' si viene vacía y null si el runtime no la conoce.
 */
export function cleanTimeZone(raw: string): string | null {
  // "America/New York" (como la muestra el selector) y "america_slash_new_york" (HubSpot) también.
  const v = raw.trim().replace(/_slash_/gi, '/').replace(/\s+/g, '_');
  if (!v) return '';
  // Un desfase ("+03:00") no es una zona: cambia con el horario de verano.
  if (/^[+-]|^\d/.test(v)) return null;
  // Primero el nombre tal como lo lista el runtime (así no pasa a un alias viejo de ICU, p. ej. Asia/Calcutta).
  const listed = timeZoneChoices().find((z) => z.toLowerCase() === v.toLowerCase());
  if (listed) return listed;
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: v }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/** Zona horaria que manda otro CRM: HubSpot usa "america_slash_new_york". Canónica, '' o null como cleanTimeZone. */
export function cleanSourceTimeZone(raw: string): string | null {
  return cleanTimeZone(raw);
}

/** Las zonas horarias IANA para elegir (las que conoce el runtime). */
export function timeZoneChoices(): string[] {
  let zones: string[] = [];
  try {
    zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  } catch {
    zones = [];
  }
  // UTC no viene en la lista del runtime pero es una zona válida.
  return zones.includes('UTC') ? zones : ['UTC', ...zones];
}

/** Opciones del selector de zona horaria: sin elegir ('—') y las IANA, con la actual aunque el runtime no la liste. */
export function timeZoneOptions(current: string, none = '—'): Array<{ value: string; label: string }> {
  const zones = timeZoneChoices();
  const list = current && !zones.includes(current) ? [current, ...zones] : zones;
  return [{ value: '', label: none }, ...list.map((z) => ({ value: z, label: z.replace(/_/g, ' ') }))];
}

/** Orden de la tabla de contactos por una de estas propiedades (asc y _desc). */
export type ContactPropSort = ContactExtraKey | `${ContactExtraKey}_desc`;
export const CONTACT_PROP_SORTS = CONTACT_EXTRA_PROPS.flatMap((p) => [p.key, `${p.key}_desc`]) as ContactPropSort[];

/** ORDER BY de cada uno (los vacíos al final en los dos sentidos). */
export function contactPropOrders(alias: string): Record<ContactPropSort, string> {
  const out: Partial<Record<ContactPropSort, string>> = {};
  for (const p of CONTACT_EXTRA_PROPS) {
    const col = `${alias}.${p.col}`;
    out[p.key] = `${col} = '' ASC, ${col} COLLATE NOCASE ASC, ${alias}.id`;
    out[`${p.key}_desc` as ContactPropSort] = `${col} = '' ASC, ${col} COLLATE NOCASE DESC, ${alias}.id`;
  }
  return out as Record<ContactPropSort, string>;
}
