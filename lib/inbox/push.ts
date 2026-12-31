/**
 * Inbox: avisos push de los mensajes nuevos de WhatsApp, como las notificaciones de WhatsApp Web y del teléfono.
 * Usa la suscripción del navegador de toda la suite (groups_push_subscriptions, el service worker de public/sw.js):
 * la persona prende "Avisarme de los mensajes nuevos" en Ajustes de Inbox y desde ahí cada mensaje que entra en un
 * chat suyo sin silenciar le llega a sus navegadores suscriptos, con el nombre del chat y el texto, y abre ese chat.
 * Inbox es de la persona: el aviso va solo a ella. El historial, lo que manda ella misma y los chats silenciados o
 * sacados de Inbox no avisan; en un grupo silenciado, una mención o una respuesta a un mensaje tuyo avisa igual
 * (como WhatsApp). La preferencia vive en groups_user_prefs (user_id = person_id = la persona).
 * Server-only.
 */
import { getDb } from '../db';
import { notifyPersonLink } from '../groups-push';
import { nowIso } from './core';

const KEY = 'inbox_push';

/** Un mensaje más viejo que esto (llega tarde, o lo reenvía el teléfono) no avisa. */
export const PUSH_FRESH_MS = 10 * 60_000;

export async function inboxPushOn(owner: string): Promise<boolean> {
  const r = (await getDb().prepare('SELECT value FROM groups_user_prefs WHERE user_id = ? AND person_id = ? AND key = ?').get(owner, owner, KEY)) as { value: string } | undefined;
  return r?.value === '1';
}

export async function setInboxPush(owner: string, on: boolean): Promise<boolean> {
  await getDb()
    .prepare(
      `INSERT INTO groups_user_prefs (user_id, person_id, key, value, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, person_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .run(owner, owner, KEY, on ? '1' : '0', nowIso());
  return on;
}

/** Ícono del tipo de mensaje cuando no trae texto (una foto, un audio): el aviso nunca queda vacío. */
const KIND_MARK: Record<string, string> = { image: '📷', video: '🎥', videoNote: '🎥', gif: '🎥', voice: '🎤', audio: '🎵', document: '📄', sticker: '💟', location: '📍', contact: '👤', poll: '📊', event: '📅' };

export interface InboxPushMessage {
  threadId: string;
  /** Cuándo se mandó el mensaje (ISO). */
  sentAt: string;
  /** Texto del mensaje; vacío en una foto o un audio sin texto. */
  body: string;
  /** Tipo de lo que llegó (image, voice...), para el ícono si no hay texto. */
  kind?: string;
  /** En un grupo, quién lo mandó (va adelante del texto, como en WhatsApp). */
  sender?: string;
  /** Id del mensaje guardado: en un grupo silenciado, si te menciona o te responde, avisa igual. */
  messageId?: string;
}

/**
 * Avisa un mensaje que entró en un chat de `owner`, si la persona prendió los avisos de Inbox, el chat no está
 * silenciado ni sacado de Inbox y el mensaje es reciente. Uno por cada workspace donde la persona tiene navegadores
 * suscriptos (el service worker pide los avisos con la sesión de ese workspace). Devuelve a cuántos navegadores
 * llegó. Nunca lanza.
 */
export async function notifyInboxMessage(owner: string, m: InboxPushMessage, now = Date.now()): Promise<number> {
  try {
    const at = Date.parse(m.sentAt);
    if (!Number.isFinite(at) || now - at > PUSH_FRESH_MS) return 0;
    if (!(await inboxPushOn(owner))) return 0;
    const db = getDb();
    const t = (await db
      .prepare('SELECT id, kind, title, handle, muted_until, removed_at FROM inbox_threads WHERE id = ? AND owner_id = ?')
      .get(m.threadId, owner)) as { id: string; kind: string; title: string; handle: string; muted_until: string | null; removed_at: string | null } | undefined;
    if (!t || t.removed_at) return 0;
    // Silenciado no avisa, salvo en un grupo un mensaje que te menciona o responde a uno tuyo, si no silenciaste
    // también el chat uno a uno con quien lo mandó (como WhatsApp, faq.whatsapp.com "How to mention in a group").
    if (t.muted_until && Date.parse(t.muted_until) > now) {
      if (t.kind !== 'group' || !m.messageId) return 0;
      const { messagePingsAccount } = await import('../wa-unread-mentions');
      if (!(await messagePingsAccount('inbox', m.messageId))) return 0;
      const senderMuted = await db
        .prepare(
          `SELECT 1 FROM inbox_messages m JOIN inbox_threads g ON g.id = m.thread_id
             JOIN inbox_threads d ON d.account_id = g.account_id AND d.kind = 'dm' AND d.handle <> '' AND d.handle = m.sender_handle
           WHERE m.id = ? AND d.muted_until > ? LIMIT 1`,
        )
        .get(m.messageId, new Date(now).toISOString());
      if (senderMuted) return 0;
    }
    const workspaces = (await db.prepare('SELECT DISTINCT user_id FROM groups_push_subscriptions WHERE person_id = ?').all(owner)) as Array<{ user_id: string }>;
    if (!workspaces.length) return 0;
    // Un chat que la persona bloqueó: el aviso no dice quién ni qué (como WhatsApp con "Bloquear chat", lib/chat-lock.ts).
    const { isChatLocked, LOCKED_PUSH } = await import('../chat-lock');
    const locked = await isChatLocked('inbox', owner, t.id);
    const title = locked ? LOCKED_PUSH.title : t.title || (t.handle ? `+${t.handle}` : 'WhatsApp');
    const text = m.body.trim() || KIND_MARK[m.kind ?? ''] || '';
    const body = locked ? LOCKED_PUSH.body : t.kind === 'group' && m.sender ? `${m.sender}: ${text}` : text;
    let sent = 0;
    for (const w of workspaces) sent += await notifyPersonLink(w.user_id, owner, { title, body, url: `/app/inbox?t=${encodeURIComponent(t.id)}` });
    return sent;
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[inbox] push failed', (err as Error)?.name ?? 'error');
    return 0;
  }
}
