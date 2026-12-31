/**
 * Export "para leer" del CRM (como el export de HubSpot): encabezados con el
 * nombre de cada propiedad, nombres en lugar de ids (owner, empresa, pipeline,
 * etapa, contactos, empresa madre), las opciones con su nombre (lifecycle,
 * lead status, prioridad...), una columna por propiedad propia y las fechas en
 * la zona de quien exporta. Sale en CSV o en Excel (.xlsx, lib/xlsx-writer.ts).
 *
 * Dos formas:
 * - Todo el objeto (Ajustes › Importar/Exportar): todas las propiedades de
 *   fábrica en un orden fijo y después las propias que la persona ve.
 * - Las columnas de la vista ("Exportar la vista" en un listado): las columnas
 *   que la tabla muestra, en su orden y con el mismo nombre. El Record ID va
 *   siempre primero (como HubSpot), así el archivo se puede volver a importar
 *   para actualizar.
 *
 * Los nombres de registros asociados respetan el alcance de quien exporta: un
 * asociado que no ve sale vacío, y los recuentos cuentan solo los que ve. Las
 * propiedades propias ocultas para la persona no salen (ni su columna).
 * El export crudo (ids, `custom` en JSON) sigue en app/api/crm/export.
 */
import { getDb, type Db, type CrmActivityRow, type CrmCompanyRow, type CrmContactRow, type CrmCustomFieldRow, type CrmDealRow } from './db';
import { INDEX_TABLES } from '@/components/crm/tableColumns';
import { stageDays, stageEnteredSql } from './crm-stage-time';
import { visibleRecordIds } from './crm-record-scope';
import { scopeAnd, type OwnerScope } from './crm-visibility';
import { tagsForRecords } from './crm-tags';
import { activityBodyText } from './crm-note-format';
import { assocLabelsOf, CUSTOM_LABEL_PREFIX, labelDisplayName, listAssociationLabels } from './crm-assoc-labels';
import type { OptionHelpers, CrmT } from './crm-property-options';
import type { XlsxCell } from './xlsx-writer';

export type ReadableEntity = 'contacts' | 'companies' | 'deals' | 'activities';
type Kind = 'text' | 'number' | 'date' | 'datetime';

interface ColumnDef {
  id: string;
  labelKey: string;
  kind: Kind;
}

const col = (id: string, labelKey: string, kind: Kind = 'text'): ColumnDef => ({ id, labelKey, kind });

const ACTIVITY_DATES = [
  col('lastActivity', 'activityDates.lastActivity', 'datetime'),
  col('lastContacted', 'activityDates.lastContacted', 'datetime'),
  col('nextActivity', 'activityDates.nextActivity', 'datetime'),
];

/** Todas las columnas de fábrica de cada objeto, en el orden del export completo. */
const FULL: Record<ReadableEntity, readonly ColumnDef[]> = {
  contacts: [
    col('recordId', 'recordId.label'),
    col('firstName', 'contacts.form.firstName'),
    col('lastName', 'contacts.form.lastName'),
    col('email', 'contacts.form.email'),
    col('phone', 'contacts.form.phone'),
    col('mobilePhone', 'contacts.form.mobilePhone'),
    col('jobTitle', 'contacts.form.jobTitle'),
    col('company', 'contacts.form.company'),
    col('companyLabels', 'exportCols.companyLabels'),
    col('dealLabels', 'exportCols.dealLabels'),
    col('lifecycle', 'contacts.form.lifecycle'),
    col('leadStatus', 'contacts.form.leadStatus'),
    col('source', 'contacts.form.source'),
    col('owner', 'contacts.form.owner'),
    col('website', 'contacts.form.website'),
    col('linkedinUrl', 'contacts.form.linkedinUrl'),
    col('streetAddress', 'contacts.form.streetAddress'),
    col('city', 'contacts.form.city'),
    col('state', 'contacts.form.state'),
    col('postalCode', 'contacts.form.postalCode'),
    col('country', 'contacts.form.country'),
    col('timeZone', 'contacts.form.timeZone'),
    col('score', 'scoring.column', 'number'),
    col('tags', 'tags.column'),
    col('created', 'contacts.table.created', 'datetime'),
    col('updated', 'exportCols.updated', 'datetime'),
    ...ACTIVITY_DATES,
  ],
  companies: [
    col('recordId', 'recordId.label'),
    col('name', 'companies.form.name'),
    col('domain', 'companies.form.domain'),
    col('industry', 'companies.form.industry'),
    col('companyType', 'companies.form.companyType'),
    col('employees', 'companies.form.employees', 'number'),
    col('annualRevenue', 'companies.form.annualRevenue', 'number'),
    col('phone', 'companies.form.phone'),
    col('website', 'companies.form.website'),
    col('streetAddress', 'companies.form.streetAddress'),
    col('city', 'companies.form.city'),
    col('state', 'companies.form.state'),
    col('postalCode', 'companies.form.postalCode'),
    col('country', 'companies.form.country'),
    col('timeZone', 'companies.form.timeZone'),
    col('lifecycle', 'companies.form.lifecycle'),
    col('owner', 'companies.form.owner'),
    col('parent', 'companies.detail.parent'),
    col('contacts', 'companies.table.contacts', 'number'),
    col('deals', 'deals.title', 'number'),
    col('contactLabels', 'exportCols.contactLabels'),
    col('dealLabels', 'exportCols.dealLabels'),
    col('tags', 'tags.column'),
    col('created', 'companies.table.created', 'datetime'),
    col('updated', 'exportCols.updated', 'datetime'),
    ...ACTIVITY_DATES,
  ],
  deals: [
    col('recordId', 'recordId.label'),
    col('name', 'deals.form.name'),
    col('pipeline', 'exportCols.pipeline'),
    col('stage', 'deals.form.stage'),
    col('amount', 'deals.form.amount', 'number'),
    col('currency', 'deals.form.currency'),
    col('closeDate', 'deals.form.closeDate', 'date'),
    col('priority', 'deals.form.priority'),
    col('dealType', 'deals.form.dealType'),
    col('source', 'deals.form.source'),
    col('owner', 'deals.form.owner'),
    col('company', 'deals.detail.company'),
    col('contacts', 'deals.form.contacts'),
    col('companyLabels', 'exportCols.companyLabels'),
    col('contactLabels', 'exportCols.contactLabels'),
    col('description', 'deals.form.description'),
    col('nextStep', 'deals.form.nextStep'),
    col('lostReason', 'exportCols.lostReason'),
    col('wonReason', 'deals.form.wonReason'),
    col('closedAt', 'exportCols.closedAt', 'datetime'),
    col('tags', 'tags.column'),
    col('created', 'deals.table.created', 'datetime'),
    col('updated', 'exportCols.updated', 'datetime'),
    ...ACTIVITY_DATES,
  ],
  activities: [
    col('recordId', 'recordId.label'),
    col('type', 'exportCols.activityType'),
    col('subject', 'exportCols.subject'),
    col('body', 'exportCols.body'),
    col('owner', 'exportCols.owner'),
    col('due', 'exportCols.due', 'datetime'),
    col('done', 'exportCols.done'),
    col('doneAt', 'exportCols.doneAt', 'datetime'),
    col('direction', 'exportCols.direction'),
    col('outcome', 'exportCols.outcome'),
    col('duration', 'exportCols.duration', 'number'),
    col('contact', 'exportCols.contact'),
    col('company', 'exportCols.company'),
    col('deal', 'exportCols.deal'),
    col('created', 'exportCols.created', 'datetime'),
    col('updated', 'exportCols.updated', 'datetime'),
  ],
};

/** Columnas de la tabla que no están en el export completo (se arman con otras). */
const VIEW_ONLY: Record<'contacts' | 'companies' | 'deals', readonly ColumnDef[]> = {
  contacts: [col('name', 'contacts.table.name')],
  companies: [col('location', 'companies.table.location')],
  deals: [col('age', 'deals.table.age', 'number'), col('timeInStage', 'timeInStage', 'number')],
};

/** Tope de columnas pedidas por la vista (las de fábrica más las propias que entran en una tabla). */
export const MAX_VIEW_COLUMNS = 300;

export type ReadablePlanColumn =
  | { type: 'builtin'; id: string; label: string; kind: Kind }
  | { type: 'custom'; field: CrmCustomFieldRow; label: string; kind: Kind };

function customKind(f: CrmCustomFieldRow): Kind {
  if (f.type === 'number' || f.type === 'currency') return 'number';
  if (f.type === 'date') return 'date';
  if (f.type === 'datetime') return 'datetime';
  return 'text';
}

/**
 * Las columnas del archivo. Sin `viewColumns`: el export completo (las de
 * fábrica y todas las propias visibles). Con `viewColumns` (ids de la tabla,
 * `custom:<name>` para las propias): esas, en ese orden, con el Record ID
 * primero. Ids desconocidos o de propiedades ocultas se ignoran; si no queda
 * ninguna, sale el export completo. `otherLabels`: el nombre de las columnas
 * cuyo texto no está en crm.json (las de `ns` en tableColumns.ts, p. ej.
 * "Tiempo en la etapa" en crmStage), por id.
 */
export function readablePlan(
  entity: ReadableEntity,
  customFields: readonly CrmCustomFieldRow[],
  t: CrmT,
  viewColumns?: readonly string[] | null,
  otherLabels: Readonly<Record<string, string>> = {},
): ReadablePlanColumn[] {
  const label = (key: string) => (t.has(key) ? t(key) : key);
  const builtin = (c: ColumnDef): ReadablePlanColumn => ({ type: 'builtin', id: c.id, label: label(c.labelKey), kind: c.kind });
  const custom = (f: CrmCustomFieldRow): ReadablePlanColumn => ({ type: 'custom', field: f, label: f.label || f.name, kind: customKind(f) });
  const full = () => [...FULL[entity].map(builtin), ...customFields.map(custom)];
  if (!viewColumns || entity === 'activities') return full();
  // Los ids de la tabla con el mismo nombre que su encabezado.
  const table = new Map(INDEX_TABLES[entity].columns.map((c) => [c.id, c.labelKey]));
  const defs = new Map([...FULL[entity], ...VIEW_ONLY[entity]].map((c) => [c.id, c]));
  const fields = new Map(customFields.map((f) => [`custom:${f.name}`, f]));
  const out: ReadablePlanColumn[] = [];
  const seen = new Set<string>();
  for (const id of viewColumns.slice(0, MAX_VIEW_COLUMNS)) {
    if (seen.has(id)) continue;
    const field = fields.get(id);
    if (field) {
      seen.add(id);
      out.push(custom(field));
      continue;
    }
    const def = defs.get(id);
    const key = table.get(id);
    if (!def || !key) continue;
    seen.add(id);
    out.push({ type: 'builtin', id, label: Object.hasOwn(otherLabels, id) ? otherLabels[id] : label(key), kind: def.kind });
  }
  if (!out.length) return full();
  if (!seen.has('recordId')) out.unshift(builtin(FULL[entity][0]));
  else {
    // El Record ID siempre primero.
    const i = out.findIndex((c) => c.type === 'builtin' && c.id === 'recordId');
    out.unshift(...out.splice(i, 1));
  }
  return out;
}

// ---------- Fechas ----------

/** 'YYYY-MM-DD HH:MM:SS' (UTC, como guarda la base) o ISO → 'YYYY-MM-DD HH:MM' en la zona dada. */
export function localDateTime(value: string | null | undefined, timeZone: string): string {
  if (!value) return '';
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s.replace(' ', 'T') : `${s.replace(' ', 'T')}Z`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return s;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  } catch {
    parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  }
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

// ---------- Datos asociados ----------

/** Lo que hace falta leer además de las filas: nombres de asociados, recuentos, tags y personas. */
export interface ReadableLookups {
  people: ReadonlyMap<string, string>;
  companies: ReadonlyMap<string, string>;
  contacts: ReadonlyMap<string, string>;
  deals: ReadonlyMap<string, string>;
  pipelines: ReadonlyMap<string, string>;
  stages: ReadonlyMap<string, string>;
  tags: ReadonlyMap<string, string[]>;
  /** Deals: empresa primaria y contactos (ids) de cada uno. */
  dealCompany: ReadonlyMap<string, string>;
  dealContacts: ReadonlyMap<string, string[]>;
  /** Deals: cuándo entró cada uno a la etapa en la que está (lib/crm-stage-time.ts). */
  stageEntered: ReadonlyMap<string, string>;
  /** Empresas: cuántos contactos y deals visibles tiene cada una. */
  contactCount: ReadonlyMap<string, number>;
  dealCount: ReadonlyMap<string, number>;
  /**
   * Etiquetas de asociación de cada registro, por objeto asociado: los
   * asociados que la persona ve y tienen alguna etiqueta, con su nombre y sus
   * etiquetas guardadas (claves de fábrica o `custom:<id>`).
   */
  assocLabels: ReadonlyMap<string, Partial<Record<AssocLabelKind, Array<{ name: string; labels: string[] }>>>>;
  /** id → nombre de las etiquetas propias del workspace. */
  labelNames: ReadonlyMap<string, string>;
}

type AssocLabelKind = 'company' | 'contact' | 'deal';

/** Tabla de vínculo de cada listado con cada objeto asociado: la columna propia y la del otro. */
const LABEL_LINKS: Record<'contacts' | 'companies' | 'deals', Partial<Record<AssocLabelKind, { table: string; self: string; other: string; otherTable: 'crm_contacts' | 'crm_companies' | 'crm_deals' }>>> = {
  contacts: {
    company: { table: 'crm_contact_companies', self: 'contact_id', other: 'company_id', otherTable: 'crm_companies' },
    deal: { table: 'crm_deal_contacts', self: 'contact_id', other: 'deal_id', otherTable: 'crm_deals' },
  },
  companies: {
    contact: { table: 'crm_contact_companies', self: 'company_id', other: 'contact_id', otherTable: 'crm_contacts' },
    deal: { table: 'crm_deal_companies', self: 'company_id', other: 'deal_id', otherTable: 'crm_deals' },
  },
  deals: {
    company: { table: 'crm_deal_companies', self: 'deal_id', other: 'company_id', otherTable: 'crm_companies' },
    contact: { table: 'crm_deal_contacts', self: 'deal_id', other: 'contact_id', otherTable: 'crm_contacts' },
  },
};

/** Los asociados con etiqueta de cada registro (solo los que la persona ve) y los nombres de las etiquetas propias. */
async function loadAssocLabels(
  ws: string,
  entity: 'contacts' | 'companies' | 'deals',
  ids: readonly string[],
  scope: OwnerScope | undefined,
  db: Db,
): Promise<Pick<ReadableLookups, 'assocLabels' | 'labelNames'>> {
  const assocLabels = new Map<string, Partial<Record<AssocLabelKind, Array<{ name: string; labels: string[] }>>>>();
  for (const [kind, link] of Object.entries(LABEL_LINKS[entity]) as Array<[AssocLabelKind, NonNullable<(typeof LABEL_LINKS)['contacts']['company']>]>) {
    const rows = await inChunks(ids, (part, ph) =>
      db
        .prepare(`SELECT ${link.self} AS rid, ${link.other} AS oid, label, labels FROM ${link.table} WHERE ${link.self} IN (${ph}) AND label != '' ORDER BY rowid`)
        .all(...part) as Promise<Array<{ rid: string; oid: string; label: string; labels: string }>>,
    );
    if (!rows.length) continue;
    const names = await visibleNames(ws, link.otherTable, rows.map((r) => r.oid), scope, db);
    for (const r of rows) {
      const name = names.get(r.oid);
      const labels = assocLabelsOf(r.label, r.labels);
      if (name === undefined || !labels.length) continue;
      const byKind = assocLabels.get(r.rid) ?? {};
      (byKind[kind] ??= []).push({ name, labels });
      assocLabels.set(r.rid, byKind);
    }
  }
  const labelNames = new Map<string, string>();
  if (assocLabels.size) for (const l of await listAssociationLabels(ws, undefined, db)) labelNames.set(l.id, labelDisplayName(l));
  return { assocLabels, labelNames };
}

/** "Acme (Facturación, Decisor); Beta (Empleado)": los asociados con etiqueta de un tipo. */
function assocLabelsCell(L: ReadableLookups, t: CrmT, rowId: string, kind: AssocLabelKind): string {
  const name = (v: string) => {
    if (v.startsWith(CUSTOM_LABEL_PREFIX)) return L.labelNames.get(v.slice(CUSTOM_LABEL_PREFIX.length)) ?? '';
    const key = `enums.contactCompanyLabel.${v}`;
    return t.has(key) ? t(key) : v;
  };
  return (L.assocLabels.get(rowId)?.[kind] ?? [])
    .map((a) => {
      const labels = a.labels.map(name).filter(Boolean);
      return labels.length ? `${a.name} (${labels.join(', ')})` : '';
    })
    .filter(Boolean)
    .join(LIST_SEP);
}

const CHUNK = 400;

async function inChunks<R>(ids: readonly string[], run: (part: string[], ph: string) => Promise<R[]>): Promise<R[]> {
  const unique = [...new Set(ids.filter(Boolean))];
  const out: R[] = [];
  for (let i = 0; i < unique.length; i += CHUNK) {
    const part = unique.slice(i, i + CHUNK);
    out.push(...(await run(part, part.map(() => '?').join(','))));
  }
  return out;
}

/** id → nombre de los registros que la persona ve (los demás no salen). */
async function visibleNames(
  ws: string,
  table: 'crm_contacts' | 'crm_companies' | 'crm_deals',
  ids: readonly string[],
  scope: OwnerScope | undefined,
  db: Db,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return out;
  const visible = new Set<string>();
  for (let i = 0; i < unique.length; i += CHUNK) for (const id of await visibleRecordIds(ws, table, unique.slice(i, i + CHUNK), scope, db)) visible.add(id);
  const nameSql = table === 'crm_contacts' ? "TRIM(first_name || ' ' || last_name) AS name, email" : "name, '' AS email";
  const rows = await inChunks([...visible], (part, ph) =>
    db.prepare(`SELECT id, ${nameSql} FROM ${table} WHERE user_id = ? AND id IN (${ph})`).all(ws, ...part) as Promise<Array<{ id: string; name: string; email: string }>>,
  );
  for (const r of rows) out.set(r.id, r.name || r.email || '');
  return out;
}

type AnyRow = (CrmContactRow | CrmCompanyRow | CrmDealRow | CrmActivityRow) & { owner_name?: string | null; owner_email?: string | null };

export async function loadReadableLookups(
  ws: string,
  entity: ReadableEntity,
  rows: readonly AnyRow[],
  customFields: readonly CrmCustomFieldRow[],
  scope: OwnerScope | undefined,
  db: Db = getDb(),
): Promise<ReadableLookups> {
  const ids = rows.map((r) => r.id);
  const pick = (k: string) => rows.map((r) => (r as unknown as Record<string, unknown>)[k]).filter((v): v is string => typeof v === 'string' && v !== '');

  // Personas: owners y propiedades propias de tipo persona.
  const personIds = new Set(pick('owner_id'));
  const userFields = customFields.filter((f) => f.type === 'user');
  if (userFields.length) {
    for (const r of rows) {
      const custom = parseCustom((r as { custom?: string }).custom);
      for (const f of userFields) if (typeof custom[f.name] === 'string' && custom[f.name]) personIds.add(custom[f.name] as string);
    }
  }
  const people = new Map<string, string>();
  for (const u of await inChunks([...personIds], (part, ph) =>
    db.prepare(`SELECT id, name, email FROM users WHERE id IN (${ph})`).all(...part) as Promise<Array<{ id: string; name: string | null; email: string }>>,
  ))
    people.set(u.id, u.name || u.email);

  const tagEntity = entity === 'contacts' ? 'contact' : entity === 'companies' ? 'company' : entity === 'deals' ? 'deal' : null;
  const tags = new Map<string, string[]>();
  if (tagEntity) {
    for (let i = 0; i < ids.length; i += CHUNK) {
      for (const [id, list] of await tagsForRecords(ws, tagEntity, ids.slice(i, i + CHUNK), db)) tags.set(id, list.map((x) => x.name));
    }
  }

  const empty = new Map<string, never>();
  const lookups: ReadableLookups = {
    people,
    companies: empty,
    contacts: empty,
    deals: empty,
    pipelines: empty,
    stages: empty,
    tags,
    dealCompany: empty,
    dealContacts: empty,
    stageEntered: empty,
    contactCount: empty,
    dealCount: empty,
    assocLabels: empty,
    labelNames: empty,
  };
  if (entity !== 'activities') Object.assign(lookups, await loadAssocLabels(ws, entity, ids, scope, db));

  if (entity === 'contacts') {
    lookups.companies = await visibleNames(ws, 'crm_companies', pick('company_id'), scope, db);
  } else if (entity === 'companies') {
    lookups.companies = await visibleNames(ws, 'crm_companies', pick('parent_company_id'), scope, db);
    const cs = scopeAnd('xc', scope);
    const ds = scopeAnd('xd', scope);
    const contactCount = new Map<string, number>();
    const dealCount = new Map<string, number>();
    for (const r of await inChunks(ids, (part, ph) =>
      db
        .prepare(
          `SELECT ct.company_id AS id, COUNT(*) AS n FROM crm_contact_companies ct JOIN crm_contacts xc ON xc.id = ct.contact_id
           WHERE xc.user_id = ? AND ct.company_id IN (${ph})${cs.sql} GROUP BY ct.company_id`,
        )
        .all(ws, ...part, ...cs.args) as Promise<Array<{ id: string; n: number }>>,
    ))
      contactCount.set(r.id, Number(r.n));
    for (const r of await inChunks(ids, (part, ph) =>
      db
        .prepare(
          `SELECT dc.company_id AS id, COUNT(*) AS n FROM crm_deal_companies dc JOIN crm_deals xd ON xd.id = dc.deal_id
           WHERE xd.user_id = ? AND dc.company_id IN (${ph})${ds.sql} GROUP BY dc.company_id`,
        )
        .all(ws, ...part, ...ds.args) as Promise<Array<{ id: string; n: number }>>,
    ))
      dealCount.set(r.id, Number(r.n));
    lookups.contactCount = contactCount;
    lookups.dealCount = dealCount;
  } else if (entity === 'deals') {
    const pipelines = new Map<string, string>();
    const stages = new Map<string, string>();
    for (const p of (await db.prepare('SELECT id, name FROM crm_pipelines WHERE user_id = ?').all(ws)) as Array<{ id: string; name: string }>) pipelines.set(p.id, p.name);
    for (const s of (await db
      .prepare('SELECT s.id, s.name FROM crm_stages s JOIN crm_pipelines p ON p.id = s.pipeline_id WHERE p.user_id = ?')
      .all(ws)) as Array<{ id: string; name: string }>)
      stages.set(s.id, s.name);
    const dealCompany = new Map<string, string>();
    for (const r of await inChunks(ids, (part, ph) =>
      db.prepare(`SELECT deal_id, company_id FROM crm_deal_companies WHERE is_primary = 1 AND deal_id IN (${ph})`).all(...part) as Promise<Array<{ deal_id: string; company_id: string }>>,
    ))
      dealCompany.set(r.deal_id, r.company_id);
    const dealContacts = new Map<string, string[]>();
    for (const r of await inChunks(ids, (part, ph) =>
      db.prepare(`SELECT deal_id, contact_id FROM crm_deal_contacts WHERE deal_id IN (${ph}) ORDER BY rowid`).all(...part) as Promise<Array<{ deal_id: string; contact_id: string }>>,
    )) {
      const list = dealContacts.get(r.deal_id);
      if (list) list.push(r.contact_id);
      else dealContacts.set(r.deal_id, [r.contact_id]);
    }
    lookups.pipelines = pipelines;
    lookups.stages = stages;
    lookups.dealCompany = dealCompany;
    lookups.dealContacts = dealContacts;
    // "Tiempo en la etapa": la misma entrada que la tabla (la fila abierta de la etapa actual).
    const stageEntered = new Map<string, string>();
    for (const r of await inChunks(ids, (part, ph) =>
      db
        .prepare(`SELECT d.id, ${stageEnteredSql('d')} AS at FROM crm_deals d WHERE d.user_id = ? AND d.id IN (${ph})`)
        .all(ws, ...part) as Promise<Array<{ id: string; at: string | null }>>,
    ))
      if (r.at) stageEntered.set(r.id, r.at);
    lookups.stageEntered = stageEntered;
    lookups.companies = await visibleNames(ws, 'crm_companies', [...dealCompany.values()], scope, db);
    lookups.contacts = await visibleNames(ws, 'crm_contacts', [...dealContacts.values()].flat(), scope, db);
  } else {
    lookups.contacts = await visibleNames(ws, 'crm_contacts', pick('contact_id'), scope, db);
    lookups.companies = await visibleNames(ws, 'crm_companies', pick('company_id'), scope, db);
    lookups.deals = await visibleNames(ws, 'crm_deals', pick('deal_id'), scope, db);
  }
  return lookups;
}

function parseCustom(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

// ---------- Celdas ----------

export interface ReadableContext {
  t: CrmT;
  options: OptionHelpers;
  timeZone: string;
  lookups: ReadableLookups;
  /** "Ahora" para la antigüedad del deal (los tests lo fijan). */
  now?: Date;
}

const LIST_SEP = '; ';

function builtinValue(entity: ReadableEntity, id: string, row: AnyRow, ctx: ReadableContext): XlsxCell {
  const r = row as unknown as Record<string, unknown>;
  const L = ctx.lookups;
  const s = (k: string) => (typeof r[k] === 'string' ? (r[k] as string) : r[k] === null || r[k] === undefined ? '' : String(r[k]));
  const dt = (k: string) => localDateTime(s(k), ctx.timeZone);
  const yes = ctx.t('common.yes');
  const no = ctx.t('common.no');
  switch (id) {
    case 'recordId':
      return row.id;
    case 'owner':
      return row.owner_id ? (L.people.get(row.owner_id) ?? row.owner_name ?? row.owner_email ?? '') : '';
    case 'tags':
      return (L.tags.get(row.id) ?? []).join(LIST_SEP);
    case 'created':
      return dt('created_at');
    case 'updated':
      return dt('updated_at');
    case 'lastActivity':
      return dt('last_activity_at');
    case 'lastContacted':
      return dt('last_contacted_at');
    case 'nextActivity':
      return dt('next_activity_at');
    case 'companyLabels':
      return assocLabelsCell(L, ctx.t, row.id, 'company');
    case 'contactLabels':
      return assocLabelsCell(L, ctx.t, row.id, 'contact');
    case 'dealLabels':
      return assocLabelsCell(L, ctx.t, row.id, 'deal');
  }
  if (entity === 'contacts') {
    switch (id) {
      case 'name':
        return [s('first_name'), s('last_name')].filter(Boolean).join(' ') || s('email');
      case 'firstName':
        return s('first_name');
      case 'lastName':
        return s('last_name');
      case 'email':
      case 'phone':
      case 'website':
      case 'city':
      case 'country':
      case 'state':
        return s(id);
      case 'mobilePhone':
        return s('mobile_phone');
      case 'jobTitle':
        return s('job_title');
      case 'linkedinUrl':
        return s('linkedin_url');
      case 'streetAddress':
        return s('street_address');
      case 'postalCode':
        return s('postal_code');
      case 'timeZone':
        return s('time_zone');
      case 'company':
        return L.companies.get(s('company_id')) ?? '';
      case 'lifecycle':
        return ctx.options.label('lifecycle', s('lifecycle_stage'));
      case 'leadStatus':
        return ctx.options.label('leadStatus', s('lead_status'));
      case 'source':
        return ctx.options.label('source', s('source'));
      case 'score':
        return typeof r.score === 'number' ? r.score : r.score ? Number(r.score) : 0;
    }
  } else if (entity === 'companies') {
    switch (id) {
      case 'name':
      case 'domain':
      case 'industry':
      case 'phone':
      case 'website':
      case 'city':
      case 'country':
        return s(id);
      case 'employees':
        return typeof r.employees === 'number' ? r.employees : r.employees ? Number(r.employees) : null;
      case 'annualRevenue':
        return typeof r.annual_revenue === 'number' ? r.annual_revenue : r.annual_revenue ? Number(r.annual_revenue) : null;
      case 'companyType':
        return s('company_type') && ctx.t.has(`enums.companyType.${s('company_type')}`) ? ctx.t(`enums.companyType.${s('company_type')}`) : s('company_type');
      case 'streetAddress':
        return s('street_address');
      case 'state':
        return s('state');
      case 'postalCode':
        return s('postal_code');
      case 'timeZone':
        return s('time_zone');
      case 'location':
        return [s('city'), s('country')].filter(Boolean).join(', ');
      case 'lifecycle':
        return ctx.options.label('lifecycle', s('lifecycle_stage'));
      case 'parent':
        return L.companies.get(s('parent_company_id')) ?? '';
      case 'contacts':
        return L.contactCount.get(row.id) ?? 0;
      case 'deals':
        return L.dealCount.get(row.id) ?? 0;
    }
  } else if (entity === 'deals') {
    switch (id) {
      case 'name':
      case 'currency':
      case 'description':
        return s(id);
      case 'pipeline':
        return L.pipelines.get(s('pipeline_id')) ?? '';
      case 'stage':
        return L.stages.get(s('stage_id')) ?? '';
      case 'amount':
        return typeof r.amount === 'number' ? r.amount : r.amount ? Number(r.amount) : null;
      case 'closeDate':
        return s('close_date').slice(0, 10);
      case 'priority':
        return ctx.options.label('priority', s('priority'));
      case 'dealType':
        return ctx.options.label('dealType', s('deal_type'));
      case 'source':
        return ctx.options.label('source', s('source'));
      case 'company':
        return L.companies.get(L.dealCompany.get(row.id) ?? '') ?? '';
      case 'contacts':
        return (L.dealContacts.get(row.id) ?? [])
          .map((c) => L.contacts.get(c))
          .filter((n): n is string => !!n)
          .join(LIST_SEP);
      case 'nextStep':
        return s('next_step');
      case 'lostReason':
        return s('lost_reason');
      case 'wonReason':
        return s('won_reason');
      case 'closedAt':
        return dt('closed_at');
      case 'age': {
        const created = new Date(`${s('created_at').replace(' ', 'T')}${/[zZ]|[+-]\d{2}:?\d{2}$/.test(s('created_at')) ? '' : 'Z'}`);
        const now = ctx.now ?? new Date();
        return Number.isNaN(created.getTime()) ? null : Math.max(0, Math.floor((now.getTime() - created.getTime()) / 86_400_000));
      }
      case 'timeInStage':
        // Como la columna de la tabla: vacío en un deal cerrado o sin entrada a esta etapa.
        return stageDays(L.stageEntered.get(row.id), { closed: !!r.closed_at, nowMs: (ctx.now ?? new Date()).getTime() });
    }
  } else {
    switch (id) {
      case 'type': {
        const key = `enums.activityType.${s('type')}`;
        return ctx.t.has(key) ? ctx.t(key) : s('type');
      }
      case 'subject':
      case 'outcome':
        return s(id);
      case 'body':
        return activityBodyText(row as CrmActivityRow);
      case 'due':
        return dt('due_at');
      case 'done':
        return s('type') === 'task' ? (Number(r.done) ? yes : no) : '';
      case 'doneAt':
        return dt('done_at');
      case 'direction': {
        const key = `enums.direction.${s('direction')}`;
        return s('direction') && ctx.t.has(key) ? ctx.t(key) : s('direction');
      }
      case 'duration':
        return typeof r.duration_min === 'number' ? r.duration_min : r.duration_min ? Number(r.duration_min) : null;
      case 'contact':
        return L.contacts.get(s('contact_id')) ?? '';
      case 'company':
        return L.companies.get(s('company_id')) ?? '';
      case 'deal':
        return L.deals.get(s('deal_id')) ?? '';
    }
  }
  return '';
}

/** El valor de un campo propio en una celda (también lo usa lib/crm-export-records.ts). */
export function customValue(
  field: Pick<CrmCustomFieldRow, 'type'>,
  raw: unknown,
  ctx: Pick<ReadableContext, 't' | 'timeZone'> & { lookups: Pick<ReadableLookups, 'people'> },
): XlsxCell {
  if (raw === null || raw === undefined || raw === '') return '';
  switch (field.type) {
    case 'number':
    case 'currency': {
      const n = typeof raw === 'number' ? raw : Number(raw);
      return Number.isFinite(n) ? n : String(raw);
    }
    case 'date':
      return String(raw).slice(0, 10);
    case 'datetime':
      return localDateTime(String(raw), ctx.timeZone);
    case 'boolean':
      return raw === true || raw === 'true' ? ctx.t('common.yes') : raw === false || raw === 'false' ? ctx.t('common.no') : '';
    case 'user':
      return ctx.lookups.people.get(String(raw)) ?? '';
    default:
      return Array.isArray(raw) ? raw.map(String).join(LIST_SEP) : String(raw);
  }
}

export interface ReadableTable {
  header: string[];
  rows: XlsxCell[][];
  /** Columnas con fechas ('YYYY-MM-DD' o 'YYYY-MM-DD HH:MM') para guardarlas como fecha en Excel. */
  dateColumns: number[];
}

export function readableTable(entity: ReadableEntity, plan: readonly ReadablePlanColumn[], rows: readonly AnyRow[], ctx: ReadableContext): ReadableTable {
  return {
    header: plan.map((c) => c.label),
    dateColumns: plan.flatMap((c, i) => (c.kind === 'date' || c.kind === 'datetime' ? [i] : [])),
    rows: rows.map((row) => {
      const custom = plan.some((c) => c.type === 'custom') ? parseCustom((row as { custom?: string }).custom) : {};
      return plan.map((c) => (c.type === 'builtin' ? builtinValue(entity, c.id, row, ctx) : customValue(c.field, custom[c.field.name], ctx)));
    }),
  };
}

// ---------- CSV ----------

/**
 * Celda de CSV para abrir en una planilla: RFC 4180 y, si el texto empieza
 * como una fórmula (=, @, o +/- sin un número detrás), un apóstrofo adelante
 * para que Excel no la ejecute. Un teléfono "+54 ..." queda como está.
 */
export function readableCsvCell(value: XlsxCell): string {
  if (value === null || value === undefined) return '';
  let s = value instanceof Date ? value.toISOString() : String(value);
  if (typeof value === 'string' && (/^[=@\t\r]/.test(s) || /^[+-](?![\d\s.(])/.test(s))) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** El CSV con BOM (Excel lo abre en UTF-8: acentos y eñes bien). */
export function readableCsv(table: ReadableTable): string {
  const lines = [table.header.map(readableCsvCell).join(',')];
  for (const r of table.rows) lines.push(r.map(readableCsvCell).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
