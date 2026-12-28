/**
 * Inbox: el resumen del día con IA (lib/wa-day-digest.ts). Entran los chats de WhatsApp de la persona con mensajes de
 * hoy (solo sus filas: owner_id en cada consulta), los de actividad más reciente primero y uno por chat aunque esté en
 * varias cuentas. Cada chat se lee como en la pestaña IA (inboxInsightMessages: sin borrados ni avisos del sistema).
 * Mismo proveedor que la pestaña (OpenRouter y después el Gateway); INBOX_FAKE=1 (e2e) responde con el modelo falso y
 * la cookie inbox_ai_fake=off se comporta como sin IA. Nada se guarda. Server-only.
 */
import { assertAiQuota } from '../ai';
import { getDb } from '../db';
import { mapError } from './ai';
import { inboxFakeAllowed } from './gmail';
import { askModels, inboxAiTabState, inboxInsightMessages } from './insights';
import { threadWithSiblings } from './same-chat';
import { InboxError } from './types';
import { DIGEST_MAX_CHATS, cleanDigest, digestInstructions, digestPrompt, digestSchema, fakeDigest, fitDigest, type DayDigest, type DigestInput, type DigestOutput } from '../wa-day-digest';

/** Los chats de WhatsApp de `owner` con mensajes desde `since`: cuántos son y (hasta `limit`) los más recientes. */
export async function inboxActiveChats(owner: string, since: Date, limit: number): Promise<{ total: number; ids: string[] }> {
  const where = "owner_id = ? AND removed_at IS NULL AND channel = 'whatsapp' AND last_message_at IS NOT NULL AND last_message_at >= ?";
  const args = [owner, since.toISOString()];
  const db = getDb();
  const count = (await db.prepare(`SELECT COUNT(*) AS n FROM inbox_threads WHERE ${where}`).get(...args)) as { n: number } | undefined;
  const rows = limit > 0 ? ((await db.prepare(`SELECT id FROM inbox_threads WHERE ${where} ORDER BY last_message_at DESC, id LIMIT ${Math.floor(limit)}`).all(...args)) as Array<{ id: string }>) : [];
  return { total: Number(count?.n ?? 0), ids: rows.map((r) => r.id) };
}

/** El resumen del día de Inbox de `owner`: sus chats de WhatsApp de hoy (desde `since`). */
export async function inboxDayDigest(owner: string, since: Date, locale = 'en'): Promise<DayDigest> {
  // La IA primero: apagada, no se lee nada.
  const state = await inboxAiTabState();
  if (state === 'off') throw new InboxError('ai_disabled', 503);
  if (state === 'not_configured') throw new InboxError('ai_not_configured', 503);
  const active = await inboxActiveChats(owner, since, DIGEST_MAX_CHATS * 3);
  const from = since.toISOString();
  const seen = new Set<string>();
  const inputs: DigestInput[] = [];
  for (const id of active.ids) {
    if (inputs.length >= DIGEST_MAX_CHATS) break;
    if (seen.has(id)) continue;
    // El mismo chat en otras cuentas de WhatsApp: una sola vez (la conversación ya junta sus mensajes).
    seen.add(id);
    for (const same of await threadWithSiblings(owner, id).catch(() => [])) seen.add(same.id);
    const read = await inboxInsightMessages(owner, id, { kind: 'days', days: 1 }).catch(() => null);
    const today = read?.messages.filter((m) => m.at >= from) ?? [];
    if (read && today.length) inputs.push({ id, name: read.name, group: read.group, messages: today });
  }
  const chats = fitDigest(inputs);
  if (!chats.length) throw new InboxError('no_messages', 400);
  let out: DigestOutput;
  if (inboxFakeAllowed()) {
    try {
      await assertAiQuota(owner);
    } catch (err) {
      throw mapError(err);
    }
    out = fakeDigest(chats);
  } else {
    out = await askModels(owner, 'inbox_day_digest', digestInstructions(locale), digestPrompt(chats), digestSchema, 2500);
  }
  return cleanDigest(out, chats, active.total);
}
