/**
 * Inbox: papelera y spam de correo, como # y ! de Superhuman. Server-only.
 *
 * Mandar un hilo de correo a la papelera o reportarlo como spam lo mueve ahí en Gmail u Outlook (mejor esfuerzo, como
 * Hecho) y lo saca de Inbox igual que "Sacar de Inbox" (lib/inbox/removed.ts): espera 30 días en Sacados de Inbox,
 * con `email_bin` diciendo a dónde fue. Recuperarlo (Deshacer o Sacados de Inbox) lo devuelve en el proveedor: fuera
 * de la papelera o del spam y, si no estaba en Hecho, a la bandeja. Si después llega una respuesta y el proveedor la
 * pone en la bandeja, el hilo vuelve solo (applyGmailThread). Los chats de WhatsApp no tienen papelera: se ignoran.
 */
import { getDb } from '../db';
import { emailProvider } from './email-provider';
import type { AccountRow } from './core';

export type EmailBin = 'trash' | 'spam';
export const EMAIL_BINS: readonly EmailBin[] = ['trash', 'spam'];

const MAX_IDS = 500;
/** Cuántos hilos se mueven en el proveedor por pedido (el resto queda fuera de Inbox igual). */
const MAX_PROVIDER = 50;

function clean(list: string[]): string[] {
  return [...new Set(list.filter((x) => typeof x === 'string' && x))].slice(0, MAX_IDS);
}

const marks = (n: number) => Array.from({ length: n }, () => '?').join(',');

type BinRow = { id: string; external_id: string; account_id: string; done_at: string | null; email_bin: EmailBin };

async function accountsOf(owner: string, rows: BinRow[]): Promise<Map<string, AccountRow>> {
  const ids = [...new Set(rows.map((r) => r.account_id))];
  if (!ids.length) return new Map();
  const accs = (await getDb()
    .prepare(`SELECT * FROM inbox_accounts WHERE owner_id = ? AND id IN (${marks(ids.length)})`)
    .all(owner, ...ids)) as unknown as AccountRow[];
  return new Map(accs.map((a) => [a.id, a]));
}

/**
 * Manda hilos de correo de la persona a la papelera o al spam: salen de Inbox ya (compare-and-set: solo los que
 * estaban adentro) y se mueven en el proveedor. Devuelve los ids que salieron.
 */
export async function binEmailThreads(owner: string, list: string[], bin: EmailBin, now = new Date()): Promise<string[]> {
  const asked = clean(list);
  if (!asked.length) return [];
  const at = now.toISOString();
  const rows = (await getDb()
    .prepare(
      `UPDATE inbox_threads SET removed_at = ?, email_bin = ?, updated_at = ?
       WHERE owner_id = ? AND channel = 'gmail' AND removed_at IS NULL AND id IN (${marks(asked.length)})
       RETURNING id, external_id, account_id, done_at, email_bin`,
    )
    .all(at, bin, at, owner, ...asked)) as unknown as BinRow[];
  const accs = await accountsOf(owner, rows);
  for (const r of rows.slice(0, MAX_PROVIDER)) {
    const a = accs.get(r.account_id);
    if (a) await emailProvider(a).moveToBin(a, r.external_id, bin, { back: false }).catch(() => null);
  }
  return rows.map((r) => r.id);
}

/**
 * Después de recuperar hilos (restoreThreads): los que habían ido a la papelera o al spam salen de ahí en el
 * proveedor, a la bandeja si no estaban en Hecho. Devuelve los ids que el proveedor tenía que devolver.
 */
export async function unbinRestored(owner: string, list: string[]): Promise<string[]> {
  const asked = clean(list);
  if (!asked.length) return [];
  // RETURNING da el valor nuevo (NULL): a dónde había ido se lee antes, y se limpia con compare-and-set.
  const found = (await getDb()
    .prepare(
      `SELECT id, external_id, account_id, done_at, email_bin FROM inbox_threads
       WHERE owner_id = ? AND removed_at IS NULL AND email_bin IN ('trash', 'spam') AND id IN (${marks(asked.length)})`,
    )
    .all(owner, ...asked)) as unknown as BinRow[];
  const rows: BinRow[] = [];
  for (const r of found) {
    const hit = await getDb().prepare('UPDATE inbox_threads SET email_bin = NULL WHERE id = ? AND email_bin = ? AND removed_at IS NULL RETURNING id').all(r.id, r.email_bin);
    if (hit.length) rows.push(r);
  }
  const accs = await accountsOf(owner, rows);
  for (const r of rows.slice(0, MAX_PROVIDER)) {
    const a = accs.get(r.account_id);
    if (a) await emailProvider(a).moveToBin(a, r.external_id, r.email_bin, { back: true, toInbox: !r.done_at }).catch(() => null);
  }
  return rows.map((r) => r.id);
}

/**
 * Sincronización: el proveedor volvió a poner el hilo en la bandeja (una respuesta nueva, o se lo sacó de la papelera
 * desde Gmail u Outlook). Si había salido por papelera o spam, vuelve a Inbox. Devuelve si volvió.
 */
export async function backFromBin(threadId: string): Promise<boolean> {
  const r = await getDb()
    .prepare('UPDATE inbox_threads SET removed_at = NULL, email_bin = NULL WHERE id = ? AND email_bin IS NOT NULL AND removed_at IS NOT NULL RETURNING id')
    .all(threadId);
  return r.length > 0;
}

/** ¿Algún mensaje está en la bandeja y no en la papelera ni en spam (etiquetas de Gmail)? */
export function inInboxNow(labelSets: string[][]): boolean {
  return labelSets.some((l) => l.includes('INBOX') && !l.includes('TRASH') && !l.includes('SPAM'));
}
