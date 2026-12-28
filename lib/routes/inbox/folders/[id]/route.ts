import { deleteFolder, listFolders, moveFolder, updateFolder } from '@/lib/inbox/core';
import { iJson, parseBody, withOwner } from '@/lib/inbox/http';
import { folderPatchSchema } from '@/lib/inbox/schemas';
import { parseFolderAi, parseRule } from '@/lib/inbox/types';
import { backfillAiLabels } from '@/lib/inbox/ai-labels';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withOwner(async (owner) => {
    const { move, backfill, ...body } = await parseBody(req, folderPatchSchema);
    if (move) await moveFolder(owner, id, move.parentId, move.before);
    const ai = body.ai === undefined ? undefined : parseFolderAi(body.ai);
    await updateFolder(owner, id, { ...body, rule: body.rule === undefined ? undefined : parseRule(body.rule), ai });
    const folders = await listFolders(owner);
    // "Aplicar también a la bandeja": los últimos correos pasan por las etiquetas en el próximo minuto.
    if (backfill && folders.find((f) => f.id === id)?.ai) await backfillAiLabels(owner);
    return iJson({ folders });
  });
}

/** Borra la carpeta (los chats quedan; las subcarpetas suben un nivel). */
export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withOwner(async (owner) => {
    await deleteFolder(owner, id);
    return iJson({ folders: await listFolders(owner) });
  });
}
