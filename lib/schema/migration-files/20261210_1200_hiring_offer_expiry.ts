import type { Migration } from '../migrations';

/**
 * Hiring: vencimiento de la oferta. hiring_offers.expires_at es el último día
 * (YYYY-MM-DD, UTC) en que el candidato puede responder desde el link; NULL
 * no vence. Solo agrega. Idempotente y segura en paralelo (`duplicate column`
 * se ignora).
 */
export default {
  id: '20261210_1200_hiring_offer_expiry',
  up: async (c) => {
    try {
      await c.execute('ALTER TABLE hiring_offers ADD COLUMN expires_at TEXT');
    } catch (err) {
      if (!/duplicate column/i.test(String(err))) throw err;
    }
  },
} satisfies Migration;
