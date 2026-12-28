/**
 * Crew: el aviso a la dueña cuando una tarea suya termina (lista para revisar o falló). Server-only.
 *
 * - Sale una vez por ronda, en el mismo momento en que la tarea se cierra con un compare-and-set (settleTask o un
 *   arranque fallido): nada por tick ni por polling. Cancelar no avisa: lo hizo la misma persona.
 * - Solo a quien la creó, aunque esté compartida. El texto lleva el título de la tarea y el repo, nunca la salida del
 *   agente ni el pedido.
 * - Va a la bandeja de la suite (la campana) y, si la persona prendió los avisos del navegador en la suite, como push
 *   (lib/groups-push.ts: el push va vacío y el texto lo pide el service worker con la sesión).
 * - La persona elige en los ajustes de Crew: lista o falló (por defecto), solo si falló, o nunca.
 */
import { getDb } from '../db';
import { CREW_NOTIFY, CrewError, type CrewNotify } from './types';

export { CREW_NOTIFY, type CrewNotify };

export function isCrewNotify(v: unknown): v is CrewNotify {
  return typeof v === 'string' && (CREW_NOTIFY as readonly string[]).includes(v);
}

/** Cuándo avisarle a esta persona en este workspace ('all' si nunca lo cambió). */
export async function notifyPref(ws: string, person: string): Promise<CrewNotify> {
  const r = (await getDb().prepare('SELECT notify FROM crew_prefs WHERE workspace_id = ? AND person_id = ?').get(ws, person)) as
    | { notify: string }
    | undefined;
  return isCrewNotify(r?.notify) ? r.notify : 'all';
}

export async function saveNotifyPref(actor: { ws: string; person: string }, value: unknown): Promise<CrewNotify> {
  if (!isCrewNotify(value)) throw new CrewError('invalid_input', 400);
  await getDb()
    .prepare(
      `INSERT INTO crew_prefs (workspace_id, person_id, notify, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (workspace_id, person_id) DO UPDATE SET notify = excluded.notify, updated_at = excluded.updated_at`,
    )
    .run(actor.ws, actor.person, value, new Date().toISOString());
  return value;
}

/** Si una tarea que terminó así avisa con esta preferencia. */
export function shouldNotify(pref: CrewNotify, status: 'done' | 'failed'): boolean {
  return pref === 'all' || (pref === 'failed' && status === 'failed');
}

export interface SettledTask {
  id: string;
  workspace_id: string;
  person_id: string;
  title: string;
  repo: string;
  round: number;
}

/**
 * Avisa a la dueña que la tarea terminó. Nunca lanza: el aviso no frena el cierre de la tarea. Devuelve si salió el
 * aviso de la bandeja.
 */
export async function notifyTaskSettled(task: SettledTask, status: 'done' | 'failed'): Promise<boolean> {
  try {
    if (!shouldNotify(await notifyPref(task.workspace_id, task.person_id), status)) return false;
    const { createNotification } = await import('../notifications');
    const { localized, recipientLocale, renderLocalized } = await import('../notification-copy');
    const key = status === 'done' ? 'crewTaskDone' : 'crewTaskFailed';
    const title = localized(key, { title: task.title });
    const href = `/app/crew/t/${task.id}`;
    await createNotification({
      userId: task.person_id,
      type: 'crew_task',
      title,
      body: task.repo,
      href,
      sourceType: 'crew_task',
      sourceId: task.id,
      meta: { status, round: task.round, repo: task.repo },
    });
    const { notifyPersonLink } = await import('../groups-push');
    const locale = await recipientLocale(task.person_id);
    await notifyPersonLink(task.workspace_id, task.person_id, { title: renderLocalized(title, locale), body: task.repo, url: href });
    return true;
  } catch (err) {
    console.error('[crew] notify', err instanceof Error ? err.name : 'error');
    return false;
  }
}

export interface AttentionWorkspace {
  id: string;
  workspace_id: string;
  person_id: string;
  name: string;
  repo: string;
}

/**
 * Avisa a la dueña de un workspace que su agente la espera (o salió) mientras no lo miraba. Lo dispara el navegador al
 * cambiar de estado, nunca por tick. Con "solo si falló" o "nunca" no sale. El texto lleva el nombre del workspace y
 * el repo, nunca lo que imprimió la terminal. Nunca lanza.
 */
export async function notifyWorkspaceAttention(ws: AttentionWorkspace, state: 'waiting' | 'done'): Promise<boolean> {
  try {
    if ((await notifyPref(ws.workspace_id, ws.person_id)) !== 'all') return false;
    const { createNotificationUnlessUnread } = await import('../notifications');
    const { localized, recipientLocale, renderLocalized } = await import('../notification-copy');
    const title = localized(state === 'waiting' ? 'crewWsWaiting' : 'crewWsDone', { name: ws.name });
    const href = `/app/crew?w=${ws.id}`;
    // Una sin leer de este workspace ya está en la bandeja: ni otra ni otro push.
    const created = await createNotificationUnlessUnread({
      userId: ws.person_id,
      type: 'crew_task',
      title,
      body: ws.repo,
      href,
      sourceType: 'crew_workspace',
      sourceId: ws.id,
      meta: { state, repo: ws.repo },
    });
    if (!created) return false;
    const { notifyPersonLink } = await import('../groups-push');
    const locale = await recipientLocale(ws.person_id);
    await notifyPersonLink(ws.workspace_id, ws.person_id, { title: renderLocalized(title, locale), body: ws.repo, url: href });
    return true;
  } catch (err) {
    console.error('[crew] notify workspace', err instanceof Error ? err.name : 'error');
    return false;
  }
}
