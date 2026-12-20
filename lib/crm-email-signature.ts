import { getDb } from './db';
import { normalizeSignature, SIGNATURE_MAX } from './crm-email-signature-shared';

export { normalizeSignature, SIGNATURE_MAX, withSignature } from './crm-email-signature-shared';

/**
 * Firma de email de cada persona en un workspace (como la de Perfil y
 * preferencias de HubSpot): texto plano que se agrega al final de los emails
 * 1:1 que manda desde una ficha. Es de la persona: nadie más la ve ni la edita.
 */
export async function getEmailSignature(workspaceId: string, personId: string): Promise<string> {
  const row = (await getDb()
    .prepare('SELECT body FROM crm_email_signatures WHERE workspace_id = ? AND person_id = ?')
    .get(workspaceId, personId)) as { body: string | null } | undefined;
  return row?.body ?? '';
}

/** Guarda la firma (vacía la borra) y devuelve cómo quedó. */
export async function setEmailSignature(workspaceId: string, personId: string, body: string): Promise<string> {
  const clean = normalizeSignature(body).slice(0, SIGNATURE_MAX);
  const db = getDb();
  if (!clean) {
    await db.prepare('DELETE FROM crm_email_signatures WHERE workspace_id = ? AND person_id = ?').run(workspaceId, personId);
    return '';
  }
  await db
    .prepare(
      `INSERT INTO crm_email_signatures (workspace_id, person_id, body, updated_at) VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT (workspace_id, person_id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`,
    )
    .run(workspaceId, personId, clean);
  return clean;
}
