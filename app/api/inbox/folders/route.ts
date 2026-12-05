import { createFolder, folderOverview, listFolders, reorderFolders } from '@/lib/inbox/core';
import { iJson, parseBody, withOwner } from '@/lib/inbox/http';
import { folderCreateSchema, reorderSchema } from '@/lib/inbox/schemas';
import { parseFolderAi, parseRule } from '@/lib/inbox/types';
import { backfillAiLabels } from '@/lib/inbox/ai-labels';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return withOwner(async (owner) => iJson(await folderOverview(owner)));
}

export async function POST(req: Request) {
  return withOwner(async (owner) => {
    const { backfill, ...body } = await parseBody(req, folderCreateSchema);
    const ai = parseFolderAi(body.ai);
    const folder = await createFolder(owner, { ...body, rule: parseRule(body.rule), ai });
    // "Aplicar también a la bandeja": los últimos correos pasan por la etiqueta en el próximo minuto.
    if (ai && backfill) await backfillAiLabels(owner);
    return iJson({ folder }, 201);
  });
}

/** Orden de las carpetas (arrastrar en la barra). */
export async function PUT(req: Request) {
  return withOwner(async (owner) => {
    const { ids } = await parseBody(req, reorderSchema);
    await reorderFolders(owner, ids);
    return iJson({ folders: await listFolders(owner) });
  });
}
