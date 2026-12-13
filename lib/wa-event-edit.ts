/**
 * Lines e Inbox: un evento de WhatsApp cambiado o cancelado después de mandarlo (nombre, descripción, cuándo, dónde,
 * cancelado). WhatsApp lo manda cifrado con el secreto del evento; nuestro servidor de WhatsApp lo descifra (parche
 * 0021 de infra/evolution) y llega como `event_edit` con el evento nuevo entero. Se reemplaza `meta.waEvent` del
 * mensaje (y su texto, que es el nombre): la tarjeta (components/groups/wa/EventCard.tsx) se ve como el evento de
 * ahora, tachada y sin los botones de responder si se canceló. Quién va no se toca.
 *
 * Con la hora del cambio (`meta.waEventAt`): uno más viejo que el guardado (un reintento, el historial que vuelve a
 * llegar al re-vincular) no lo pisa. Server-only.
 */
import { getDb } from './db';
import type { InboundEvent } from './groups-provider';
import type { NumberRow } from './groups';
import type { AccountRow } from './inbox/core';
import { cleanEvent } from './wa-event';

export type EventEditEvent = Extract<InboundEvent, { type: 'event_edit' }>;

/** Cuándo se cambió: la hora de WhatsApp si la dio, si no ahora. */
function editAt(ev: Pick<EventEditEvent, 'at'>): string {
  const t = ev.at ? Date.parse(ev.at) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : new Date().toISOString();
}

/** El meta con el evento nuevo, solo en un mensaje que ya es un evento y si el cambio no es más viejo que el guardado. */
const SET_EVENT = `meta = json_set(json_set(meta, '$.waEvent', json(?)), '$.waEventAt', ?)`;
const IS_OLDER_OR_EQUAL = `json_valid(meta) AND json_extract(meta, '$.waEvent') IS NOT NULL AND (json_extract(meta, '$.waEventAt') IS NULL OR json_extract(meta, '$.waEventAt') <= ?)`;

/** Lines: aplica el cambio al evento de la línea. Devuelve el id del mensaje si cambió algo. */
export async function applyLinesEventEdit(number: Pick<NumberRow, 'id'>, ev: EventEditEvent): Promise<string | null> {
  const waEvent = cleanEvent(ev.waEvent);
  if (!waEvent) return null;
  const at = editAt(ev);
  const row = (await getDb()
    .prepare(`SELECT id FROM groups_messages WHERE number_id = ? AND provider_message_id = ? AND ${IS_OLDER_OR_EQUAL}`)
    .get(number.id, ev.eventProviderMessageId, at)) as { id: string } | undefined;
  if (!row) return null;
  const r = await getDb()
    .prepare(`UPDATE groups_messages SET body = ?, ${SET_EVENT} WHERE id = ? AND ${IS_OLDER_OR_EQUAL}`)
    .run(waEvent.name.slice(0, 8000), JSON.stringify(waEvent), at, row.id, at);
  return r.changes ? row.id : null;
}

/** Inbox: aplica el cambio al evento de la cuenta (el mismo chat puede estar en más de una: solo esta). */
export async function applyInboxEventEdit(account: Pick<AccountRow, 'id' | 'owner_id'>, ev: EventEditEvent): Promise<boolean> {
  const waEvent = cleanEvent(ev.waEvent);
  if (!waEvent) return false;
  const at = editAt(ev);
  const r = await getDb()
    .prepare(
      `UPDATE inbox_messages SET body = ?, ${SET_EVENT}
       WHERE owner_id = ? AND external_id = ? AND thread_id IN (SELECT id FROM inbox_threads WHERE account_id = ?) AND ${IS_OLDER_OR_EQUAL}`,
    )
    .run(waEvent.name.slice(0, 100_000), JSON.stringify(waEvent), at, account.owner_id, ev.eventProviderMessageId, account.id, at);
  return r.changes > 0;
}
