/**
 * CRM — import CSV de contactos, empresas y deals. Server-only.
 *
 * Las filas llegan ya mapeadas y saneadas por app/api/crm/import (sanitizeRows).
 * Además de los campos propios, cada entidad acepta:
 * - ownerEmail: email (o nombre completo, como exporta HubSpot) de una persona
 *   del workspace. Desconocido → aviso y queda el owner por defecto.
 * - custom: { name: valor crudo } de los custom fields de la entidad, que se
 *   convierten según su tipo (lo que no valida se descarta con aviso).
 * - Asociaciones: contactos → empresa (companyName/companyDomain, se crea si no
 *   existe, queda primaria); empresas → empresa madre (solo si existe); deals →
 *   empresa (se crea si no existe, primaria) y contactos por email (se crean).
 *
 * Los avisos van en `errors` con el prefijo "Row N:" igual que los errores.
 */
import { coerceCustomFieldValue, customDateTime } from './crm-custom-fields';
import { CrmRefError } from './crm-refs';
import { isAllowedOption, isBuiltinValue, listOptionSets, matchOption, type OptionSets } from './crm-property-options';
import { catchEmailTaken, ContactEmailTakenError, hasEmailSql } from './crm-contact-email';
import { assertUniqueCustom, CrmUniqueValueError, findByUniqueValue, type UniqueEntity } from './crm-unique';
import { UNIQUE_FIELD_TYPES } from './crm-custom-fields';
import { setParentCompany } from './crm-assoc';
import { getCrmSettings } from './crm-currency';
import { COMMA_DECIMAL_CURRENCIES } from './books-money';
import { DEAL_TYPES, type DealType } from './crm-constants';
import {
  createCompany,
  createContact,
  createDeal,
  listCustomFields,
  listPipelinesWithStages,
  moveDeal,
  parseCustom,
  updateCompany,
  updateContact,
  updateDeal,
  type CompanyInput,
  type ContactWriteOpts,
} from './crm';
import {
  ensureMigrated,
  getClient,
  getDb,
  txDb,
  type CrmCustomFieldRow,
  type CrmImportPresetRow,
  type Db,
} from './db';
import { ownerScopeSql, type OwnerScope } from './crm-visibility';
import { createTicket, ensureTicketPipelines, updateTicket, type CrmTicketPriority, type CrmTicketSource, type TicketInput } from './crm-tickets';
import { cleanTimeZone } from './crm-contact-props';
import { cleanAnnualRevenue, cleanCompanyType } from './crm-company-props';

/**
 * Tipo de deal de un CSV: "New Business", "newbusiness", "Negocio nuevo"…
 * → DEAL_TYPES. undefined si no se reconoce.
 */
export function importDealType(raw: string | undefined): DealType | undefined {
  const v = (raw ?? '').toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');
  if (!v) return undefined;
  if ((DEAL_TYPES as readonly string[]).includes(v)) return v as DealType;
  if (['new', 'nuevo', 'novo', 'negocionuevo', 'novonegocio', 'novonegocios', 'nuevonegocio'].includes(v)) return 'newbusiness';
  if (['existing', 'existente', 'negocioexistente', 'clienteexistente', 'upsell', 'renewal'].includes(v)) return 'existingbusiness';
  // Salesforce: "New Customer", "Existing Customer - Upgrade"…
  if (v.startsWith('new')) return 'newbusiness';
  if (v.startsWith('existing')) return 'existingbusiness';
  return undefined;
}

/** Un valor único que ya tiene otro registro: esa fila no se importa (el resto sí). */
async function catchUnique<T>(p: Promise<T>): Promise<T | CrmUniqueValueError> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof CrmUniqueValueError) return e;
    throw e;
  }
}

/**
 * Lifecycle o lead status de una fila → una opción activa del workspace (por
 * clave, por el mapeo de HubSpot o por nombre). Una desconocida o archivada se
 * deja afuera con un aviso: la fila se importa igual.
 */
function rowOption(sets: OptionSets, prop: 'lifecycle' | 'leadStatus', raw: string | undefined, rowNo: number, errors: string[]): string | undefined {
  const v = (raw ?? '').trim();
  if (!v) return undefined;
  const field = prop === 'lifecycle' ? 'lifecycleStage' : 'leadStatus';
  // Primero el texto tal cual (una propia que se llama "Attempted to contact" gana); después el mapeo de otros CRMs.
  const hit = matchOption(sets[prop], v) ?? matchOption(sets[prop], normalizeImportValue(field, v));
  if (hit && isAllowedOption(sets[prop], hit)) return hit;
  errors.push(`Row ${rowNo}: ${prop === 'lifecycle' ? 'lifecycle stage' : 'lead status'} "${v.slice(0, 60)}" is not an active option, left out`);
  return undefined;
}

/**
 * Deal type de una fila → una opción activa del workspace: por clave o nombre
 * (las propias y renombradas) y, si no, el mapeo de otros CRMs ("New
 * Business", "Negocio nuevo"…). Una desconocida o archivada queda vacía con un
 * aviso: la fila se importa igual.
 */
function rowDealType(sets: OptionSets, raw: string | undefined, rowNo: number, errors: string[]): string | undefined {
  const v = (raw ?? '').trim();
  if (!v) return undefined;
  const hit = matchOption(sets.dealType, v) ?? importDealType(v) ?? null;
  if (hit && isAllowedOption(sets.dealType, hit)) return hit;
  errors.push(`Row ${rowNo}: deal type "${v.slice(0, 60)}" is not an active option, left out`);
  return undefined;
}

/**
 * Origen de una fila → una opción del workspace: por clave o nombre y, si no,
 * el mapeo de otros CRMs ("Organic search" → organic). Uno de fábrica vale
 * siempre; uno propio tiene que estar activo. Si no, queda afuera con un aviso.
 */
function rowSource(sets: OptionSets, raw: string | undefined, rowNo: number, errors: string[]): string | undefined {
  const v = (raw ?? '').trim();
  if (!v) return undefined;
  const hit = matchOption(sets.source, v) ?? matchOption(sets.source, normalizeImportValue('source', v));
  if (hit && (isBuiltinValue('source', hit) || isAllowedOption(sets.source, hit))) return hit;
  errors.push(`Row ${rowNo}: source "${v.slice(0, 60)}" is not an active option, left out`);
  return undefined;
}

/** Zona horaria de una fila → su nombre IANA canónico; una que no existe queda afuera con un aviso (la fila entra igual). */
function rowTimeZone(raw: string | undefined, rowNo: number, errors: string[]): string | undefined {
  const v = (raw ?? '').trim();
  if (!v) return undefined;
  const tz = cleanTimeZone(v);
  if (tz) return tz;
  errors.push(`Row ${rowNo}: time zone "${v.slice(0, 60)}" is not a known time zone, left out`);
  return undefined;
}

/** Facturación anual de una fila: un número no negativo; otra cosa queda afuera con un aviso. */
function rowAnnualRevenue(raw: string | number | null | undefined, rowNo: number, errors: string[], currency?: string): number | undefined {
  if (raw === null || raw === undefined || String(raw).trim() === '') return undefined;
  // "1.234.567,50", "$1,200,000", "USD 2 000 000": el mismo lector que los montos de deals.
  const n = cleanAnnualRevenue(parseAmount(typeof raw === 'number' ? raw : String(raw), currency));
  if (n !== null) return n;
  errors.push(`Row ${rowNo}: annual revenue "${String(raw).slice(0, 60)}" is not a number, left out`);
  return undefined;
}

/** Tipo de empresa de una fila ("Partner", "Socio"…); uno desconocido queda afuera con un aviso. */
function rowCompanyType(raw: string | undefined, rowNo: number, errors: string[]): string | undefined {
  const v = (raw ?? '').trim();
  if (!v) return undefined;
  const t = cleanCompanyType(v);
  if (t) return t;
  errors.push(`Row ${rowNo}: company type "${v.slice(0, 60)}" is not a known type, left out`);
  return undefined;
}

/** Prioridad de una fila → una opción activa del workspace (por clave o nombre); una desconocida o archivada queda afuera con un aviso. */
function rowPriority(sets: OptionSets, raw: string | undefined, rowNo: number, errors: string[]): string | undefined {
  const v = (raw ?? '').trim();
  if (!v) return undefined;
  const hit = matchOption(sets.priority, v);
  if (hit && isAllowedOption(sets.priority, hit)) return hit;
  errors.push(`Row ${rowNo}: priority "${v.slice(0, 60)}" is not an active option, left out`);
  return undefined;
}

/** Sin el valor ni el registro que lo tiene: solo el campo (puede ser de alguien que no ve). */
function uniqueRowError(rowNo: number, e: CrmUniqueValueError): string {
  return `Row ${rowNo}: "${e.field}" must be unique and another record already has that value, skipped`;
}

// ---------- Tipos ----------

export interface MappedContactRow {
  /** Record ID de un contacto de este workspace: la fila actualiza ese contacto (como el Record ID de HubSpot). */
  recordId?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  jobTitle?: string;
  website?: string;
  city?: string;
  country?: string;
  mobilePhone?: string;
  streetAddress?: string;
  state?: string;
  postalCode?: string;
  timeZone?: string;
  linkedinUrl?: string;
  lifecycleStage?: string;
  leadStatus?: string;
  source?: string;
  ownerEmail?: string;
  companyName?: string;
  companyDomain?: string;
  custom?: Record<string, string>;
}

export interface MappedCompanyRow {
  /** Record ID de una empresa de este workspace: la fila actualiza esa empresa. */
  recordId?: string;
  name?: string;
  domain?: string;
  industry?: string;
  employees?: number | null;
  phone?: string;
  website?: string;
  city?: string;
  country?: string;
  /** Propiedades de fábrica (lib/crm-company-props.ts): el texto del archivo, que importCompanies interpreta. */
  annualRevenue?: string | number | null;
  companyType?: string;
  streetAddress?: string;
  state?: string;
  postalCode?: string;
  timeZone?: string;
  lifecycleStage?: string;
  ownerEmail?: string;
  parentCompanyName?: string;
  parentCompanyDomain?: string;
  custom?: Record<string, string>;
}

export interface MappedDealRow {
  /** Record ID de un deal de este workspace: la fila actualiza ese deal. */
  recordId?: string;
  name?: string;
  pipeline?: string;
  stage?: string;
  amount?: string | number;
  currency?: string;
  closeDate?: string;
  ownerEmail?: string;
  priority?: string;
  source?: string;
  description?: string;
  dealType?: string;
  nextStep?: string;
  wonReason?: string;
  companyName?: string;
  companyDomain?: string;
  contactEmail?: string;
  custom?: Record<string, string>;
}

export interface MappedTicketRow {
  /** Record ID de un ticket de este workspace: la fila actualiza ese ticket. */
  recordId?: string;
  name?: string;
  description?: string;
  /** Pipeline de tickets por nombre (la etapa se busca en él). */
  pipeline?: string;
  stage?: string;
  priority?: string;
  source?: string;
  ownerEmail?: string;
  /** El contacto del ticket (el primer email de la celda). */
  contactEmail?: string;
  companyName?: string;
  companyDomain?: string;
  custom?: Record<string, string>;
}

export type ImportMode = 'skip' | 'update';
export type ImportEntityName = 'contacts' | 'companies' | 'deals' | 'tickets' | 'activities';

export interface ImportResult {
  total: number;
  created: number;
  updated: number;
  skipped: number;
  errors: string[];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_FIND_RE = /[^\s@<>()"';,]+@[^\s@<>()"';,]+\.[^\s@<>()"';,]+/g;

export function emptyResult(total: number): ImportResult {
  return { total, created: 0, updated: 0, skipped: 0, errors: [] };
}

/** El archivo del que salen las filas: va al historial (lib/crm-import-history.ts). */
export interface ImportSource {
  /** Persona que importa (no el owner del workspace). */
  actorId?: string;
  fileName?: string;
  /** Encabezados del CSV original. */
  headers?: string[];
  /** Celdas originales de cada fila, alineadas con las filas que se importan. */
  rows?: string[][];
}

export interface ImportOpts extends ContactWriteOpts {
  source?: ImportSource;
  /**
   * Propiedad de valor único (custom field con is_unique) que encuentra el
   * registro a actualizar, como elegir un "unique identifier" en el import de
   * HubSpot. El Record ID gana; una fila sin ese valor, o con uno que ningún
   * registro tiene, sigue con la clave de siempre (email, dominio o nombre del
   * deal). La ruta valida que sea única y que la persona la edite.
   */
  matchField?: string;
  /**
   * Número de fila en el archivo de cada fila que se pasa (para los errores y
   * el archivo de errores), cuando el importador recibe solo algunas filas del
   * archivo: el import de varios objetos (lib/crm-import-multi.ts).
   */
  rowNumbers?: number[];
  /**
   * Empresas: una fila sin dominio encuentra la empresa por su nombre (como el
   * vínculo de un contacto a su empresa), en vez de crear otra. Lo usa el import
   * de varios objetos, donde la empresa de cada fila puede venir solo con nombre.
   */
  matchCompanyByName?: boolean;
}

/** Fila con errores o avisos, con sus celdas originales (para el archivo de errores). */
export interface ImportErrorRow {
  row: number;
  /** false: la fila no entró (error); true: entró con avisos. */
  imported: boolean;
  cells: string[];
  messages: string[];
}

export type ImportRecordEntity = 'contact' | 'company' | 'deal' | 'ticket' | 'activity';

/** Lo que el import anota mientras corre: filas que entraron y registros que creó. */
export class ImportLog {
  readonly done = new Set<number>();
  readonly created: Array<{ entity: ImportRecordEntity; id: string }> = [];
  add(entity: ImportRecordEntity, id: string): void {
    this.created.push({ entity, id });
  }
}

const ROW_MSG = /^Row (\d+): ([\s\S]*)$/;
const MAX_CELL = 2000;

/**
 * Agrupa los mensajes "Row N: ..." por fila, con las celdas originales de esa
 * fila (si vinieron) y si la fila entró o no. Un mensaje sin número de fila va
 * en la fila 0, sin celdas. Puro.
 */
export function importErrorRows(errors: string[], done: ReadonlySet<number>, sourceRows?: string[][]): ImportErrorRow[] {
  const byRow = new Map<number, string[]>();
  for (const e of errors) {
    const m = ROW_MSG.exec(e);
    const row = m ? Number(m[1]) : 0;
    const list = byRow.get(row) ?? [];
    list.push(m ? m[2] : e);
    byRow.set(row, list);
  }
  return [...byRow.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([row, messages]) => ({
      row,
      imported: row > 0 && done.has(row),
      cells: row > 0 ? (sourceRows?.[row - 1] ?? []).map((c) => String(c ?? '').slice(0, MAX_CELL)) : [],
      messages,
    }));
}

export async function recordImport(
  userId: string,
  entity: string,
  mode: ImportMode,
  result: ImportResult,
  log: ImportLog,
  source: ImportSource | undefined,
  db: Db = getDb(),
): Promise<void> {
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO crm_imports (id, user_id, entity, total, created, updated, skipped, errors, actor_id, file_name, mode, headers, error_rows)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      userId,
      entity,
      result.total,
      result.created,
      result.updated,
      result.skipped,
      JSON.stringify(result.errors),
      source?.actorId ?? userId,
      (source?.fileName ?? '').slice(0, 255),
      mode,
      JSON.stringify((source?.headers ?? []).slice(0, 500).map((h) => String(h).slice(0, 255))),
      JSON.stringify(importErrorRows(result.errors, log.done, source?.rows)),
    );
  // Qué creó: deshacer borra esto (y no lo actualizado).
  for (let i = 0; i < log.created.length; i += 200) {
    const part = log.created.slice(i, i + 200);
    await db
      .prepare(`INSERT OR IGNORE INTO crm_import_records (import_id, entity, record_id) VALUES ${part.map(() => '(?, ?, ?)').join(', ')}`)
      .run(...part.flatMap((r) => [id, r.entity, r.id]));
  }
}

// ---------- Normalización (puro) ----------

const HUBSPOT_LIFECYCLE: Record<string, string> = {
  subscriber: 'subscriber',
  lead: 'lead',
  marketingqualifiedlead: 'mql',
  mql: 'mql',
  salesqualifiedlead: 'sql',
  sql: 'sql',
  opportunity: 'opportunity',
  customer: 'customer',
  evangelist: 'evangelist',
  other: 'lead',
};

const HUBSPOT_LEAD_STATUS: Record<string, string> = {
  new: 'new',
  open: 'open',
  inprogress: 'in_progress',
  opendeal: 'open_deal',
  unqualified: 'unqualified',
  attemptedtocontact: 'in_progress',
  connected: 'connected',
  badtiming: 'bad_timing',
};

const HUBSPOT_SOURCE: Record<string, string> = {
  organicsearch: 'organic',
  organic: 'organic',
  referrals: 'referral',
  referral: 'referral',
  paidsearch: 'ads',
  paidsocial: 'ads',
  ads: 'ads',
  socialmedia: 'social',
  organicsocial: 'social',
  social: 'social',
  emailmarketing: 'email',
  email: 'email',
  offlinesources: 'event',
  offline: 'event',
  aireferrals: 'referral',
  event: 'event',
  directtraffic: 'other',
  othercampaigns: 'other',
  other: 'other',
};

export const norm = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/**
 * Traduce valores de HubSpot ("Marketing Qualified Lead", "In Progress",
 * "Organic Search"…) a nuestros enums antes de validar. Lo demás pasa igual.
 */
export function normalizeImportValue(field: string, value: string): string {
  const n = norm(value);
  if (field === 'lifecycleStage') return HUBSPOT_LIFECYCLE[n] ?? value;
  if (field === 'leadStatus') return HUBSPOT_LEAD_STATUS[n] ?? value;
  if (field === 'source') return HUBSPOT_SOURCE[n] ?? value;
  return value;
}

/**
 * "1,234.50", "1.234,50", "$1,234", "USD 1 234" → número (null si no es un monto).
 * Con `currency` de las que se escriben con punto de miles (ARS, BRL, EUR…),
 * "1.500" es mil quinientos, como lo escribe la gente en esos países; con otra
 * moneda, o sin moneda, sigue siendo 1,5.
 */
export function parseAmount(raw: string | number | undefined, currency?: string): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  let s = raw.replace(/[^\d.,-]/g, '');
  if (!/\d/.test(s)) return null;
  if (currency && COMMA_DECIMAL_CURRENCIES.has(currency.toUpperCase()) && /^-?[1-9]\d{0,2}\.\d{3}$/.test(s)) {
    s = s.replace('.', '');
  }
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    // El último separador es el decimal.
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (lastComma >= 0) {
    // Solo comas: decimal si hay una sola con 1-2 dígitos después; si no, miles.
    s = /^-?\d+,\d{1,2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '');
  } else if ((s.match(/\./g) ?? []).length > 1) {
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function validYmd(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Orden de una fecha con barras o puntos: mes primero (MM/DD) o día primero (DD/MM). */
export type DateOrder = 'mdy' | 'dmy';

const SLASH_DATE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/;

/**
 * Fecha → 'YYYY-MM-DD'. Acepta ISO (con hora), MM/DD/YYYY y DD/MM/YYYY cuando
 * no es ambiguo (un día > 12). Ambiguo → `order` (por defecto MM/DD, el formato
 * de los exports de HubSpot; el import pasa el de la columna, detectDateOrder).
 */
export function parseImportDate(raw: string | undefined, order: DateOrder = 'mdy'): string | null {
  const v = (raw ?? '').trim();
  if (!v) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v);
  if (m) return validYmd(Number(m[1]), Number(m[2]), Number(m[3]));
  m = SLASH_DATE.exec(v);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = Number(m[3]);
    if (a > 12) return validYmd(y, b, a);
    if (b > 12) return validYmd(y, a, b);
    return order === 'dmy' ? validYmd(y, b, a) : validYmd(y, a, b);
  }
  return null;
}

/**
 * Orden día/mes de una columna mirando todo el archivo: si alguna fecha solo
 * puede ser día primero (25/03/2026) y ninguna solo mes primero, la columna es
 * DD/MM y "05/03/2026" es 5 de marzo. Sin pistas, o con pistas para los dos
 * lados, MM/DD como siempre.
 */
export function detectDateOrder(values: Iterable<string | undefined>): DateOrder {
  let dayFirst = false;
  let monthFirst = false;
  for (const raw of values) {
    const m = SLASH_DATE.exec((raw ?? '').trim());
    if (!m) continue;
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a > 12 && b <= 12) dayFirst = true;
    else if (b > 12 && a <= 12) monthFirst = true;
  }
  return dayFirst && !monthFirst ? 'dmy' : 'mdy';
}

/**
 * Filas con las fechas de las columnas día primero ya en 'YYYY-MM-DD', así el
 * resto del import (parseImportDate, coerceCustom, match por campo único) las
 * lee bien. `fields`: columnas propias de fecha (closeDate); `customDates`:
 * campos personalizados de tipo fecha o fecha y hora. Lo que no se puede leer
 * queda igual, para que el aviso de la fila muestre lo que vino. No muta `rows`.
 */
export function normalizeImportDates<T extends { custom?: Record<string, string> }>(
  rows: T[],
  fields: ReadonlyArray<keyof T & string>,
  customDates: readonly string[],
): T[] {
  const fix = (v: string | undefined): string | undefined => {
    const t = (v ?? '').trim();
    // Solo fechas sin hora: una fecha y hora en otro formato sigue con su aviso.
    if (!/^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}$/.test(t)) return v;
    return parseImportDate(t, 'dmy') ?? v;
  };
  const dmyFields = fields.filter((f) => detectDateOrder(rows.map((r) => r[f] as string | undefined)) === 'dmy');
  const dmyCustom = customDates.filter((n) => detectDateOrder(rows.map((r) => r.custom?.[n])) === 'dmy');
  if (!dmyFields.length && !dmyCustom.length) return rows;
  return rows.map((r) => {
    const out = { ...r };
    for (const f of dmyFields) if (typeof out[f] === 'string') (out as Record<string, unknown>)[f] = fix(out[f] as string);
    if (out.custom && dmyCustom.some((n) => n in out.custom!)) {
      const custom = { ...out.custom };
      for (const n of dmyCustom) if (typeof custom[n] === 'string') custom[n] = fix(custom[n])!;
      out.custom = custom;
    }
    return out;
  });
}

/** Campos personalizados de fecha (o fecha y hora) de un objeto, para normalizeImportDates. */
function customDateNames(defs: ReadonlyArray<Pick<CrmCustomFieldRow, 'name' | 'type'>>): string[] {
  return defs.filter((d) => d.type === 'date' || d.type === 'datetime').map((d) => d.name);
}

/** Emails dentro de un texto ("Jane Doe (jane@x.com); bob@y.com"). */
export function extractEmails(raw: string | undefined): Array<{ email: string; name: string }> {
  const v = raw ?? '';
  const out: Array<{ email: string; name: string }> = [];
  const seen = new Set<string>();
  for (const part of v.split(/[;\n]/)) {
    const emails = part.match(EMAIL_FIND_RE) ?? [];
    for (const e of emails) {
      const email = e.toLowerCase();
      if (seen.has(email) || !EMAIL_RE.test(email)) continue;
      seen.add(email);
      const name = emails.length === 1 ? part.replace(e, '').replace(/[()<>"]/g, '').trim() : '';
      out.push({ email, name });
    }
  }
  return out;
}

/** Dominio limpio: sin protocolo, www, path ni mayúsculas. */
export function cleanDomain(raw: string | undefined): string {
  return (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '');
}

/**
 * Valores de lower(domain) que cuentan como la misma empresa que `domain` (ya
 * limpio): el dominio y con `www.` adelante, que es como queda una empresa
 * cargada a mano con el dominio copiado del navegador.
 */
export function domainMatches(domain: string): [string, string] {
  return [domain, `www.${domain}`];
}

// ---------- Contexto por import ----------

export interface Person {
  id: string;
  email: string;
  name: string;
}

/** Owner del workspace y miembros de sus teams (para resolver owners por email o nombre). */
export async function workspacePeople(userId: string, db: Db = getDb()): Promise<Person[]> {
  return (await db
    .prepare(
      `SELECT id, email, COALESCE(name, '') AS name FROM users
       WHERE id = ? OR id IN (
         SELECT m.user_id FROM team_members m JOIN teams t ON t.id = m.team_id WHERE t.owner_id = ? AND m.role != 'guest')`,
    )
    .all(userId, userId)) as Person[];
}

export function resolveOwner(
  people: Person[],
  value: string | undefined,
  rowNo: number,
  warnings: string[],
): string | undefined {
  const v = (value ?? '').trim();
  if (!v) return undefined;
  const lower = v.toLowerCase();
  const hit =
    people.find((p) => p.email.toLowerCase() === lower) ??
    people.find((p) => p.name && p.name.trim().toLowerCase() === lower);
  if (!hit) {
    warnings.push(`Row ${rowNo}: owner "${v}" not found, kept default`);
    return undefined;
  }
  return hit.id;
}

function parseOptions(json: string): string[] {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((o): o is string => typeof o === 'string') : [];
  } catch {
    return [];
  }
}

/** Convierte los valores crudos de custom fields según el tipo declarado. */
export function coerceCustom(
  defs: Pick<CrmCustomFieldRow, 'name' | 'type' | 'options'>[],
  raw: Record<string, string> | undefined,
  rowNo: number,
  warnings: string[],
  /** Moneda base del workspace: decide cómo se leen "1.500" en los campos de moneda. */
  currency?: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!raw) return out;
  for (const [name, value] of Object.entries(raw)) {
    const v = value.trim();
    if (!v) continue;
    const def = defs.find((d) => d.name === name);
    if (!def) continue;
    const bad = () => warnings.push(`Row ${rowNo}: invalid value "${v}" for ${name}, skipped`);
    switch (def.type) {
      case 'number': {
        const n = parseAmount(v);
        if (n === null) bad();
        else out[name] = n;
        break;
      }
      case 'boolean': {
        const n = norm(v);
        if (['yes', 'true', '1', 'si', 'sim', 'y'].includes(n)) out[name] = true;
        else if (['no', 'false', '0', 'nao', 'n'].includes(n)) out[name] = false;
        else bad();
        break;
      }
      case 'date': {
        const d = parseImportDate(v);
        if (!d) bad();
        else out[name] = d;
        break;
      }
      case 'select': {
        const opt = parseOptions(def.options).find((o) => o.toLowerCase() === v.toLowerCase());
        if (!opt) bad();
        else out[name] = opt;
        break;
      }
      case 'currency': {
        const n = parseAmount(v, currency);
        if (n === null) bad();
        else out[name] = n;
        break;
      }
      case 'multiselect':
      case 'url':
      case 'phone': {
        // Multiselección: "A, B" sin importar mayúsculas contra las opciones.
        const value =
          def.type === 'multiselect'
            ? v
                .split(/[,;]/)
                .map((x) => parseOptions(def.options).find((o) => o.toLowerCase() === x.trim().toLowerCase()) ?? x.trim())
            : v;
        const coerced = coerceCustomFieldValue(def, value);
        if (coerced === undefined || coerced === null) bad();
        else out[name] = coerced;
        break;
      }
      case 'datetime': {
        // ISO o "YYYY-MM-DD HH:MM" (UTC); una fecha sola en cualquier formato del import, a medianoche UTC.
        // Con una hora en otro formato ("11/29/2026 3:30 PM") no se adivina: queda afuera con aviso.
        const exact = customDateTime(v);
        const day = exact || /\d{1,2}:\d{2}/.test(v) ? null : parseImportDate(v);
        const at = exact ?? (day ? `${day}T00:00:00.000Z` : null);
        if (!at) bad();
        else out[name] = at;
        break;
      }
      case 'textarea': {
        const text = coerceCustomFieldValue(def, value);
        if (typeof text === 'string' && text) out[name] = text;
        break;
      }
      case 'user':
        // Se importa el id tal cual: no hay un mapeo confiable de nombres a personas.
        out[name] = v.slice(0, 64);
        break;
      default:
        out[name] = v.slice(0, 500);
    }
  }
  return out;
}

/** ' AND <cond>' de alcance sobre crm_companies/crm_contacts/crm_deals sin alias ('' sin alcance). */
export function inScope(table: 'crm_companies' | 'crm_contacts' | 'crm_deals', scope: OwnerScope | undefined): { sql: string; args: string[] } {
  const c = ownerScopeSql(table, scope);
  return c.sql ? { sql: ` AND ${c.sql}`, args: c.args } : { sql: '', args: [] };
}

/**
 * Empresa por dominio, si no por nombre (sin importar mayúsculas). Solo del
 * workspace y, con `scope` (quien importa), solo una que esa persona ve.
 * `create` la crea si no existe (con lo que haya: nombre y/o dominio); si
 * existe una con ese dominio o nombre que la persona no ve, no se crea otra ni
 * se vincula: queda sin empresa.
 */
/**
 * Registro por Record ID, del workspace y (con `scope`) solo uno que quien
 * importa ve. Un id que no existe y uno que la persona no ve dan lo mismo:
 * la fila sale con "not found".
 */
export async function findByRecordId<T extends { id: string }>(
  db: Db,
  table: 'crm_companies' | 'crm_contacts' | 'crm_deals',
  userId: string,
  recordId: string,
  scope: OwnerScope | undefined,
  cols = 'id',
): Promise<T | undefined> {
  const c = inScope(table, scope);
  return (await db.prepare(`SELECT ${cols} FROM ${table} WHERE user_id = ? AND id = ?${c.sql}`).get(userId, recordId, ...c.args)) as T | undefined;
}

/** El campo de `matchField` si es una propiedad única de la entidad (texto, número, url o teléfono). */
function matchDefOf(defs: CrmCustomFieldRow[], matchField: string | undefined): { name: string; type: string } | null {
  if (!matchField) return null;
  const def = defs.find((d) => d.name === matchField && !!d.is_unique && UNIQUE_FIELD_TYPES.has(d.type));
  return def ? { name: def.name, type: def.type } : null;
}

/**
 * Registro por el valor de la propiedad única elegida como clave (solo uno
 * que quien importa ve). Sin clave o sin valor en la fila: undefined.
 */
async function findByMatchValue<T extends { id: string }>(
  db: Db,
  entity: UniqueEntity,
  userId: string,
  def: { name: string; type: string } | null,
  rawCustom: Record<string, string> | undefined,
  scope: OwnerScope | undefined,
  cols = 'id',
): Promise<T | undefined> {
  if (!def) return undefined;
  const value = rawCustom?.[def.name];
  if (value === undefined) return undefined;
  const table = entity === 'contacts' ? 'crm_contacts' : entity === 'companies' ? 'crm_companies' : 'crm_deals';
  return (await findByUniqueValue<T>(userId, entity, def, value, { scope: ownerScopeSql(table, scope), cols }, db)) ?? undefined;
}

export function recordIdNotFound(rowNo: number, recordId: string): string {
  return `Row ${rowNo}: record ID "${recordId}" not found, skipped`;
}

export async function findCompany(
  userId: string,
  q: { name?: string; domain?: string },
  db: Db,
  create: boolean,
  scope?: OwnerScope,
): Promise<{ id: string; created: boolean } | null> {
  const domain = cleanDomain(q.domain);
  const name = (q.name ?? '').trim();
  const byDomain = (s?: OwnerScope) => {
    const c = inScope('crm_companies', s);
    return db
      .prepare(`SELECT id FROM crm_companies WHERE user_id = ? AND domain != '' AND lower(domain) IN (?, ?)${c.sql} ORDER BY created_at, id LIMIT 1`)
      .get(userId, ...domainMatches(domain), ...c.args) as Promise<{ id: string } | undefined>;
  };
  const byName = (s?: OwnerScope) => {
    const c = inScope('crm_companies', s);
    return db
      .prepare(`SELECT id FROM crm_companies WHERE user_id = ? AND lower(name) = lower(?)${c.sql} ORDER BY created_at, id LIMIT 1`)
      .get(userId, name, ...c.args) as Promise<{ id: string } | undefined>;
  };
  if (domain) {
    const row = await byDomain(scope);
    if (row) return { id: row.id, created: false };
  }
  if (name) {
    const row = await byName(scope);
    if (row) return { id: row.id, created: false };
  }
  if (!create || (!name && !domain)) return null;
  if (scope && ((domain && (await byDomain())) || (name && (await byName())))) return null;
  const company = await createCompany(userId, { name: name || domain, domain }, db);
  return { id: company.id, created: true };
}

async function mergedCustom(
  db: Db,
  table: 'crm_contacts' | 'crm_companies' | 'crm_deals',
  id: string,
  next: Record<string, unknown>,
): Promise<Record<string, unknown> | undefined> {
  if (!Object.keys(next).length) return undefined;
  const row = (await db.prepare(`SELECT custom FROM ${table} WHERE id = ?`).get(id)) as { custom: string } | undefined;
  return { ...parseCustom(row?.custom ?? null), ...next };
}

// ---------- Contacts ----------

/**
 * Importa contactos con dedupe por lower(email).
 * - email existente → mode 'update' actualiza los campos provistos; mode 'skip' lo salta.
 * - email vacío → siempre crea (no hay clave para deduplicar).
 * - email inválido → no se importa; queda en errors.
 * Todo en una transacción; graba el resumen en crm_imports.
 */
export async function importContacts(
  userId: string,
  rows: MappedContactRow[],
  mode: ImportMode,
  opts: ImportOpts = {},
): Promise<ImportResult> {
  const result = emptyResult(rows.length);
  const log = new ImportLog();
  const writeOpts: ContactWriteOpts = { linkScope: opts.linkScope, onCompanyCreated: (id) => log.add('company', id) };
  const people = await workspacePeople(userId, getDb());
  const defs = await listCustomFields(userId, 'contacts');
  rows = normalizeImportDates(rows, [], customDateNames(defs));
  const matchDef = matchDefOf(defs, opts.matchField);
  const optionSets = await listOptionSets(userId);
  const { baseCurrency } = await getCrmSettings(userId);
  const unowned: string[] = [];
  await ensureMigrated();
  const tx = await getClient().transaction();
  const tdb = txDb(tx);
  try {
    // Con alcance (quien importa es un miembro): solo contactos que ve; uno que no ve no se actualiza.
    const contactScope = inScope('crm_contacts', opts.linkScope);
    // Por el email principal o uno adicional (el que lo tiene de principal primero).
    const findByEmail = tdb.prepare(
      `SELECT id FROM crm_contacts WHERE user_id = ? AND ${hasEmailSql('crm_contacts')}${contactScope.sql}
       ORDER BY (lower(trim(email)) = lower(trim(?))) DESC, created_at ASC, id ASC LIMIT 1`,
    );
    for (const [i, raw] of rows.entries()) {
      const rowNo = opts.rowNumbers?.[i] ?? i + 1;
      const { ownerEmail, companyName, companyDomain, custom: rawCustom, recordId: rawRecordId, ...row } = raw;
      const recordId = (rawRecordId ?? '').trim();
      const email = (row.email ?? '').trim();
      if (email && !EMAIL_RE.test(email)) {
        result.errors.push(`Row ${rowNo}: invalid email "${email}"`);
        continue;
      }
      // Con Record ID la fila va a ese contacto (aunque traiga otro email); sin él, por la propiedad única
      // elegida como clave y, si no, por email.
      const byMatch = recordId ? undefined : await findByMatchValue<{ id: string }>(tdb, 'contacts', userId, matchDef, rawCustom, opts.linkScope);
      const existing = recordId
        ? await findByRecordId<{ id: string }>(tdb, 'crm_contacts', userId, recordId, opts.linkScope)
        : byMatch
          ? byMatch
          : email
          ? ((await findByEmail.get(userId, email, email, ...contactScope.args, email)) as { id: string } | undefined)
          : undefined;
      if (recordId && !existing) {
        result.errors.push(recordIdNotFound(rowNo, recordId));
        continue;
      }
      if (existing && mode === 'skip') {
        result.skipped++;
        log.done.add(rowNo);
        continue;
      }
      const ownerId = resolveOwner(people, ownerEmail, rowNo, result.errors);
      const customVals = coerceCustom(defs, rawCustom, rowNo, result.errors, baseCurrency);
      row.lifecycleStage = rowOption(optionSets, 'lifecycle', row.lifecycleStage, rowNo, result.errors);
      row.leadStatus = rowOption(optionSets, 'leadStatus', row.leadStatus, rowNo, result.errors);
      row.source = rowSource(optionSets, row.source, rowNo, result.errors);
      row.timeZone = rowTimeZone(row.timeZone, rowNo, result.errors);
      // Sin teléfono, el celular también va al teléfono (las llamadas y el match de Inbox y Lines usan ese).
      if (!row.phone?.trim() && row.mobilePhone?.trim()) row.phone = row.mobilePhone;
      // Valor único repetido: la fila se saltea antes de crear su empresa.
      const taken = await catchUnique(assertUniqueCustom(userId, 'contacts', existing?.id ?? null, customVals, {}, tdb));
      if (taken instanceof CrmUniqueValueError) {
        result.errors.push(uniqueRowError(rowNo, taken));
        continue;
      }
      const company =
        companyName || companyDomain
          ? await findCompany(userId, { name: companyName, domain: companyDomain }, tdb, true, opts.linkScope)
          : null;
      if (company?.created) log.add('company', company.id);
      const rowFields: Partial<typeof row> = { ...row };
      delete rowFields.email;
      const data = {
        ...rowFields,
        // Una fila por Record ID sin email no borra el del contacto. Encontrado por email no se
        // reescribe: puede ser uno adicional y pasaría a principal.
        ...(!existing || ((recordId || byMatch) && email) ? { email } : {}),
        ...(ownerId ? { ownerId } : {}),
        ...(company ? { companyId: company.id } : {}),
      };
      if (existing) {
        const custom = await mergedCustom(tdb, 'crm_contacts', existing.id, customVals);
        const updated = await catchUnique(catchEmailTaken(updateContact(userId, existing.id, { ...data, ...(custom ? { custom } : {}) }, tdb, '', writeOpts)));
        if (updated instanceof CrmUniqueValueError) {
          result.errors.push(uniqueRowError(rowNo, updated));
          continue;
        }
        // El email nuevo ya es de otro contacto: la fila no cambia nada (como un alta repetida).
        if (updated instanceof ContactEmailTakenError) {
          result.skipped++;
          log.done.add(rowNo);
          continue;
        }
        result.updated++;
        log.done.add(rowNo);
      } else {
        const created = await catchUnique(catchEmailTaken(createContact(userId, { ...data, custom: customVals }, tdb, writeOpts)));
        if (created instanceof CrmUniqueValueError) {
          result.errors.push(uniqueRowError(rowNo, created));
          continue;
        }
        // El email ya es de un contacto que quien importa no ve (o lo creó otra entrada mientras corría
        // el import): no se duplica ni se toca. Cuenta como salteado, igual que uno repetido que sí ve.
        if (created instanceof ContactEmailTakenError) {
          result.skipped++;
          log.done.add(rowNo);
          continue;
        }
        if (!ownerId) unowned.push(created.id);
        result.created++;
        log.done.add(rowNo);
        log.add('contact', created.id);
      }
    }
    await recordImport(userId, 'contacts', mode, result, log, opts.source, tdb);
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }
  // Round-robin (fuente "import") para los contactos nuevos sin owner en el CSV.
  if (unowned.length) {
    const { assignNewLead } = await import('./crm-assignment');
    for (const id of unowned) await assignNewLead(userId, id, 'import');
  }
  return result;
}

// ---------- Companies ----------

/** Importa empresas con dedupe por lower(domain). Misma semántica que importContacts. */
export async function importCompanies(
  userId: string,
  rows: MappedCompanyRow[],
  mode: ImportMode,
  opts: ImportOpts = {},
): Promise<ImportResult> {
  const result = emptyResult(rows.length);
  const log = new ImportLog();
  const people = await workspacePeople(userId, getDb());
  const defs = await listCustomFields(userId, 'companies');
  rows = normalizeImportDates(rows, [], customDateNames(defs));
  const matchDef = matchDefOf(defs, opts.matchField);
  const optionSets = await listOptionSets(userId);
  const { baseCurrency } = await getCrmSettings(userId);
  const parents: Array<{ id: string; rowNo: number; name?: string; domain?: string }> = [];
  await ensureMigrated();
  const tx = await getClient().transaction();
  const tdb = txDb(tx);
  try {
    // Con alcance (quien importa es un miembro): solo empresas que ve; una que no ve no se actualiza.
    const companyScope = inScope('crm_companies', opts.linkScope);
    const findByDomain = tdb.prepare(
      `SELECT id FROM crm_companies WHERE user_id = ? AND domain != '' AND lower(domain) IN (?, ?)${companyScope.sql} ORDER BY created_at, id LIMIT 1`,
    );
    for (const [i, raw] of rows.entries()) {
      const rowNo = opts.rowNumbers?.[i] ?? i + 1;
      const { ownerEmail, parentCompanyName, parentCompanyDomain, custom: rawCustom, recordId: rawRecordId, ...row } = raw;
      const recordId = (rawRecordId ?? '').trim();
      if (!recordId && !(row.name ?? '').trim() && !(row.domain ?? '').trim()) {
        result.errors.push(`Row ${rowNo}: missing name and domain`);
        continue;
      }
      const domain = cleanDomain(row.domain);
      // Con Record ID la fila va a esa empresa; sin él, por la propiedad única elegida como clave y, si no, por dominio.
      const byMatch = recordId ? undefined : await findByMatchValue<{ id: string }>(tdb, 'companies', userId, matchDef, rawCustom, opts.linkScope);
      const existing = recordId
        ? await findByRecordId<{ id: string }>(tdb, 'crm_companies', userId, recordId, opts.linkScope)
        : byMatch
          ? byMatch
          : domain
          ? ((await findByDomain.get(userId, ...domainMatches(domain), ...companyScope.args)) as { id: string } | undefined)
          : opts.matchCompanyByName && (row.name ?? '').trim()
            ? ((await tdb
                .prepare(`SELECT id FROM crm_companies WHERE user_id = ? AND lower(name) = lower(?)${companyScope.sql} ORDER BY created_at, id LIMIT 1`)
                .get(userId, (row.name ?? '').trim(), ...companyScope.args)) as { id: string } | undefined)
            : undefined;
      if (recordId && !existing) {
        result.errors.push(recordIdNotFound(rowNo, recordId));
        continue;
      }
      if (existing && mode === 'skip') {
        result.skipped++;
        log.done.add(rowNo);
        continue;
      }
      const ownerId = resolveOwner(people, ownerEmail, rowNo, result.errors);
      const customVals = coerceCustom(defs, rawCustom, rowNo, result.errors, baseCurrency);
      row.lifecycleStage = rowOption(optionSets, 'lifecycle', row.lifecycleStage, rowNo, result.errors);
      const { annualRevenue: rawRevenue, companyType: rawType, timeZone: rawTz, ...rest } = row;
      const extras: CompanyInput = {
        annualRevenue: rowAnnualRevenue(rawRevenue, rowNo, result.errors, baseCurrency),
        companyType: rowCompanyType(rawType, rowNo, result.errors),
        timeZone: rowTimeZone(rawTz, rowNo, result.errors),
      };
      for (const k of Object.keys(extras) as Array<keyof CompanyInput>) if (extras[k] === undefined) delete extras[k];
      // Una fila por Record ID sin dominio no borra el de la empresa.
      const data = { ...rest, ...extras, ...(domain || !existing ? { domain } : {}), ...(ownerId ? { ownerId } : {}) };
      let id: string;
      if (existing) {
        const custom = await mergedCustom(tdb, 'crm_companies', existing.id, customVals);
        const updated = await catchUnique(updateCompany(userId, existing.id, { ...data, ...(custom ? { custom } : {}) }, tdb));
        if (updated instanceof CrmUniqueValueError) {
          result.errors.push(uniqueRowError(rowNo, updated));
          continue;
        }
        id = existing.id;
        result.updated++;
      } else {
        const created = await catchUnique(createCompany(userId, { ...data, custom: customVals }, tdb));
        if (created instanceof CrmUniqueValueError) {
          result.errors.push(uniqueRowError(rowNo, created));
          continue;
        }
        id = created.id;
        result.created++;
        log.add('company', id);
      }
      log.done.add(rowNo);
      if (parentCompanyName || parentCompanyDomain) {
        parents.push({ id, rowNo, name: parentCompanyName, domain: parentCompanyDomain });
      }
    }
    // La madre puede venir más abajo en el mismo archivo: se resuelve al final.
    for (const p of parents) {
      const parent = await findCompany(userId, { name: p.name, domain: p.domain }, tdb, false, opts.linkScope);
      if (!parent || parent.id === p.id) {
        result.errors.push(`Row ${p.rowNo}: parent company "${p.domain || p.name}" not found, skipped`);
        continue;
      }
      try {
        await setParentCompany(userId, p.id, parent.id, tdb);
      } catch (e) {
        if (!(e instanceof CrmRefError)) throw e;
        result.errors.push(`Row ${p.rowNo}: parent company "${p.domain || p.name}" would create a cycle, skipped`);
      }
    }
    await recordImport(userId, 'companies', mode, result, log, opts.source, tdb);
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }
  return result;
}

// ---------- Deals ----------

/**
 * Importa deals fila por fila (createDeal abre su propia transacción). Pipeline
 * y etapa por nombre (default: el primer pipeline y su primera etapa). En mode
 * 'update' se actualiza el deal con el mismo nombre en el mismo pipeline.
 */
export async function importDeals(userId: string, rows: MappedDealRow[], mode: ImportMode, opts: ImportOpts = {}): Promise<ImportResult> {
  const result = emptyResult(rows.length);
  const log = new ImportLog();
  const writeOpts: ContactWriteOpts = { linkScope: opts.linkScope, onCompanyCreated: (id) => log.add('company', id) };
  const db = getDb();
  const people = await workspacePeople(userId, db);
  const defs = await listCustomFields(userId, 'deals');
  rows = normalizeImportDates(rows, ['closeDate'], customDateNames(defs));
  const matchDef = matchDefOf(defs, opts.matchField);
  const pipelines = await listPipelinesWithStages(userId);
  const { baseCurrency } = await getCrmSettings(userId, db);
  const optionSets = await listOptionSets(userId, db);

  for (const [i, raw] of rows.entries()) {
    const rowNo = opts.rowNumbers?.[i] ?? i + 1;
    try {
      if (!pipelines.length) {
        result.errors.push(`Row ${rowNo}: no pipeline in this workspace`);
        continue;
      }
      const recordId = (raw.recordId ?? '').trim();
      // Por Record ID o, sin él, por la propiedad única elegida como clave: la fila va a ese deal.
      const byId = recordId
        ? await findByRecordId<{ id: string; stage_id: string; pipeline_id: string }>(db, 'crm_deals', userId, recordId, opts.linkScope, 'id, stage_id, pipeline_id')
        : await findByMatchValue<{ id: string; stage_id: string; pipeline_id: string }>(db, 'deals', userId, matchDef, raw.custom, opts.linkScope, 'id, stage_id, pipeline_id');
      if (recordId && !byId) {
        result.errors.push(recordIdNotFound(rowNo, recordId));
        continue;
      }
      // "Saltear duplicados": un deal que ya existe por su Record ID no se toca.
      if (byId && mode === 'skip') {
        result.skipped++;
        log.done.add(rowNo);
        continue;
      }
      const name = (raw.name ?? '').trim();
      if (!name && !byId) {
        result.errors.push(`Row ${rowNo}: missing deal name`);
        continue;
      }
      // Por Record ID, sin columna de pipeline, el deal se queda en el suyo.
      let pipeline = (byId && pipelines.find((p) => p.id === byId.pipeline_id)) || pipelines[0];
      if (raw.pipeline?.trim()) {
        const hit = pipelines.find((p) => p.name.toLowerCase() === raw.pipeline!.trim().toLowerCase());
        if (hit) pipeline = hit;
        else result.errors.push(`Row ${rowNo}: pipeline "${raw.pipeline}" not found, used "${pipeline.name}"`);
      }
      if (!pipeline.stages.length) {
        result.errors.push(`Row ${rowNo}: pipeline "${pipeline.name}" has no stages`);
        continue;
      }
      let stage = pipeline.stages[0];
      if (raw.stage?.trim()) {
        const want = norm(raw.stage);
        const hit = pipeline.stages.find((s) => norm(s.name) === want);
        if (hit) stage = hit;
        else result.errors.push(`Row ${rowNo}: stage "${raw.stage}" not found, used "${stage.name}"`);
      }

      const currency = /^[A-Za-z]{3}$/.test((raw.currency ?? '').trim())
        ? raw.currency!.trim().toUpperCase()
        : undefined;
      const amount = parseAmount(raw.amount, currency ?? baseCurrency);
      if (raw.amount !== undefined && raw.amount !== '' && amount === null) {
        result.errors.push(`Row ${rowNo}: invalid amount "${raw.amount}", skipped`);
      }
      const closeDate = parseImportDate(raw.closeDate);
      if (raw.closeDate && !closeDate) result.errors.push(`Row ${rowNo}: invalid close date "${raw.closeDate}", skipped`);
      const priority = rowPriority(optionSets, raw.priority, rowNo, result.errors);
      const source = rowSource(optionSets, raw.source, rowNo, result.errors);
      const dealType = rowDealType(optionSets, raw.dealType, rowNo, result.errors);
      const ownerId = resolveOwner(people, raw.ownerEmail, rowNo, result.errors);
      const customVals = coerceCustom(defs, raw.custom, rowNo, result.errors, baseCurrency);

      const dealScope = inScope('crm_deals', opts.linkScope);
      const existing = byId
        ? byId
        : mode === 'update'
          ? ((await db
              .prepare(
                `SELECT id, stage_id FROM crm_deals WHERE user_id = ? AND pipeline_id = ? AND lower(name) = lower(?)${dealScope.sql} LIMIT 1`,
              )
              .get(userId, pipeline.id, name, ...dealScope.args)) as { id: string; stage_id: string } | undefined)
          : undefined;

      // Valor único repetido: la fila se saltea antes de crear empresa o contactos.
      const taken = await catchUnique(assertUniqueCustom(userId, 'deals', existing?.id ?? null, customVals, {}, db));
      if (taken instanceof CrmUniqueValueError) {
        result.errors.push(uniqueRowError(rowNo, taken));
        continue;
      }
      // Asociaciones: empresa (se crea si falta) y contactos por email (se crean si faltan).
      const company =
        raw.companyName || raw.companyDomain
          ? await findCompany(userId, { name: raw.companyName, domain: raw.companyDomain }, db, true, opts.linkScope)
          : null;
      if (company?.created) log.add('company', company.id);
      const contactIds: string[] = [];
      const notLinked: string[] = [];
      const contactScope = inScope('crm_contacts', opts.linkScope);
      const emails = extractEmails(raw.contactEmail);
      for (const { email, name: personName } of emails) {
        const found = (await db
          .prepare(
            `SELECT id FROM crm_contacts WHERE user_id = ? AND ${hasEmailSql('crm_contacts')}${contactScope.sql}
             ORDER BY (lower(trim(email)) = lower(trim(?))) DESC, created_at ASC, id ASC LIMIT 1`,
          )
          .get(userId, email, email, ...contactScope.args, email)) as { id: string } | undefined;
        if (found) {
          contactIds.push(found.id);
          continue;
        }
        const [firstName, ...rest] = personName.split(/\s+/).filter(Boolean);
        const contact = await catchEmailTaken(
          createContact(userId, {
            email,
            firstName: firstName ?? '',
            lastName: rest.join(' '),
            ...(company ? { companyId: company.id } : {}),
          }, undefined, writeOpts),
        );
        // El email es de un contacto que quien importa no ve: no se vincula (ni se crea otro).
        if (contact instanceof ContactEmailTakenError) {
          if (opts.linkScope) notLinked.push(email);
          else contactIds.push(contact.existing.id);
          continue;
        }
        contactIds.push(contact.id);
        log.add('contact', contact.id);
      }
      if (raw.contactEmail?.trim() && !emails.length) {
        result.errors.push(`Row ${rowNo}: no valid email in "${raw.contactEmail}", contact not linked`);
      }
      // Lo que pasó, sin decir de quién es el contacto ni que existe.
      for (const email of notLinked) result.errors.push(`Row ${rowNo}: contact "${email}" not linked`);

      const fields = {
        ...(name ? { name } : {}),
        ...(amount !== null ? { amount: Math.max(amount, 0) } : {}),
        ...(currency ? { currency } : {}),
        ...(closeDate ? { closeDate } : {}),
        ...(priority ? { priority } : {}),
        ...(source ? { source } : {}),
        ...(raw.description ? { description: raw.description } : {}),
        ...(dealType ? { dealType } : {}),
        ...(raw.nextStep?.trim() ? { nextStep: raw.nextStep.trim().slice(0, 500) } : {}),
        ...(raw.wonReason?.trim() ? { wonReason: raw.wonReason.trim().slice(0, 500) } : {}),
        ...(ownerId ? { ownerId } : {}),
        ...(company ? { companyId: company.id } : {}),
      };

      if (existing) {
        const custom = await mergedCustom(db, 'crm_deals', existing.id, customVals);
        await updateDeal(userId, existing.id, {
          ...fields,
          ...(custom ? { custom } : {}),
          ...(contactIds.length ? { addContactIds: contactIds } : {}),
        });
        if (raw.stage?.trim() && existing.stage_id !== stage.id) {
          // Un import trae datos que ya pasaron: la fecha de cierre es la del archivo (o la que tenía), no la de hoy.
          await moveDeal(userId, existing.id, stage.id, null, undefined, '', { enforceRequired: false, keepCloseDate: true });
        }
        result.updated++;
        log.done.add(rowNo);
        continue;
      }
      const created = await createDeal(userId, {
        ...fields,
        currency: currency ?? baseCurrency,
        pipelineId: pipeline.id,
        stageId: stage.id,
        contactIds,
        custom: customVals,
      });
      if (!created.ok) {
        result.errors.push(`Row ${rowNo}: ${created.reason}`);
        continue;
      }
      // Etapa ganada/perdida: el deal entra cerrado (fecha de cierre o ahora).
      if (stage.is_won || stage.is_lost) {
        await db
          .prepare('UPDATE crm_deals SET closed_at = ? WHERE id = ?')
          .run(
            closeDate ? `${closeDate} 00:00:00` : new Date().toISOString().slice(0, 19).replace('T', ' '),
            created.deal.id,
          );
      }
      result.created++;
      log.done.add(rowNo);
      log.add('deal', created.deal.id);
    } catch (e) {
      if (e instanceof CrmUniqueValueError) {
        result.errors.push(uniqueRowError(rowNo, e));
        continue;
      }
      if (e instanceof CrmRefError) {
        result.errors.push(`Row ${rowNo}: ${e.code}`);
        continue;
      }
      throw e;
    }
  }
  await recordImport(userId, 'deals', mode, result, log, opts.source, db);
  return result;
}

// ---------- Tickets ----------

const TICKET_PRIORITY_ALIASES: Record<string, CrmTicketPriority> = {
  low: 'low', baja: 'low', baixa: 'low',
  medium: 'medium', normal: 'medium', media: 'medium', mediana: 'medium',
  high: 'high', alta: 'high',
  urgent: 'urgent', urgente: 'urgent', critical: 'urgent', critica: 'urgent',
};

const TICKET_SOURCE_ALIASES: Record<string, CrmTicketSource> = {
  email: 'email', mail: 'email', correo: 'email',
  chat: 'chat', livechat: 'chat', whatsapp: 'chat',
  phone: 'phone', telefono: 'phone', telefone: 'phone', call: 'phone', llamada: 'phone',
  form: 'form', formulario: 'form', webform: 'form',
  other: 'other', otro: 'other', otra: 'other', outro: 'other',
};

/**
 * Importa tickets como el import de tickets de HubSpot: cada fila crea un ticket (no hay clave natural
 * para cruzar); con Record ID de un ticket de este workspace que quien importa ve, la fila lo actualiza
 * ("update") o se saltea ("skip"). El pipeline se busca por nombre (como "Pipeline" del export de
 * HubSpot) y la etapa por nombre dentro de él, o en todos si no hay pipeline (si no aparece, la primera
 * abierta del pipeline); la prioridad y la fuente aceptan sus nombres; el owner, un email o nombre del equipo. El
 * contacto se busca por email entre los que la persona ve y se crea si falta; la empresa, por dominio o
 * nombre, igual que en deals. Los campos propios, según su tipo.
 */
export async function importTickets(userId: string, rows: MappedTicketRow[], mode: ImportMode, opts: ImportOpts = {}): Promise<ImportResult> {
  const result = emptyResult(rows.length);
  const log = new ImportLog();
  const writeOpts: ContactWriteOpts = { linkScope: opts.linkScope, onCompanyCreated: (id) => log.add('company', id) };
  const db = getDb();
  const people = await workspacePeople(userId, db);
  const defs = await listCustomFields(userId, 'tickets');
  const { baseCurrency } = await getCrmSettings(userId, db);
  const pipelines = await ensureTicketPipelines(userId, {}, db);
  const ticketScope = ownerScopeSql('crm_tickets', opts.linkScope);
  const inTickets = ticketScope.sql ? { sql: ` AND ${ticketScope.sql}`, args: ticketScope.args } : { sql: '', args: [] as string[] };
  rows = normalizeImportDates(rows, [], customDateNames(defs));

  for (const [i, raw] of rows.entries()) {
    const rowNo = opts.rowNumbers?.[i] ?? i + 1;
    try {
      const recordId = (raw.recordId ?? '').trim();
      const byId = recordId
        ? ((await db
            .prepare(`SELECT id, custom FROM crm_tickets WHERE user_id = ? AND id = ?${inTickets.sql}`)
            .get(userId, recordId, ...inTickets.args)) as { id: string; custom: string } | undefined)
        : undefined;
      if (recordId && !byId) {
        result.errors.push(recordIdNotFound(rowNo, recordId));
        continue;
      }
      if (byId && mode === 'skip') {
        result.skipped++;
        log.done.add(rowNo);
        continue;
      }
      const name = (raw.name ?? '').trim().slice(0, 200);
      if (!name && !byId) {
        result.errors.push(`Row ${rowNo}: missing ticket name`);
        continue;
      }
      let pipelineId: string | undefined;
      if (raw.pipeline?.trim()) {
        const want = norm(raw.pipeline);
        const hit = pipelines.find((p) => norm(p.name) === want);
        if (hit) pipelineId = hit.id;
        else result.errors.push(`Row ${rowNo}: pipeline "${raw.pipeline}" not found, used "${byId ? 'the current one' : pipelines[0]?.name ?? ''}"`);
      }
      let stageId: string | undefined;
      if (raw.stage?.trim()) {
        const want = norm(raw.stage);
        const among = pipelineId ? pipelines.find((p) => p.id === pipelineId)!.stages : pipelines.flatMap((p) => p.stages);
        const hit = among.find((s) => norm(s.name) === want);
        if (hit) stageId = hit.id;
        else result.errors.push(`Row ${rowNo}: stage "${raw.stage}" not found, used "${byId && !pipelineId ? 'the current one' : 'the first open one'}"`);
      }
      let priority: CrmTicketPriority | undefined;
      if (raw.priority?.trim()) {
        priority = TICKET_PRIORITY_ALIASES[norm(raw.priority)];
        if (!priority) result.errors.push(`Row ${rowNo}: priority "${raw.priority}" not found, skipped`);
      }
      let source: CrmTicketSource | undefined;
      if (raw.source?.trim()) {
        source = TICKET_SOURCE_ALIASES[norm(raw.source)];
        if (!source) result.errors.push(`Row ${rowNo}: source "${raw.source}" not found, skipped`);
      }
      const ownerId = resolveOwner(people, raw.ownerEmail, rowNo, result.errors);
      const customVals = coerceCustom(defs, raw.custom, rowNo, result.errors, baseCurrency);

      // Empresa (se crea si falta) y contacto por email (se crea si falta), solo entre los que la persona ve.
      const company =
        raw.companyName || raw.companyDomain
          ? await findCompany(userId, { name: raw.companyName, domain: raw.companyDomain }, db, true, opts.linkScope)
          : null;
      if (company?.created) log.add('company', company.id);
      let contactId: string | undefined;
      const [first] = extractEmails(raw.contactEmail);
      if (raw.contactEmail?.trim() && !first) result.errors.push(`Row ${rowNo}: no valid email in "${raw.contactEmail}", contact not linked`);
      if (first) {
        const contactScope = inScope('crm_contacts', opts.linkScope);
        const found = (await db
          .prepare(
            `SELECT id FROM crm_contacts WHERE user_id = ? AND ${hasEmailSql('crm_contacts')}${contactScope.sql}
             ORDER BY (lower(trim(email)) = lower(trim(?))) DESC, created_at ASC, id ASC LIMIT 1`,
          )
          .get(userId, first.email, first.email, ...contactScope.args, first.email)) as { id: string } | undefined;
        if (found) contactId = found.id;
        else {
          const [firstName, ...rest] = first.name.split(/\s+/).filter(Boolean);
          const contact = await catchEmailTaken(
            createContact(userId, { email: first.email, firstName: firstName ?? '', lastName: rest.join(' '), ...(company ? { companyId: company.id } : {}) }, undefined, writeOpts),
          );
          if (contact instanceof ContactEmailTakenError) {
            // El email es de un contacto que quien importa no ve: no se vincula (ni se crea otro).
            if (opts.linkScope) result.errors.push(`Row ${rowNo}: contact "${first.email}" not linked`);
            else contactId = contact.existing.id;
          } else {
            contactId = contact.id;
            log.add('contact', contact.id);
          }
        }
      }

      const fields: TicketInput = {
        ...(name ? { name } : {}),
        ...(raw.description?.trim() ? { description: raw.description.trim().slice(0, 10_000) } : {}),
        ...(pipelineId ? { pipelineId } : {}),
        ...(stageId ? { stageId } : {}),
        ...(priority ? { priority } : {}),
        ...(source ? { source } : {}),
        ...(ownerId ? { ownerId } : {}),
        ...(contactId ? { contactId } : {}),
        ...(company ? { companyId: company.id } : {}),
      };
      if (byId) {
        const custom = Object.keys(customVals).length ? { ...parseCustom(byId.custom), ...customVals } : undefined;
        await updateTicket(userId, byId.id, { ...fields, ...(custom ? { custom } : {}) }, db);
        result.updated++;
        log.done.add(rowNo);
        continue;
      }
      const created = await createTicket(
        userId,
        { ...fields, name, ownerId: ownerId ?? opts.source?.actorId ?? null, custom: customVals },
        db,
      );
      result.created++;
      log.done.add(rowNo);
      log.add('ticket', created.id);
    } catch (e) {
      if (e instanceof CrmRefError) {
        result.errors.push(`Row ${rowNo}: ${e.code}`);
        continue;
      }
      throw e;
    }
  }
  await recordImport(userId, 'tickets', mode, result, log, opts.source, db);
  return result;
}

// ---------- Presets de mapeo ----------

export const IMPORT_ENTITIES: readonly ImportEntityName[] = ['contacts', 'companies', 'deals', 'tickets', 'activities'];

export interface ImportPreset {
  id: string;
  entity: ImportEntityName;
  name: string;
  mapping: Record<string, string>;
  created_at: string;
}

function toPreset(row: CrmImportPresetRow): ImportPreset {
  return {
    id: row.id,
    entity: row.entity as ImportEntityName,
    name: row.name,
    mapping: parseCustom(row.mapping) as Record<string, string>,
    created_at: row.created_at,
  };
}

export async function listImportPresets(userId: string, entity?: ImportEntityName): Promise<ImportPreset[]> {
  const db = getDb();
  const rows = (entity
    ? await db
        .prepare('SELECT * FROM crm_import_presets WHERE user_id = ? AND entity = ? ORDER BY name COLLATE NOCASE')
        .all(userId, entity)
    : await db
        .prepare('SELECT * FROM crm_import_presets WHERE user_id = ? ORDER BY entity, name COLLATE NOCASE')
        .all(userId)) as CrmImportPresetRow[];
  return rows.map(toPreset);
}

export async function createImportPreset(
  userId: string,
  data: { entity: ImportEntityName; name: string; mapping: Record<string, string> },
): Promise<ImportPreset> {
  const mapping: Record<string, string> = {};
  for (const [h, f] of Object.entries(data.mapping).slice(0, 200)) {
    if (typeof f === 'string' && f) mapping[h.slice(0, 200)] = f.slice(0, 120);
  }
  const id = crypto.randomUUID();
  await getDb()
    .prepare('INSERT INTO crm_import_presets (id, user_id, entity, name, mapping) VALUES (?, ?, ?, ?, ?)')
    .run(id, userId, data.entity, data.name.trim().slice(0, 100), JSON.stringify(mapping));
  return toPreset(
    (await getDb().prepare('SELECT * FROM crm_import_presets WHERE id = ?').get(id)) as CrmImportPresetRow,
  );
}

export async function deleteImportPreset(userId: string, id: string): Promise<boolean> {
  return (
    (await getDb().prepare('DELETE FROM crm_import_presets WHERE id = ? AND user_id = ?').run(id, userId)).changes > 0
  );
}
