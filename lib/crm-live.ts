/**
 * CRM en vivo (C3): firmas que cambian cuando cambia algo que la persona ve.
 * Server-only. La usa POST /api/crm/live (sondeo, como Track) y la vista
 * recarga lo que muestra por las rutas y páginas de siempre, que ya aplican el
 * alcance. Acá nunca sale un dato: solo un hash.
 *
 * Privacidad: la firma se arma solo con lo que la persona puede ver.
 * - Registros: los de su alcance (ownerScopeSql). Uno que no ve no cuenta, ni
 *   cuando se crea, cambia o borra.
 * - Campos: cada fila pasa por redactRow con sus campos ocultos y sin
 *   updated_at, así un cambio en un campo oculto no cambia la firma (ni
 *   siquiera avisa que "algo cambió").
 * - Leads y tickets: el contacto, la empresa y el deal que no ve valen todos lo mismo.
 * - Objetos propios: los registros de su alcance, sin las propiedades que el
 *   objeto le oculta; en la ficha, solo los asociados que ve.
 * - Ficha: además del registro, sus actividades visibles (activityScopeSql),
 *   sus tags y las asociaciones a registros que ve. La de un lead, con su
 *   contacto, empresa y deal enmascarados como en su lista.
 * - Tareas (tasksSignature): las de registros que ve, sin el texto de las de
 *   un chat que no ve y sin la cola privada de otra persona.
 * - Ajustes (settingsSignature): los nombres propios de las propiedades y sus
 *   opciones, que cualquiera del workspace ya lee en Ajustes › Datos, y las
 *   propiedades propias que la persona ve (una oculta para ella no cuenta).
 * - Ajustes › Datos abierto (dataSettingsSignature): lo de cada panel tal como
 *   esa persona lo ve: el formulario de alta y las vistas previas sin los campos
 *   que no ve, y los permisos de campos solo para quien los administra.
 */
import { createHash } from 'node:crypto';
import { getDb, type Db } from './db';
import { activityScopeSql, canSeeOwner, canSeeRecord, listSalesTeams, ownerScopeSql, type OwnerScope } from './crm-visibility';
import { hiddenFieldsFor, isUnrestricted, listFieldPermissions, redactRow, visibleFieldDefinitions, type FieldViewer } from './crm-field-perms';
import { maskPrivateRefs, PRIVATE_REFS } from './crm-record-scope';
import { listPropertyLabels } from './crm-property-labels';
import { listOptionSets } from './crm-property-options';
import { getCrmSettings } from './crm-currency';
import { resolveCreateForm } from './crm-create-form';
import { CREATE_FORM_ENTITIES } from './crm-create-form-shared';
import { resolvePreviewLayout } from './crm-layouts';
import { LAYOUT_ENTITIES } from './crm-layouts-shared';
import { listAssociationLabels } from './crm-assoc-labels';
import { withQueueNames, type QueueViewer } from './crm-task-queues';
import { objectEntity, recordLinks } from './crm-objects';
import type { ChatReader } from './crm-chat-privacy';

export const LIVE_ENTITIES = ['contacts', 'companies', 'deals', 'leads', 'tickets'] as const;
export type LiveEntity = (typeof LIVE_ENTITIES)[number];
/** `object`: la ficha de un registro de un objeto propio. */
export const LIVE_KINDS = ['contact', 'company', 'deal', 'lead', 'ticket', 'object'] as const;
export type LiveKind = (typeof LIVE_KINDS)[number];

const TABLE: Record<LiveEntity, 'crm_contacts' | 'crm_companies' | 'crm_deals' | 'crm_leads' | 'crm_tickets'> = {
  contacts: 'crm_contacts',
  companies: 'crm_companies',
  deals: 'crm_deals',
  leads: 'crm_leads',
  tickets: 'crm_tickets',
};
/** Leads y tickets: el contacto, la empresa y el deal que la persona no ve quedan en null con su marca, todos iguales. */
const LEAD_LIVE_REFS = [PRIVATE_REFS.contact([]), PRIVATE_REFS.company([]), PRIVATE_REFS.deal([])] as const;
/** Fichas de contactos, empresas y deals (leads, tickets y objetos propios tienen su propia firma). */
type CoreKind = 'contact' | 'company' | 'deal';
const RECORD_TABLE: Record<CoreKind, 'crm_contacts' | 'crm_companies' | 'crm_deals'> = { contact: 'crm_contacts', company: 'crm_companies', deal: 'crm_deals' };
export const KIND_ENTITY: Record<CoreKind, Exclude<LiveEntity, 'leads'>> = { contact: 'contacts', company: 'companies', deal: 'deals' };

/** Filas a la vista que se firman una por una (más que esto solo cuenta la cantidad y lo último creado). */
export const MAX_LIVE_IDS = 500;

/** Columnas que cambian sin que cambie nada que se vea. */
const NOISE = new Set(['updated_at', 'score_updated_at']);

function hash(parts: unknown): string {
  return createHash('sha1').update(JSON.stringify(parts)).digest('hex').slice(0, 20);
}

/** Una fila ya sin campos ocultos y sin las columnas de ruido, con las claves en orden. */
function rowPrint(row: Record<string, unknown>): string {
  const keys = Object.keys(row).filter((k) => !NOISE.has(k)).sort();
  return JSON.stringify(keys.map((k) => [k, row[k]]));
}

async function hiddenFor(viewer: FieldViewer, entity: LiveEntity | string, db: Db): Promise<ReadonlySet<string>> {
  return isUnrestricted(viewer) ? new Set<string>() : hiddenFieldsFor(viewer, entity, db);
}

/**
 * Firma de una lista (tabla o board): cuántos registros ve la persona, el
 * último que se creó y el contenido visible de las filas que tiene en
 * pantalla (`ids`, solo las de su alcance y su workspace).
 */
export async function listSignature(
  viewer: FieldViewer,
  scope: OwnerScope,
  entity: LiveEntity,
  opts: { ids?: string[]; pipelineId?: string; rowsOnly?: boolean } = {},
  db: Db = getDb(),
): Promise<string> {
  const table = TABLE[entity];
  const s = ownerScopeSql('t', scope);
  const where = ['t.user_id = ?'];
  const args: string[] = [viewer.workspaceId];
  if (s.sql) {
    where.push(s.sql);
    args.push(...s.args);
  }
  if (entity === 'deals' && opts.pipelineId) {
    where.push('t.pipeline_id = ?');
    args.push(opts.pipelineId);
  }
  // rowsOnly (la página de una lista): solo las filas, sin el total del objeto (otro registro no la mueve).
  const head = opts.rowsOnly
    ? { n: 0, c: '' }
    : ((await db
        .prepare(`SELECT COUNT(*) AS n, COALESCE(MAX(t.created_at), '') AS c FROM ${table} t WHERE ${where.join(' AND ')}`)
        .get(...args)) as { n: number; c: string });
  const ids = [...new Set(opts.ids ?? [])].slice(0, MAX_LIVE_IDS);
  let rows: string[] = [];
  if (ids.length) {
    const hidden = await hiddenFor(viewer, entity, db);
    const found = (await db
      .prepare(`SELECT t.* FROM ${table} t WHERE ${where.join(' AND ')} AND t.id IN (${ids.map(() => '?').join(',')}) ORDER BY t.id`)
      .all(...args, ...ids)) as Array<Record<string, unknown> & { custom: string }>;
    if (entity === 'leads' || entity === 'tickets') {
      const masked = await maskPrivateRefs(ws(viewer), found.map((r) => redactRow(r, hidden)), LEAD_LIVE_REFS, scope, db);
      rows = masked.map((r) => rowPrint(r as Record<string, unknown>));
    } else {
      const hiddenCompanies = entity !== 'deals' ? await unseenCompanies(ws(viewer), scope, found, db) : new Set<string>();
      rows = found.map((r) => rowPrint(maskCompany(redactRow(r, hidden), hiddenCompanies)));
    }
  }
  return hash([Number(head.n), head.c, rows]);
}

/**
 * Firma de la página de una lista (estática o dinámica): su nombre, tipo,
 * filtro y carpeta, cuántos miembros ve la persona, cuáles están en pantalla
 * (los mismos que arma la página con listForViewer: su alcance, y nada si la
 * lista filtra por un campo que tiene oculto) y el contenido visible de esas
 * filas. null si la persona no ve la lista (la ruta responde 404).
 */
export async function crmListSignature(viewer: FieldViewer, scope: OwnerScope, listId: string, db: Db = getDb()): Promise<string | null> {
  const { listForViewer } = await import('./crm-list-access');
  const { listEntityOf, listKeyOf } = await import('./crm-list-shared');
  const detail = await listForViewer(viewer, listId, scope);
  if (!detail) return null;
  const { list } = detail;
  const entity = listEntityOf(list);
  const shown = {
    contacts: detail.members,
    companies: detail.companies,
    deals: detail.deals,
    tickets: detail.tickets,
    leads: detail.leads,
    records: detail.records,
  }[entity];
  const ids = shown.map((r) => r.id);
  // Tickets y registros de objetos propios: no tienen firma de índice propia; sus filas ya vienen con el alcance.
  const rows =
    entity === 'tickets'
      ? await listRowsPrint(viewer, 'tickets', detail.tickets, db)
      : entity === 'records'
        ? await listRowsPrint(viewer, listKeyOf(list), detail.records, db)
        : await listSignature(viewer, scope, entity, { ids, rowsOnly: true }, db);
  return hash([list.name, list.kind, list.filter, list.folder_id ?? '', detail.memberCount, ids, rows]);
}

/** Las filas de una lista (tickets o registros de un objeto propio, `obj:<id>`), sin campos ocultos ni columnas de ruido. */
async function listRowsPrint<T extends { custom: string }>(viewer: FieldViewer, fieldEntity: string, rows: T[], db: Db): Promise<string[]> {
  const hidden = isUnrestricted(viewer) ? new Set<string>() : await hiddenFieldsFor(viewer, fieldEntity, db);
  return rows.map((r) => rowPrint(redactRow(r, hidden) as unknown as Record<string, unknown>));
}

/**
 * Firma del índice de Tareas: cuántas tareas ve la persona, la última que se
 * creó y las filas que tiene en pantalla (`ids`). Mismo alcance que la página
 * (lib/crm-tasks-index.ts): tareas de registros que ve (activityScopeSql), la
 * de un chat que no ve sin su texto (redactChatTasks) y sin la cola privada de
 * otra persona (withQueueNames). Así un cambio en el texto de esa tarea o en
 * esa cola no cambia la firma.
 */
export async function tasksSignature(
  viewer: QueueViewer,
  scope: OwnerScope,
  chatReader: ChatReader | null,
  ids: string[] = [],
  db: Db = getDb(),
): Promise<string> {
  const vis = activityScopeSql('a', scope);
  const where = `a.user_id = ? AND a.type = 'task'${vis.sql ? ` AND ${vis.sql}` : ''}`;
  const args = [viewer.workspaceId, ...vis.args];
  const head = (await db
    .prepare(`SELECT COUNT(*) AS n, COALESCE(MAX(a.created_at), '') AS c FROM crm_activities a WHERE ${where}`)
    .get(...args)) as { n: number; c: string };
  const onScreen = [...new Set(ids)].slice(0, MAX_LIVE_IDS);
  let rows: string[] = [];
  if (onScreen.length) {
    const found = (await db
      .prepare(`SELECT a.* FROM crm_activities a WHERE ${where} AND a.id IN (${onScreen.map(() => '?').join(',')}) ORDER BY a.id`)
      .all(...args, ...onScreen)) as Array<Record<string, unknown> & { id: string; subject: string; body: string; queue_id: string | null }>;
    const { redactChatTasks } = await import('./crm-chat-privacy');
    const seen = await withQueueNames(viewer, await redactChatTasks(viewer.workspaceId, found, chatReader), db);
    rows = seen.map((r) => rowPrint(r));
  }
  return hash([Number(head.n), head.c, rows]);
}

/**
 * Firma de una ficha. null si la persona no ve el registro (la ruta responde
 * 404 sin decir si existe).
 */
export async function recordSignature(
  viewer: FieldViewer,
  scope: OwnerScope,
  kind: LiveKind,
  id: string,
  db: Db = getDb(),
): Promise<string | null> {
  if (kind === 'lead') return leadRecordSignature(viewer, scope, id, db);
  if (kind === 'ticket') return ticketRecordSignature(viewer, scope, id, db);
  if (kind === 'object') return objectRecordSignature(viewer, scope, id, db);
  const entity = KIND_ENTITY[kind];
  const table = RECORD_TABLE[kind];
  const ws = viewer.workspaceId;
  if (!(await canSeeRecord(ws, table, id, scope, db))) return null;
  const row = (await db.prepare(`SELECT * FROM ${table} WHERE id = ? AND user_id = ?`).get(id, ws)) as
    | (Record<string, unknown> & { custom: string })
    | undefined;
  if (!row) return null;
  const hidden = await hiddenFor(viewer, entity, db);
  const col = kind === 'contact' ? 'contact_id' : kind === 'company' ? 'company_id' : 'deal_id';
  const act = activityScopeSql('a', scope);
  const acts = (await db
    .prepare(
      `SELECT COUNT(*) AS n, COALESCE(MAX(a.updated_at), '') AS u FROM crm_activities a
       WHERE a.user_id = ? AND a.${col} = ?${act.sql ? ` AND ${act.sql}` : ''}`,
    )
    .get(ws, id, ...act.args)) as { n: number; u: string };
  const tags = (await db
    .prepare('SELECT COUNT(*) AS n FROM crm_record_tags WHERE user_id = ? AND entity = ? AND record_id = ?')
    .get(ws, kind, id)) as { n: number };
  const assoc = await visibleAssociations(ws, kind, id, scope, db);
  const hiddenCompanies = kind !== 'deal' ? await unseenCompanies(ws, scope, [row], db) : new Set<string>();
  return hash([rowPrint(maskCompany(redactRow(row, hidden), hiddenCompanies)), Number(acts.n), acts.u, Number(tags.n), assoc]);
}

/**
 * Firma de la ficha de un lead: el lead sin campos ocultos y con su contacto,
 * empresa y deal enmascarados si la persona no los ve (como en su lista) y sus
 * actividades visibles (los leads no llevan tags). null si no lo ve (mismo
 * chequeo que la página).
 */
async function leadRecordSignature(viewer: FieldViewer, scope: OwnerScope, id: string, db: Db): Promise<string | null> {
  const ws = viewer.workspaceId;
  const row = (await db.prepare('SELECT * FROM crm_leads WHERE id = ? AND user_id = ?').get(id, ws)) as
    | (Record<string, unknown> & { custom: string; owner_id: string | null })
    | undefined;
  if (!row || !canSeeOwner(scope, row.owner_id, ws)) return null;
  const hidden = await hiddenFor(viewer, 'leads', db);
  const [masked] = await maskPrivateRefs(ws, [redactRow(row, hidden)], LEAD_LIVE_REFS, scope, db);
  const act = activityScopeSql('a', scope);
  const acts = (await db
    .prepare(
      `SELECT COUNT(*) AS n, COALESCE(MAX(a.updated_at), '') AS u FROM crm_activities a
       WHERE a.user_id = ? AND a.lead_id = ?${act.sql ? ` AND ${act.sql}` : ''}`,
    )
    .get(ws, id, ...act.args)) as { n: number; u: string };
  return hash([rowPrint(masked as Record<string, unknown>), Number(acts.n), acts.u]);
}

/**
 * Firma de la ficha de un ticket: el ticket sin campos ocultos y con su
 * contacto, empresa y deal principales enmascarados si no los ve (como en su
 * lista), sus actividades visibles y los demás contactos y empresas que ve.
 * null si no lo ve.
 */
async function ticketRecordSignature(viewer: FieldViewer, scope: OwnerScope, id: string, db: Db): Promise<string | null> {
  const ws = viewer.workspaceId;
  const row = (await db.prepare('SELECT * FROM crm_tickets WHERE id = ? AND user_id = ?').get(id, ws)) as
    | (Record<string, unknown> & { custom: string; owner_id: string | null })
    | undefined;
  if (!row || !canSeeOwner(scope, row.owner_id, ws)) return null;
  const hidden = await hiddenFor(viewer, 'tickets', db);
  const [masked] = await maskPrivateRefs(ws, [redactRow(row, hidden)], LEAD_LIVE_REFS, scope, db);
  const acts = await visibleActivities(ws, 'ticket_id', id, scope, db);
  const seenIds = async (sql: string, table: string, alias: string) => {
    const s = ownerScopeSql(alias, scope);
    const r = (await db
      .prepare(`SELECT ${alias}.id AS id FROM ${table} ${alias} WHERE ${alias}.user_id = ? AND ${alias}.id IN (${sql})${s.sql ? ` AND ${s.sql}` : ''} ORDER BY ${alias}.id`)
      .all(ws, id, ws, ...s.args)) as Array<{ id: string }>;
    return r.map((x) => x.id).join(',');
  };
  const assoc = [
    await seenIds('SELECT contact_id FROM crm_ticket_contacts WHERE ticket_id = ? AND user_id = ?', 'crm_contacts', 'c'),
    await seenIds('SELECT company_id FROM crm_ticket_companies WHERE ticket_id = ? AND user_id = ?', 'crm_companies', 'co'),
  ];
  return hash([rowPrint(masked as Record<string, unknown>), acts, assoc]);
}

/**
 * Firma del listado de un objeto propio: cuántos registros del objeto ve la
 * persona, el último creado y las filas en pantalla sin las propiedades que
 * el objeto le oculta. null si el objeto no es del workspace (404).
 */
export async function objectListSignature(viewer: FieldViewer, scope: OwnerScope, objectId: string, ids: string[] = [], db: Db = getDb()): Promise<string | null> {
  const ws = viewer.workspaceId;
  if (!(await db.prepare('SELECT 1 FROM crm_objects WHERE id = ? AND user_id = ?').get(objectId, ws))) return null;
  const s = ownerScopeSql('r', scope);
  const where = `r.user_id = ? AND r.object_id = ?${s.sql ? ` AND ${s.sql}` : ''}`;
  const args = [ws, objectId, ...s.args];
  const head = (await db
    .prepare(`SELECT COUNT(*) AS n, COALESCE(MAX(r.created_at), '') AS c FROM crm_object_records r WHERE ${where}`)
    .get(...args)) as { n: number; c: string };
  const onScreen = [...new Set(ids)].slice(0, MAX_LIVE_IDS);
  let rows: string[] = [];
  if (onScreen.length) {
    const hidden = await hiddenFor(viewer, objectEntity(objectId), db);
    const found = (await db
      .prepare(`SELECT r.* FROM crm_object_records r WHERE ${where} AND r.id IN (${onScreen.map(() => '?').join(',')}) ORDER BY r.id`)
      .all(...args, ...onScreen)) as Array<Record<string, unknown> & { custom: string }>;
    rows = found.map((r) => rowPrint(redactRow(r, hidden)));
  }
  return hash([Number(head.n), head.c, rows]);
}

/**
 * Firma de la ficha de un registro de un objeto propio: el registro sin las
 * propiedades ocultas, sus actividades visibles y los registros asociados que
 * la persona ve (con sus etiquetas). null si no lo ve.
 */
async function objectRecordSignature(viewer: FieldViewer, scope: OwnerScope, id: string, db: Db): Promise<string | null> {
  const ws = viewer.workspaceId;
  const row = (await db.prepare('SELECT * FROM crm_object_records WHERE id = ? AND user_id = ?').get(id, ws)) as
    | (Record<string, unknown> & { custom: string; owner_id: string | null; object_id: string })
    | undefined;
  if (!row || !canSeeOwner(scope, row.owner_id, ws)) return null;
  const hidden = await hiddenFor(viewer, objectEntity(row.object_id), db);
  const acts = await visibleActivities(ws, 'object_record_id', id, scope, db);
  const links = await recordLinks(ws, id, scope, db);
  const assoc = Object.entries(links).map(([k, list]) => [
    k,
    (list as Array<{ id: string; labels?: unknown }>).map((x) => [x.id, x.labels ?? null]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  ]);
  return hash([rowPrint(redactRow(row, hidden)), acts, assoc]);
}

/** Cuántas actividades de un registro ve la persona y la última vez que cambió alguna. */
async function visibleActivities(ws: string, col: 'ticket_id' | 'object_record_id', id: string, scope: OwnerScope, db: Db): Promise<[number, string]> {
  const act = activityScopeSql('a', scope);
  const r = (await db
    .prepare(
      `SELECT COUNT(*) AS n, COALESCE(MAX(a.updated_at), '') AS u FROM crm_activities a
       WHERE a.user_id = ? AND a.${col} = ?${act.sql ? ` AND ${act.sql}` : ''}`,
    )
    .get(ws, id, ...act.args)) as { n: number; u: string };
  return [Number(r.n), r.u];
}

function ws(viewer: FieldViewer): string {
  return viewer.workspaceId;
}

/**
 * Empresas principales (company_id de contactos) o madres (parent_company_id) que la persona no ve: en la
 * firma valen todas lo mismo, así un cambio entre dos empresas que no ve no
 * la cambia (la ficha muestra "registro privado" en las dos).
 */
async function unseenCompanies(workspaceId: string, scope: OwnerScope, rows: Array<Record<string, unknown>>, db: Db): Promise<Set<string>> {
  if (!scope) return new Set();
  const ids = [...new Set(rows.flatMap((r) => [r.company_id, r.parent_company_id]).filter((v): v is string => typeof v === 'string' && !!v))];
  if (!ids.length) return new Set();
  const s = ownerScopeSql('co', scope);
  const seen = (await db
    .prepare(`SELECT co.id FROM crm_companies co WHERE co.user_id = ? AND co.id IN (${ids.map(() => '?').join(',')})${s.sql ? ` AND ${s.sql}` : ''}`)
    .all(workspaceId, ...ids, ...s.args)) as Array<{ id: string }>;
  const ok = new Set(seen.map((r) => r.id));
  return new Set(ids.filter((i) => !ok.has(i)));
}

function maskCompany<T extends Record<string, unknown>>(row: T, unseen: ReadonlySet<string>): T {
  const out: Record<string, unknown> = { ...row };
  for (const col of ['company_id', 'parent_company_id']) if (typeof out[col] === 'string' && unseen.has(out[col] as string)) out[col] = 'private';
  return out as T;
}

/**
 * Los registros asociados que ve la persona, por tipo (los que no ve no
 * cuentan). Van los ids y no solo la cantidad: cambiar una asociación por otra
 * (un import o el sync de HubSpot) también cambia la firma.
 */
async function visibleAssociations(ws: string, kind: LiveKind, id: string, scope: OwnerScope, db: Db): Promise<string[]> {
  const count = async (sql: string, table: string, alias: string, args: string[]) => {
    const s = ownerScopeSql(alias, scope);
    const r = (await db
      .prepare(`SELECT ${alias}.id AS id FROM ${table} ${alias} WHERE ${alias}.user_id = ? AND ${alias}.id IN (${sql})${s.sql ? ` AND ${s.sql}` : ''} ORDER BY ${alias}.id`)
      .all(ws, ...args, ...s.args)) as Array<{ id: string }>;
    return r.map((x) => x.id).join(',');
  };
  if (kind === 'contact') {
    return [
      await count('SELECT deal_id FROM crm_deal_contacts WHERE contact_id = ?', 'crm_deals', 'd', [id]),
      await count('SELECT company_id FROM crm_contact_companies WHERE contact_id = ?', 'crm_companies', 'co', [id]),
    ];
  }
  if (kind === 'company') {
    return [
      await count('SELECT contact_id FROM crm_contact_companies WHERE company_id = ?', 'crm_contacts', 'c', [id]),
      await count('SELECT deal_id FROM crm_deal_companies WHERE company_id = ?', 'crm_deals', 'd', [id]),
    ];
  }
  return [
    await count('SELECT contact_id FROM crm_deal_contacts WHERE deal_id = ?', 'crm_contacts', 'c', [id]),
    await count('SELECT company_id FROM crm_deal_companies WHERE deal_id = ?', 'crm_companies', 'co', [id]),
  ];
}

/**
 * Firma de los ajustes de datos que cambian cómo se ve el CRM: los nombres
 * propios de las propiedades de fábrica, las opciones de las propiedades
 * (nombres, orden, archivadas) y las propiedades propias que la persona ve
 * (con sus permisos: una oculta para ella no cuenta, ni cuando cambia). Las da
 * el layout del CRM a todas sus páginas; cuando cambia, la vista recarga
 * (router.refresh) y toma lo nuevo sin recargar la página, también Ajustes ›
 * Datos abierto por otro admin.
 */
export async function settingsSignature(viewer: FieldViewer, db: Db = getDb()): Promise<string> {
  const ws = viewer.workspaceId;
  const [labels, options, fields] = await Promise.all([listPropertyLabels(ws, db), listOptionSets(ws, db), visibleFieldDefinitions(viewer, db)]);
  // Por id: con posiciones empatadas (altas por API o import) el orden de SQLite no mueve la firma.
  const defs = fields
    .map((f) => [f.id, f.entity, f.name, f.label, f.type, f.options, f.position, f.group_name ?? '', f.description ?? '', f.is_unique ?? 0])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return hash([labels, options, defs]);
}

/**
 * Firma del resto de Ajustes › Datos, la que sondea esa pestaña abierta (la de
 * settingsSignature ya cuenta nombres, opciones y propiedades propias): cambio
 * automático de etapa, formulario de alta y vistas previas (sin los campos que
 * la persona no ve, como los arma la página), etiquetas de asociación, tags
 * (nombre y color: lo que cuentan no, que se mueve con cada registro etiquetado
 * del workspace), equipos de ventas (la página se los muestra a todos) y, solo
 * para quien los administra, los permisos de campos. Cuando cambia, la pestaña
 * recarga y cada panel toma lo nuevo (useSyncedState).
 */
export async function dataSettingsSignature(viewer: FieldViewer, db: Db = getDb()): Promise<string> {
  const ws = viewer.workspaceId;
  const admin = isUnrestricted(viewer);
  const [settings, forms, previews, assoc, tags, rules, teams] = await Promise.all([
    getCrmSettings(ws, db),
    Promise.all(CREATE_FORM_ENTITIES.map((e) => resolveCreateForm(viewer, e, db))),
    Promise.all(LAYOUT_ENTITIES.map((e) => resolvePreviewLayout(viewer, e, db))),
    listAssociationLabels(ws, undefined, db),
    db.prepare('SELECT id, name, color FROM crm_tags WHERE user_id = ? ORDER BY id').all(ws) as Promise<Array<{ id: string; name: string; color: string }>>,
    admin ? listFieldPermissions(ws, db) : Promise.resolve([]),
    listSalesTeams(ws, db),
  ]);
  // Por clave: con fechas empatadas (se borran y vuelven a crear al guardar) el orden de SQLite no mueve la firma.
  const ruleKeys = rules.map((r) => [r.field_id, r.subject, r.access]).sort((a, b) => `${a[0]}\u0000${a[1]}`.localeCompare(`${b[0]}\u0000${b[1]}`));
  return hash([
    settings.lifecycleAuto,
    settings.autoCreateCompany,
    forms,
    previews,
    assoc.map((l) => [l.id, l.pair, l.name, l.inverse_name]),
    tags.map((t) => [t.id, t.name, t.color]),
    ruleKeys,
    teams.map((t) => [t.id, t.name]),
  ]);
}
