import { randomUUID } from 'crypto';
import { ensureMigrated, getClient, getDb, txDb } from './db';
import { personalSpaceHiddenFor } from './personal-space-data';

/**
 * "Pasar al workspace": una línea de Lines que la persona conectó en su espacio personal (ahora
 * oculto, lib/personal-space.ts) pasa al workspace donde trabaja, con sus chats y mensajes. Solo la
 * persona dueña del espacio lo hace, para sus propias líneas, y solo hacia un workspace del que es
 * parte. Server-only.
 *
 * Lo que se mueve (una transacción):
 * - la línea: queda a nombre de la persona (owner_id) y restringida (visibility 'restricted'), así
 *   el equipo no ve sus chats hasta que ella o un admin la abran; sin grupo de líneas ni accesos
 *   del espacio personal;
 * - sus chats y mensajes (user_id del workspace). De cada chat se sueltan los vínculos a cosas del
 *   espacio personal que el workspace no tiene: contacto y empresa del CRM, agente de IA, carpeta,
 *   equipo asignado, labels, carpetas personales y vínculos de HubSpot. Si estaba asignado a otra
 *   persona, queda sin asignar.
 *
 * Lo que queda en el espacio personal, sin borrarse: tickets, tareas, notas de HubSpot, registro,
 * notificaciones y conversaciones de agentes de esos chats. Los envíos programados (difusiones y
 * mensajes recurrentes) y las reglas de asignación del espacio personal que usaban la línea se
 * pausan o cancelan, para que no salga nada desde el workspace sin que nadie lo vea.
 *
 * Queda una entrada en el registro de Lines del workspace (acción 'line_moved').
 */

export type LineMoveError = 'not_hidden' | 'not_found' | 'not_member';

export interface LineMoveResult {
  numberId: string;
  chats: number;
  messages: number;
}

export async function moveLineToWorkspace(input: { personId: string; numberId: string; workspaceOwnerId: string }): Promise<LineMoveResult | LineMoveError> {
  const { personId, numberId, workspaceOwnerId } = input;
  if (workspaceOwnerId === personId) return 'not_member';
  if (!(await personalSpaceHiddenFor(personId))) return 'not_hidden';
  const db = getDb();
  // Destino: un workspace donde es persona (no guest). La sesión ya lo dice; se vuelve a mirar acá.
  const member = await db
    .prepare("SELECT 1 AS x FROM team_members m JOIN teams t ON t.id = m.team_id WHERE t.owner_id = ? AND m.user_id = ? AND m.role != 'guest' LIMIT 1")
    .get(workspaceOwnerId, personId);
  if (!member) return 'not_member';
  const line = (await db.prepare('SELECT id, name, phone FROM groups_numbers WHERE id = ? AND user_id = ?').get(numberId, personId)) as
    | { id: string; name: string; phone: string }
    | undefined;
  if (!line) return 'not_found';

  await ensureMigrated();
  const tx = await getClient().transaction('write');
  const t = txDb(tx);
  const chatsOf = `SELECT id FROM groups_chats WHERE number_id = ? AND user_id = ?`;
  let chats = 0;
  let messages = 0;
  try {
    const moved = await t
      .prepare("UPDATE groups_numbers SET user_id = ?, owner_id = ?, visibility = 'restricted', line_group_id = NULL, updated_at = datetime('now') WHERE id = ? AND user_id = ?")
      .run(workspaceOwnerId, personId, numberId, personId);
    if (moved.changes === 0) throw new Error('line_changed');
    await t.prepare('DELETE FROM groups_number_access WHERE number_id = ?').run(numberId);
    // Vínculos de los chats a cosas del espacio personal (antes de mover los chats: se buscan por user_id personal).
    await t.prepare(`DELETE FROM groups_chat_labels WHERE chat_id IN (${chatsOf})`).run(numberId, personId);
    for (const table of ['groups_chat_folders', 'groups_chat_team_folders', 'groups_hubspot_links', 'groups_hubspot_matches', 'groups_hubspot_suggest']) {
      await t.prepare(`DELETE FROM ${table} WHERE user_id = ? AND chat_id IN (${chatsOf})`).run(personId, numberId, personId);
    }
    chats = (
      await t
        .prepare(
          `UPDATE groups_chats SET user_id = ?, crm_contact_id = NULL, crm_company_id = NULL, agent_id = NULL, agent_conversation_id = NULL,
             folder_id = NULL, assigned_team_id = NULL, assigned_to = CASE WHEN assigned_to = ? THEN assigned_to ELSE NULL END
           WHERE number_id = ? AND user_id = ?`,
        )
        .run(workspaceOwnerId, personId, numberId, personId)
    ).changes;
    messages = (await t.prepare('UPDATE groups_messages SET user_id = ? WHERE number_id = ? AND user_id = ?').run(workspaceOwnerId, numberId, personId)).changes;
    // Nada programado en el espacio personal sale por la línea desde el workspace.
    await t.prepare("UPDATE groups_broadcasts SET status = 'cancelled' WHERE user_id = ? AND number_id = ? AND status = 'scheduled'").run(personId, numberId);
    await t.prepare("UPDATE groups_recurring SET status = 'paused' WHERE user_id = ? AND number_id = ? AND status = 'active'").run(personId, numberId);
    await t.prepare('UPDATE groups_assign_rules SET enabled = 0 WHERE user_id = ? AND number_id = ?').run(personId, numberId);
    await t
      .prepare(
        `INSERT INTO groups_audit (id, user_id, chat_id, chat_name, actor_id, actor_kind, action, detail, created_at)
         VALUES (?, ?, NULL, '', ?, 'person', 'line_moved', ?, ?)`,
      )
      .run(randomUUID(), workspaceOwnerId, personId, JSON.stringify({ numberId, line: line.name || line.phone, chats, messages }), new Date().toISOString());
    await tx.commit();
  } catch (err) {
    await tx.rollback().catch(() => undefined);
    if ((err as Error)?.message === 'line_changed') return 'not_found';
    throw err;
  } finally {
    tx.close();
  }
  return { numberId, chats, messages };
}

/** Las líneas del espacio personal oculto de la persona (id, nombre, número), para el aviso de Lines. */
export async function personalLines(personId: string): Promise<Array<{ id: string; name: string; phone: string }>> {
  if (!(await personalSpaceHiddenFor(personId))) return [];
  return (await getDb()
    .prepare('SELECT id, name, phone FROM groups_numbers WHERE user_id = ? ORDER BY created_at, id')
    .all(personId)) as Array<{ id: string; name: string; phone: string }>;
}
