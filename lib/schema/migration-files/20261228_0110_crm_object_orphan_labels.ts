import type { Migration } from '../migrations';

/**
 * CRM: limpia lo que dejaron los objetos propios borrados antes de que su
 * borrado se llevara sus etiquetas (lib/crm-object-link-cleanup.ts):
 *
 * - las etiquetas de asociación del par `object:<id>` de un objeto que ya no
 *   existe (borrar un objeto es definitivo: no hay papelera de objetos);
 * - los vínculos de otros registros con registros que ya no existen ni están
 *   en la papelera (los de la papelera esperan su restauración).
 *
 * Solo borra filas que ninguna pantalla mostraba. Idempotente y segura en
 * paralelo.
 */
export default {
  id: '20261228_0110_crm_object_orphan_labels',
  up: async (c) => {
    await c.execute(
      `DELETE FROM crm_association_labels WHERE pair LIKE 'object:%'
         AND NOT EXISTS (SELECT 1 FROM crm_objects o WHERE o.id = substr(crm_association_labels.pair, 8) AND o.user_id = crm_association_labels.user_id)`,
    );
    await c.execute(
      `DELETE FROM crm_object_links WHERE entity = 'record'
         AND NOT EXISTS (SELECT 1 FROM crm_object_records r WHERE r.id = crm_object_links.entity_id)
         AND NOT EXISTS (SELECT 1 FROM crm_trash t WHERE t.user_id = crm_object_links.user_id AND t.record_id = crm_object_links.entity_id)`,
    );
  },
} satisfies Migration;
