/**
 * CRM: eventos de apps en el timeline de la ficha, como los timeline events de HubSpot. Server-only.
 *
 * Un sistema propio o una integración (facturación, soporte, producto, webinars) escribe por la API
 * (POST /api/v1/crm/timeline-events) un evento en un contacto, una empresa, un deal, un lead, un ticket o un
 * registro de objeto propio: el nombre de la
 * app, un tipo, un título, un texto, un link de vuelta a la app y hasta 20 datos (etiqueta y valor). La
 * ficha lo muestra en el timeline con el nombre de la app (lib/crm-timeline.ts → buildRecordTimeline en
 * contactos, empresas y deals; recordAppEventItems en las fichas de leads, tickets y objetos propios).
 *
 * - Cada evento cuelga de un solo registro. Se ve donde se ve ese registro: no sube a la empresa ni al
 *   deal asociados (así un evento de un contacto que alguien no ve no aparece en la empresa que sí ve).
 * - external_id (opcional): mandar otra vez el mismo id de la misma app actualiza el evento.
 * - Escribir pide ver el registro (visibilidad por owner de la key); borrar, ser owner o admin, o haber
 *   creado el evento con esa misma persona.
 * - Las FK con ON DELETE CASCADE hacen que la papelera lo guarde y lo devuelva con el registro.
 */
import { getDb } from './db';
import { canSeeOwnedRow, canSeeRecord, type OwnerScope } from './crm-visibility';
import { findContactByEmail } from './crm-contact-email';
import { APP_EVENT_LIMITS, APP_EVENT_OBJECTS } from './crm-app-events-schema';

export { APP_EVENT_LIMITS, APP_EVENT_OBJECTS };
export type AppEventObject = (typeof APP_EVENT_OBJECTS)[number];

/** Lo que la ficha trae de eventos por registro (los más nuevos). */
export const APP_EVENTS_PER_RECORD = 200;

export interface AppEventDetail {
  label: string;
  value: string;
}

export interface AppEvent {
  id: string;
  object_type: AppEventObject;
  record_id: string;
  app: string;
  event_type: string;
  title: string;
  body: string;
  url: string;
  details: AppEventDetail[];
  external_id: string | null;
  occurred_at: string;
  created_at: string;
}

interface AppEventRow {
  id: string;
  user_id: string;
  contact_id: string | null;
  company_id: string | null;
  deal_id: string | null;
  lead_id?: string | null;
  ticket_id?: string | null;
  object_record_id?: string | null;
  app: string;
  event_type: string;
  title: string;
  body: string;
  url: string;
  details: string;
  external_id: string | null;
  occurred_at: string;
  created_by: string;
  created_at: string;
}

type EventColumn = 'contact_id' | 'company_id' | 'deal_id' | 'lead_id' | 'ticket_id' | 'object_record_id';

const COLUMN: Record<AppEventObject, EventColumn> = {
  contact: 'contact_id',
  company: 'company_id',
  deal: 'deal_id',
  lead: 'lead_id',
  ticket: 'ticket_id',
  object_record: 'object_record_id',
};
/** Columna → objeto, en el orden en que se mira cuál está puesta (cada evento tiene una sola). */
const COLUMNS = Object.entries(COLUMN) as Array<[AppEventObject, EventColumn]>;

/**
 * ¿Quien pide ve el registro del evento? false también si no existe en el workspace. Contactos, empresas y
 * deals con su regla (owner y pipelines ocultos); leads, tickets y registros de objetos propios por su owner.
 */
export async function canSeeEventRecord(ws: string, objectType: AppEventObject, id: string, scope: OwnerScope | undefined): Promise<boolean> {
  switch (objectType) {
    case 'contact':
      return canSeeRecord(ws, 'crm_contacts', id, scope);
    case 'company':
      return canSeeRecord(ws, 'crm_companies', id, scope);
    case 'deal':
      return canSeeRecord(ws, 'crm_deals', id, scope);
    case 'lead':
      return canSeeOwnedRow(ws, 'crm_leads', id, scope);
    case 'ticket':
      return canSeeOwnedRow(ws, 'crm_tickets', id, scope);
    case 'object_record':
      return canSeeOwnedRow(ws, 'crm_object_records', id, scope);
  }
}

export class AppEventError extends Error {
  constructor(public code: 'record_not_found' | 'not_found' | 'forbidden') {
    super(code);
  }
}

/** Instante → formato de la base ('YYYY-MM-DD HH:MM:SS', UTC). */
function dbTime(d: Date): string {
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

/** Solo links http(s): un javascript: o data: nunca llega a un href de la ficha. */
export function cleanEventUrl(raw: string | null | undefined): string {
  const v = (raw ?? '').trim();
  if (!v) return '';
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

function parseDetails(raw: string): AppEventDetail[] {
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return [];
    return v
      .filter((d): d is AppEventDetail => !!d && typeof d === 'object' && typeof (d as AppEventDetail).label === 'string' && typeof (d as AppEventDetail).value === 'string')
      .slice(0, APP_EVENT_LIMITS.details);
  } catch {
    return [];
  }
}

function toEvent(r: AppEventRow): AppEvent {
  const [object_type, col] = COLUMNS.find(([, c]) => r[c]) ?? ['deal', 'deal_id'];
  return {
    id: r.id,
    object_type,
    record_id: r[col] as string,
    app: r.app,
    event_type: r.event_type,
    title: r.title,
    body: r.body,
    url: r.url,
    details: parseDetails(r.details),
    external_id: r.external_id,
    occurred_at: r.occurred_at,
    created_at: r.created_at,
  };
}

export interface AppEventInput {
  objectType: AppEventObject;
  /** Id del registro; en contactos alcanza con `email` (principal o adicional). */
  recordId?: string;
  email?: string;
  app: string;
  eventType?: string;
  title: string;
  body?: string;
  url?: string;
  details?: AppEventDetail[];
  externalId?: string;
  /** ISO 8601; sin dato, ahora. */
  occurredAt?: string;
}

/**
 * El registro al que apunta el evento, si existe en el workspace y quien escribe lo ve. Lo que no existe
 * y lo que no ve dan el mismo error (no se distingue un id ajeno de uno inventado).
 */
async function resolveRecord(ws: string, input: Pick<AppEventInput, 'objectType' | 'recordId' | 'email'>, scope: OwnerScope | undefined): Promise<string> {
  let id = input.recordId?.trim() || '';
  if (!id && input.objectType === 'contact' && input.email) id = (await findContactByEmail(ws, input.email))?.id ?? '';
  if (!id) throw new AppEventError('record_not_found');
  // canSeeRecord también comprueba que el registro es del workspace.
  if (!(await canSeeEventRecord(ws, input.objectType, id, scope))) throw new AppEventError('record_not_found');
  return id;
}

/**
 * Crea un evento (o lo actualiza si la app ya mandó ese external_id). Devuelve el evento y si es nuevo.
 * `personId` queda como quien lo escribió (la persona de la API key).
 */
export async function upsertAppEvent(
  ws: string,
  personId: string,
  input: AppEventInput,
  scope: OwnerScope | undefined,
): Promise<{ event: AppEvent; created: boolean }> {
  const recordId = await resolveRecord(ws, input, scope);
  const db = getDb();
  const occurred = input.occurredAt ? new Date(input.occurredAt) : new Date();
  const occurredAt = dbTime(Number.isNaN(occurred.getTime()) ? new Date() : occurred);
  const details = JSON.stringify((input.details ?? []).slice(0, APP_EVENT_LIMITS.details));
  const col = COLUMN[input.objectType];
  const app = input.app.trim();
  const externalId = input.externalId?.trim() || null;
  const values = {
    event_type: (input.eventType ?? '').trim(),
    title: input.title.trim(),
    body: (input.body ?? '').trim(),
    url: cleanEventUrl(input.url),
    details,
  };

  if (externalId) {
    const existing = (await db
      .prepare('SELECT * FROM crm_app_events WHERE user_id = ? AND app = ? AND external_id = ?')
      .get(ws, app, externalId)) as AppEventRow | undefined;
    if (existing) {
      // El mismo evento puede moverse de registro (la app lo corrigió): se valida el nuevo como cualquier escritura.
      await db
        .prepare(
          `UPDATE crm_app_events SET ${COLUMNS.map(([, c]) => `${c} = ?`).join(', ')}, event_type = ?, title = ?, body = ?, url = ?, details = ?, occurred_at = ?
           WHERE id = ? AND user_id = ?`,
        )
        .run(
          ...COLUMNS.map(([, c]) => (c === col ? recordId : null)),
          values.event_type,
          values.title,
          values.body,
          values.url,
          values.details,
          occurredAt,
          existing.id,
          ws,
        );
      return { event: (await getAppEvent(ws, existing.id))!, created: false };
    }
  }

  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO crm_app_events (id, user_id, ${col}, app, event_type, title, body, url, details, external_id, occurred_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT DO NOTHING`,
    )
    .run(id, ws, recordId, app, values.event_type, values.title, values.body, values.url, values.details, externalId, occurredAt, personId);
  const saved = await getAppEvent(ws, id);
  if (saved) return { event: saved, created: true };
  // Dos pedidos con el mismo external_id a la vez: ganó el otro; este lo actualiza.
  return upsertAppEvent(ws, personId, input, scope);
}

export async function getAppEvent(ws: string, id: string): Promise<AppEvent | null> {
  const row = (await getDb().prepare('SELECT * FROM crm_app_events WHERE id = ? AND user_id = ?').get(id, ws)) as AppEventRow | undefined;
  return row ? toEvent(row) : null;
}

/** El evento, si quien pide ve su registro. */
export async function getVisibleAppEvent(ws: string, id: string, scope: OwnerScope | undefined): Promise<AppEvent | null> {
  const ev = await getAppEvent(ws, id);
  if (!ev) return null;
  return (await canSeeEventRecord(ws, ev.object_type, ev.record_id, scope)) ? ev : null;
}

/** Eventos de un registro, del más nuevo al más viejo. Quien llama ya comprobó que la persona lo ve. */
export async function listAppEvents(
  ws: string,
  objectType: AppEventObject,
  recordId: string,
  opts: { limit?: number; app?: string } = {},
): Promise<AppEvent[]> {
  const limit = Math.min(Math.max(opts.limit ?? APP_EVENTS_PER_RECORD, 1), APP_EVENTS_PER_RECORD);
  const appFilter = opts.app ? ' AND app = ?' : '';
  const rows = (await getDb()
    .prepare(
      `SELECT * FROM crm_app_events WHERE user_id = ? AND ${COLUMN[objectType]} = ?${appFilter}
       ORDER BY occurred_at DESC, created_at DESC, id DESC LIMIT ?`,
    )
    .all(ws, recordId, ...(opts.app ? [opts.app] : []), limit)) as AppEventRow[];
  return rows.map(toEvent);
}

/**
 * Borra un evento. Pueden el owner y los admins, y la persona que lo escribió (con una key suya) mientras
 * vea el registro. Lo que no existe o no se ve da not_found.
 */
export async function deleteAppEvent(
  ws: string,
  id: string,
  actor: { personId: string; isAdmin: boolean; scope: OwnerScope | undefined },
): Promise<void> {
  const row = (await getDb().prepare('SELECT * FROM crm_app_events WHERE id = ? AND user_id = ?').get(id, ws)) as AppEventRow | undefined;
  if (!row) throw new AppEventError('not_found');
  const ev = toEvent(row);
  if (!(await canSeeEventRecord(ws, ev.object_type, ev.record_id, actor.scope))) throw new AppEventError('not_found');
  if (!actor.isAdmin && row.created_by !== actor.personId) throw new AppEventError('forbidden');
  await getDb().prepare('DELETE FROM crm_app_events WHERE id = ? AND user_id = ?').run(id, ws);
}

/** Ítem del timeline de la ficha (components/crm/Timeline.tsx, tipo 'app'): read-only. */
export interface AppTimelineItem {
  id: string;
  type: 'app';
  subject: string;
  body: string;
  due_at: null;
  done: 0;
  pinned: 0;
  direction: string;
  outcome: string;
  duration_min: null;
  created_at: string;
  external: true;
  rollup: 0;
  app_event: { app: string; eventType: string; url: string; details: AppEventDetail[] };
}

export function appEventTimelineItem(ev: AppEvent): AppTimelineItem {
  return {
    id: `app-${ev.id}`,
    type: 'app',
    subject: ev.title,
    body: ev.body,
    due_at: null,
    done: 0,
    pinned: 0,
    direction: '',
    outcome: '',
    duration_min: null,
    created_at: ev.occurred_at,
    external: true,
    rollup: 0,
    app_event: { app: ev.app, eventType: ev.event_type, url: ev.url, details: ev.details },
  };
}

/** Los eventos de apps del registro como ítems del timeline (los más nuevos, hasta APP_EVENTS_PER_RECORD). */
export async function listAppEventItems(ws: string, objectType: AppEventObject, recordId: string): Promise<AppTimelineItem[]> {
  return (await listAppEvents(ws, objectType, recordId)).map(appEventTimelineItem);
}

/**
 * Las fichas de leads, tickets y objetos propios arman su timeline con listTimeline (lib/crm.ts): esto le suma
 * los eventos de apps del registro y lo deja ordenado como el resto (fijadas primero, después lo más nuevo).
 * Quien llama ya comprobó que la persona ve el registro. Si la tabla todavía no tiene la columna (deploy a
 * medias), la ficha sale sin eventos en vez de romperse.
 */
export async function withRecordAppEvents<T extends { id: string; pinned: 0 | 1; due_at: string | null; created_at: string }>(
  ws: string,
  objectType: 'lead' | 'ticket' | 'object_record',
  recordId: string,
  items: T[],
): Promise<Array<T | AppTimelineItem>> {
  const events = await listAppEventItems(ws, objectType, recordId).catch(() => [] as AppTimelineItem[]);
  if (!events.length) return items;
  const key = (iso: string): string => (iso.includes('T') ? iso : iso.replace(' ', 'T'));
  return [...items, ...events].sort((a, b) => {
    if (a.pinned !== b.pinned) return b.pinned - a.pinned;
    return key(b.due_at ?? b.created_at).localeCompare(key(a.due_at ?? a.created_at));
  });
}
