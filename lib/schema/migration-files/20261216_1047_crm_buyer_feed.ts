import type { Migration } from '../migrations';

/**
 * CRM › Espacio de ventas (lib/crm-workspace.ts): el feed de los compradores lee
 * aperturas y clicks, formularios enviados y vistas de documentos por workspace y
 * fecha. Los índices que había son por email, formulario o link; estos evitan
 * recorrer todo el workspace. Idempotente (IF NOT EXISTS).
 */
export default {
  id: '20261216_1047_crm_buyer_feed',
  up: async (c) => {
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_email_events_feed ON crm_email_events(user_id, created_at DESC)');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_form_submissions_feed ON crm_form_submissions(user_id, created_at DESC)');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_document_views_feed ON crm_document_views(user_id, started_at DESC)');
  },
} satisfies Migration;
