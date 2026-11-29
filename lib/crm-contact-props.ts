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
  const v = raw.trim();
  if (!v) return '';
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: v }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/** Zona horaria que manda otro CRM: HubSpot usa "america_slash_new_york". Canónica, '' o null como cleanTimeZone. */
export function cleanSourceTimeZone(raw: string): string | null {
  return cleanTimeZone(raw.replace(/_slash_/gi, '/'));
}

/** Las zonas horarias IANA para elegir (las que conoce el runtime). */
export function timeZoneChoices(): string[] {
  try {
    return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  } catch {
    return [];
  }
}

/** Opciones del selector de zona horaria: sin elegir ('—') y las IANA, con la actual aunque el runtime no la liste. */
export function timeZoneOptions(current: string, none = '—'): Array<{ value: string; label: string }> {
  const zones = timeZoneChoices();
  const list = current && !zones.includes(current) ? [current, ...zones] : zones;
  return [{ value: '', label: none }, ...list.map((z) => ({ value: z, label: z.replace(/_/g, ' ') }))];
}
