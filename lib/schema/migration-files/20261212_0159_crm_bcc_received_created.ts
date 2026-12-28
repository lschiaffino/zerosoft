import type { Migration } from '../migrations';

/**
 * CRM, dirección BCC: índice por fecha en crm_bcc_received para la purga del
 * tick horario (lib/crm-bcc.ts pruneBccReceived). Idempotente.
 */
export default {
  id: '20261212_0159_crm_bcc_received_created',
  up: async (c) => {
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_bcc_received_created ON crm_bcc_received(created_at)');
  },
} satisfies Migration;
