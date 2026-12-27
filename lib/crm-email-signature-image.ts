/**
 * CRM: imagen en la firma de email (un logo o una foto), como la de la firma de HubSpot. La persona la sube desde
 * el editor de su firma (Ajustes › Integraciones › Firma de email) y queda en el markdown de la firma como
 * `![texto](/api/files/…)`. Al mandar un email, la imagen viaja dentro del mensaje (Content-ID): quien lo recibe la
 * ve sin entrar a zerosoft.
 *
 * El archivo es de quien lo subió (acceso 'user'): nadie más lo abre desde la app. En una firma solo valen las
 * imágenes que esa misma persona subió para su firma: una URL de otro archivo, aunque sea del mismo workspace, queda
 * como su texto alternativo y nunca se manda. Server-only.
 */
import { isOwnUpload } from './track-markdown';
import { getDb } from './db';
import { deleteFileUrls, fileRowForUrl, fileUrl, readFileBytes, type StoredFileRow } from './files/store';
import { saveUpload, UploadError } from './uploads';
import { imageSize } from './image-size';

/** Tope de cada imagen de la firma: va dentro de cada email que se manda. */
export const SIGNATURE_IMAGE_MAX_BYTES = 1024 * 1024;
/** Imágenes por firma (un logo y, a lo sumo, una foto). */
export const SIGNATURE_IMAGES_MAX = 2;

/** Los tipos de imagen que entran en un email (firma y cuerpo). */
export const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const SCOPE = 'crm-signature';

/** `![texto](destino)` con el destino sin espacios ni paréntesis (así lo escribe el editor). */
export const MD_IMAGE = /!\[([^\]\n]*)\]\(\s*<?([^()\s<>]+)>?(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/g;

export class SignatureImageError extends Error {
  constructor(
    public code: string,
    public status: number,
  ) {
    super(code);
  }
}

/** Guarda la imagen que la persona eligió para su firma y devuelve su URL (/api/files/…). */
export async function saveSignatureImage(
  workspaceId: string,
  personId: string,
  file: { name: string; type: string; data: Buffer },
): Promise<{ url: string; filename: string }> {
  if (!file.data.length) throw new SignatureImageError('invalid_input', 400);
  if (file.data.length > SIGNATURE_IMAGE_MAX_BYTES) throw new SignatureImageError('signature_image_too_large', 413);
  if (!IMAGE_MIMES.has(file.type.toLowerCase())) throw new SignatureImageError('signature_image_type', 415);
  try {
    const url = await saveUpload('crm', file.name || 'signature.png', file.type, file.data, {
      workspaceId,
      userId: personId,
      app: 'crm',
      access: 'user',
      scope: `${SCOPE}:${personId}`,
    });
    // El tipo guardado sale de la extensión: un .pdf renombrado no pasa por imagen.
    const row = await fileRowForUrl(url);
    if (!row || !IMAGE_MIMES.has(row.mime)) throw new SignatureImageError('signature_image_type', 415);
    return { url, filename: row.name };
  } catch (err) {
    if (err instanceof UploadError) throw new SignatureImageError(err.code === 'file_type_not_allowed' ? 'signature_image_type' : err.code, err.status);
    throw err;
  }
}

/** El archivo, si es una imagen que esa persona subió para su firma en ese workspace. */
async function ownSignatureImage(workspaceId: string, personId: string, url: string): Promise<StoredFileRow | null> {
  if (!url.startsWith('/api/files/') || !isOwnUpload(url)) return null;
  const row = await fileRowForUrl(url);
  if (!row || row.workspace_id !== workspaceId || row.user_id !== personId) return null;
  if (row.scope !== `${SCOPE}:${personId}` || !IMAGE_MIMES.has(row.mime) || row.size > SIGNATURE_IMAGE_MAX_BYTES) return null;
  return row;
}

/**
 * La firma lista para guardar: quedan las imágenes que la persona subió para su firma (hasta el tope); cualquier
 * otra `![texto](destino)` queda como su texto.
 */
export async function keepOwnSignatureImages(workspaceId: string, personId: string, markdown: string): Promise<string> {
  const found = [...markdown.matchAll(MD_IMAGE)];
  if (!found.length) return markdown;
  const keep = new Set<string>();
  for (const m of found) {
    if (keep.size >= SIGNATURE_IMAGES_MAX) break;
    if (!keep.has(m[2]) && (await ownSignatureImage(workspaceId, personId, m[2]))) keep.add(m[2]);
  }
  return markdown.replace(MD_IMAGE, (all, alt: string, href: string) => (keep.has(href) ? all : alt));
}

/**
 * Borra las imágenes que la persona subió para su firma y que la firma guardada ya no usa (cambió el logo, la quitó
 * o subió una y no guardó). Corre al guardar la firma, nunca al mandar.
 */
export async function pruneSignatureImages(workspaceId: string, personId: string, savedMarkdown: string): Promise<void> {
  const used = new Set([...savedMarkdown.matchAll(MD_IMAGE)].map((m) => m[2]));
  const rows = (await getDb()
    .prepare("SELECT id, name FROM stored_files WHERE workspace_id = ? AND app = 'crm' AND scope = ? AND user_id = ? LIMIT 200")
    .all(workspaceId, `${SCOPE}:${personId}`, personId)) as Array<{ id: string; name: string }>;
  const gone = rows.map((r) => fileUrl(r)).filter((url) => !used.has(url));
  if (gone.length) await deleteFileUrls(gone);
}

export interface SignatureInlineImage {
  /** Content-ID con el que el HTML la nombra (`cid:…`). */
  cid: string;
  /** La URL que la firma tiene en su markdown. */
  url: string;
  filename: string;
  mimetype: string;
  data: Buffer;
  /** Tamaño con el que se muestra (entra en 240 × 120 sin deformarse): Outlook no respeta max-width. */
  width?: number;
  height?: number;
}

/** Lo más grande que se muestra una imagen de firma en el email. */
const SHOW_MAX_W = 240;
const SHOW_MAX_H = 120;

/** Tamaño con el que se muestra una imagen para que entre en `maxW` × `maxH` sin deformarse (nunca se agranda). */
export function shownSize(data: Buffer, maxW = SHOW_MAX_W, maxH = SHOW_MAX_H): { width: number; height: number } | null {
  const size = imageSize(data);
  if (!size || size.width <= 0 || size.height <= 0) return null;
  const k = Math.min(1, maxW / size.width, maxH / size.height);
  return { width: Math.max(1, Math.round(size.width * k)), height: Math.max(1, Math.round(size.height * k)) };
}

/**
 * Las imágenes de la firma con sus bytes, para mandarlas dentro del email. Una que ya no está, que no es de la
 * persona o que no se pudo leer simplemente no va (el email sale igual, con su texto alternativo).
 */
export async function signatureInlineImages(workspaceId: string, personId: string, signatureMarkdown: string): Promise<SignatureInlineImage[]> {
  const out: SignatureInlineImage[] = [];
  const seen = new Set<string>();
  for (const m of signatureMarkdown.matchAll(MD_IMAGE)) {
    const url = m[2];
    if (seen.has(url) || out.length >= SIGNATURE_IMAGES_MAX) continue;
    seen.add(url);
    const row = await ownSignatureImage(workspaceId, personId, url);
    if (!row) continue;
    const data = await readFileBytes(row, SIGNATURE_IMAGE_MAX_BYTES).catch(() => null);
    if (!data) continue;
    out.push({ cid: `sig${out.length + 1}.${row.id}@zerosoft`, url, filename: row.name, mimetype: row.mime, data, ...(shownSize(data) ?? {}) });
  }
  return out;
}

/**
 * El markdown sin sus imágenes: la versión en texto plano del email y lo que queda registrado en la ficha (la imagen
 * es de quien firma: un compañero no la puede abrir desde la app).
 */
export function withoutMarkdownImages(markdown: string): string {
  return markdown
    .replace(MD_IMAGE, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
