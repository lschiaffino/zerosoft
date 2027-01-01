/**
 * CRM: subir una imagen pegada, soltada o elegida en el cuerpo de un email o de una nota de una ficha. Cliente.
 * Va a POST /api/crm/emails/images (PNG, JPG, GIF o WebP de hasta 1 MB, guardada para ese registro: la abre solo
 * quien lo ve) y vuelve lo que el editor deja en el markdown, o el código de error para mostrar.
 */
import type { UploadResult } from '@/components/track/RichEditor';

/** Las fichas cuyas imágenes se guardan para el registro (las mismas que acepta la ruta). */
export const IMAGE_RECORD_TYPES = ['contact', 'company', 'deal', 'ticket', 'lead', 'objectRecord'] as const;
export type ImageRecordType = (typeof IMAGE_RECORD_TYPES)[number];

export function isImageRecordType(type: string): type is ImageRecordType {
  return (IMAGE_RECORD_TYPES as readonly string[]).includes(type);
}

const MD_IMAGE_COUNT = /!\[[^\]\n]*\]\([^()\s]+\)/g;

/** Cuántas imágenes `![texto](destino)` tiene el markdown. */
export function countMarkdownImages(markdown: string): number {
  return (markdown.match(MD_IMAGE_COUNT) ?? []).length;
}

export type RecordImageUpload = { ok: true; result: UploadResult } | { ok: false; error: string | undefined };

/**
 * Chequea tipo, peso y tope de imágenes (`max`, con `maxCode` como error) antes de subir, y sube.
 * El error es un código de `crm.errors` (undefined = genérico).
 */
export async function uploadRecordImage(
  file: File,
  record: { type: ImageRecordType; id: string },
  current: string,
  max: number,
  maxCode: string,
): Promise<RecordImageUpload> {
  if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) return { ok: false, error: 'email_image_type' };
  if (file.size > 1024 * 1024) return { ok: false, error: 'email_image_too_large' };
  if (countMarkdownImages(current) >= max) return { ok: false, error: maxCode };
  const form = new FormData();
  form.append('file', file);
  form.append('recordType', record.type);
  form.append('recordId', record.id);
  const res = await fetch('/api/crm/emails/images', { method: 'POST', body: form }).catch(() => null);
  const data = (await res?.json().catch(() => null)) as { url?: string; filename?: string; error?: string } | null;
  if (!res?.ok || !data?.url) return { ok: false, error: data?.error };
  return { ok: true, result: { url: data.url, filename: data.filename ?? file.name, image: true } };
}
