import type { Migration } from '../migrations';

/**
 * People: recordatorios de tareas de onboarding y offboarding. Una fila por
 * aviso mandado: (tarea, persona, turno). El turno es '<vencimiento>:d1',
 * ':d0' o ':late' para los automáticos del cron, y para el que manda HR a mano
 * ref_id es la checklist, user_id '' y el turno 'manual:<día>' (uno por
 * checklist y por día). La clave primaria es el reclamo: dos corridas del
 * cron no avisan dos veces.
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261225_1410_people_task_reminders',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS people_task_reminders (
      ref_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      slot TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (ref_id, user_id, slot)
    )`);
  },
} satisfies Migration;
