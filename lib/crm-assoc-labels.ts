/**
 * CRM — labels de asociación propios del workspace (como los de HubSpot:
 * "Contacto de facturación", "Decisor"). Server-only salvo lo puro de arriba.
 *
 * - Pares con label: contacto ↔ empresa, deal ↔ contacto y deal ↔ empresa.
 * - contacto ↔ empresa trae labels de fábrica (CONTACT_COMPANY_LABELS); el
 *   workspace suma los suyos. deal ↔ contacto y deal ↔ empresa solo usan los
 *   del workspace.
 * - En las asociaciones cada label se guarda como la clave de fábrica o como
 *   `custom:<id>`. Una asociación lleva varios (hasta MAX_LABELS_PER_ASSOC):
 *   `labels` es la lista y `label` la primera (assocLabelsOf). Al borrar un
 *   label, las asociaciones que lo usaban lo pierden y conservan los demás.
 * - Objetos propios: cada objeto tiene su juego de labels (par
 *   `object:<id>`), que valen en todas las asociaciones de sus registros. Un
 *   vínculo entre dos registros ofrece los de los dos objetos. Se guardan en
 *   crm_object_links.labels (lista JSON) como `custom:<id>`.
 * - Pareados (como HubSpot): un label puede tener otro nombre desde la otra
 *   punta (`inverse_name`, "Jefe de" / "Reporta a"). Cada tarjeta muestra el
 *   nombre que describe al registro listado (assocLabelSide); filtros y export
 *   muestran los dos ("Jefe de / Reporta a").
 * - Leer los labels: cualquiera del workspace (los necesita la ficha).
 *   Crearlos, renombrarlos y borrarlos: owner y admins (la ruta lo controla).
 */
import { CONTACT_COMPANY_LABELS } from './crm-constants';
import { CrmRefError } from './crm-refs';
import { getDb, type Db } from './db';

export const ASSOC_LABEL_PAIRS = ['contact_company', 'deal_contact', 'deal_company'] as const;
export type AssocLabelPair = (typeof ASSOC_LABEL_PAIRS)[number];
/** El juego de labels de un objeto propio. */
export type ObjectLabelPair = `object:${string}`;
/** Cualquier par con labels: los de fábrica o el de un objeto propio. */
export type LabelPair = AssocLabelPair | ObjectLabelPair;

const OBJECT_PAIR_PREFIX = 'object:';

/** El par de labels de un objeto propio. Pura. */
export function objectLabelPair(objectId: string): ObjectLabelPair {
  return `${OBJECT_PAIR_PREFIX}${objectId}`;
}

/** El id del objeto de un par de objeto propio (null si es otro par). Pura. */
export function objectOfLabelPair(pair: string): string | null {
  return pair.startsWith(OBJECT_PAIR_PREFIX) && pair.length > OBJECT_PAIR_PREFIX.length ? pair.slice(OBJECT_PAIR_PREFIX.length) : null;
}

export function isLabelPair(v: unknown): v is LabelPair {
  return isAssocLabelPair(v) || (typeof v === 'string' && /^object:[A-Za-z0-9-]{1,64}$/.test(v));
}

export const CUSTOM_LABEL_PREFIX = 'custom:';
export const MAX_ASSOC_LABELS = 50;
export const MAX_ASSOC_LABEL_NAME = 60;

export interface CrmAssociationLabelRow {
  id: string;
  user_id: string;
  pair: LabelPair;
  name: string;
  /** El nombre desde la otra punta ('' = el mismo de los dos lados). */
  inverse_name: string;
  position: number;
  created_at: string;
}

/**
 * Qué nombre de una etiqueta pareada se muestra: el principal, el de la otra
 * punta, o los dos juntos (filtros y export, donde no hay una punta).
 */
export type LabelSide = 'name' | 'inverse' | 'both';

/** El nombre a mostrar de una etiqueta (sin nombre inverso, siempre `name`). Pura. */
export function labelDisplayName(row: { name: string; inverse_name?: string | null }, side: LabelSide = 'both'): string {
  const inverse = (row.inverse_name ?? '').trim();
  if (!inverse || side === 'name') return row.name;
  return side === 'inverse' ? inverse : `${row.name} / ${inverse}`;
}

/**
 * El objeto que describe el nombre principal de cada par fijo (el otro lo
 * describe el nombre inverso). "Decisor" en deal ↔ contacto describe al
 * contacto: se ve en la tarjeta Contactos del deal.
 */
const NAME_DESCRIBES: Record<AssocLabelPair, 'contact' | 'company' | 'deal'> = {
  contact_company: 'contact',
  deal_contact: 'contact',
  deal_company: 'company',
};

/**
 * El nombre que muestra una tarjeta de un par fijo según el tipo de registros
 * que lista: el que describe a esos registros. Pura.
 */
export function assocLabelSide(pair: AssocLabelPair, listed: 'contact' | 'company' | 'deal'): Exclude<LabelSide, 'both'> {
  return NAME_DESCRIBES[pair] === listed ? 'name' : 'inverse';
}

/**
 * En un vínculo con un registro de objeto propio, el nombre de una etiqueta
 * del objeto `labelObject` visto desde la ficha `viewer`: desde un registro de
 * ese objeto, el principal (describe al otro); desde la otra punta, el
 * inverso. Entre dos registros del mismo objeto decide la dirección guardada:
 * quien creó el vínculo (`outgoing`) ve el principal. Pura.
 */
export function objectLabelSide(
  labelObject: string,
  viewerObject: string | null,
  otherObject: string | null,
  outgoing: boolean,
): Exclude<LabelSide, 'both'> {
  if (viewerObject !== labelObject) return 'inverse';
  if (otherObject !== labelObject) return 'name';
  return outgoing ? 'name' : 'inverse';
}

export function isAssocLabelPair(v: unknown): v is AssocLabelPair {
  return typeof v === 'string' && (ASSOC_LABEL_PAIRS as readonly string[]).includes(v);
}

/** Valor guardado de un label propio. */
export function customLabelValue(id: string): string {
  return CUSTOM_LABEL_PREFIX + id;
}

/**
 * Valida un label para un par y devuelve el valor a guardar ('' = sin label).
 * Puro: recibe los ids de los labels propios del par en el workspace.
 */
export function resolveAssocLabel(
  pair: LabelPair,
  raw: string | null | undefined,
  customIds: ReadonlySet<string>,
): string {
  const v = (raw ?? '').trim();
  if (!v) return '';
  if (v.startsWith(CUSTOM_LABEL_PREFIX)) {
    if (customIds.has(v.slice(CUSTOM_LABEL_PREFIX.length))) return v;
    throw new CrmRefError('invalid_label');
  }
  if (pair === 'contact_company' && (CONTACT_COMPANY_LABELS as readonly string[]).includes(v)) return v;
  throw new CrmRefError('invalid_label');
}

/**
 * Opciones del selector de label de un par: las de fábrica (traducidas por
 * quien llama) y después las del workspace. Pura.
 */
export function assocLabelOptions(
  pair: LabelPair,
  custom: Array<Pick<CrmAssociationLabelRow, 'id' | 'name' | 'pair'> & { inverse_name?: string | null }>,
  builtinLabel: (key: string) => string,
  side: LabelSide = 'both',
): Array<{ value: string; label: string }> {
  const builtin = pair === 'contact_company' ? CONTACT_COMPANY_LABELS.map((k) => ({ value: k, label: builtinLabel(k) })) : [];
  return [
    ...builtin,
    ...custom.filter((c) => c.pair === pair).map((c) => ({ value: customLabelValue(c.id), label: labelDisplayName(c, side) })),
  ];
}

/** El par de etiquetas del vínculo entre un listado y uno de sus objetos asociados (null si no lleva). Pura. */
export function assocLabelPairOf(entity: 'contacts' | 'companies' | 'deals', kind: 'contact' | 'company' | 'deal'): AssocLabelPair | null {
  const key = `${entity}:${kind}`;
  if (key === 'contacts:company' || key === 'companies:contact') return 'contact_company';
  if (key === 'contacts:deal' || key === 'deals:contact') return 'deal_contact';
  if (key === 'companies:deal' || key === 'deals:company') return 'deal_company';
  return null;
}

/** Etiquetas como mucho en una asociación. */
export const MAX_LABELS_PER_ASSOC = 10;

/**
 * Todas las etiquetas de una asociación a partir de sus dos columnas: la lista
 * (`labels`, JSON) vale si su primera es `label`; si no (filas de antes, o algo
 * que cambió solo `label`), cuenta ese único label. Pura.
 */
export function assocLabelsOf(label: string | null | undefined, labels: string | null | undefined): string[] {
  const first = (label ?? '').trim();
  if (labels) {
    try {
      const parsed: unknown = JSON.parse(labels);
      if (Array.isArray(parsed)) {
        const list = [...new Set(parsed.filter((v): v is string => typeof v === 'string' && !!v.trim()).map((v) => v.trim()))];
        if (list.length ? list[0] === first : !first) return list.slice(0, MAX_LABELS_PER_ASSOC);
      }
    } catch {
      /* lista rota: cuenta `label` */
    }
  }
  return first ? [first] : [];
}

/** Las etiquetas de un vínculo de objeto propio (crm_object_links.labels, lista JSON). Pura. */
export function parseLinkLabels(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((v): v is string => typeof v === 'string' && !!v.trim()).map((v) => v.trim()))].slice(0, MAX_LABELS_PER_ASSOC);
  } catch {
    return [];
  }
}

/** Las dos columnas a guardar para una lista de etiquetas ya validada. Pura. */
export function encodeAssocLabels(list: readonly string[]): { label: string; labels: string } {
  return { label: list[0] ?? '', labels: list.length ? JSON.stringify(list) : '' };
}

// ---------- Server ----------

function cleanName(name: string): string {
  const v = name.replace(/\s+/g, ' ').trim();
  if (!v || v.length > MAX_ASSOC_LABEL_NAME) throw new CrmRefError('invalid_label');
  return v;
}

/** El nombre inverso ('' = ninguno; igual al principal también cuenta como ninguno). */
function cleanInverse(inverse: string | null | undefined, name: string): string {
  const v = (inverse ?? '').replace(/\s+/g, ' ').trim();
  if (v.length > MAX_ASSOC_LABEL_NAME) throw new CrmRefError('invalid_label');
  return v.toLowerCase() === name.toLowerCase() ? '' : v;
}

/** Tabla, clave y alcance por workspace de las asociaciones de cada par. */
const LABEL_TABLES: Record<AssocLabelPair, { table: string; keys: string[]; scope: string }> = {
  contact_company: { table: 'crm_contact_companies', keys: ['contact_id', 'company_id'], scope: 'user_id = ?' },
  deal_company: { table: 'crm_deal_companies', keys: ['deal_id', 'company_id'], scope: 'user_id = ?' },
  deal_contact: { table: 'crm_deal_contacts', keys: ['deal_id', 'contact_id'], scope: 'deal_id IN (SELECT id FROM crm_deals WHERE user_id = ?)' },
};

export async function listAssociationLabels(
  workspaceId: string,
  pair?: LabelPair,
  db: Db = getDb(),
): Promise<CrmAssociationLabelRow[]> {
  if (pair) {
    return (await db
      .prepare(
        'SELECT * FROM crm_association_labels WHERE user_id = ? AND pair = ? ORDER BY position ASC, created_at ASC, rowid ASC',
      )
      .all(workspaceId, pair)) as CrmAssociationLabelRow[];
  }
  return (await db
    .prepare('SELECT * FROM crm_association_labels WHERE user_id = ? ORDER BY pair ASC, position ASC, created_at ASC, rowid ASC')
    .all(workspaceId)) as CrmAssociationLabelRow[];
}

/** Ids de los labels propios del par (para validar un valor). */
export async function customLabelIds(workspaceId: string, pair: LabelPair, db: Db = getDb()): Promise<Set<string>> {
  return new Set((await listAssociationLabels(workspaceId, pair, db)).map((r) => r.id));
}

/** Valida y normaliza un label contra los del workspace. Lanza CrmRefError('invalid_label'). */
export async function normalizeAssocLabel(
  workspaceId: string,
  pair: LabelPair,
  raw: string | null | undefined,
  db: Db = getDb(),
): Promise<string> {
  const v = (raw ?? '').trim();
  if (!v) return '';
  return resolveAssocLabel(pair, v, v.startsWith(CUSTOM_LABEL_PREFIX) ? await customLabelIds(workspaceId, pair, db) : new Set());
}

/**
 * Valida y normaliza varias etiquetas (sin repetidas, en el orden dado, hasta
 * MAX_LABELS_PER_ASSOC). Lanza CrmRefError('invalid_label') si alguna no es del par.
 */
export async function normalizeAssocLabels(
  workspaceId: string,
  pair: LabelPair,
  raw: readonly (string | null | undefined)[],
  db: Db = getDb(),
): Promise<string[]> {
  const values = [...new Set(raw.map((v) => (v ?? '').trim()).filter(Boolean))];
  if (values.length > MAX_LABELS_PER_ASSOC) throw new CrmRefError('too_many_labels');
  if (!values.length) return [];
  const ids = values.some((v) => v.startsWith(CUSTOM_LABEL_PREFIX)) ? await customLabelIds(workspaceId, pair, db) : new Set<string>();
  return values.map((v) => resolveAssocLabel(pair, v, ids));
}

async function assertUniqueName(db: Db, workspaceId: string, pair: LabelPair, name: string, exceptId?: string): Promise<void> {
  const dup = await db
    .prepare('SELECT 1 FROM crm_association_labels WHERE user_id = ? AND pair = ? AND lower(name) = lower(?) AND id != ?')
    .get(workspaceId, pair, name, exceptId ?? '');
  if (dup) throw new CrmRefError('duplicate_label');
}

/** Dos altas a la vez con el mismo nombre: el índice único rechaza la segunda. */
async function uniqueOrDuplicate(p: Promise<unknown>): Promise<void> {
  try {
    await p;
  } catch (err) {
    if (/UNIQUE constraint failed/i.test(String(err))) throw new CrmRefError('duplicate_label');
    throw err;
  }
}

export async function createAssociationLabel(
  workspaceId: string,
  pair: LabelPair,
  name: string,
  db: Db = getDb(),
  inverseName?: string | null,
): Promise<CrmAssociationLabelRow> {
  const clean = cleanName(name);
  const inverse = cleanInverse(inverseName, clean);
  // El juego de un objeto propio: el objeto tiene que ser del workspace.
  const objectId = objectOfLabelPair(pair);
  if (objectId && !(await db.prepare('SELECT 1 FROM crm_objects WHERE id = ? AND user_id = ?').get(objectId, workspaceId))) {
    throw new CrmRefError('invalid_label');
  }
  const count = (await db
    .prepare('SELECT COUNT(*) AS n, COALESCE(MAX(position), -1) AS last FROM crm_association_labels WHERE user_id = ? AND pair = ?')
    .get(workspaceId, pair)) as { n: number; last: number };
  if (count.n >= MAX_ASSOC_LABELS) throw new CrmRefError('too_many_labels');
  await assertUniqueName(db, workspaceId, pair, clean);
  const id = crypto.randomUUID();
  await uniqueOrDuplicate(
    db
      .prepare('INSERT INTO crm_association_labels (id, user_id, pair, name, inverse_name, position) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, workspaceId, pair, clean, inverse, count.last + 1),
  );
  return (await db.prepare('SELECT * FROM crm_association_labels WHERE id = ?').get(id)) as CrmAssociationLabelRow;
}

/**
 * Renombra un label: el nombre principal, el inverso ('' lo saca: mismo nombre
 * de los dos lados) o los dos; lo que no viene queda. null si no es del workspace.
 */
export async function renameAssociationLabel(
  workspaceId: string,
  id: string,
  name: string | undefined,
  db: Db = getDb(),
  inverseName?: string | null,
): Promise<CrmAssociationLabelRow | null> {
  const row = (await db
    .prepare('SELECT * FROM crm_association_labels WHERE id = ? AND user_id = ?')
    .get(id, workspaceId)) as CrmAssociationLabelRow | undefined;
  if (!row) return null;
  const clean = name === undefined ? row.name : cleanName(name);
  const inverse = cleanInverse(inverseName === undefined ? row.inverse_name : inverseName, clean);
  if (clean !== row.name) await assertUniqueName(db, workspaceId, row.pair, clean, id);
  await uniqueOrDuplicate(
    db.prepare('UPDATE crm_association_labels SET name = ?, inverse_name = ? WHERE id = ? AND user_id = ?').run(clean, inverse, id, workspaceId),
  );
  return { ...row, name: clean, inverse_name: inverse };
}

/** Borra un label y lo quita de las asociaciones que lo usaban. false si no es del workspace. */
export async function deleteAssociationLabel(workspaceId: string, id: string, db: Db = getDb()): Promise<boolean> {
  const row = (await db
    .prepare('SELECT pair FROM crm_association_labels WHERE id = ? AND user_id = ?')
    .get(id, workspaceId)) as { pair: LabelPair } | undefined;
  if (!row) return false;
  const value = customLabelValue(id);
  if (objectOfLabelPair(row.pair)) {
    // Vínculos de registros de objetos propios: solo la lista JSON.
    const links = (await db
      .prepare('SELECT rowid AS rid, labels FROM crm_object_links WHERE user_id = ? AND instr(labels, ?) > 0')
      .all(workspaceId, JSON.stringify(value))) as Array<{ rid: number; labels: string }>;
    for (const l of links) {
      const next = parseLinkLabels(l.labels).filter((v) => v !== value);
      await db.prepare('UPDATE crm_object_links SET labels = ? WHERE rowid = ?').run(next.length ? JSON.stringify(next) : '', l.rid);
    }
    await db.prepare('DELETE FROM crm_association_labels WHERE id = ? AND user_id = ?').run(id, workspaceId);
    return true;
  }
  // Las asociaciones que lo usan (como primera o en su lista) lo pierden; las demás etiquetas quedan.
  const { table, keys, scope } = LABEL_TABLES[row.pair as AssocLabelPair];
  const rows = (await db
    .prepare(`SELECT ${keys.join(', ')}, label, labels FROM ${table} WHERE ${scope} AND (label = ? OR instr(labels, ?) > 0)`)
    .all(workspaceId, value, JSON.stringify(value))) as Array<Record<string, string>>;
  for (const r of rows) {
    const next = encodeAssocLabels(assocLabelsOf(r.label, r.labels).filter((v) => v !== value));
    await db
      .prepare(`UPDATE ${table} SET label = ?, labels = ? WHERE ${keys.map((k) => `${k} = ?`).join(' AND ')}`)
      .run(next.label, next.labels, ...keys.map((k) => r[k]));
  }
  await db.prepare('DELETE FROM crm_association_labels WHERE id = ? AND user_id = ?').run(id, workspaceId);
  return true;
}

type AssocKind = 'contact' | 'company' | 'deal';

/**
 * Las opciones del filtro "Etiqueta de asociación" de un listado: por cada
 * objeto asociado, las etiquetas de su par (de fábrica traducidas y las del
 * workspace). Un objeto cuyo par no tiene ninguna queda sin opciones.
 */
export function assocFilterLabelOptions(
  entity: 'contacts' | 'companies' | 'deals',
  custom: Array<Pick<CrmAssociationLabelRow, 'id' | 'name' | 'pair'>>,
  builtinLabel: (key: string) => string,
): Partial<Record<AssocKind, Array<{ value: string; label: string }>>> {
  const out: Partial<Record<AssocKind, Array<{ value: string; label: string }>>> = {};
  for (const kind of ['contact', 'company', 'deal'] as const) {
    const pair = assocLabelPairOf(entity, kind);
    if (pair) out[kind] = assocLabelOptions(pair, custom, builtinLabel);
  }
  return out;
}
