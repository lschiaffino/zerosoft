/**
 * Inbox: recordatorios automáticos (como Auto Reminders de Superhuman). Con la opción prendida en una cuenta de correo
 * (Ajustes › Cuentas, `inbox_accounts.auto_remind_days`), un correo mandado desde Inbox que pide respuesta (una
 * pregunta, o un pedido como "avisame" o "let me know") deja el hilo con "Recordame si no contesta" a esos días. Si
 * contestan antes, el recordatorio se borra solo (lib/inbox/cron.ts), igual que uno puesto a mano con F.
 *
 * Nunca pisa un recordatorio que ya estaba: si la persona eligió otra fecha, queda la suya.
 */
import { getDb } from '../db';
import type { AccountRow, ThreadRow } from './core';

/** Pedidos que esperan respuesta sin signo de pregunta (en, es, pt). En minúsculas y sin acentos. */
const ASKS = [
  'let me know',
  'please confirm',
  'please send',
  'please reply',
  'please advise',
  'get back to me',
  'looking forward to hearing',
  'look forward to hearing',
  'waiting for your',
  'awaiting your',
  'avisame',
  'avisa ',
  'avisanos',
  'me avisas',
  'nos avisas',
  'confirmame',
  'me confirmas',
  'nos confirmas',
  'quedo atento',
  'quedo atenta',
  'quedamos atentos',
  'quedo a la espera',
  'espero tu respuesta',
  'espero su respuesta',
  'espero tus comentarios',
  'aguardo tu',
  'aguardo su',
  'aguardo sua',
  'aguardo seu',
  'aguardo retorno',
  'fico no aguardo',
  'fico aguardando',
  'me avise',
  'nos avise',
  'me confirme',
  'pode confirmar',
  'por favor confirme',
  'por favor confirma',
];

/** Lo que escribió la persona, sin la parte citada ("> ..." y desde "El ... escribió:"). */
function ownText(body: string): string {
  const out: string[] = [];
  for (const l of body.split('\n')) {
    if (/^\s*>/.test(l)) continue;
    if (/^(On|El|Em) .{4,200}(wrote|escribió|escreveu):\s*$/.test(l.trim())) break;
    out.push(l);
  }
  return out.join('\n');
}

/** ¿El correo pide respuesta? Una pregunta (fuera de los links) o un pedido de la lista. */
export function asksForReply(body: string): boolean {
  const text = ownText(body)
    // Los links (con "?" de parámetros) no son preguntas.
    .replace(/\bhttps?:\/\/\S+/gi, ' ')
    .replace(/\bwww\.\S+/gi, ' ');
  if (/[?¿]/.test(text)) return true;
  const plain = ` ${text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')} `;
  return ASKS.some((a) => plain.includes(a));
}

/** La hora del recordatorio: dentro de `days` días, a la misma hora. */
export function autoRemindAt(now: Date, days: number): string {
  return new Date(now.getTime() + days * 86_400_000).toISOString();
}

/**
 * Después de mandar un correo: si la cuenta tiene recordatorios automáticos, el texto pide respuesta y el hilo no
 * tiene ya un recordatorio, lo deja puesto. Devuelve la hora puesta, o null. Un error acá no rompe el envío (ya salió).
 */
export async function applyAutoReminder(
  account: Pick<AccountRow, 'kind' | 'auto_remind_days'>,
  thread: Pick<ThreadRow, 'id' | 'owner_id' | 'channel'>,
  body: string,
  now = new Date(),
): Promise<string | null> {
  const days = Number(account.auto_remind_days ?? 0);
  if (account.kind !== 'gmail' || thread.channel !== 'gmail' || !(days > 0) || !asksForReply(body)) return null;
  const at = autoRemindAt(now, days);
  try {
    // Solo si no había uno: compare-and-set sobre follow_up_at, así un recordatorio elegido a mano queda.
    const r = await getDb()
      .prepare('UPDATE inbox_threads SET follow_up_at = ?, follow_up_since = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND follow_up_at IS NULL')
      .run(at, now.toISOString(), now.toISOString(), thread.id, thread.owner_id);
    return r.changes ? at : null;
  } catch {
    return null;
  }
}
