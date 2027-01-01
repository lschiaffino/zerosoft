import type { Migration } from '../migrations';

/**
 * CRM: listas de objetos propios (como los segmentos de HubSpot de un custom
 * object).
 *
 * Una lista de un objeto propio guarda `obj:<id del objeto>` en
 * crm_lists.entity y sus miembros estáticos van en crm_list_records, como los
 * de empresas, deals, tickets y leads. record_id no lleva FOREIGN KEY, así
 * que este trigger lo limpia cuando se borra el registro (la papelera guarda
 * antes esas filas en el snapshot y las vuelve a poner al restaurar). Las
 * listas del objeto se borran con él (lib/crm-objects.ts deleteObject).
 *
 * Solo agrega. Idempotente y segura en paralelo (IF NOT EXISTS).
 */
export default {
  id: '20261231_1050_crm_list_records_objects',
  up: async (c) => {
    await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_crm_object_records_del_list_records AFTER DELETE ON crm_object_records BEGIN
      DELETE FROM crm_list_records WHERE record_id = OLD.id;
    END`);
  },
} satisfies Migration;
