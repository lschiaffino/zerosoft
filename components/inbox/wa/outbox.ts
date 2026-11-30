/**
 * Inbox (WhatsApp) sin conexión: un texto escrito sin red queda en el chat con el reloj y sale solo cuando vuelve la
 * conexión, en el orden en que se escribió y una sola vez (el mismo clientId en cada intento; una pestaña a la vez:
 * lib/optimistic-send.ts, `offlineOutbox`). Si el servidor lo rechaza, queda como no enviado con reintentar o quitar.
 * Los archivos también: el archivo queda guardado en el navegador (lib/offline-files.ts) y se sube al volver la red.
 */
import type { MessageDto } from '@/lib/inbox/types';
import { withTimeout } from '@/lib/conditional-fetch';
import { isOffline, localPreviews, offlineOutbox, TEMP_PREFIX, uploadProgress, type Unsent, type UnsentMedia } from '@/lib/optimistic-send';
import { dropOutboxFile, loadOutboxFile, storeOutboxFile } from '@/lib/offline-files';
import { api } from '../api';
import { inboxQueue, pendingSends, tempFromUnsent, unsentInbox } from './pending';
import { sendOne } from './send-file';

/** El archivo de cada envío en cola de esta pestaña (los de antes de recargar se leen de lo guardado en el navegador). */
const queuedFiles = new Map<string, Blob>();

/**
 * Sin red: el archivo (foto, video, documento, nota de voz, sticker) queda en la cola de su chat como un texto, con
 * la copia local y el reloj, guardado en el navegador para que sobreviva a recargar. Sale solo y en orden.
 */
export function queueInboxMedia(input: { threadId: string; via?: string; file: Blob; caption: string; mentions?: string[]; media: UnsentMedia; replyTo?: string; preview?: string }): string {
  const entry = unsentInbox.add(
    {
      chatId: input.threadId,
      body: input.caption,
      replyToId: input.replyTo ?? null,
      media: { ...input.media, stored: true },
      ...(input.via ? { via: input.via } : {}),
      ...(input.mentions?.length ? { mentions: input.mentions } : {}),
    },
    'queued',
  );
  const cid = entry.clientId;
  queuedFiles.set(cid, input.file);
  const preview = input.preview || (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(input.file) : '');
  if (preview) {
    localPreviews.set(cid, preview, `inbox:${input.threadId}`, input.media.kind);
    // La burbuja ya se pintó (al encolar): otra vez, ahora con la copia local.
    pendingSends.emit({ type: 'add', threadId: input.threadId, message: tempFromUnsent(entry) });
  }
  // Si el navegador no lo puede guardar (sin espacio), sigue en cola en esta pestaña; recargar lo pierde.
  void storeOutboxFile(cid, entry.owner, input.file, input.media.name).then((ok) => !ok && unsentInbox.setMedia(cid, { stored: false }));
  if (!isOffline()) void inboxOutbox.flush();
  return cid;
}

async function fileOf(u: Unsent): Promise<Blob | null> {
  const mem = queuedFiles.get(u.clientId);
  if (mem) return mem;
  if (!u.media?.stored) return null;
  const f = await loadOutboxFile(u.clientId, u.owner);
  if (f) queuedFiles.set(u.clientId, f);
  return f;
}

/** Ya salió o se descartó: el archivo guardado y su copia en memoria se van. */
function forgetFile(u: Unsent | undefined): void {
  if (!u?.media) return;
  queuedFiles.delete(u.clientId);
  uploadProgress.clear(u.clientId);
  if (u.media.stored) void dropOutboxFile(u.clientId);
}

/**
 * Después de recargar, los archivos en cola no tienen su copia local: se arman desde lo guardado en el navegador y la
 * burbuja se vuelve a pintar con la foto (o el audio) mientras espera.
 */
export async function restoreInboxPreviews(): Promise<void> {
  for (const u of unsentInbox.entries()) {
    if (!u.media?.stored || localPreviews.get(u.clientId)) continue;
    const f = await fileOf(u);
    if (!f || localPreviews.get(u.clientId) || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') continue;
    localPreviews.set(u.clientId, URL.createObjectURL(f), `inbox:${u.chatId}`, u.media.kind);
    const now = unsentInbox.get(u.clientId);
    if (now) pendingSends.emit({ type: 'add', threadId: now.chatId, message: tempFromUnsent(now) });
  }
}

/** Manda un archivo de la cola: el guardado en el navegador, por la misma ruta que uno mandado con red. */
async function sendQueuedFile(entry: Unsent): Promise<void> {
  const media = entry.media as UnsentMedia;
  const file = await fileOf(entry);
  if (!file) return unsentInbox.fail(entry.clientId, 'offline_file_lost');
  const kind = media.kind === 'voice' || media.kind === 'sticker' ? media.kind : undefined;
  try {
    const r = await sendOne(entry.via || entry.chatId, { file, name: media.name, caption: entry.body || undefined, mentions: entry.mentions, kind, duration: media.duration, replyTo: entry.replyToId ?? undefined, clientId: entry.clientId }, (p) => uploadProgress.set(entry.clientId, p));
    forgetFile(entry);
    const saved = r.messages.find((m) => m.meta?.cid === entry.clientId);
    localPreviews.settle(entry.clientId, saved ? `/api/inbox/media/${saved.id}` : undefined);
    unsentInbox.saved(entry.clientId, r.messages);
  } catch (err) {
    uploadProgress.clear(entry.clientId);
    // Se cortó la red mientras salía: vuelve a la cola, con el mismo clientId (el servidor no lo duplica).
    if (isOffline()) return unsentInbox.queue(entry.clientId);
    unsentInbox.fail(entry.clientId, (err as Error).message || 'send_failed');
  }
}

/** Lo que el composer manda a la cola: el texto como sale (menciones ya en "@<teléfono>"). */
export interface QueuedText {
  threadId: string;
  body: string;
  replyTo?: string | null;
  mentions?: string[];
  noPreview?: boolean;
  /** El de un envío que ya había empezado (se cortó la red a mitad): el mismo, así no se duplica. */
  clientId?: string;
}

/** Deja un texto en la cola de su chat (la burbuja aparece con el reloj) y, si hay red, la cola sigue. */
export function queueInboxText(input: QueuedText): string {
  const entry = unsentInbox.add(
    {
      chatId: input.threadId,
      body: input.body,
      replyToId: input.replyTo ?? null,
      ...(input.mentions?.length ? { mentions: input.mentions } : {}),
      ...(input.noPreview ? { noPreview: true } : {}),
      ...(input.clientId ? { clientId: input.clientId } : {}),
    },
    'queued',
  );
  if (!isOffline()) void inboxOutbox.flush();
  return entry.clientId;
}

/** ¿Hay algo de este chat esperando la red? Lo nuevo va detrás, para no adelantarse. */
export const hasQueued = (threadId: string): boolean => unsentInbox.queued(threadId).length > 0;

/**
 * Manda (o vuelve a mandar) un texto de la cola. Sin red queda en cola; con algo de su chat esperando antes que él,
 * también (sale detrás). Termina cuando se sabe cómo le fue.
 */
export function sendInboxUnsent(clientId: string, fromQueue = false): Promise<void> {
  const current = unsentInbox.get(clientId);
  if (!current) return Promise.resolve();
  const behind = !fromQueue && unsentInbox.queued(current.chatId).some((x) => x.clientId !== clientId);
  if (isOffline() || behind) {
    unsentInbox.queue(clientId);
    if (!isOffline()) void inboxOutbox.flush();
    return Promise.resolve();
  }
  const entry = unsentInbox.pending(clientId);
  if (!entry) return Promise.resolve();
  // Un archivo: `sendFile` ya pasa por la cola de su chat (no se anida: se trabaría).
  if (entry.media) return sendQueuedFile(entry);
  return inboxQueue(entry.chatId)(async () => {
    const r = await api<{ messages: MessageDto[] }>(`/api/inbox/threads/${entry.chatId}/messages`, {
      method: 'POST',
      json: {
        body: entry.body,
        clientId: entry.clientId,
        ...(entry.replyToId ? { replyTo: entry.replyToId } : {}),
        ...(entry.mentions?.length ? { mentions: entry.mentions } : {}),
        ...(entry.noPreview ? { linkPreview: false } : {}),
      },
      signal: withTimeout(undefined, 30_000),
    });
    if (r.ok && Array.isArray(r.data.messages)) return unsentInbox.saved(entry.clientId, r.data.messages);
    // Se cortó la red mientras salía: vuelve a la cola, con el mismo clientId.
    if (r.status === 0 && isOffline()) return unsentInbox.queue(entry.clientId);
    unsentInbox.fail(entry.clientId, r.data.error ?? 'send_failed');
  });
}

/** La cola de Inbox: la arranca InboxApp cuando sabe quién es la persona. */
export const inboxOutbox = offlineOutbox(unsentInbox, 'zs-outbox:inbox', (clientId) => sendInboxUnsent(clientId, true));

/** ¿Esta burbuja es de la cola (un texto o un archivo: esperando, saliendo o rechazado)? */
export const queuedText = (tempId: string) => (tempId.startsWith(TEMP_PREFIX) ? unsentInbox.get(tempId.slice(TEMP_PREFIX.length)) : undefined);

/** Reintentar algo de la cola que el servidor rechazó (la misma burbuja, otra vez con el reloj). */
export const retryInboxText = (tempId: string): void => void sendInboxUnsent(tempId.slice(TEMP_PREFIX.length));

/** Borrar algo de la cola antes de que salga, o que no salió (un archivo se lleva su copia guardada). */
export function discardInboxText(tempId: string): void {
  const clientId = tempId.slice(TEMP_PREFIX.length);
  const entry = unsentInbox.get(clientId);
  forgetFile(entry);
  if (entry?.media) localPreviews.release(clientId);
  unsentInbox.remove(clientId);
}
