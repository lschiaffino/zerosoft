/**
 * CRM — calidad de datos (como Data Management › Data quality de HubSpot). Server-only.
 *
 * Una página para admins con lo que conviene limpiar:
 * - Problemas en contactos, empresas y deals: espacios de más, nombres
 *   todo en minúsculas o mayúsculas, emails con mayúsculas o inválidos,
 *   teléfonos que no son un número (letras, muy cortos o muy largos),
 *   teléfonos sin el código de país cuando se sabe el país del registro
 *   (lib/crm-phone-intl.ts) y dominios con protocolo, www o ruta. Cada uno trae una sugerencia (salvo el
 *   email inválido, que se corrige a mano) que se aplica de a uno o todos. En
 *   los deals, el nombre con espacios de más y los abiertos con la fecha de
 *   cierre pasada o sin contactos ni empresas. En las propiedades propias de
 *   los tres, espacios de más, opciones que ya no existen y valores que no son
 *   del tipo de la propiedad.
 * - Duplicados de contactos y empresas (cuentan los grupos de las páginas de
 *   Duplicados que ya existen).
 * - Propiedades propias sin uso o con poco uso (cuántos registros las tienen).
 * - Salud de los imports: los últimos con filas que no entraron o avisos.
 *
 * La sugerencia se calcula siempre del valor guardado (nunca del que manda el
 * navegador) y se escribe con updateContact/updateCompany: queda en el
 * historial de la propiedad y dispara los mismos eventos que una edición.
 */
import { getDb, type CrmCustomFieldRow, type Db } from './db';
import { cleanDomain } from './crm-import';
import { listCustomFields, parseCustom, updateCompany, updateContact, updateDeal, type CompanyInput, type ContactInput, type DealInput } from './crm';
import { coerceCustomFieldValue, isValidFieldPhone, isValidFieldUrl, normalizeFieldUrl } from './crm-custom-fields';
import { internationalPhone } from './crm-phone-intl';

export const DQ_ENTITIES = ['contact', 'company', 'deal'] as const;
export type DqEntity = (typeof DQ_ENTITIES)[number];

export const DQ_FIELDS = { contact: ['first_name', 'last_name', 'email', 'phone'], company: ['name', 'domain', 'phone'], deal: ['name'] } as const;
export type DqField = (typeof DQ_FIELDS)[DqEntity][number];

/** Una propiedad propia va como `custom.<nombre>` (no choca con una del sistema que se llame igual). */
export const DQ_CUSTOM_PREFIX = 'custom.';
export const DQ_TARGET_FIELD_RE = /^(first_name|last_name|email|name|domain|phone|custom\.[A-Za-z0-9_]{1,64})$/;

export const DQ_KINDS = [
  'whitespace',
  'capitalization',
  'email_case',
  'email_invalid',
  'phone_invalid',
  'phone_format',
  'domain_format',
  // Propiedades propias: una opción que ya no existe, o un valor que no es del tipo (número, fecha, URL, teléfono).
  'option_invalid',
  'value_invalid',
  // Deals abiertos: la fecha de cierre ya pasó, o sin contactos ni empresas.
  'deal_close_past',
  'deal_no_association',
] as const;
export type DqKind = (typeof DQ_KINDS)[number];

/** Los tipos que se corrigen solos; el resto se arregla a mano desde la ficha. */
const AUTO_FIX: ReadonlySet<DqKind> = new Set(['whitespace', 'capitalization', 'email_case', 'phone_format', 'domain_format']);
export const hasAutoFix = (k: DqKind): boolean => AUTO_FIX.has(k);

/** Registros que se revisan por objeto (los más nuevos). */
export const DQ_SCAN_MAX = 20_000;
/** Problemas que lista la página por tipo; el total se cuenta igual. */
export const DQ_LIST_MAX = 100;
/** Correcciones por pedido de "Corregir todos". */
export const DQ_FIX_BATCH = 500;

export interface DqIssue {
  entity: DqEntity;
  id: string;
  /** Nombre del registro para mostrar. */
  name: string;
  /** Una propiedad del sistema, `custom.<nombre>`, o en los deals `close_date` y `associations`. */
  field: string;
  /** Nombre visible de la propiedad propia (solo en las propias). */
  label?: string;
  kind: DqKind;
  value: string;
  /** null = no hay corrección automática (email inválido). */
  suggestion: string | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/** Una extensión al final: "ext. 12", "ext 12", "x12", "#12" (no cuenta para los dígitos del número). */
const PHONE_EXT_RE = /\s*(?:ext\.?|x|#)\s*\d{1,6}$/i;

/**
 * ¿Un teléfono es un número? Solo dígitos, espacios, +, guiones, puntos, barras y
 * paréntesis (más una extensión al final), un + solo al principio y entre 7 y 15
 * dígitos (el largo de E.164). Sin libreta de países: no se corrige solo.
 */
export function validPhone(v: string): boolean {
  const main = v.trim().replace(PHONE_EXT_RE, '');
  if (!/^\+?[\d\s\-./()]+$/.test(main)) return false;
  const digits = main.replace(/\D/g, '').length;
  return digits >= 7 && digits <= 15;
}

/** Espacios alrededor fuera y uno solo entre palabras. */
export function collapseSpaces(v: string): string {
  return v.replace(/\s+/g, ' ').trim();
}

/** Mayúscula al principio de cada palabra (también después de guion y apóstrofo). */
export function titleCase(v: string): string {
  return v.toLowerCase().replace(/(^|[\s\-'’])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}

/** ¿Un nombre está todo en minúsculas o todo en mayúsculas (con al menos dos letras)? */
export function badCase(v: string): boolean {
  const letters = v.replace(/[^\p{L}]/gu, '');
  if (letters.length < 2) return false;
  return letters === letters.toLowerCase() || letters === letters.toUpperCase();
}

/**
 * El problema de un campo y su corrección, o null si está bien. Un campo tiene
 * a lo sumo un problema: el de más peso (el email inválido no se arregla solo).
 */
export function checkField(
  entity: DqEntity,
  field: DqField,
  raw: string,
  /** País del registro (o de la empresa del contacto): con él, un teléfono sin código de país se pasa a internacional. */
  country?: string | null,
): { kind: DqKind; suggestion: string | null } | null {
  const value = raw ?? '';
  if (!value.trim()) return null;
  if (entity === 'contact' && field === 'email') {
    const clean = value.trim();
    if (!EMAIL_RE.test(clean)) return { kind: 'email_invalid', suggestion: null };
    if (clean !== value) return { kind: 'whitespace', suggestion: clean.toLowerCase() };
    if (clean !== clean.toLowerCase()) return { kind: 'email_case', suggestion: clean.toLowerCase() };
    return null;
  }
  if (field === 'phone') {
    if (!validPhone(value)) return { kind: 'phone_invalid', suggestion: null };
    const intl = internationalPhone(value, country);
    if (intl && intl !== value) return { kind: 'phone_format', suggestion: intl };
    const spaced = collapseSpaces(value);
    if (spaced !== value) return { kind: 'whitespace', suggestion: spaced };
    return null;
  }
  if (entity === 'company' && field === 'domain') {
    const clean = cleanDomain(value);
    if (clean && clean !== value) return { kind: 'domain_format', suggestion: clean };
    return null;
  }
  const spaced = collapseSpaces(value);
  // Los nombres de empresa se respetan en mayúsculas (IBM, ACME): solo espacios.
  const cased = entity === 'contact' && badCase(spaced) ? titleCase(spaced) : spaced;
  if (spaced !== value) return { kind: 'whitespace', suggestion: cased };
  if (cased !== value) return { kind: 'capitalization', suggestion: cased };
  return null;
}

/**
 * El problema del valor de una propiedad propia, o null si está bien o vacío.
 * Texto, teléfono y URL con espacios de más se corrigen solos; una opción que ya
 * no existe o un valor que no es del tipo (un número que no es número, una fecha
 * que no es fecha, una URL o un teléfono que no lo son) se corrigen a mano.
 * Las de tipo usuario no se revisan (un usuario que se fue lo resuelve Ajustes › Usuarios).
 */
export function checkCustomValue(def: Pick<CrmCustomFieldRow, 'type' | 'options'>, raw: unknown): { kind: DqKind; suggestion: string | null } | null {
  if (raw === null || raw === undefined || raw === '' || (Array.isArray(raw) && raw.length === 0)) return null;
  if (typeof raw === 'string' && !raw.trim()) return null;
  switch (def.type) {
    case 'user':
      return null;
    case 'text': {
      if (typeof raw !== 'string') return null;
      const spaced = collapseSpaces(raw);
      return spaced !== raw ? { kind: 'whitespace', suggestion: spaced } : null;
    }
    case 'textarea': {
      if (typeof raw !== 'string') return null;
      const trimmed = raw.trim();
      return trimmed !== raw ? { kind: 'whitespace', suggestion: trimmed } : null;
    }
    case 'url': {
      if (typeof raw !== 'string' || !isValidFieldUrl(normalizeFieldUrl(raw))) return { kind: 'value_invalid', suggestion: null };
      const trimmed = raw.trim();
      return trimmed !== raw ? { kind: 'whitespace', suggestion: trimmed } : null;
    }
    case 'phone': {
      if (typeof raw !== 'string' || !isValidFieldPhone(raw.trim())) return { kind: 'value_invalid', suggestion: null };
      const spaced = collapseSpaces(raw);
      return spaced !== raw ? { kind: 'whitespace', suggestion: spaced } : null;
    }
    case 'select':
    case 'multiselect':
      return coerceCustomFieldValue(def, raw) === undefined ? { kind: 'option_invalid', suggestion: null } : null;
    default:
      return coerceCustomFieldValue(def, raw) === undefined ? { kind: 'value_invalid', suggestion: null } : null;
  }
}

/** Valor guardado de una propiedad propia para mostrar tal cual (una lista, separada por comas). */
function rawText(v: unknown): string {
  if (Array.isArray(v)) return v.map((x) => String(x)).join(', ');
  if (typeof v === 'object' && v !== null) return JSON.stringify(v);
  return String(v ?? '');
}

interface ContactScanRow {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  /** El país del contacto o, si no tiene, el de su empresa principal. */
  country: string;
  custom: string | null;
}
interface CompanyScanRow {
  id: string;
  name: string;
  domain: string;
  phone: string;
  country: string;
  custom: string | null;
}
interface DealScanRow {
  id: string;
  name: string;
  close_date: string | null;
  custom: string | null;
  /** 1 = está en una etapa de ganado o perdido. */
  closed: number;
  /** 1 = tiene al menos un contacto o una empresa. */
  linked: number;
}

const contactName = (r: ContactScanRow) => collapseSpaces(`${r.first_name} ${r.last_name}`) || r.email.trim();

const inIds = (col: string, ids?: string[]) => (ids ? ` AND ${col} IN (${ids.map(() => '?').join(',')})` : '');

async function scanContacts(userId: string, db: Db, ids?: string[]): Promise<ContactScanRow[]> {
  return (await db
    .prepare(
      `SELECT c.id, c.first_name, c.last_name, c.email, c.phone, c.custom, COALESCE(NULLIF(TRIM(c.country), ''), co.country, '') AS country
       FROM crm_contacts c LEFT JOIN crm_companies co ON co.id = c.company_id AND co.user_id = c.user_id
       WHERE c.user_id = ?${inIds('c.id', ids)} ORDER BY c.created_at DESC, c.id DESC LIMIT ${DQ_SCAN_MAX}`,
    )
    .all(userId, ...(ids ?? []))) as ContactScanRow[];
}

async function scanCompanies(userId: string, db: Db, ids?: string[]): Promise<CompanyScanRow[]> {
  return (await db
    .prepare(`SELECT id, name, domain, phone, country, custom FROM crm_companies WHERE user_id = ?${inIds('id', ids)} ORDER BY created_at DESC, id DESC LIMIT ${DQ_SCAN_MAX}`)
    .all(userId, ...(ids ?? []))) as CompanyScanRow[];
}

async function scanDeals(userId: string, db: Db, ids?: string[]): Promise<DealScanRow[]> {
  return (await db
    .prepare(
      `SELECT d.id, d.name, d.close_date, d.custom,
         CASE WHEN COALESCE(s.is_won, 0) = 1 OR COALESCE(s.is_lost, 0) = 1 THEN 1 ELSE 0 END AS closed,
         CASE WHEN EXISTS (SELECT 1 FROM crm_deal_contacts dc WHERE dc.deal_id = d.id)
           OR EXISTS (SELECT 1 FROM crm_deal_companies dco WHERE dco.deal_id = d.id) THEN 1 ELSE 0 END AS linked
       FROM crm_deals d LEFT JOIN crm_stages s ON s.id = d.stage_id
       WHERE d.user_id = ?${inIds('d.id', ids)} ORDER BY d.created_at DESC, d.id DESC LIMIT ${DQ_SCAN_MAX}`,
    )
    .all(userId, ...(ids ?? []))) as DealScanRow[];
}

/** Propiedades propias de cada objeto que se revisan (sin las de cálculo, que no se escriben a mano). */
type CustomDefs = Record<DqEntity, CrmCustomFieldRow[]>;

async function customDefs(userId: string): Promise<CustomDefs> {
  const all = (await listCustomFields(userId)).filter((f) => !f.calc);
  return { contact: all.filter((f) => f.entity === 'contacts'), company: all.filter((f) => f.entity === 'companies'), deal: all.filter((f) => f.entity === 'deals') };
}

interface Scan {
  contacts: ContactScanRow[];
  companies: CompanyScanRow[];
  deals: DealScanRow[];
  defs: CustomDefs;
  /** Día de hoy (YYYY-MM-DD, UTC): una fecha de cierre anterior ya pasó. */
  today: string;
}

function customIssues(out: DqIssue[], entity: DqEntity, id: string, name: string, rawCustom: string | null, defs: CrmCustomFieldRow[]): void {
  if (!defs.length || !rawCustom || rawCustom === '{}') return;
  const values = parseCustom(rawCustom);
  for (const def of defs) {
    const hit = checkCustomValue(def, values[def.name]);
    if (hit) out.push({ entity, id, name, field: `${DQ_CUSTOM_PREFIX}${def.name}`, label: def.label, value: rawText(values[def.name]), ...hit });
  }
}

function issuesOf({ contacts, companies, deals, defs, today }: Scan): DqIssue[] {
  const out: DqIssue[] = [];
  for (const r of contacts) {
    const name = contactName(r);
    for (const field of DQ_FIELDS.contact) {
      const hit = checkField('contact', field, r[field] ?? '', r.country);
      if (hit) out.push({ entity: 'contact', id: r.id, name, field, value: r[field], ...hit });
    }
    customIssues(out, 'contact', r.id, name, r.custom, defs.contact);
  }
  for (const r of companies) {
    const name = collapseSpaces(r.name) || r.domain.trim();
    for (const field of DQ_FIELDS.company) {
      const hit = checkField('company', field, r[field] ?? '', r.country);
      if (hit) out.push({ entity: 'company', id: r.id, name, field, value: r[field], ...hit });
    }
    customIssues(out, 'company', r.id, name, r.custom, defs.company);
  }
  for (const r of deals) {
    const name = collapseSpaces(r.name);
    const hit = checkField('deal', 'name', r.name ?? '');
    if (hit) out.push({ entity: 'deal', id: r.id, name, field: 'name', value: r.name, ...hit });
    // Un deal cerrado (ganado o perdido) no tiene que cerrar ni sumar contactos.
    if (!r.closed) {
      const close = (r.close_date ?? '').slice(0, 10);
      if (close && close < today) out.push({ entity: 'deal', id: r.id, name, field: 'close_date', value: close, kind: 'deal_close_past', suggestion: null });
      if (!r.linked) out.push({ entity: 'deal', id: r.id, name, field: 'associations', value: '', kind: 'deal_no_association', suggestion: null });
    }
    customIssues(out, 'deal', r.id, name, r.custom, defs.deal);
  }
  return out;
}

const todayUtc = (now: Date) => now.toISOString().slice(0, 10);

/**
 * Todos los problemas del workspace: formato de contactos, empresas y nombres
 * de deals, valores de propiedades propias y deals abiertos con la fecha de
 * cierre pasada o sin contactos ni empresas.
 */
export async function formattingIssues(userId: string, db: Db = getDb(), now: Date = new Date()): Promise<DqIssue[]> {
  const [contacts, companies, deals, defs] = await Promise.all([scanContacts(userId, db), scanCompanies(userId, db), scanDeals(userId, db), customDefs(userId)]);
  return issuesOf({ contacts, companies, deals, defs, today: todayUtc(now) });
}

export interface DqFixTarget {
  entity: DqEntity;
  id: string;
  /** Una propiedad del sistema o `custom.<nombre>`. */
  field: string;
}

const INPUT: Record<DqEntity, Record<string, string>> = {
  contact: { first_name: 'firstName', last_name: 'lastName', email: 'email', phone: 'phone' },
  company: { name: 'name', domain: 'domain', phone: 'phone' },
  deal: { name: 'name' },
};

/**
 * Aplica la sugerencia a cada campo pedido (o a todos los del tipo `kind`, de
 * a DQ_FIX_BATCH). Recalcula del valor guardado: si ya no hay problema o no
 * tiene arreglo automático, lo salta. Devuelve cuántos registros cambió y
 * cuántos no se pudieron cambiar.
 */
export async function applyFixes(
  userId: string,
  req: { targets?: DqFixTarget[]; kind?: DqKind },
  actorEmail: string,
  db: Db = getDb(),
): Promise<{ fixed: number; failed: number }> {
  let scan: Scan;
  let issues: DqIssue[];
  if (req.kind) {
    const [contacts, companies, deals, defs] = await Promise.all([scanContacts(userId, db), scanCompanies(userId, db), scanDeals(userId, db), customDefs(userId)]);
    scan = { contacts, companies, deals, defs, today: todayUtc(new Date()) };
    issues = issuesOf(scan).filter((i) => i.kind === req.kind);
  } else {
    const targets = (req.targets ?? []).slice(0, DQ_FIX_BATCH);
    const idsOf = (e: DqEntity) => [...new Set(targets.filter((t) => t.entity === e).map((t) => t.id))];
    const [contactIds, companyIds, dealIds] = [idsOf('contact'), idsOf('company'), idsOf('deal')];
    const [contacts, companies, deals, defs] = await Promise.all([
      contactIds.length ? scanContacts(userId, db, contactIds) : Promise.resolve([]),
      companyIds.length ? scanCompanies(userId, db, companyIds) : Promise.resolve([]),
      dealIds.length ? scanDeals(userId, db, dealIds) : Promise.resolve([]),
      customDefs(userId),
    ]);
    scan = { contacts, companies, deals, defs, today: todayUtc(new Date()) };
    const wanted = new Set(targets.map((t) => `${t.entity}:${t.id}:${t.field}`));
    issues = issuesOf(scan).filter((i) => wanted.has(`${i.entity}:${i.id}:${i.field}`));
  }
  // Las propias se escriben con el objeto entero (custom se reemplaza): se parte del guardado.
  const storedCustom = new Map<string, string | null>();
  for (const r of scan.contacts) storedCustom.set(`contact:${r.id}`, r.custom);
  for (const r of scan.companies) storedCustom.set(`company:${r.id}`, r.custom);
  for (const r of scan.deals) storedCustom.set(`deal:${r.id}`, r.custom);
  // Un registro con varios campos se escribe una sola vez.
  const byRecord = new Map<string, { entity: DqEntity; id: string; data: Record<string, unknown> }>();
  for (const i of issues) {
    if (i.suggestion === null || !hasAutoFix(i.kind)) continue;
    const key = `${i.entity}:${i.id}`;
    if (!byRecord.has(key) && byRecord.size >= DQ_FIX_BATCH) continue;
    const entry = byRecord.get(key) ?? { entity: i.entity, id: i.id, data: {} };
    if (i.field.startsWith(DQ_CUSTOM_PREFIX)) {
      const custom = (entry.data.custom as Record<string, unknown> | undefined) ?? { ...parseCustom(storedCustom.get(key) ?? '{}') };
      custom[i.field.slice(DQ_CUSTOM_PREFIX.length)] = i.suggestion;
      entry.data.custom = custom;
    } else {
      const prop = INPUT[i.entity][i.field];
      if (!prop) continue;
      entry.data[prop] = i.suggestion;
    }
    byRecord.set(key, entry);
  }
  let fixed = 0;
  let failed = 0;
  for (const r of byRecord.values()) {
    try {
      const done =
        r.entity === 'contact'
          ? await updateContact(userId, r.id, r.data as ContactInput, db, actorEmail)
          : r.entity === 'company'
            ? await updateCompany(userId, r.id, r.data as CompanyInput, db, actorEmail)
            : await updateDeal(userId, r.id, r.data as DealInput, actorEmail);
      if (done) fixed++;
      else failed++;
    } catch {
      // Un email que ya usa otro contacto, un valor único repetido: queda en la lista.
      failed++;
    }
  }
  return { fixed, failed };
}

// ---------- Propiedades ----------

export const DQ_PROPERTY_ENTITIES = ['contacts', 'companies', 'deals'] as const;
export type DqPropertyEntity = (typeof DQ_PROPERTY_ENTITIES)[number];

export interface DqPropertyUsage {
  entity: DqPropertyEntity;
  name: string;
  label: string;
  type: string;
  filled: number;
  total: number;
}

const TABLES: Record<DqPropertyEntity, string> = { contacts: 'crm_contacts', companies: 'crm_companies', deals: 'crm_deals' };

const hasValue = (v: unknown): boolean => {
  if (v === null || v === undefined) return false;
  if (typeof v === 'string') return v.trim() !== '';
  if (Array.isArray(v)) return v.length > 0;
  return true;
};

/**
 * Cuántos registros tienen cada propiedad propia de contactos, empresas y deals
 * (sin las de cálculo, que no se guardan). Las de menos uso primero.
 */
export async function propertyUsage(userId: string, db: Db = getDb()): Promise<DqPropertyUsage[]> {
  const fields = (await listCustomFields(userId)).filter((f) => (DQ_PROPERTY_ENTITIES as readonly string[]).includes(f.entity) && !f.calc);
  const out: DqPropertyUsage[] = [];
  for (const entity of DQ_PROPERTY_ENTITIES) {
    const mine = fields.filter((f) => f.entity === entity);
    if (!mine.length) continue;
    const rows = (await db
      .prepare(`SELECT custom FROM ${TABLES[entity]} WHERE user_id = ? ORDER BY created_at DESC LIMIT ${DQ_SCAN_MAX}`)
      .all(userId)) as Array<{ custom: string | null }>;
    const counts = new Map<string, number>();
    for (const r of rows) {
      if (!r.custom || r.custom === '{}') continue;
      const c = parseCustom(r.custom);
      for (const f of mine) if (hasValue(c[f.name])) counts.set(f.name, (counts.get(f.name) ?? 0) + 1);
    }
    for (const f of mine) out.push({ entity, name: f.name, label: f.label, type: f.type, filled: counts.get(f.name) ?? 0, total: rows.length });
  }
  return out.sort((a, b) => a.filled / Math.max(a.total, 1) - b.filled / Math.max(b.total, 1) || a.label.localeCompare(b.label));
}

/** Por debajo de esta proporción una propiedad cuenta como de poco uso. */
export const DQ_LOW_USAGE = 0.1;

/** Sin uso: nadie la completó (con registros en el objeto). */
export function isUnused(p: DqPropertyUsage): boolean {
  return p.filled === 0;
}

export function isLowUsage(p: DqPropertyUsage): boolean {
  return p.total > 0 && p.filled > 0 && p.filled / p.total < DQ_LOW_USAGE;
}
