import { getDb } from './db';
import { noteMarkdownToText, sanitizeNoteMarkdown } from './crm-note-format';
import { normalizeSignature, SIGNATURE_MAX } from './crm-email-signature-shared';

export { normalizeSignature, SIGNATURE_MAX, withSignature } from './crm-email-signature-shared';

/** 'text': texto plano (las firmas de antes). 'md': markdown del editor con formato (negrita, cursiva, links). */
export type SignatureFormat = 'text' | 'md';
export interface EmailSignature {
  body: string;
  format: SignatureFormat;
}

/**
 * Firma de email de cada persona en un workspace (como la de Perfil y
 * preferencias de HubSpot): se agrega al final de los emails 1:1 que manda
 * desde una ficha. Con formato (negrita, cursiva, links con texto) o en texto
 * plano. Es de la persona: nadie más la ve ni la edita.
 */
export async function getEmailSignatureParts(workspaceId: string, personId: string): Promise<EmailSignature> {
  const row = (await getDb()
    .prepare('SELECT body, body_format FROM crm_email_signatures WHERE workspace_id = ? AND person_id = ?')
    .get(workspaceId, personId)) as { body: string | null; body_format: string | null } | undefined;
  return { body: row?.body ?? '', format: row?.body_format === 'md' ? 'md' : 'text' };
}

/** La firma tal como está guardada (sin decir su formato). */
export async function getEmailSignature(workspaceId: string, personId: string): Promise<string> {
  return (await getEmailSignatureParts(workspaceId, personId)).body;
}

/** ¿El bloque es texto corrido (no una lista, una cita, un título ni código)? */
function plainBlock(block: string): boolean {
  return !/^\s*(?:[-*+]\s|\d+[.)]\s|>|#{1,6}\s|```)/.test(block);
}

/**
 * En una firma cada línea va pegada a la anterior (nombre, puesto, teléfono): el editor separa con una línea en
 * blanco lo que se escribe con Enter, y en el email eso sería un párrafo aparte, con aire de más. Acá los párrafos
 * de texto corrido seguidos quedan como líneas de uno solo. Las listas y las citas siguen como bloques.
 */
export function tightSignatureLines(markdown: string): string {
  const blocks = markdown.split(/\n{2,}/);
  let out = blocks[0] ?? '';
  for (let i = 1; i < blocks.length; i++) out += (plainBlock(blocks[i - 1]) && plainBlock(blocks[i]) ? '\n' : '\n\n') + blocks[i];
  return out;
}

/** Guarda la firma (vacía la borra) y devuelve cómo quedó. */
export async function setEmailSignature(workspaceId: string, personId: string, body: string, format: SignatureFormat = 'text'): Promise<string> {
  const normalized = normalizeSignature(body);
  // Con formato: sin HTML crudo ni links peligrosos (lo mismo que el cuerpo del email).
  const clean = (format === 'md' ? tightSignatureLines(normalizeSignature(sanitizeNoteMarkdown(normalized, SIGNATURE_MAX))) : normalized).slice(0, SIGNATURE_MAX);
  const db = getDb();
  // Vacía: sin texto y sin imagen (una firma puede ser solo un logo).
  if (!clean || (format === 'md' && !noteMarkdownToText(clean).trim() && !/!\[[^\]\n]*\]\(/.test(clean))) {
    await db.prepare('DELETE FROM crm_email_signatures WHERE workspace_id = ? AND person_id = ?').run(workspaceId, personId);
    return '';
  }
  await db
    .prepare(
      `INSERT INTO crm_email_signatures (workspace_id, person_id, body, body_format, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
       ON CONFLICT (workspace_id, person_id) DO UPDATE SET body = excluded.body, body_format = excluded.body_format, updated_at = excluded.updated_at`,
    )
    .run(workspaceId, personId, clean, format);
  return clean;
}
