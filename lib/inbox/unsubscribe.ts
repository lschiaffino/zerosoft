/**
 * Inbox: darse de baja de un boletín o una lista en un clic, como Gmail y Superhuman. Lee lo que el correo guardó de
 * List-Unsubscribe (lib/inbox/unsubscribe-header.ts) y usa, en este orden:
 *
 * - la baja en un clic (RFC 8058): un POST "List-Unsubscribe=One-Click" al link https, desde el servidor, sin
 *   cookies ni nada de la persona, y solo a hosts públicos (lib/safe-fetch.ts). Si falla y hay mailto, por correo;
 * - por correo: un correo desde la cuenta del hilo a la dirección de la baja, con el asunto que pida (o
 *   "unsubscribe"). Sale sin confirmación de lectura y el hilo de ese correo queda en Hecho;
 * - el link: lo abre el navegador (el remitente pide confirmar en su página) y acá solo se anota.
 *
 * Queda anotado en el meta del correo (`unsub.at`): el hilo muestra "Baja pedida" en vez del botón. Server-only.
 */
import { getDb } from '../db';
import { safeFetch } from '../safe-fetch';
import { getAccount, getMessageRow, getThreadRow, nowIso } from './core';
import { emailProvider } from './email-provider';
import { InboxError } from './types';
import { unsubMethod, unsubOfMeta, type UnsubMethod } from './unsubscribe-header';

const fakeUnsubs: Array<{ method: UnsubMethod; target: string }> = ((globalThis as unknown as { __inboxUnsubFake?: typeof fakeUnsubs }).__inboxUnsubFake ??= []);

/** Las bajas en un clic de la cuenta de prueba (tests): no salen a la red. */
export function fakeUnsubscribes(): ReadonlyArray<(typeof fakeUnsubs)[number]> {
  return fakeUnsubs;
}

/** El POST de RFC 8058. true si el remitente lo aceptó (2xx, o una redirección a su página de confirmación). */
async function oneClick(url: string): Promise<boolean> {
  try {
    const res = await safeFetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'zerosoft-inbox' }, body: 'List-Unsubscribe=One-Click' }, 10_000);
    await res.body?.cancel().catch(() => {});
    return res.status >= 200 && res.status < 400;
  } catch {
    return false;
  }
}

/**
 * Pide la baja de la lista del correo `messageId` de la dueña. Devuelve la forma usada y cuándo. Errores:
 * not_found (no es suyo), invalid_input (no es un correo recibido o no dice cómo darse de baja), not_connected,
 * unsubscribe_failed (el remitente no respondió y no había otra forma).
 */
export async function unsubscribeFromList(owner: string, messageId: string): Promise<{ method: UnsubMethod; at: string }> {
  const msg = await getMessageRow(owner, messageId);
  const thread = await getThreadRow(owner, msg.thread_id);
  if (thread.channel !== 'gmail' || msg.from_me) throw new InboxError('invalid_input', 400);
  const info = unsubOfMeta(msg.meta);
  let method = unsubMethod(info);
  if (!info || !method) throw new InboxError('invalid_input', 400);
  const account = await getAccount(owner, thread.account_id);
  if (account.status !== 'connected') throw new InboxError('not_connected', 409);
  const fake = account.provider === 'fake';

  if (method === 'oneclick') {
    const ok = fake ? (fakeUnsubs.push({ method, target: info.url! }), true) : await oneClick(info.url!);
    if (!ok) {
      if (!info.mailto) throw new InboxError('unsubscribe_failed', 502);
      method = 'mailto';
    }
  }
  if (method === 'mailto' && info.mailto) {
    const { to, subject, body } = info.mailto;
    const sent = await emailProvider(account).compose(account, { to, subject: subject || 'unsubscribe', text: body || 'unsubscribe', receipts: false });
    // El correo de la baja no es una conversación para seguir: queda en Hecho.
    await getDb().prepare('UPDATE inbox_threads SET done_at = COALESCE(done_at, ?) WHERE id = ? AND owner_id = ?').run(nowIso(), sent.id, owner);
  }
  const at = nowIso();
  await getDb()
    .prepare("UPDATE inbox_messages SET meta = json_set(meta, '$.unsub.at', ?) WHERE id = ? AND owner_id = ? AND json_valid(meta)")
    .run(at, msg.id, owner);
  return { method, at };
}
