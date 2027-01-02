/**
 * Inbox: mandar por el canal del chat (WhatsApp o Gmail), envíos programados
 * y el reflejo en Gmail de las acciones de la bandeja.
 */
import { getDb } from '../db';
import { ProviderError } from '../groups-provider';
import { deleteOwnedUploads } from '../uploads';
import { addMessage, applyThreadAction, sentWithClientId, claimScheduled, finishScheduled, getAccount, getMessageRow, getThreadRow, saveDraft, scheduledBcc, type AccountRow, type ScheduledRow, type ThreadAction, type ThreadRow } from './core';
import type { EmailUpload } from './gmail';
import { emailProvider, type EmailSendOpts } from './email-provider';
import { BLOCKED_SQL, readInboxMedia, scheduleNextPart, stopReplied } from './schedule';
import { sendWhatsappText, waProviderFor } from './whatsapp';
import { InboxError, LIMITS, type WaMessageMeta } from './types';
import { onceInFlight } from '../send-once';
import { applyWaMentionPicks } from '../wa-compose-mentions';
import { mentionSendOpts } from '../wa-mention-all';
import { captionMentions } from './wa-media';
import { wireMimetype, type MediaKind } from '../groups-media';
import { applyAutoReminder } from './auto-remind';
import type { ArchiveSource } from '../archive-events';
import { runWithSendOrigin } from '../send-origin';

async function deliver(account: AccountRow, thread: ThreadRow, text: string, clientId?: string, mentions: string[] = [], uploads: EmailUpload[] = [], email: EmailSendOpts = {}): Promise<void> {
  if (thread.channel === 'whatsapp') await sendWhatsappText(account, thread, text, { ...(clientId ? { clientId } : {}), ...(mentions.length ? { mentions } : {}) });
  else await emailProvider(account).sendReply(account, thread, text, uploads, email);
}

/**
 * El chat y su cuenta, los dos de la persona, en una sola ida a la base (en
 * vez de una consulta detrás de la otra). 404 si alguno no es suyo.
 */
export async function threadWithAccount(owner: string, threadId: string, clientId?: string): Promise<{ thread: ThreadRow; account: AccountRow; sent: boolean }> {
  const [thread, account, sent] = await Promise.all([
    getThreadRow(owner, threadId),
    getDb()
      .prepare(
        `SELECT a.* FROM inbox_accounts a
         WHERE a.owner_id = ? AND a.id = (SELECT t.account_id FROM inbox_threads t WHERE t.id = ? AND t.owner_id = ?)`,
      )
      .get(owner, threadId, owner) as Promise<AccountRow | undefined>,
    // Un reintento del mismo envío (mismo clientId): ¿ya está guardado? En la misma vuelta, sin esperar más.
    sentWithClientId(owner, threadId, clientId),
  ]);
  if (!account || account.id !== thread.account_id) throw new InboxError('not_found', 404);
  return { thread, account, sent: !!sent };
}

/**
 * Manda ya. Si lo mandado es el borrador guardado, el borrador se limpia. Un reintento con el mismo clientId no sale
 * dos veces. `email.receipts` (correo): confirmación de lectura de este correo, si la persona la cambió al escribirlo.
 * `keepDraft`: lo manda un borrador del equipo (lib/inbox/team-drafts.ts), no el campo de la dueña: su borrador queda.
 * Devuelve `autoReminder`: la hora del recordatorio que dejó un correo que pide respuesta (lib/inbox/auto-remind.ts).
 */
export async function sendToThread(
  owner: string,
  threadId: string,
  body: string,
  clientId?: string,
  uploads: EmailUpload[] = [],
  email: EmailSendOpts = {},
  opts: { keepDraft?: boolean } = {},
): Promise<{ autoReminder: string | null }> {
  const text = body.trim();
  // Un correo puede salir solo con adjuntos; un mensaje de WhatsApp necesita texto (los archivos van por su ruta).
  if (!text && !uploads.length) throw new InboxError('invalid_input', 400);
  if (text.length > LIMITS.message) throw new InboxError('too_long', 400);
  const { thread, account, sent } = await threadWithAccount(owner, threadId, clientId);
  if (uploads.length && thread.channel !== 'gmail') throw new InboxError('invalid_input', 400);
  if (!text && thread.channel !== 'gmail') throw new InboxError('invalid_input', 400);
  if (sent) return { autoReminder: null };
  // Dos pedidos iguales casi a la vez (en esta instancia): el segundo espera al primero en vez de mandar otro.
  await onceInFlight(
    clientId ? `inbox:${threadId}:${clientId}` : null,
    () => deliver(account, thread, text, clientId, [], uploads, email),
    async () => undefined,
  );
  if (!opts.keepDraft && thread.draft.trim()) await saveDraft(owner, threadId, '');
  return { autoReminder: await applyAutoReminder(account, thread, text) };
}

function mediaKindOf(mime: string): string {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'document';
}

/** El mensaje de WhatsApp que cita un programado ('' si no cita, o si el citado ya no está: sale sin la cita). */
async function replyExternalId(row: ScheduledRow): Promise<string> {
  if (!row.reply_to) return '';
  const q = await getMessageRow(row.owner_id, row.reply_to).catch(() => null);
  return q && q.thread_id === row.thread_id ? q.external_id : '';
}

/**
 * Un mensaje programado con archivo (WhatsApp): el archivo con el texto como
 * pie. Una nota de voz programada (media_kind 'voice') sale como nota de voz
 * de verdad (ptt: el servidor de WhatsApp la pasa a ogg/opus y le arma la
 * onda), sin pie, y queda guardada igual que una mandada en el momento.
 */
async function deliverMedia(account: AccountRow, thread: ThreadRow, row: ScheduledRow): Promise<void> {
  if (thread.channel !== 'whatsapp') throw new InboxError('media_unsupported', 400);
  if (account.status !== 'connected') throw new InboxError('not_connected', 409);
  const data = await readInboxMedia(row.media_url, row.owner_id);
  const voice = row.media_kind === 'voice';
  const mimetype = (row.media_type || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  const replyTo = await replyExternalId(row);
  // Menciones guardadas en el pie (grupos): "@Nombre" sale como "@<teléfono>" con la lista, como al mandar ya.
  const kind = mediaKindOf(row.media_type) as MediaKind;
  const out = !voice && thread.kind === 'group' && row.body ? applyWaMentionPicks(row.body, row.mentions) : { body: row.body, mentions: [] };
  const mentions = voice ? [] : captionMentions(out.mentions, out.body, thread.kind === 'group', kind);
  const caption = mentions.length ? out.body : row.body;
  let id: string;
  try {
    const provider = waProviderFor(account);
    id = (
      await provider.sendMedia(thread.external_id, {
        url: row.media_url.startsWith('https://') ? row.media_url : '',
        mimetype: voice ? mimetype : wireMimetype(row.media_type),
        filename: row.media_name || 'archivo',
        ...(voice ? { kind: 'voice' as const } : { caption: caption || undefined }),
        base64: data.toString('base64'),
        ...(replyTo ? { replyTo } : {}),
        ...mentionSendOpts(mentions, provider.caps),
      })
    ).id;
  } catch (err) {
    throw new InboxError(err instanceof ProviderError && err.code === 'not_connected' ? 'not_connected' : 'send_failed', 502);
  }
  if (voice) {
    const meta: WaMessageMeta = { mime: mimetype, size: data.length, ptt: true };
    if (Number(row.media_duration) > 0) meta.duration = Math.round(Number(row.media_duration));
    await addMessage(thread, {
      externalId: id || `local-${Date.now()}`,
      fromMe: true,
      body: '',
      mediaType: 'audio',
      mediaName: '',
      // Para volver a bajarla del servidor de WhatsApp y escucharla (lo guardado en Inbox se borra al salir).
      mediaRef: id ? JSON.stringify({ providerMessageId: id, chatId: thread.external_id, fromMe: true }) : '',
      meta: JSON.stringify(meta),
      kind: 'voice',
      replyTo,
      status: 'sent',
    });
    return;
  }
  await addMessage(thread, {
    externalId: id || `local-${Date.now()}`,
    fromMe: true,
    body: caption,
    mediaType: kind,
    mediaName: row.media_name,
    // Como un pie mandado en el momento: el hilo muestra "@Nombre".
    ...(mentions.length ? { meta: JSON.stringify({ mentions } satisfies WaMessageMeta) } : {}),
    replyTo,
    status: 'sent',
  });
}

/**
 * Manda un programado reclamado (compare-and-set): si otra corrida ya lo tomó,
 * no hace nada. Un error queda en el programado para reintentarlo a mano. Si
 * es parte de una secuencia, deja lista la hora de la siguiente. Devuelve la
 * siguiente parte pendiente (para que el cron la mande enseguida si la espera
 * es corta).
 */
export async function sendScheduled(id: string, now = new Date(), force = false): Promise<'sent' | 'failed' | 'skipped'> {
  return (await sendScheduledPart(id, now, force)).result;
}

async function sendScheduledPart(id: string, now: Date, force: boolean): Promise<{ result: 'sent' | 'failed' | 'skipped'; next: ScheduledRow | null }> {
  const row = await claimScheduled(id, now, force);
  if (!row) return { result: 'skipped', next: null };
  try {
    const thread = await getThreadRow(row.owner_id, row.thread_id);
    // "Cancelar si responde": contestó desde que se programó. "Enviar ya" (force) lo manda igual: lo pidió la persona.
    if (!force && row.stop_on_reply_since && thread.last_inbound_at && thread.last_inbound_at > row.stop_on_reply_since) {
      await getDb().prepare("UPDATE inbox_scheduled SET status = 'cancelled', error = 'replied', claimed_until = NULL, updated_at = ? WHERE id = ? AND status = 'sending'").run(now.toISOString(), row.id);
      if (row.media_url) await deleteOwnedUploads({ userId: row.owner_id }, [row.media_url], { folder: 'inbox' }).catch(() => undefined);
      // Lo que falta de la secuencia tampoco sale.
      await stopReplied(now, { threadId: row.thread_id });
      return { result: 'skipped', next: null };
    }
    const account = await getAccount(row.owner_id, thread.account_id);
    if (row.media_url) await deliverMedia(account, thread, row);
    else {
      // Menciones guardadas: "@Nombre" sale como "@<teléfono>" con la lista, igual que al mandar en el momento.
      const out = thread.channel === 'whatsapp' && thread.kind === 'group' ? applyWaMentionPicks(row.body, row.mentions) : { body: row.body, mentions: [] };
      // Correo: a quien se eligió al programarlo (solo a quien escribió, o a todos).
      const bcc = scheduledBcc(row.reply_bcc);
      await deliver(account, thread, out.body, undefined, out.mentions, [], { ...(Number(row.reply_all ?? 1) === 0 ? { replyAll: false } : {}), ...(bcc.length ? { toBcc: bcc } : {}), ...(row.reply_from ? { from: row.reply_from } : {}) });
      // Un correo programado que pide respuesta también deja su recordatorio (desde la hora en que salió).
      await applyAutoReminder(account, thread, out.body, now);
    }
    await finishScheduled(id, true);
    if (row.media_url) await deleteOwnedUploads({ userId: row.owner_id }, [row.media_url], { folder: 'inbox' });
    return { result: 'sent', next: await scheduleNextPart(row, now) };
  } catch (err) {
    await finishScheduled(id, false, err instanceof InboxError ? err.code : 'send_failed');
    return { result: 'failed', next: null };
  }
}

/** Esperas de hasta esto se cumplen en la misma corrida (los mensajes salen seguidos, como escritos a mano). */
const INLINE_WAIT_MS = 20_000;

/**
 * Manda una parte y, mientras la siguiente de su secuencia tenga una espera
 * corta y quede tiempo, la siguiente también (en orden, una por vez).
 */
async function sendChain(id: string, now: Date, deadline: number, out: { sent: number; failed: number }, force = false): Promise<void> {
  // El reloj de la corrida (los tests pasan otra hora): las esperas se miden con él.
  const skew = now.getTime() - Date.now();
  const clock = () => new Date(Date.now() + skew);
  let cur: string | null = id;
  let first = true;
  while (cur) {
    const r = await sendScheduledPart(cur, clock(), first && force);
    first = false;
    if (r.result === 'sent') out.sent++;
    else if (r.result === 'failed') out.failed++;
    const next = r.next;
    if (!next) return;
    const due = Date.parse(next.send_at);
    let wait = due - clock().getTime();
    if (wait > INLINE_WAIT_MS || Date.now() + Math.max(wait, 0) + 5_000 > deadline) return;
    // setTimeout puede volver unos ms antes según Date.now() (los timers usan el reloj monótono de libuv, en
    // ms enteros, y Date.now() el de pared): se espera hasta la hora, si no la parte siguiente no se toma
    // (send_at > ahora) y la secuencia se corta hasta la próxima corrida.
    while (wait > 0 && Date.now() < deadline) {
      await new Promise((res) => setTimeout(res, wait));
      wait = due - clock().getTime();
    }
    cur = next.id;
  }
}

/** "Enviar ya" de una secuencia: su primera parte sin mandar sale ahora y las siguientes siguen con sus esperas. */
export async function sendScheduledNow(id: string, now = new Date(), deadline = Date.now() + 45_000): Promise<{ sent: number; failed: number }> {
  return runWithSendOrigin({ via: 'scheduled' }, () => sendScheduledNowInner(id, now, deadline));
}

async function sendScheduledNowInner(id: string, now: Date, deadline: number): Promise<{ sent: number; failed: number }> {
  const out = { sent: 0, failed: 0 };
  await sendChain(id, now, deadline, out, true);
  return out;
}

/** Programados que vencieron: se mandan (los muy atrasados quedan como "no salió" para decidir a mano). */
export async function sendDueScheduled(now = new Date(), deadline = Date.now() + 30_000): Promise<{ sent: number; failed: number; missed: number }> {
  // Lo que sale de acá avisa como "scheduled" a los webhooks de enviado (lib/send-origin.ts).
  return runWithSendOrigin({ via: 'scheduled' }, () => sendDueScheduledInner(now, deadline));
}

async function sendDueScheduledInner(now: Date, deadline: number): Promise<{ sent: number; failed: number; missed: number }> {
  const db = getDb();
  const nowS = now.toISOString();
  const out = { sent: 0, failed: 0, missed: 0 };
  // Un envío que se cortó a mitad no se reintenta solo: puede haber salido.
  await db
    .prepare("UPDATE inbox_scheduled SET status = 'failed', error = 'interrupted', claimed_until = NULL WHERE status = 'sending' AND claimed_until < ?")
    .run(nowS);
  // Muy atrasado: no sale solo. Las partes que esperan a una anterior no cuentan (salen cuando salga esa).
  const late = new Date(now.getTime() - 12 * 3600_000).toISOString();
  const missed = await db.prepare(`UPDATE inbox_scheduled AS s SET status = 'missed', updated_at = ? WHERE s.status = 'pending' AND s.send_at < ? AND NOT ${BLOCKED_SQL}`).run(nowS, late);
  out.missed = missed.changes;
  // Los que piden cancelarse si responden y ya respondieron: fuera antes de mandar nada (también los que no vencen).
  await stopReplied(now).catch(() => 0);
  const due = (await db
    // Los de un chat sacado de Inbox esperan: si lo recuperan a tiempo salen; si no, quedan como no enviados.
    .prepare(
      `SELECT s.id FROM inbox_scheduled s WHERE s.status = 'pending' AND s.send_at <= ? AND NOT ${BLOCKED_SQL}
         AND NOT EXISTS (SELECT 1 FROM inbox_threads rt WHERE rt.id = s.thread_id AND rt.removed_at IS NOT NULL) ORDER BY s.send_at, s.seq LIMIT 50`,
    )
    .all(nowS)) as Array<{ id: string }>;
  for (const d of due) {
    if (Date.now() > deadline) break;
    await sendChain(d.id, now, deadline, out);
  }
  return out;
}

const GMAIL_LABELS: Partial<Record<ThreadAction['action'], { add?: string[]; remove?: string[] }>> = {
  done: { remove: ['INBOX', 'UNREAD'] },
  undone: { add: ['INBOX'] },
  read: { remove: ['UNREAD'] },
  seen: { remove: ['UNREAD'] },
  unread: { add: ['UNREAD'] },
};

/** Aplica la acción y, en los hilos de Gmail, la refleja en Gmail. */
export async function threadAction(owner: string, ids: string[], action: ThreadAction, source: ArchiveSource = 'app'): Promise<string[]> {
  const changed = await applyThreadAction(owner, ids, action, undefined, source);
  const labels = GMAIL_LABELS[action.action];
  if (!labels || !changed.length) return changed;
  const marks = changed.map(() => '?').join(',');
  const rows = (await getDb()
    .prepare(`SELECT t.external_id, a.* FROM inbox_threads t JOIN inbox_accounts a ON a.id = t.account_id WHERE t.owner_id = ? AND t.channel = 'gmail' AND t.id IN (${marks})`)
    .all(owner, ...changed)) as Array<AccountRow & { external_id: string }>;
  for (const r of rows.slice(0, 50)) {
    await emailProvider(r).pushLabels(r, r.external_id, labels).catch(() => null);
  }
  return changed;
}
