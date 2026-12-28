import type { Migration } from '../migrations';

/**
 * CRM: secreto de firma de cada tarjeta de app de la ficha (las app cards de HubSpot). La tarjeta
 * vive en la configuración de la ficha (crm_record_layouts); su contenido lo sirve una app propia,
 * que recibe cada pedido firmado con este secreto (lib/crm-app-cards.ts). Se guarda aparte para que
 * la configuración, que ven todos en Ajustes, nunca lo lleve. `secret` va cifrado (lib/secret-box).
 *
 * Tabla nueva: no toca datos. Idempotente (IF NOT EXISTS).
 */
export default {
  id: '20261217_0909_crm_app_card_secrets',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_app_card_secrets (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      card_id TEXT NOT NULL,
      secret TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, card_id)
    )`);
  },
} satisfies Migration;
