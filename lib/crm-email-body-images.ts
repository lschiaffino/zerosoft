/**
 * CRM: imágenes dentro del cuerpo de un email (una captura, un diagrama), como en el composer de HubSpot. Se suben
 * desde el composer de una ficha con las mismas reglas que la imagen de la firma (lib/crm-email-signature-image.ts:
 * PNG, JPG, GIF o WebP de hasta 1 MB) y quedan en el markdown del cuerpo como `![texto](/api/files/…)`. Al mandar,
 * viajan dentro del mensaje (Content-ID): quien lo recibe las ve sin entrar a zerosoft.
 *
 * Cada imagen es del registro desde el que se escribe el email (scope `crm-email-<tipo>:<id>`): la abre desde la
 * app solo quien ve ese registro (lib/files/scopes.ts), igual que el email en el timeline. En un email solo viajan las
 * imágenes subidas para ese mismo registro; cualquier otra `![texto](destino)` queda como su texto. Server-only.
 */
import { isOwnUpload } from './track-markdown';
import { getDb } from './db';
import { canSeeEntity, canSeeOwnedRow, type OwnerScope } from './crm-visibility';
import { fileRowForUrl, readFileBytes } from './files/store';
import { saveUpload, UploadError } from './uploads';
import { IMAGE_MIMES, MD_IMAGE, shownSize, SIGNATURE_IMAGE_MAX_BYTES, type SignatureInlineImage } from './crm-email-signature-image';
import { EMAIL_BODY_IMAGES_MAX } from './crm-email-attachments-shared';

export { EMAIL_BODY_IMAGES_MAX } from './crm-email-attachments-shared';
/** Tope de cada imagen del cuerpo: el mismo que el de la firma. */
export const EMAIL_BODY_IMAGE_MAX_BYTES = SIGNATURE_IMAGE_MAX_BYTES;

/** Registros con imágenes propias: los que mandan email y, solo para sus notas, leads y registros de objetos propios. */
export type EmailImageRecord = { type: 'contact' | 'company' | 'deal' | 'ticket' | 'lead' | 'objectRecord'; id: string };

const RECORD_TYPES = new Set(['contact', 'company', 'deal', 'ticket', 'lead', 'objectRecord']);
const TABLE = { contact: 'crm_contacts', company: 'crm_companies', deal: 'crm_deals' } as const;
/** Los que tienen owner: se ven según su owner (lib/crm-visibility.ts, canSeeOwnedRow). */
const OWNED_TABLE = { ticket: 'crm_tickets', lead: 'crm_leads', objectRecord: 'crm_object_records' } as const;
/** Lo más ancho que se muestra una imagen del cuerpo (un email mide unos 600 px). */
const SHOW_MAX_W = 560;
const SHOW_MAX_H = 1600;

export class EmailImageError extends Error {
  constructor(
    public code: string,
    public status: number,
  ) {
    super(code);
  }
}

/** El prefijo del scope va en minúsculas (lib/files/store.ts): el registro de un objeto propio es `object`. */
function scopeOf(record: EmailImageRecord): string {
  return `crm-email-${record.type === 'objectRecord' ? 'object' : record.type}:${record.id}`;
}

/** ¿El registro existe en el workspace y la persona lo ve? */
export async function canSeeEmailImageRecord(workspaceId: string, record: EmailImageRecord, scope: OwnerScope | undefined): Promise<boolean> {
  if (!RECORD_TYPES.has(record.type) || !record.id) return false;
  if (record.type === 'ticket' || record.type === 'lead' || record.type === 'objectRecord') return canSeeOwnedRow(workspaceId, OWNED_TABLE[record.type], record.id, scope);
  const exists = await getDb().prepare(`SELECT 1 AS one FROM ${TABLE[record.type]} WHERE id = ? AND user_id = ?`).get(record.id, workspaceId);
  return !!exists && (await canSeeEntity(workspaceId, record.type, record.id, scope));
}

/** El permiso de /api/files para una imagen de email de un registro de ese tipo (lib/files/scopes.ts). */
export async function emailImageScopeAllows(user: import('./session').SessionUser, type: EmailImageRecord['type'], id: string): Promise<boolean> {
  const { sessionScope } = await import('./crm-visibility');
  return canSeeEmailImageRecord(user.id, { type, id }, (await sessionScope(user)) ?? undefined);
}

/** Guarda una imagen para el cuerpo de un email de ese registro (que quien sube ya se chequeó que ve) y devuelve su URL. */
export async function saveEmailBodyImage(
  workspaceId: string,
  personId: string,
  record: EmailImageRecord,
  file: { name: string; type: string; data: Buffer },
): Promise<{ url: string; filename: string }> {
  if (!file.data.length) throw new EmailImageError('invalid_input', 400);
  if (file.data.length > EMAIL_BODY_IMAGE_MAX_BYTES) throw new EmailImageError('email_image_too_large', 413);
  if (!IMAGE_MIMES.has(file.type.toLowerCase())) throw new EmailImageError('email_image_type', 415);
  try {
    const url = await saveUpload('crm', file.name || 'image.png', file.type, file.data, {
      workspaceId,
      userId: personId,
      app: 'crm',
      access: 'workspace',
      scope: scopeOf(record),
    });
    // El tipo guardado sale de la extensión: un .pdf renombrado no pasa por imagen.
    const row = await fileRowForUrl(url);
    if (!row || !IMAGE_MIMES.has(row.mime)) throw new EmailImageError('email_image_type', 415);
    return { url, filename: row.name };
  } catch (err) {
    if (err instanceof UploadError) throw new EmailImageError(err.code === 'file_type_not_allowed' ? 'email_image_type' : err.code, err.status);
    throw err;
  }
}

/**
 * Las imágenes del cuerpo con sus bytes, para mandarlas dentro del email: solo las subidas para ese registro, hasta
 * el tope. Una que no lo es, que ya no está o que no se pudo leer no va (queda su texto alternativo).
 */
export async function bodyInlineImages(workspaceId: string, record: EmailImageRecord, bodyMarkdown: string): Promise<SignatureInlineImage[]> {
  const out: SignatureInlineImage[] = [];
  if (!bodyMarkdown.includes('![')) return out;
  const seen = new Set<string>();
  for (const m of bodyMarkdown.matchAll(MD_IMAGE)) {
    const url = m[2];
    if (seen.has(url) || out.length >= EMAIL_BODY_IMAGES_MAX) continue;
    seen.add(url);
    if (!url.startsWith('/api/files/') || !isOwnUpload(url)) continue;
    const row = await fileRowForUrl(url);
    if (!row || row.workspace_id !== workspaceId || row.scope !== scopeOf(record)) continue;
    if (row.access !== 'workspace' || !IMAGE_MIMES.has(row.mime) || row.size > EMAIL_BODY_IMAGE_MAX_BYTES) continue;
    const data = await readFileBytes(row, EMAIL_BODY_IMAGE_MAX_BYTES).catch(() => null);
    if (!data) continue;
    out.push({ cid: `body${out.length + 1}.${row.id}@zerosoft`, url, filename: row.name, mimetype: row.mime, data, ...(shownSize(data, SHOW_MAX_W, SHOW_MAX_H) ?? {}) });
  }
  return out;
}

/** El markdown con solo las imágenes de `keep` (por URL): cualquier otra queda como su texto alternativo. */
export function keepMarkdownImages(markdown: string, keep: ReadonlySet<string>): string {
  if (!markdown.includes('![')) return markdown;
  return markdown.replace(MD_IMAGE, (all, alt: string, href: string) => (keep.has(href) ? all : alt));
}
