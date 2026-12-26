import { NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, parseBody, withCrew, type Ctx } from '@/lib/crew/http';
import { saveWorkspaceFile, workspaceFile, workspaceFiles } from '@/lib/crew/workspaces';
import { FILE_LIMITS, isRepoPath } from '@/lib/crew/files';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET: los archivos del repo de un workspace tuyo (`files`, versionados y nuevos, sin los ignorados), o con `?path=` uno
 * solo: texto, imagen (data: URL), binario o demasiado grande, con su sha256. Se lee de la VM; nada se guarda en la base.
 * Solo la dueña, con el workspace listo.
 */
export async function GET(req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const { id } = await ctx.params;
    const path = req.nextUrl.searchParams.get('path');
    if (path === null) return cJson(await workspaceFiles(actor, id));
    return cJson({ file: await workspaceFile(actor, id, path) });
  });
}

const schema = z.object({
  path: z.string().refine(isRepoPath),
  content: z.string().max(FILE_LIMITS.text),
  base: z.string().regex(/^[0-9a-f]{64}$/),
});

/**
 * PUT { path, content, base }: guarda un archivo de texto que ya existe en el repo de la VM. `base` es el sha256 de lo
 * que se abrió: si el archivo cambió desde entonces (el agente lo editó), 409 y no se pisa. No escribe en la base.
 */
export async function PUT(req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const { id } = await ctx.params;
    const body = await parseBody(req, schema, FILE_LIMITS.text * 2 + 4096);
    return cJson(await saveWorkspaceFile(actor, id, body.path, body.content, body.base));
  });
}
