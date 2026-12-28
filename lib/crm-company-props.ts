/**
 * CRM: propiedades de fábrica de empresa que HubSpot trae de serie y acá iban
 * como propias (facturación anual, tipo, dirección, estado o región, código
 * postal y zona horaria). Clave de la API → columna de crm_companies. La parte
 * pura que usan el servidor y el cliente.
 */
/** Tipo de empresa (HubSpot `type`): '' = sin elegir. */
export const COMPANY_TYPES = ['prospect', 'partner', 'reseller', 'vendor', 'other'] as const;
export type CompanyType = (typeof COMPANY_TYPES)[number];

export const COMPANY_EXTRA_PROPS = [
  { key: 'annualRevenue', col: 'annual_revenue', input: 'number' },
  { key: 'companyType', col: 'company_type', input: 'select' },
  { key: 'streetAddress', col: 'street_address', input: 'text' },
  { key: 'state', col: 'state', input: 'text' },
  { key: 'postalCode', col: 'postal_code', input: 'text' },
  { key: 'timeZone', col: 'time_zone', input: 'timezone' },
] as const;

export type CompanyExtraKey = (typeof COMPANY_EXTRA_PROPS)[number]['key'];
export type CompanyExtraCol = (typeof COMPANY_EXTRA_PROPS)[number]['col'];

export const COMPANY_EXTRA_KEYS = COMPANY_EXTRA_PROPS.map((p) => p.key) as CompanyExtraKey[];
export const COMPANY_EXTRA_COLS = COMPANY_EXTRA_PROPS.map((p) => p.col) as CompanyExtraCol[];

/** Clave de la API → columna. */
export const COMPANY_EXTRA_COL_OF = Object.fromEntries(COMPANY_EXTRA_PROPS.map((p) => [p.key, p.col])) as Record<CompanyExtraKey, CompanyExtraCol>;

/** Largo máximo de cada propiedad de texto (lo que guarda el alta, el import y el sync). */
export const COMPANY_PROP_LIMITS: Record<'street_address' | 'state' | 'postal_code', number> = {
  street_address: 300,
  state: 120,
  postal_code: 40,
};

/**
 * Tipo de empresa de un texto ("Partner", "PARTNER", "Socio"…) → la clave; ''
 * si viene vacío y null si no es ninguno.
 */
export function cleanCompanyType(raw: string): CompanyType | '' | null {
  const v = raw.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (!v) return '';
  if ((COMPANY_TYPES as readonly string[]).includes(v)) return v as CompanyType;
  const alias: Record<string, CompanyType> = {
    prospecto: 'prospect',
    prospeccao: 'prospect',
    socio: 'partner',
    parceiro: 'partner',
    revendedor: 'reseller',
    distribuidor: 'reseller',
    proveedor: 'vendor',
    fornecedor: 'vendor',
    otro: 'other',
    outro: 'other',
  };
  return alias[v] ?? null;
}

/**
 * Facturación anual de un texto o número: no negativa, con dos decimales; null
 * si viene vacía o no es un número.
 */
export function cleanAnnualRevenue(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const text = typeof raw === 'number' ? '' : String(raw).replace(/[^\d.-]/g, '');
  if (typeof raw !== 'number' && !/\d/.test(text)) return null;
  const n = typeof raw === 'number' ? raw : Number(text);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

