/**
 * CRM ↔ HubSpot, salida de tareas: qué campos de una tarea nuestra
 * (crm_activities con type 'task') se mandan como objeto `tasks` de HubSpot y
 * cómo. Server-only; sin base ni red, para probarlo solo.
 *
 * Salen el título (hs_task_subject), las notas (hs_task_body), el vencimiento
 * (hs_timestamp), el estado (hs_task_status: No empezada, En curso, Esperando,
 * Postergada o Hecha) y el responsable (hubspot_owner_id). La regla es la de
 * los registros (outbound-map.ts: planPush) contra el shadow del vínculo de la
 * actividad, que es el que guarda la entrada (inbound.ts: applyActivity).
 *
 * Los valores se comparan como los ve la entrada al releerlos:
 * - notas: texto plano; se mandan como HTML escapado (un salto de línea es un
 *   <br>) y se comparan pasadas por la misma conversión que hace la entrada
 *   (htmlToText), así lo que mandamos vuelve igual;
 * - vencimiento: fecha y hora UTC de la base ('YYYY-MM-DD HH:MM:SS'); una
 *   tarea sin vencimiento sale con su fecha de alta, porque HubSpot pide
 *   hs_timestamp;
 * - estado: uno solo ('status'), que en el shadow son dos campos (`done` y
 *   `task_status`, como los escribe la entrada).
 */
import { dbTimestamp, htmlToText } from '../crm-import-source';
import { taskStatusOf, taskStatusToHubspot, isTaskStatus } from '../tasks-shared';
import type { MappedActivity, Values } from './inbound-map';
import { UNKNOWN_REMOTE, type Converted } from './outbound-map';

/** Los campos de una tarea que salen a HubSpot, en este orden. */
export const TASK_OUT_FIELDS = ['subject', 'body', 'due_at', 'status', 'owner_id'] as const;
export type TaskOutField = (typeof TASK_OUT_FIELDS)[number];

/** Propiedad de HubSpot de cada campo. */
export const TASK_OUT_PROPS: Record<TaskOutField, string> = {
  subject: 'hs_task_subject',
  body: 'hs_task_body',
  due_at: 'hs_timestamp',
  status: 'hs_task_status',
  owner_id: 'hubspot_owner_id',
};

/** Asociación de una tarea con cada registro (tipos de HubSpot, tarea → registro). */
export const TASK_ASSOC = [
  { field: 'contact_id', link: 'contact', object: 'contacts', typeId: 204 },
  { field: 'company_id', link: 'company', object: 'companies', typeId: 192 },
  { field: 'deal_id', link: 'deal', object: 'deals', typeId: 216 },
] as const;

/** Topes que aplica la entrada a una actividad (inbound-map.ts: mapActivity). */
const SUBJECT_MAX = 300;
const BODY_MAX = 20_000;

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/** Notas de la tarea (texto plano) como HTML para hs_task_body. */
export function taskBodyHtml(body: string): string {
  return body.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, '<br>');
}

/** Las notas como vuelven de HubSpot después de mandarlas (la conversión de la entrada). */
export function comparableBody(body: string): string {
  return htmlToText(taskBodyHtml(body)).slice(0, BODY_MAX);
}

/** Una tarea nuestra, en los valores que se comparan. */
export function localTaskValues(row: Record<string, unknown>): Values {
  const due = text(row.due_at).trim() || text(row.created_at).trim();
  return {
    subject: text(row.subject).trim().slice(0, SUBJECT_MAX),
    body: comparableBody(text(row.body)),
    due_at: dbTimestamp(due),
    status: taskStatusOf({ done: Number(row.done) === 1 ? 1 : 0, task_status: text(row.task_status) }),
    owner_id: text(row.owner_id).trim(),
  };
}

/** Estado desde los dos campos del shadow o de la entrada (`done` y `task_status`). */
function statusOf(v: Values): string | undefined {
  if (v.done === undefined) return undefined;
  return taskStatusOf({ done: v.done === '1' ? 1 : 0, task_status: v.task_status ?? '' });
}

/** El shadow de un vínculo de actividad (lo que guardó la entrada o la salida), en los valores que se comparan. */
export function shadowTaskValues(shadow: Values): Values {
  const out: Values = {};
  if (shadow.subject !== undefined) out.subject = shadow.subject;
  if (shadow.body !== undefined) out.body = shadow.body;
  if (shadow.due_at !== undefined) out.due_at = shadow.due_at;
  const status = statusOf(shadow);
  if (status !== undefined) out.status = status;
  if (shadow.owner_id !== undefined) out.owner_id = shadow.owner_id;
  return out;
}

/** Una tarea de HubSpot traducida por la entrada (mapActivity), en los valores que se comparan. */
export function remoteTaskValues(mapped: Pick<MappedActivity, 'values' | 'skip'>): Values {
  const v = mapped.values;
  return {
    subject: v.subject ?? '',
    body: v.body ?? '',
    due_at: v.due_at ?? '',
    status: statusOf(v) ?? 'not_started',
    // Un dueño de HubSpot que no es una persona del workspace no es igual a nada nuestro.
    owner_id: mapped.skip.has('owner_id') ? UNKNOWN_REMOTE : (v.owner_id ?? ''),
  };
}

/** Un campo de la tarea (valor comparable) → propiedad de HubSpot, o el código de por qué no sale. */
export function taskToHubspot(field: string, value: string, owners: Map<string, string>): Converted {
  switch (field) {
    case 'subject':
      return { ok: true, props: { hs_task_subject: value } };
    case 'body':
      return { ok: true, props: { hs_task_body: taskBodyHtml(value) } };
    case 'due_at': {
      const ms = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value) ? Date.parse(`${value.replace(' ', 'T')}Z`) : NaN;
      return Number.isNaN(ms) ? { ok: false, code: 'value_not_accepted' } : { ok: true, props: { hs_timestamp: new Date(ms).toISOString() } };
    }
    case 'status':
      return isTaskStatus(value) ? { ok: true, props: { hs_task_status: taskStatusToHubspot(value) } } : { ok: false, code: 'value_not_accepted' };
    case 'owner_id': {
      if (!value) return { ok: true, props: { hubspot_owner_id: '' } };
      const hs = owners.get(value);
      return hs ? { ok: true, props: { hubspot_owner_id: hs } } : { ok: false, code: 'owner_unmapped' };
    }
    default:
      return { ok: false, code: 'property_missing' };
  }
}

/**
 * Valores comparables que quedaron iguales de los dos lados → claves del
 * shadow de la actividad, como las escribe la entrada. El vencimiento también
 * corre `at` (la entrada lee hs_timestamp en los dos), y el estado, `done` y
 * `task_status`.
 */
export function taskShadowPatch(values: Values): Values {
  const out: Values = {};
  for (const [field, value] of Object.entries(values)) {
    if (field === 'status') {
      const done = value === 'completed';
      out.done = done ? '1' : '0';
      out.task_status = done || value === 'not_started' ? '' : value;
    } else if (field === 'due_at') {
      out.due_at = value;
      out.at = value;
    } else out[field] = value;
  }
  return out;
}

/** Nombre del campo como lo anota la lista de conflictos de la entrada (el estado es task_status). */
export function taskConflictField(field: string): string {
  return field === 'status' ? 'task_status' : field;
}
