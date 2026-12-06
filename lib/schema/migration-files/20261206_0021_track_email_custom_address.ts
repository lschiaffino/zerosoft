import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Track: direcciones propias para la entrada por email (como las "custom email addresses" de Linear Asks).
 *
 * track_email_intake_addresses:
 * - custom_email: la dirección del equipo (soporte@empresa.com) que reenvía a la dirección track+… Solo se muestra y
 *   sirve para saber si el reenvío ya anda; el token sigue decidiendo el team.
 * - custom_seen_at: cuándo llegó el primer email reenviado desde esa dirección.
 * - gmail_code / gmail_code_at: el código de confirmación que manda Gmail al prender el reenvío, para mostrárselo al
 *   dueño del team (no crea un issue).
 *
 * track_email_domains: el dominio de esa dirección verificado para mandar las respuestas desde ella (registros DNS
 * del proveedor de email más el TXT de propiedad del workspace). Un dominio verificado es de un solo workspace.
 *
 * Idempotente y tolera correr en paralelo: columnas con addColumn, tablas e índices con IF NOT EXISTS.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261206_0021_track_email_custom_address',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE track_email_intake_addresses ADD COLUMN custom_email TEXT');
    await addColumn(c, 'ALTER TABLE track_email_intake_addresses ADD COLUMN custom_seen_at TEXT');
    await addColumn(c, 'ALTER TABLE track_email_intake_addresses ADD COLUMN gmail_code TEXT');
    await addColumn(c, 'ALTER TABLE track_email_intake_addresses ADD COLUMN gmail_code_at TEXT');
    await c.execute(
      `CREATE TABLE IF NOT EXISTS track_email_domains (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        domain TEXT NOT NULL,
        provider_id TEXT,
        verify_token TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        records TEXT NOT NULL DEFAULT '[]',
        reason TEXT,
        checked_at TEXT,
        verified_at TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    );
    await c.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_track_email_domains_ws ON track_email_domains (workspace_id, domain)');
    // Un dominio verificado manda en nombre de un solo workspace.
    await c.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_track_email_domains_verified ON track_email_domains (domain) WHERE status = 'verified'");
  },
} satisfies Migration;
