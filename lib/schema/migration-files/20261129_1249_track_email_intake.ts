import type { Migration } from '../migrations';

/**
 * Track: issues por email (lib/track-email-intake.ts, como "Create issues via
 * email" de Linear). Cada team tiene direcciones track+<token>@<dominio de
 * entrada>, cada una con una plantilla opcional que aplica sus propiedades. El
 * token decide el workspace y el team; se puede rotar y apagar.
 *
 * track_email_intake_received: cada email procesado, por el id de Resend (un
 * reintento del webhook no duplica) y con su Message-ID (una respuesta que lo
 * cita en In-Reply-To o References no crea otro issue).
 */
export default {
  id: '20261129_1249_track_email_intake',
  async up(client) {
    await client.execute(
      `CREATE TABLE IF NOT EXISTS track_email_intake_addresses (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        template_id TEXT,
        token TEXT NOT NULL UNIQUE,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_by TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    );
    await client.execute('CREATE INDEX IF NOT EXISTS idx_track_email_intake_project ON track_email_intake_addresses (project_id)');
    await client.execute(
      `CREATE TABLE IF NOT EXISTS track_email_intake_received (
        email_id TEXT PRIMARY KEY,
        address_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL,
        message_id TEXT,
        issue_id TEXT,
        status TEXT NOT NULL DEFAULT 'processing',
        created_at TEXT NOT NULL
      )`,
    );
    // Un mismo Message-ID entra una sola vez por dirección (el reclamo choca con este índice).
    await client.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_track_email_intake_msg ON track_email_intake_received (address_id, message_id) WHERE message_id IS NOT NULL');
  },
} satisfies Migration;
