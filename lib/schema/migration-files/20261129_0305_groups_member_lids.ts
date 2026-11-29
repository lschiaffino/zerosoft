import type { Migration } from '../migrations';

/**
 * Lines: los participantes de un grupo que solo se ven por su lid ("<dígitos>@lid", sin teléfono a la vista). No van
 * en groups_members (que es por teléfono, con rol y acciones de admin): solo sirven para mencionarlos
 * (lib/wa-lid-members.ts). Se llenan con los datos del grupo (findGroupInfos) al leer los miembros y en el repaso diario.
 */
export default {
  id: '20261129_0305_groups_member_lids',
  async up(client) {
    await client.execute(
      `CREATE TABLE IF NOT EXISTS groups_member_lids (
        chat_id TEXT NOT NULL REFERENCES groups_chats(id) ON DELETE CASCADE,
        lid TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (chat_id, lid)
      )`,
    );
  },
} satisfies Migration;
