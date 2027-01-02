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
 *
 * Eventos (cada webhook elige; el de siempre, y el que queda si no se elige, es solo inbox.message.received):
 * - inbox.message.received: un mensaje de otro.
 * - inbox.message.sent: uno propio, salga de acá (app, API, MCP, asistente, programado) o del teléfono / otro
 *   dispositivo. Una sola vez: lo mandado desde acá avisa al guardarlo y el eco del teléfono no vuelve a avisar; si
 *   el eco llega antes, su aviso espera ECHO_WAIT_MS y sale con el origen de acá. `sentVia` dice desde dónde salió y
 *   `apiKeyId` con qué key (o "grant:<id>" por el MCP con OAuth), para que un bot no se conteste a sí mismo; además
 *   `excludeOwnApiKey` en el webhook saltea lo que mandó la misma key que lo creó.
 * - inbox.reaction.received / inbox.reaction.sent: una reacción puesta, cambiada o sacada (emoji '' al sacarla).
 */
import { getDb } from '../db';
import { createWebhook, deliverToWebhooks } from '../webhooks';
import { currentSendOrigin, type SendOrigin, type SentVia } from '../send-origin';
import type { NewMessage, ThreadRow } from './core';

export const INBOX_WEBHOOK_EVENTS = ['inbox.message.received', 'inbox.message.sent', 'inbox.reaction.received', 'inbox.reaction.sent'] as const;
export type InboxWebhookEvent = (typeof INBOX_WEBHOOK_EVENTS)[number];
/** Lo que recibe un webhook si no elige eventos: lo de siempre, así los de antes no reciben más. */
export const DEFAULT_INBOX_WEBHOOK_EVENTS: InboxWebhookEvent[] = ['inbox.message.received'];
/** El eco del teléfono de un envío de acá puede llegar antes que la respuesta del envío: se espera esto antes de avisarlo como "phone". */
export const ECHO_WAIT_MS = 5_000;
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
  /** No avisa lo que mandó la misma key (o conexión del MCP) que creó el webhook. */
  excludeOwnApiKey: boolean;
  createdAt: string;
  lastDelivery: { status: string; responseCode: number | null; at: string } | null;
}

type Row = { id: string; url: string; events: string; active: number; created_at: string; filters: string | null };

/** Lo que el webhook guarda en `filters` (los personales de Inbox no usan los filtros de links ni del CRM). */
interface InboxHookOptions {
  /** La credencial que lo creó (id de la API key o "grant:<id>"), cuando pidió no recibir lo suyo. */
  excludeKey?: string;
}

function hookOptions(raw: string | null | undefined): InboxHookOptions {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as InboxHookOptions | null;
    return v && typeof v === 'object' && typeof v.excludeKey === 'string' ? { excludeKey: v.excludeKey } : {};
  } catch {
    return {};
  }
}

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
    .prepare("SELECT id, url, events, active, created_at, filters FROM webhooks WHERE scope = 'inbox' AND created_by = ? ORDER BY created_at DESC")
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
      excludeOwnApiKey: !!hookOptions(r.filters).excludeKey,
      createdAt: r.created_at,
      lastDelivery: last ? { status: last.status, responseCode: last.response_code, at: last.created_at } : null,
    });
  }
  return out;
}

/** Crea el webhook de la persona y devuelve el secret en claro (una sola vez). */
export async function createInboxWebhook(
  ws: string,
  person: string,
  input: { url: string; events: InboxWebhookEvent[]; excludeOwnApiKey?: boolean },
): Promise<{ id: string; secret: string }> {
  const n = (await getDb().prepare("SELECT COUNT(*) AS n FROM webhooks WHERE scope = 'inbox' AND created_by = ?").get(person)) as { n: number };
  if (Number(n.n) >= MAX_INBOX_WEBHOOKS) throw new InboxWebhookError('limit');
  const created = await createWebhook(ws, { url: input.url, events: input.events as never, createdBy: person, scope: 'inbox' });
  // La key (o conexión del MCP) que lo está creando: lo que mande ella no le vuelve.
  const key = input.excludeOwnApiKey ? currentSendOrigin().key : undefined;
  if (key) await getDb().prepare("UPDATE webhooks SET filters = ? WHERE id = ? AND scope = 'inbox'").run(JSON.stringify({ excludeKey: key }), created.id);
  return created;
}

/** Cambia los eventos que recibe. false si no es de la persona. */
export async function setInboxWebhookEvents(person: string, id: string, list: InboxWebhookEvent[]): Promise<boolean> {
  const clean = [...new Set(list.filter((e) => (INBOX_WEBHOOK_EVENTS as readonly string[]).includes(e)))];
  if (!clean.length) return false;
  const r = await getDb().prepare("UPDATE webhooks SET events = ? WHERE id = ? AND scope = 'inbox' AND created_by = ?").run(JSON.stringify(clean), id, person);
  return Number((r as { changes?: number }).changes ?? 0) > 0;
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

/** Los webhooks activos de la persona que piden este evento, sin los que excluyen la credencial `key`. */
async function hooksFor(owner: string, event: InboxWebhookEvent, key?: string): Promise<string[]> {
  const hooks = (await getDb()
    .prepare("SELECT id, events, filters FROM webhooks WHERE scope = 'inbox' AND created_by = ? AND active = 1")
    .all(owner)) as Array<{ id: string; events: string; filters: string | null }>;
  return hooks
    .filter((h) => events(h.events).includes(event))
    .filter((h) => {
      const ex = hookOptions(h.filters).excludeKey;
      return !(ex && key && ex === key);
    })
    .map((h) => h.id);
}

/** Lo que va en el aviso de un propio: el mensaje, y desde dónde y con qué credencial salió. */
export function inboxSentPayload(
  thread: Pick<ThreadRow, 'id' | 'account_id' | 'channel' | 'kind' | 'title' | 'handle'>,
  messageId: string,
  m: NewMessage,
  sentAt: string,
  origin: SendOrigin,
) {
  const base = inboxMessagePayload(thread, messageId, m, sentAt);
  return { ...base, direction: 'out' as const, sentVia: origin.via, apiKeyId: origin.key ?? null, client: origin.client ?? null };
}

/**
 * Avisa un mensaje que acaba de entrar a la bandeja. Nunca lanza ni frena la ingesta: corre después de responder.
 * Solo mensajes de otros, en vivo, de chats sin PIN, y a los webhooks de la dueña.
 */
export async function emitInboxMessage(thread: ThreadRow, messageId: string, m: NewMessage, sentAt: string): Promise<void> {
  if (m.fromMe || m.history) return;
  if (Date.now() - Date.parse(sentAt) > LIVE_MS) return;
  try {
    const targets = await hooksFor(thread.owner_id, 'inbox.message.received');
    if (!targets.length) return;
    const { isChatLocked } = await import('../chat-lock');
    if (await isChatLocked('inbox', thread.owner_id, thread.id)) return;
    await deliverToWebhooks(targets, 'inbox.message.received', { ...inboxMessagePayload(thread, messageId, m, sentAt), direction: 'in' }, thread.owner_id);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[inbox-webhooks] emit failed', err instanceof Error ? err.message : 'error');
  }
}

/**
 * Avisa un mensaje propio (inbox.message.sent), una sola vez. `sent`: el origen si se mandó desde acá, o 'echo' si
 * llegó del teléfono: ahí se espera ECHO_WAIT_MS y se mira si era un envío de acá (su fila, o la de otro chat con el
 * mismo id de WhatsApp, quedó con el origen); si la de otro chat ya avisó, no se repite. Nunca lanza.
 */
export async function emitInboxSent(
  thread: ThreadRow,
  messageId: string,
  m: NewMessage,
  sentAt: string,
  sent: SendOrigin | 'echo',
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<void> {
  if (!m.fromMe || m.history) return;
  if (Date.now() - Date.parse(sentAt) > LIVE_MS) return;
  try {
    // Nadie lo pidió: ni se espera ni se lee más.
    if (!(await hooksFor(thread.owner_id, 'inbox.message.sent')).length) return;
    let origin: SendOrigin;
    if (sent === 'echo') {
      await wait(ECHO_WAIT_MS);
      const rows = (await getDb()
        .prepare('SELECT id, sent_via, sent_key FROM inbox_messages WHERE owner_id = ? AND external_id = ? AND from_me = 1')
        .all(thread.owner_id, m.externalId)) as Array<{ id: string; sent_via: string; sent_key: string }>;
      // Otra fila del mismo envío, guardada desde acá: esa ya avisó.
      if (rows.some((r) => r.id !== messageId && r.sent_via && r.sent_via !== 'phone')) return;
      const own = rows.find((r) => r.id === messageId);
      origin = own?.sent_via && own.sent_via !== 'phone' ? { via: own.sent_via as SentVia, ...(own.sent_key ? { key: own.sent_key } : {}) } : { via: 'phone' };
      if (!own?.sent_via) await getDb().prepare("UPDATE inbox_messages SET sent_via = 'phone' WHERE id = ? AND sent_via = ''").run(messageId);
    } else {
      origin = sent;
    }
    const targets = await hooksFor(thread.owner_id, 'inbox.message.sent', origin.key);
    if (!targets.length) return;
    const { isChatLocked } = await import('../chat-lock');
    if (await isChatLocked('inbox', thread.owner_id, thread.id)) return;
    await deliverToWebhooks(targets, 'inbox.message.sent', inboxSentPayload(thread, messageId, m, sentAt, origin), thread.owner_id);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[inbox-webhooks] sent emit failed', err instanceof Error ? err.message : 'error');
  }
}

export interface InboxReactionInput {
  thread: Pick<ThreadRow, 'id' | 'owner_id' | 'account_id' | 'channel' | 'kind' | 'title' | 'handle'>;
  /** El mensaje al que se reaccionó. */
  messageId: string;
  messageFromMe: boolean;
  emoji: string;
  /** Propia (desde acá o el teléfono) o de otro. */
  fromMe: boolean;
  by: string;
  name: string;
  at: string;
  /** Solo las propias. */
  origin?: SendOrigin;
}

/** Una reacción puesta, cambiada o sacada (emoji ''): inbox.reaction.sent o .received. Nunca lanza. */
export async function emitInboxReaction(r: InboxReactionInput): Promise<void> {
  if (Date.now() - Date.parse(r.at) > LIVE_MS) return;
  const event: InboxWebhookEvent = r.fromMe ? 'inbox.reaction.sent' : 'inbox.reaction.received';
  try {
    const origin = r.fromMe ? (r.origin ?? { via: 'phone' as const }) : undefined;
    const targets = await hooksFor(r.thread.owner_id, event, origin?.key);
    if (!targets.length) return;
    const { isChatLocked } = await import('../chat-lock');
    if (await isChatLocked('inbox', r.thread.owner_id, r.thread.id)) return;
    const t = r.thread;
    await deliverToWebhooks(
      targets,
      event,
      {
        thread: { id: t.id, accountId: t.account_id, channel: t.channel, kind: t.kind, title: t.title, handle: t.handle },
        message: { id: r.messageId, fromMe: r.messageFromMe },
        reaction: { emoji: r.emoji, removed: r.emoji === '', fromMe: r.fromMe, by: r.fromMe ? null : r.by || null, byName: r.fromMe ? null : r.name || null, at: r.at },
        direction: r.fromMe ? 'out' : 'in',
        ...(origin ? { sentVia: origin.via, apiKeyId: origin.key ?? null, client: origin.client ?? null } : {}),
      },
      t.owner_id,
    );
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[inbox-webhooks] reaction emit failed', err instanceof Error ? err.message : 'error');
  }
}

/** Después de responder (o en segundo plano fuera de un request): la ingesta no espera la entrega. */
function later(job: () => Promise<void>): void {
  void import('next/server')
    .then(({ after }) => after(job))
    .catch(() => void job());
}

export function emitInboxMessageLater(thread: ThreadRow, messageId: string, m: NewMessage, sentAt: string): void {
  if (m.fromMe || m.history) return;
  later(() => emitInboxMessage(thread, messageId, m, sentAt));
}

export function emitInboxSentLater(thread: ThreadRow, messageId: string, m: NewMessage, sentAt: string, sent: SendOrigin | 'echo'): void {
  if (!m.fromMe || m.history) return;
  later(() => emitInboxSent(thread, messageId, m, sentAt, sent));
}

export function emitInboxReactionLater(r: InboxReactionInput): void {
  later(() => emitInboxReaction(r));
}
