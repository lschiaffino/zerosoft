/**
 * Inbox: crear o editar un snippet con su archivo (multipart). Los campos son los del JSON (title, body, shortcut,
 * shared como "1"/"0") más `file` (foto, video o documento, hasta 4 MB) o `removeMedia=1`. Server-only.
 */
import { z } from 'zod';
import { checkSavedMediaLength, SavedMediaError, savedMediaFile } from '../saved-reply-media';
import { InboxError, LIMITS } from './types';

const fields = z.object({
  title: z.string().max(LIMITS.snippetTitle).optional(),
  body: z.string().max(LIMITS.snippetBody).optional(),
  shortcut: z.string().max(40).optional(),
  shared: z.boolean().optional(),
});

export interface SnippetForm {
  input: z.infer<typeof fields>;
  file: File | null;
  removeMedia: boolean;
}

export function isMultipart(req: Request): boolean {
  return (req.headers.get('content-type') ?? '').includes('multipart/form-data');
}

export async function readSnippetForm(req: Request): Promise<SnippetForm> {
  try {
    checkSavedMediaLength(req);
    const form = await req.formData().catch(() => null);
    if (!form) throw new InboxError('invalid_input', 400);
    const text = (k: string) => (typeof form.get(k) === 'string' ? String(form.get(k)) : undefined);
    const shared = text('shared');
    const parsed = fields.safeParse({
      title: text('title'),
      body: text('body'),
      shortcut: text('shortcut'),
      shared: shared === undefined ? undefined : shared === '1' || shared === 'true',
    });
    if (!parsed.success) throw new InboxError('invalid_input', 400);
    return { input: parsed.data, file: savedMediaFile(form.get('file')), removeMedia: text('removeMedia') === '1' };
  } catch (err) {
    if (err instanceof SavedMediaError) throw new InboxError(err.code === 'file_too_large' ? 'too_large' : err.code, err.status);
    throw err;
  }
}

/** Lo que pasó con el archivo al guardar, como error de Inbox. */
export function snippetMediaError(err: unknown): unknown {
  return err instanceof SavedMediaError ? new InboxError(err.code === 'file_too_large' ? 'too_large' : err.code, err.status) : err;
}
