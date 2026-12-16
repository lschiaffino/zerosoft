/**
 * Inbox: borradores automáticos (como Auto Drafts de Superhuman). Con la opción prendida en una cuenta de correo
 * (Ajustes › Cuentas, `inbox_accounts.auto_drafts`), un correo que llega y pide respuesta (una pregunta o un pedido
 * como "avisame", lib/inbox/auto-remind.ts) queda con un borrador de respuesta escrito por la IA en el hilo, con la voz
 * de la persona (el mismo pedido que "Borrador con IA" del campo de escribir). Nunca se manda solo: queda en el campo
 * de escribir del hilo hasta que la persona lo revisa y lo envía, lo cambia o lo borra.
 *
 * - Lo corre el cron de Inbox (lib/inbox/cron.ts), en tandas chicas y con tope por persona.
 * - Solo correos de los últimos días, de alguien (no avisos de una lista con baja), en hilos que siguen en la bandeja
 *   y sin borrador: nunca pisa lo que la persona escribió.
 * - Cada correo se mira una vez: el hilo guarda a qué mensaje ya se le hizo borrador (`auto_draft_msg`), que también
 *   es la traba (compare-and-set) para que dos corridas del cron no lo hagan dos veces. Si llega otro correo, se mira
 *   ese.
 * - Si la IA falla o no está configurada, no pasa nada (el hilo queda como estaba).
 */
import { getDb } from '../db';
import { asksForReply } from './auto-remind';
import { unsubOfMeta } from './unsubscribe-header';

export const AUTO_DRAFT_LIMITS = {
  /** Hilos por corrida del cron, entre todas las personas. */
  batch: 8,
  /** Hilos por persona por corrida. */
  perOwner: 3,
  /** Solo correos de los últimos días (lo viejo no necesita un borrador nuevo). */
  maxAgeMs: 3 * 86_400_000,
} as const;

/** Escribe el borrador de un hilo (por defecto, la IA de Inbox). Devuelve el texto o '' si no hay nada que decir. */
export type AutoDraftWriter = (owner: string, threadId: string) => Promise<string>;

async function defaultWriter(owner: string, threadId: string): Promise<string> {
  const { inboxAiState, inboxAiText } = await import('./ai');
  if (inboxAiState() !== 'ready') return '';
  return inboxAiText(owner, { action: 'draft', threadId });
}

interface Candidate {
  id: string;
  owner_id: string;
  msg_id: string;
  body: string;
  meta: string | null;
}

/** Los hilos que esperan un borrador automático, más nuevos primero. */
async function candidates(now: Date): Promise<Candidate[]> {
  const since = new Date(now.getTime() - AUTO_DRAFT_LIMITS.maxAgeMs).toISOString();
  return (await getDb()
    .prepare(
      `SELECT t.id, t.owner_id, m.id AS msg_id, m.body, m.meta
       FROM inbox_accounts a
       JOIN inbox_threads t ON t.account_id = a.id
       JOIN inbox_messages m ON m.id = (SELECT x.id FROM inbox_messages x WHERE x.thread_id = t.id AND x.hidden_at IS NULL ORDER BY x.sent_at DESC LIMIT 1)
       WHERE a.kind = 'gmail' AND a.auto_drafts = 1 AND t.channel = 'gmail'
         AND t.removed_at IS NULL AND t.done_at IS NULL AND t.archived_at IS NULL
         AND t.last_from_me = 0 AND t.draft = '' AND t.last_inbound_at >= ?
         AND m.from_me = 0 AND COALESCE(t.auto_draft_msg, '') <> m.id
       ORDER BY t.last_inbound_at DESC LIMIT ?`,
    )
    .all(since, AUTO_DRAFT_LIMITS.batch * 4)) as unknown as Candidate[];
}

/**
 * Una corrida: borradores para los correos nuevos que piden respuesta. Devuelve cuántos dejó, cuántos salteó (no
 * piden respuesta, son de una lista o la IA no tuvo nada) y cuántos fallaron.
 */
export async function runAutoDrafts(
  now = new Date(),
  deadline = Date.now() + 20_000,
  write: AutoDraftWriter = defaultWriter,
): Promise<{ drafted: number; skipped: number; failed: number }> {
  const out = { drafted: 0, skipped: 0, failed: 0 };
  const db = getDb();
  const rows = await candidates(now);
  const perOwner = new Map<string, number>();
  let done = 0;
  for (const r of rows) {
    if (done >= AUTO_DRAFT_LIMITS.batch || Date.now() > deadline) break;
    const n = perOwner.get(r.owner_id) ?? 0;
    if (n >= AUTO_DRAFT_LIMITS.perOwner) continue;
    // La traba: este mensaje se mira una sola vez, aunque dos corridas lo encuentren a la vez.
    const claim = await db
      .prepare("UPDATE inbox_threads SET auto_draft_msg = ? WHERE id = ? AND COALESCE(auto_draft_msg, '') <> ?")
      .run(r.msg_id, r.id, r.msg_id);
    if (claim.changes === 0) continue;
    // Avisos de una lista (con baja) o un correo que no pide nada: sin borrador.
    if (unsubOfMeta(r.meta) || !asksForReply(r.body)) {
      out.skipped++;
      continue;
    }
    perOwner.set(r.owner_id, n + 1);
    done++;
    try {
      const text = (await write(r.owner_id, r.id)).trim();
      if (!text) {
        out.skipped++;
        continue;
      }
      // Solo si la persona no escribió nada mientras tanto ni contestó.
      const saved = await db
        .prepare("UPDATE inbox_threads SET draft = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND draft = '' AND last_from_me = 0 AND removed_at IS NULL")
        .run(text.slice(0, 20_000), new Date().toISOString(), r.id, r.owner_id);
      if (saved.changes) out.drafted++;
      else out.skipped++;
    } catch {
      out.failed++;
    }
  }
  return out;
}

/** Prende o apaga los borradores automáticos de una cuenta de correo de la persona. */
export async function setAccountAutoDrafts(owner: string, id: string, on: boolean): Promise<boolean> {
  const r = await getDb()
    .prepare("UPDATE inbox_accounts SET auto_drafts = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND kind = 'gmail'")
    .run(on ? 1 : 0, new Date().toISOString(), id, owner);
  return r.changes > 0;
}
