import type { Migration } from '../migrations';

/**
 * CRM, workflows: reinscribir cuando un registro vuelve a entrar a una lista
 * activa (como "agregado a la lista" en HubSpot).
 *
 * - crm_list_seen: si el registro estaba o no en la lista activa la última
 *   vez que un workflow con reinscripción que mira esa lista lo revisó. Pasar
 *   de afuera (0) a adentro (1) cuenta como volver a la lista. record_id no
 *   lleva FOREIGN KEY porque apunta a contactos, empresas o deals; una fila de
 *   un registro borrado no molesta (nadie la vuelve a leer) y se va con la
 *   lista.
 *
 * Solo agrega. Idempotente y segura en paralelo (IF NOT EXISTS).
 */
export default {
  id: '20261223_1425_crm_list_seen',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_list_seen (
      list_id TEXT NOT NULL REFERENCES crm_lists(id) ON DELETE CASCADE,
      record_id TEXT NOT NULL,
      in_list INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (list_id, record_id)
    )`);
  },
} satisfies Migration;
