import type { Migration } from '../migrations';

/**
 * CRM: listas de tickets y de leads (como los segmentos de HubSpot).
 *
 * Sus miembros estáticos van en crm_list_records, como los de empresas y
 * deals (crm_lists.entity = 'tickets' | 'leads'). record_id no lleva FOREIGN
 * KEY, así que estos triggers lo limpian cuando se borra el ticket o el lead
 * (la papelera guarda antes esas filas en el snapshot y las vuelve a poner al
 * restaurar).
 *
 * Solo agrega. Idempotente y segura en paralelo (IF NOT EXISTS).
 */
export default {
  id: '20261223_1357_crm_list_records_tickets_leads',
  up: async (c) => {
    await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_crm_tickets_del_list_records AFTER DELETE ON crm_tickets BEGIN
      DELETE FROM crm_list_records WHERE record_id = OLD.id;
    END`);
    await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_crm_leads_del_list_records AFTER DELETE ON crm_leads BEGIN
      DELETE FROM crm_list_records WHERE record_id = OLD.id;
    END`);
  },
} satisfies Migration;
