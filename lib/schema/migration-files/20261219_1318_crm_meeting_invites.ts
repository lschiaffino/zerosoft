import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

/**
 * CRM: reuniones agendadas desde la ficha con una invitación de calendario (lib/crm-meeting-invite.ts), como
 * "Schedule meeting" de HubSpot. invite_to: JSON con los emails invitados ('' = sin invitación); invite_seq: el
 * SEQUENCE del .ics, sube con cada cambio de horario; invite_sent_at: el último envío.
 *
 * Aditiva e idempotente (addColumn tolera correr dos veces y en paralelo).
 */
export default {
  id: '20261219_1318_crm_meeting_invites',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crm_activities ADD COLUMN invite_to TEXT NOT NULL DEFAULT ''");
    await addColumn(c, 'ALTER TABLE crm_activities ADD COLUMN invite_seq INTEGER NOT NULL DEFAULT 0');
    await addColumn(c, 'ALTER TABLE crm_activities ADD COLUMN invite_sent_at TEXT');
  },
} satisfies Migration;
