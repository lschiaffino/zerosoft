import { deleteSnippet, listSnippets, updateSnippet } from '@/lib/inbox/core';
import { iJson, parseBody, withOwnerWs } from '@/lib/inbox/http';
import { snippetPatchSchema } from '@/lib/inbox/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withOwnerWs(async (owner, { ws }) => {
    await updateSnippet(owner, id, await parseBody(req, snippetPatchSchema), ws);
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
