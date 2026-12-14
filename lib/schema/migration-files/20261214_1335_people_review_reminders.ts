import type { Migration } from '../migrations';

/**
 * People: recordatorios de evaluaciones pendientes. Una fila por aviso
 * mandado: (ciclo, persona que evalúa, turno). El turno es '<vencimiento>:d7',
 * ':d3', ':d1' o ':d0' (días antes) para los automáticos, y 'manual:<día>'
 * para el que manda HR (uno por ciclo y por día, con employee_id ''). La
 * clave primaria es el reclamo: dos corridas del cron no avisan dos veces.
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261214_1335_people_review_reminders',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS people_review_reminders (
      cycle_id TEXT NOT NULL REFERENCES people_cycles(id) ON DELETE CASCADE,
      employee_id TEXT NOT NULL,
      slot TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (cycle_id, employee_id, slot)
    )`);
  },
} satisfies Migration;
