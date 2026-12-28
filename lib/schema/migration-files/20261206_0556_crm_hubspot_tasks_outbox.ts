import type { Migration } from '../migrations';

/**
 * CRM ↔ HubSpot: la escritura en HubSpot (S3, 20261121_1947_crm_hubspot_outbound)
 * también lleva las tareas: título, notas, vencimiento, estado (hs_task_status)
 * y responsable, y crea allá las tareas nuevas de un registro vinculado
 * (lib/crm-hubspot-sync/outbound.ts: pushTasks).
 *
 * Triggers sobre crm_activities, solo para type = 'task' y solo en un
 * workspace con la escritura prendida (el WHEN mira crm_hubspot_outbound por
 * clave primaria), como los de contactos, empresas y deals: un alta o un
 * cambio de un campo que sale encola la tarea (object = 'task'); la fila no
 * lleva valores. Borrar una tarea acá solo la saca de la cola: en HubSpot no
 * se borra nada (la entrada ya marca su vínculo cuando no la encuentra).
 *
 * Aditiva e idempotente (IF NOT EXISTS); si la cola no existe todavía no hace
 * nada.
 */
const COLS = 'subject, body, due_at, done, task_status, owner_id, contact_id, company_id, deal_id';

const WRITING = "EXISTS (SELECT 1 FROM crm_hubspot_outbound o WHERE o.user_id = NEW.user_id AND o.mode = 'on')";

const ENQUEUE = `INSERT INTO crm_hubspot_outbox (user_id, object, record_id, to_object, to_id, version, attempts, next_at, code, state, queued_at)
    VALUES (NEW.user_id, 'task', NEW.id, '', '', lower(hex(randomblob(8))), 0, '', '', 'pending', datetime('now'))
    ON CONFLICT(user_id, object, record_id, to_object, to_id) DO UPDATE SET version = excluded.version, attempts = 0, next_at = '', code = '', state = 'pending', queued_at = excluded.queued_at;`;

export default {
  id: '20261206_0556_crm_hubspot_tasks_outbox',
  up: async (c) => {
    const outbox = await c.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'crm_hubspot_outbox'");
    if (!outbox.rows.length) return;
    await c.executeMultiple(`
      CREATE TRIGGER IF NOT EXISTS trg_crm_activities_hs_out_ins_q AFTER INSERT ON crm_activities WHEN NEW.type = 'task' AND ${WRITING} BEGIN
        ${ENQUEUE}
      END;
      CREATE TRIGGER IF NOT EXISTS trg_crm_activities_hs_out_upd AFTER UPDATE OF ${COLS} ON crm_activities WHEN NEW.type = 'task' AND ${WRITING} BEGIN
        ${ENQUEUE}
      END;
      CREATE TRIGGER IF NOT EXISTS trg_crm_activities_hs_out_del AFTER DELETE ON crm_activities WHEN OLD.type = 'task' BEGIN
        DELETE FROM crm_hubspot_outbox WHERE user_id = OLD.user_id AND object = 'task' AND record_id = OLD.id;
      END;
    `);
  },
} satisfies Migration;
