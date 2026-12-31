/**
 * Webhooks personales de Inbox: avisan a una URL de la persona cada mensaje nuevo que entra a SU bandeja (WhatsApp y
 * correo), para que un agente suyo responda en el momento en vez de revisar cada pocos minutos.
 *
 * Privacidad (Inbox es personal):
 * - Viven en la misma tabla que los del workspace (firma, reintentos y log iguales) pero con `scope = 'inbox'`: no
 *   salen en Ajustes › API de los admins, que no los ven, no los cambian ni los borran (las consultas del workspace
 *   piden `scope = ''`). Solo los maneja quien los creó, con su propia key (/api/v1/inbox/webhooks).
 * - Un mensaje va solo a los webhooks de la dueña de la bandeja (created_by = owner), nunca a los de otro miembro.
 * - Los chats bloqueados con PIN (lib/chat-lock.ts) no avisan.
 * - El historial y lo viejo (más de 15 minutos) no avisan: solo lo que entra en vivo.
 *
 * Se mira si hay webhooks con una lectura por mensaje que entra (sin escrituras si no hay ninguno).
 */
import { getDb } from '../db';
import { createWebhook, deliverToWebhooks } from '../webhooks';
import type { NewMessage, ThreadRow } from './core';

export const INBOX_WEBHOOK_EVENTS = ['inbox.message.received'] as const;
export type InboxWebhookEvent = (typeof INBOX_WEBHOOK_EVENTS)[number];
/** Tope por persona: alcanza para un agente y una prueba. */
export const MAX_INBOX_WEBHOOKS = 5;
/** Más viejo que esto (una reconexión que trae lo atrasado) no avisa. */
const LIVE_MS = 15 * 60_000;

export class InboxWebhookError extends Error {
  constructor(public code: 'not_found' | 'limit' | 'unsafe_url') {
    super(code);
  }
}

export interface InboxWebhookDto {
  id: string;
  url: string;
  events: InboxWebhookEvent[];
  active: boolean;
  createdAt: string;
  lastDelivery: { status: string; responseCode: number | null; at: string } | null;
}

type Row = { id: string; url: string; events: string; active: number; created_at: string };

function events(raw: string): InboxWebhookEvent[] {
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? (v.filter((e) => (INBOX_WEBHOOK_EVENTS as readonly string[]).includes(String(e))) as InboxWebhookEvent[]) : [];
  } catch {
    return [];
  }
}

export async function listInboxWebhooks(person: string): Promise<InboxWebhookDto[]> {
  const db = getDb();
  const rows = (await db
    .prepare("SELECT id, url, events, active, created_at FROM webhooks WHERE scope = 'inbox' AND created_by = ? ORDER BY created_at DESC")
    .all(person)) as Row[];
  const out: InboxWebhookDto[] = [];
  for (const r of rows) {
    const last = (await db
      .prepare('SELECT status, response_code, created_at FROM webhook_deliveries WHERE webhook_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(r.id)) as { status: string; response_code: number | null; created_at: string } | undefined;
    out.push({
      id: r.id,
      url: r.url,
      events: events(r.events),
      active: r.active === 1,
      createdAt: r.created_at,
      lastDelivery: last ? { status: last.status, responseCode: last.response_code, at: last.created_at } : null,
    });
  }
  return out;
}

/** Crea el webhook de la persona y devuelve el secret en claro (una sola vez). */
export async function createInboxWebhook(ws: string, person: string, input: { url: string; events: InboxWebhookEvent[] }): Promise<{ id: string; secret: string }> {
  const n = (await getDb().prepare("SELECT COUNT(*) AS n FROM webhooks WHERE scope = 'inbox' AND created_by = ?").get(person)) as { n: number };
  if (Number(n.n) >= MAX_INBOX_WEBHOOKS) throw new InboxWebhookError('limit');
  return createWebhook(ws, { url: input.url, events: input.events as never, createdBy: person, scope: 'inbox' });
}

/** Pausa o reanuda. false si no es de la persona. */
export async function setInboxWebhookActive(person: string, id: string, active: boolean): Promise<boolean> {
  const r = await getDb().prepare("UPDATE webhooks SET active = ? WHERE id = ? AND scope = 'inbox' AND created_by = ?").run(active ? 1 : 0, id, person);
  return Number((r as { changes?: number }).changes ?? 0) > 0;
}

export async function deleteInboxWebhook(person: string, id: string): Promise<boolean> {
  const r = await getDb().prepare("DELETE FROM webhooks WHERE id = ? AND scope = 'inbox' AND created_by = ?").run(id, person);
  return Number((r as { changes?: number }).changes ?? 0) > 0;
}

/** Un ping firmado, para probar la URL. false si no es de la persona. */
export async function pingInboxWebhook(person: string, id: string): Promise<boolean> {
  const own = await getDb().prepare("SELECT 1 FROM webhooks WHERE id = ? AND scope = 'inbox' AND created_by = ?").get(id, person);
  if (!own) return false;
  await deliverToWebhooks([id], 'ping', {}, person);
  return true;
}

/** Lo que va en el aviso: lo justo para responder, sin datos de presentación. */
export function inboxMessagePayload(thread: Pick<ThreadRow, 'id' | 'account_id' | 'channel' | 'kind' | 'title' | 'handle'>, messageId: string, m: NewMessage, sentAt: string) {
  return {
    thread: { id: thread.id, accountId: thread.account_id, channel: thread.channel, kind: thread.kind, title: thread.title, handle: thread.handle },
    message: {
      id: messageId,
      fromMe: m.fromMe,
      senderName: m.senderName ?? null,
      senderHandle: m.senderHandle ?? null,
      subject: m.subject ?? null,
      body: m.body,
      mediaType: m.mediaType ?? null,
      hasMedia: !!m.mediaRef || !!m.mediaType,
      sentAt,
    },
  };
}

/**
 * Avisa un mensaje que acaba de entrar a la bandeja. Nunca lanza ni frena la ingesta: corre después de responder.
 * Solo mensajes de otros, en vivo, de chats sin PIN, y a los webhooks de la dueña.
 */
export async function emitInboxMessage(thread: ThreadRow, messageId: string, m: NewMessage, sentAt: string): Promise<void> {
  if (m.fromMe || m.history) return;
  if (Date.now() - Date.parse(sentAt) > LIVE_MS) return;
  try {
    const hooks = (await getDb()
      .prepare("SELECT id, events FROM webhooks WHERE scope = 'inbox' AND created_by = ? AND active = 1")
      .all(thread.owner_id)) as Array<{ id: string; events: string }>;
    const targets = hooks.filter((h) => events(h.events).includes('inbox.message.received')).map((h) => h.id);
    if (!targets.length) return;
    const { isChatLocked } = await import('../chat-lock');
    if (await isChatLocked('inbox', thread.owner_id, thread.id)) return;
    await deliverToWebhooks(targets, 'inbox.message.received', inboxMessagePayload(thread, messageId, m, sentAt), thread.owner_id);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[inbox-webhooks] emit failed', err instanceof Error ? err.message : 'error');
  }
}

/** Después de responder (o en segundo plano fuera de un request): la ingesta no espera la entrega. */
export function emitInboxMessageLater(thread: ThreadRow, messageId: string, m: NewMessage, sentAt: string): void {
  if (m.fromMe || m.history) return;
  const job = () => emitInboxMessage(thread, messageId, m, sentAt);
  void import('next/server')
    .then(({ after }) => after(job))
    .catch(() => void job());
}
