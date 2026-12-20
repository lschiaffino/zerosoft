import { createSnippet, deleteSnippet, listSnippets, setSnippetMedia } from '@/lib/inbox/core';
import { iJson, parseBody, withOwnerWs } from '@/lib/inbox/http';
import { snippetCreateSchema } from '@/lib/inbox/schemas';
import { isMultipart, readSnippetForm, snippetMediaError } from '@/lib/inbox/snippet-form';
import { InboxError } from '@/lib/inbox/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return withOwnerWs(async (owner, { ws }) => iJson({ snippets: await listSnippets(owner, ws) }));
}

/**
 * JSON { title, body, shortcut?, shared? }, o multipart con esos campos y `file` (foto, video o documento que sale
 * con el texto, hasta 4 MB). Con archivo el texto puede ir vacío.
 */
export async function POST(req: Request) {
  return withOwnerWs(async (owner, { ws }) => {
    if (!isMultipart(req)) {
      const body = await parseBody(req, snippetCreateSchema);
      return iJson({ snippet: await createSnippet(owner, body, ws) }, 201);
    }
    const { input, file } = await readSnippetForm(req);
    if (!input.title) throw new InboxError('invalid_input', 400);
    const created = await createSnippet(owner, { ...input, title: input.title, body: input.body ?? '' }, ws, !!file);
    if (file) {
      try {
        await setSnippetMedia(owner, created.id, file, ws);
      } catch (err) {
        // Sin el archivo el snippet no es el que se pidió: no queda a medias.
        await deleteSnippet(owner, created.id).catch(() => undefined);
        throw snippetMediaError(err);
      }
    }
    const snippet = (await listSnippets(owner, ws)).find((s) => s.id === created.id) ?? created;
    return iJson({ snippet }, 201);
  });
}
