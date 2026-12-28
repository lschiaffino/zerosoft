/**
 * Lines: el resumen del día con IA (lib/wa-day-digest.ts). Entran los chats con mensajes de hoy que quien mira ve (el
 * acceso de Lines en la misma consulta: línea, etiqueta, asignación; sin los ocultos), los de actividad más reciente
 * primero y uno por chat aunque esté en varias líneas. Cada chat se lee como en la pestaña IA (linesInsightMessages:
 * sin notas internas ni borrados, con los teléfonos ocultos si quien mira no los ve). Nada se guarda. Server-only.
 */
import { AiError } from './ai';
import { getDb } from './db';
import { GroupsError, getChatRow } from './groups';
import { chatAccessSql, type GroupsViewer } from './groups-access';
import { groupsObject } from './groups-ai';
import { linesAiState, linesInsightMessages } from './groups-insights';
import { sameChatIds } from './groups-same-chat';
import { DIGEST_MAX_CHATS, cleanDigest, digestInstructions, digestPrompt, digestSchema, fakeDigest, fitDigest, type DayDigest, type DigestInput } from './wa-day-digest';

/** Los chats de Lines con mensajes desde `since` que quien mira ve: cuántos son y (hasta `limit`) los más recientes. */
export async function linesActiveChats(viewer: GroupsViewer, since: Date, limit: number): Promise<{ total: number; ids: string[] }> {
  const access = chatAccessSql(viewer, 'c');
  const where = ['c.user_id = ?', 'c.hidden_at IS NULL', 'c.last_message_at IS NOT NULL', 'c.last_message_at >= ?', ...(access ? [access.sql] : [])].join(' AND ');
  const args = [viewer.ws, since.toISOString(), ...(access?.args ?? [])];
  const db = getDb();
  const count = (await db.prepare(`SELECT COUNT(*) AS n FROM groups_chats c WHERE ${where}`).get(...args)) as { n: number } | undefined;
  const rows =
    limit > 0 ? ((await db.prepare(`SELECT c.id FROM groups_chats c WHERE ${where} ORDER BY c.last_message_at DESC, c.id LIMIT ${Math.floor(limit)}`).all(...args)) as Array<{ id: string }>) : [];
  return { total: Number(count?.n ?? 0), ids: rows.map((r) => r.id) };
}

/** El resumen del día de Lines de quien mira: sus chats de hoy (desde `since`), con lo que ve. */
export async function linesDayDigest(viewer: GroupsViewer, since: Date, locale = 'en'): Promise<DayDigest> {
  // La IA primero: apagada, no se lee nada.
  const state = await linesAiState();
  if (state === 'off') throw new AiError('ai_disabled');
  if (state === 'not_configured') throw new GroupsError('ai_not_configured', 503);
  const active = await linesActiveChats(viewer, since, DIGEST_MAX_CHATS * 3);
  const from = since.toISOString();
  const seen = new Set<string>();
  const inputs: DigestInput[] = [];
  for (const id of active.ids) {
    if (inputs.length >= DIGEST_MAX_CHATS) break;
    if (seen.has(id)) continue;
    const chat = await getChatRow(viewer.ws, id);
    if (!chat) continue;
    // El mismo chat en otras líneas que quien mira ve: una sola vez (la conversación ya junta sus mensajes).
    for (const same of await sameChatIds(viewer.ws, viewer, chat)) seen.add(same);
    const read = await linesInsightMessages(viewer, id, { kind: 'days', days: 1 }).catch(() => null);
    const today = read?.messages.filter((m) => m.at >= from) ?? [];
    if (read && today.length) inputs.push({ id, name: read.name, group: read.group, messages: today });
  }
  const chats = fitDigest(inputs);
  if (!chats.length) throw new GroupsError('no_messages');
  try {
    const out = await groupsObject({
      ws: viewer.ws,
      feature: 'groups_day_digest',
      instructions: digestInstructions(locale),
      prompt: digestPrompt(chats),
      schema: digestSchema,
      fake: () => fakeDigest(chats),
      maxOutputTokens: 2500,
    });
    return cleanDigest(out, chats, active.total, viewer.mask);
  } catch (err) {
    // Cuota, rate limit o IA apagada: su código. Lo demás (el proveedor falló): ai_failed, sin detalles.
    if (err instanceof AiError || err instanceof GroupsError) throw err;
    throw new GroupsError('ai_failed', 502);
  }
}
