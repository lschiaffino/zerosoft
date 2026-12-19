import { deleteSnippet, listSnippets, setSnippetMedia, updateSnippet } from '@/lib/inbox/core';
import { iJson, parseBody, withOwnerWs } from '@/lib/inbox/http';
import { snippetPatchSchema } from '@/lib/inbox/schemas';
import { isMultipart, readSnippetForm, snippetMediaError } from '@/lib/inbox/snippet-form';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** JSON con los campos a cambiar, o multipart con ellos y `file` (el archivo nuevo) o `removeMedia=1` (sacarlo). */
export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withOwnerWs(async (owner, { ws }) => {
    if (!isMultipart(req)) {
      await updateSnippet(owner, id, await parseBody(req, snippetPatchSchema), ws);
      return iJson({ snippets: await listSnippets(owner, ws) });
    }
    const { input, file, removeMedia } = await readSnippetForm(req);
    // El texto primero (con archivo puede quedar vacío), después el archivo.
    await updateSnippet(owner, id, input, ws, file ? 'set' : removeMedia ? 'remove' : 'keep');
    const had = removeMedia && !file ? !!(await listSnippets(owner)).find((s) => s.id === id)?.media : false;
    if (file || had) {
      try {
        await setSnippetMedia(owner, id, file, ws);
      } catch (err) {
        throw snippetMediaError(err);
      }
    }
    return iJson({ snippets: await listSnippets(owner, ws) });
  });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withOwnerWs(async (owner, { ws }) => {
    await deleteSnippet(owner, id);
    return iJson({ snippets: await listSnippets(owner, ws) });
  });
}
