/**
 * CRM — calidad de datos (como Data Management › Data quality de HubSpot). Server-only.
 *
 * Una página para admins con lo que conviene limpiar:
 * - Problemas de formato en contactos y empresas: espacios de más, nombres
 *   todo en minúsculas o mayúsculas, emails con mayúsculas o inválidos,
 *   teléfonos que no son un número (letras, muy cortos o muy largos),
 *   teléfonos sin el código de país cuando se sabe el país del registro
 *   (lib/crm-phone-intl.ts) y dominios con protocolo, www o ruta. Cada uno trae una sugerencia (salvo el
 *   email inválido, que se corrige a mano) que se aplica de a uno o todos.
 * - Duplicados de contactos y empresas (cuentan los grupos de las páginas de
 *   Duplicados que ya existen).
 * - Propiedades propias sin uso o con poco uso (cuántos registros las tienen).
 * - Salud de los imports: los últimos con filas que no entraron o avisos.
 *
 * La sugerencia se calcula siempre del valor guardado (nunca del que manda el
 * navegador) y se escribe con updateContact/updateCompany: queda en el
 * historial de la propiedad y dispara los mismos eventos que una edición.
 */
import { getDb, type Db } from './db';
import { cleanDomain } from './crm-import';
import { listCustomFields, parseCustom, updateCompany, updateContact } from './crm';
import { internationalPhone } from './crm-phone-intl';

export const DQ_ENTITIES = ['contact', 'company'] as const;
export type DqEntity = (typeof DQ_ENTITIES)[number];

export const DQ_FIELDS = { contact: ['first_name', 'last_name', 'email', 'phone'], company: ['name', 'domain', 'phone'] } as const;
export type DqField = (typeof DQ_FIELDS)[DqEntity][number];

export const DQ_KINDS = ['whitespace', 'capitalization', 'email_case', 'email_invalid', 'phone_invalid', 'phone_format', 'domain_format'] as const;
export type DqKind = (typeof DQ_KINDS)[number];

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
  field: DqField;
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

interface ContactScanRow {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  /** El país del contacto o, si no tiene, el de su empresa principal. */
  country: string;
}
interface CompanyScanRow {
  id: string;
  name: string;
  domain: string;
  phone: string;
  country: string;
}

const contactName = (r: ContactScanRow) => collapseSpaces(`${r.first_name} ${r.last_name}`) || r.email.trim();

async function scanContacts(userId: string, db: Db, ids?: string[]): Promise<ContactScanRow[]> {
  const only = ids ? ` AND c.id IN (${ids.map(() => '?').join(',')})` : '';
  return (await db
    .prepare(
      `SELECT c.id, c.first_name, c.last_name, c.email, c.phone, COALESCE(NULLIF(TRIM(c.country), ''), co.country, '') AS country
       FROM crm_contacts c LEFT JOIN crm_companies co ON co.id = c.company_id AND co.user_id = c.user_id
       WHERE c.user_id = ?${only} ORDER BY c.created_at DESC, c.id DESC LIMIT ${DQ_SCAN_MAX}`,
    )
    .all(userId, ...(ids ?? []))) as ContactScanRow[];
}

async function scanCompanies(userId: string, db: Db, ids?: string[]): Promise<CompanyScanRow[]> {
  const only = ids ? ` AND id IN (${ids.map(() => '?').join(',')})` : '';
  return (await db
    .prepare(`SELECT id, name, domain, phone, country FROM crm_companies WHERE user_id = ?${only} ORDER BY created_at DESC, id DESC LIMIT ${DQ_SCAN_MAX}`)
    .all(userId, ...(ids ?? []))) as CompanyScanRow[];
}

function issuesOf(contacts: ContactScanRow[], companies: CompanyScanRow[]): DqIssue[] {
  const out: DqIssue[] = [];
  for (const r of contacts) {
    for (const field of DQ_FIELDS.contact) {
      const hit = checkField('contact', field, r[field] ?? '', r.country);
      if (hit) out.push({ entity: 'contact', id: r.id, name: contactName(r), field, value: r[field], ...hit });
    }
  }
  for (const r of companies) {
    for (const field of DQ_FIELDS.company) {
      const hit = checkField('company', field, r[field] ?? '', r.country);
      if (hit) out.push({ entity: 'company', id: r.id, name: collapseSpaces(r.name) || r.domain.trim(), field, value: r[field], ...hit });
    }
  }
  return out;
}

/** Todos los problemas de formato del workspace (contactos y empresas). */
export async function formattingIssues(userId: string, db: Db = getDb()): Promise<DqIssue[]> {
  const [contacts, companies] = await Promise.all([scanContacts(userId, db), scanCompanies(userId, db)]);
  return issuesOf(contacts, companies);
}

export interface DqFixTarget {
  entity: DqEntity;
  id: string;
  field: DqField;
}

const CONTACT_INPUT = { first_name: 'firstName', last_name: 'lastName', email: 'email', phone: 'phone' } as const;
const COMPANY_INPUT = { name: 'name', domain: 'domain', phone: 'phone' } as const;

/**
 * Aplica la sugerencia a cada campo pedido (o a todos los del tipo `kind`, de
 * a DQ_FIX_BATCH). Recalcula del valor guardado: si ya no hay problema o no
 * tiene arreglo automático, lo salta. Devuelve cuántos registros cambió y
 * cuántos problemas con arreglo quedan.
 */
export async function applyFixes(
  userId: string,
  req: { targets?: DqFixTarget[]; kind?: DqKind },
  actorEmail: string,
  db: Db = getDb(),
): Promise<{ fixed: number; failed: number }> {
  let issues: DqIssue[];
  if (req.kind) {
    issues = (await formattingIssues(userId, db)).filter((i) => i.kind === req.kind);
  } else {
    const targets = (req.targets ?? []).slice(0, DQ_FIX_BATCH);
    const contactIds = [...new Set(targets.filter((t) => t.entity === 'contact').map((t) => t.id))];
    const companyIds = [...new Set(targets.filter((t) => t.entity === 'company').map((t) => t.id))];
    const [contacts, companies] = await Promise.all([
      contactIds.length ? scanContacts(userId, db, contactIds) : Promise.resolve([]),
      companyIds.length ? scanCompanies(userId, db, companyIds) : Promise.resolve([]),
    ]);
    const wanted = new Set(targets.map((t) => `${t.entity}:${t.id}:${t.field}`));
    issues = issuesOf(contacts, companies).filter((i) => wanted.has(`${i.entity}:${i.id}:${i.field}`));
  }
  // Un registro con varios campos se escribe una sola vez.
  const byRecord = new Map<string, { entity: DqEntity; id: string; data: Record<string, string> }>();
  for (const i of issues) {
    if (i.suggestion === null) continue;
    const key = `${i.entity}:${i.id}`;
    if (!byRecord.has(key) && byRecord.size >= DQ_FIX_BATCH) continue;
    const entry = byRecord.get(key) ?? { entity: i.entity, id: i.id, data: {} };
    const prop = i.entity === 'contact' ? CONTACT_INPUT[i.field as keyof typeof CONTACT_INPUT] : COMPANY_INPUT[i.field as keyof typeof COMPANY_INPUT];
    entry.data[prop] = i.suggestion;
    byRecord.set(key, entry);
  }
  let fixed = 0;
  let failed = 0;
  for (const r of byRecord.values()) {
    try {
      const done = r.entity === 'contact' ? await updateContact(userId, r.id, r.data, db, actorEmail) : await updateCompany(userId, r.id, r.data, db, actorEmail);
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
