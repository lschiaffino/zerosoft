import { randomUUID } from 'crypto';
import { getDb } from './db';
import type { InboundEvent, MediaRef } from './groups-provider';
import { openWire, sealWire } from './wa-media-wire-seal';
import { groupStatuses, statusBg, statusExpiry, STATUS_TEXT_MAX, type StatusApp, type StatusList, type StatusRow } from './wa-statuses-core';

/**
 * Estados de WhatsApp (historias de 24 h) de Lines y de Inbox. El webhook de WhatsApp trae los de "status@broadcast"
 * (lib/groups-provider-bridge.ts, evolutionStoryEvents) y se guardan acá, uno por línea o cuenta, hasta que vencen.
 * Ver un estado en zerosoft no le avisa a quien lo publicó (Evolution tiene readStatus apagado).
 */

type StoryEvent = Extract<InboundEvent, { type: 'story' }>;

export interface StatusAccount {
  /** groups_numbers.id (Lines) o inbox_accounts.id (Inbox). */
  accountId: string;
  /** El workspace de la línea (Lines) o la persona dueña de la cuenta (Inbox). */
  scopeId: string;
}

const nowIso = () => new Date().toISOString();

/** Guarda (o borra, si quien lo publicó lo borró) un estado que llegó por el webhook. true si cambió algo. */
export async function storeStory(app: StatusApp, acct: StatusAccount, ev: StoryEvent, now = Date.now()): Promise<boolean> {
  const db = getDb();
  const msgId = ev.providerMessageId.slice(0, 200);
  if (ev.revoked) {
    const r = await db.prepare('DELETE FROM wa_statuses WHERE app = ? AND account_id = ? AND provider_message_id = ?').run(app, acct.accountId, msgId);
    return r.changes > 0;
  }
  // La hora de publicado: la que dio WhatsApp, nunca en el futuro.
  const ts = ev.timestamp ? Date.parse(ev.timestamp) : NaN;
  const postedAt = new Date(Number.isFinite(ts) ? Math.min(ts, now) : now).toISOString();
  const expiresAt = statusExpiry(postedAt);
  if (Date.parse(expiresAt) <= now) return false;
  const author = ev.fromMe ? '' : ev.authorPhone || (ev.authorLid ? `${ev.authorLid}@lid` : '');
  if (!ev.fromMe && !author) return false;
  // Como inbox_messages.media_ref (lib/inbox/whatsapp.ts, storedMediaRef): la clave del archivo va cifrada.
  const ref = ev.media?.fetchRef;
  const mediaRef = ref ? JSON.stringify(ref.wire ? { ...ref, wire: sealWire(ref.wire) } : ref) : '';
  const r = await db
    .prepare(
      `INSERT INTO wa_statuses (id, app, account_id, scope_id, provider_message_id, author, author_name, from_me, kind, body, bg, media_type, media_ref, posted_at, expires_at, viewed_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
       ON CONFLICT (app, account_id, provider_message_id) DO NOTHING`,
    )
    .run(
      randomUUID(),
      app,
      acct.accountId,
      acct.scopeId,
      msgId,
      author.slice(0, 80),
      (ev.authorName ?? '').slice(0, 120),
      ev.fromMe ? 1 : 0,
      ev.kind,
      ev.body.slice(0, 2000),
      ev.kind === 'text' ? statusBg(ev.bg) : '',
      (ev.media?.type ?? '').slice(0, 100),
      mediaRef,
      postedAt,
      expiresAt,
      nowIso(),
    );
  return r.changes > 0;
}

/** El chat 1:1 de quien publicó (su nombre y su foto), por línea o cuenta. */
function contactJoin(app: StatusApp): string {
  const jid = "CASE WHEN s.author LIKE '%@lid' THEN s.author ELSE s.author || '@s.whatsapp.net' END";
  return app === 'lines'
    ? `LEFT JOIN groups_chats c ON c.number_id = s.account_id AND c.kind = 'dm' AND c.provider_chat_id = ${jid}`
    : `LEFT JOIN inbox_threads c ON c.account_id = s.account_id AND c.kind = 'dm' AND c.external_id = ${jid}`;
}

/** Los estados vigentes de esas líneas o cuentas, agrupados por persona (lib/wa-statuses-core.ts). */
export async function listStatuses(app: StatusApp, accountIds: string[], fallbackName: string, now = Date.now()): Promise<StatusList> {
  if (accountIds.length === 0) return { mine: null, recent: [], viewed: [] };
  const ids = accountIds.slice(0, 200);
  const name = app === 'lines' ? 'c.name' : 'c.title';
  const avatar = app === 'lines' ? 'c.picture_url' : 'c.avatar_url';
  const rows = (await getDb()
    .prepare(
      `SELECT s.id, s.account_id, s.author, s.author_name, s.from_me, s.kind, s.body, s.bg, s.media_type, s.media_ref, s.posted_at, s.expires_at, s.viewed_at,
              ${name} AS contact_name, ${avatar} AS contact_avatar
       FROM wa_statuses s ${contactJoin(app)}
       WHERE s.app = ? AND s.account_id IN (${ids.map(() => '?').join(', ')}) AND s.expires_at > ?
       ORDER BY s.posted_at LIMIT 1000`,
    )
    .all(app, ...ids, new Date(now).toISOString())) as StatusRow[];
  // Un chat sin nombre guarda el teléfono como nombre: ese no cuenta como nombre de la libreta.
  for (const r of rows) if (r.contact_name && r.contact_name.replace(/\D/g, '') === r.author) r.contact_name = null;
  const base = app === 'lines' ? '/api/groups/status' : '/api/inbox/status';
  return groupStatuses(rows, (r) => `${base}/${encodeURIComponent(r.id)}/media`, fallbackName);
}

/** Marca como vistos esos estados (de esas líneas o cuentas). Cuántos cambiaron. */
export async function markStatusesViewed(app: StatusApp, accountIds: string[], ids: string[]): Promise<number> {
  const list = ids.filter((id) => typeof id === 'string' && id.length <= 80).slice(0, 100);
  if (list.length === 0 || accountIds.length === 0) return 0;
  const accts = accountIds.slice(0, 200);
  const r = await getDb()
    .prepare(
      `UPDATE wa_statuses SET viewed_at = ? WHERE app = ? AND viewed_at IS NULL
         AND id IN (${list.map(() => '?').join(', ')}) AND account_id IN (${accts.map(() => '?').join(', ')})`,
    )
    .run(nowIso(), app, ...list, ...accts);
  return r.changes;
}

/** Un estado con archivo, si es de una de esas líneas o cuentas y no venció. */
export async function statusMediaRow(app: StatusApp, accountIds: string[], id: string): Promise<{ account_id: string; media_ref: string; media_type: string } | null> {
  if (accountIds.length === 0 || id.length > 80) return null;
  const accts = accountIds.slice(0, 200);
  const row = (await getDb()
    .prepare(
      `SELECT account_id, media_ref, media_type FROM wa_statuses
       WHERE app = ? AND id = ? AND media_ref <> '' AND expires_at > ? AND account_id IN (${accts.map(() => '?').join(', ')})`,
    )
    .get(app, id, nowIso(), ...accts)) as { account_id: string; media_ref: string; media_type: string } | undefined;
  return row ?? null;
}

/** media_ref guardado → referencia para el proveedor (como readMediaRef de lib/inbox/whatsapp.ts); null si no se lee. */
export function readStatusRef(mediaRef: string): MediaRef | null {
  try {
    const raw = JSON.parse(mediaRef) as { providerMessageId?: unknown; chatId?: unknown; fromMe?: unknown; wire?: unknown };
    if (typeof raw.providerMessageId !== 'string' || typeof raw.chatId !== 'string') return null;
    const wire = openWire(raw.wire);
    return { providerMessageId: raw.providerMessageId, chatId: raw.chatId, fromMe: raw.fromMe === true, ...(wire ? { wire } : {}) };
  } catch {
    return null;
  }
}

/** Guarda un estado de texto propio recién publicado (el eco del webhook, con el mismo id, no lo repite). */
export async function storeOwnTextStatus(app: StatusApp, acct: StatusAccount, providerMessageId: string, text: string, bg: string): Promise<void> {
  await storeStory(app, acct, {
    type: 'story',
    chatId: 'status@broadcast',
    providerMessageId: providerMessageId || `local-${randomUUID()}`,
    fromMe: true,
    authorPhone: '',
    authorName: '',
    kind: 'text',
    body: text.slice(0, STATUS_TEXT_MAX),
    bg,
  });
}

/** Borra los estados vencidos (cron de cada hora). Cuántos. */
export async function purgeExpiredStatuses(now = Date.now()): Promise<number> {
  const r = await getDb().prepare('DELETE FROM wa_statuses WHERE expires_at <= ?').run(new Date(now).toISOString());
  return r.changes;
}
