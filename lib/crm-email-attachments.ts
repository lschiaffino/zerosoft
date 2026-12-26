import { getDb, type CrmRecordFileRow } from './db';
import { readUploadBytes } from './uploads';
import { EMAIL_ATTACHMENTS_MAX, EMAIL_ATTACHMENTS_MAX_BYTES } from './crm-email-attachments-shared';

/**
 * Adjuntos de un email mandado desde una ficha del CRM. Como en HubSpot, lo
 * que se adjunta es un archivo del registro (la tarjeta Archivos): el composer
 * lo sube ahí y manda sus ids. Acá se resuelven a bytes para el envío y a una
 * lista liviana que queda guardada con el email (crm_emails.attachments) para
 * mostrarla en el hilo.
 *
 * El archivo sigue siendo del registro: borrarlo de la ficha no cambia lo que
 * ya salió, pero el link del hilo deja de abrir.
 */

export { EMAIL_ATTACHMENTS_MAX, EMAIL_ATTACHMENTS_MAX_BYTES } from './crm-email-attachments-shared';

export type AttachmentRecord = 'contact' | 'company' | 'deal' | 'ticket';

const RECORD_COL: Record<AttachmentRecord, 'contact_id' | 'company_id' | 'deal_id' | 'ticket_id'> = {
  contact: 'contact_id',
  company: 'company_id',
  deal: 'deal_id',
  ticket: 'ticket_id',
};

/** Lo que queda guardado con el email y se muestra en el hilo. */
export interface StoredEmailAttachment {
  id: string;
  filename: string;
  content_type: string;
  size: number;
  url: string;
}

export interface OutgoingAttachment {
  filename: string;
  mimetype: string;
  data: Buffer;
}

export type ResolvedAttachments =
  | { ok: true; files: OutgoingAttachment[]; stored: StoredEmailAttachment[] }
  | { ok: false; error: 'attachment_not_found' | 'too_many_attachments' | 'attachments_too_large' | 'attachment_unavailable' };

type AttachmentError = 'attachment_not_found' | 'too_many_attachments' | 'attachments_too_large';

/** Las filas de los archivos pedidos, en el orden en que se adjuntaron, o por qué no sirven. */
async function attachmentRows(
  workspaceId: string,
  record: { type: AttachmentRecord; id: string },
  fileIds: readonly string[],
): Promise<{ ok: true; rows: CrmRecordFileRow[] } | { ok: false; error: AttachmentError }> {
  const ids = [...new Set(fileIds.filter(Boolean))];
  if (!ids.length) return { ok: true, rows: [] };
  if (ids.length > EMAIL_ATTACHMENTS_MAX) return { ok: false, error: 'too_many_attachments' };
  const rows = (await getDb()
    .prepare(`SELECT * FROM crm_record_files WHERE user_id = ? AND ${RECORD_COL[record.type]} = ? AND id IN (${ids.map(() => '?').join(',')})`)
    .all(workspaceId, record.id, ...ids)) as CrmRecordFileRow[];
  if (rows.length !== ids.length) return { ok: false, error: 'attachment_not_found' };
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ordered = ids.map((id) => byId.get(id)!);
  if (ordered.reduce((sum, r) => sum + Number(r.size || 0), 0) > EMAIL_ATTACHMENTS_MAX_BYTES) return { ok: false, error: 'attachments_too_large' };
  return { ok: true, rows: ordered };
}

/**
 * Para un email programado: revisa ahora (sin leer los bytes) que los archivos sean de ese registro y entren en el
 * tope, y devuelve sus ids sin repetidos. Los bytes se leen recién a la hora de mandar.
 */
export async function checkEmailAttachments(
  workspaceId: string,
  record: { type: AttachmentRecord; id: string },
  fileIds: readonly string[],
): Promise<{ ok: true; ids: string[] } | { ok: false; error: AttachmentError }> {
  const found = await attachmentRows(workspaceId, record, fileIds);
  return found.ok ? { ok: true, ids: found.rows.map((r) => r.id) } : found;
}

/**
 * Los archivos pedidos, si son todos del workspace y de ese registro. Uno que
 * no lo es (de otra ficha, de otro workspace, borrado) corta todo: no se manda
 * un email "casi" como se pidió.
 */
export async function resolveEmailAttachments(
  workspaceId: string,
  record: { type: AttachmentRecord; id: string },
  fileIds: readonly string[],
): Promise<ResolvedAttachments> {
  const found = await attachmentRows(workspaceId, record, fileIds);
  if (!found.ok) return found;
  const ordered = found.rows;
  if (!ordered.length) return { ok: true, files: [], stored: [] };
  const files: OutgoingAttachment[] = [];
  let total = 0;
  for (const r of ordered) {
    const data = await readUploadBytes(r.url, { workspaceId, userId: null }, EMAIL_ATTACHMENTS_MAX_BYTES).catch(() => null);
    if (!data) return { ok: false, error: 'attachment_unavailable' };
    total += data.length;
    if (total > EMAIL_ATTACHMENTS_MAX_BYTES) return { ok: false, error: 'attachments_too_large' };
    files.push({ filename: r.filename, mimetype: r.content_type || 'application/octet-stream', data });
  }
  return {
    ok: true,
    files,
    stored: ordered.map((r) => ({ id: r.id, filename: r.filename, content_type: r.content_type, size: Number(r.size || 0), url: r.url })),
  };
}

/** Lee lo guardado en crm_emails.attachments (JSON). Algo que no es una lista válida cuenta como sin adjuntos. */
export function parseStoredAttachments(raw: string | null | undefined): StoredEmailAttachment[] {
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list
      .filter((x): x is StoredEmailAttachment => !!x && typeof x === 'object' && typeof (x as StoredEmailAttachment).filename === 'string' && typeof (x as StoredEmailAttachment).url === 'string')
      .map((x) => ({ id: String(x.id ?? ''), filename: x.filename, content_type: String(x.content_type ?? ''), size: Number(x.size) || 0, url: x.url }));
  } catch {
    return [];
  }
}
