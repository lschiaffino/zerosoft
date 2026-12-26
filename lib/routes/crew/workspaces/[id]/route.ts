import { NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, parseBody, withCrew, type Ctx } from '@/lib/crew/http';
import { deleteWorkspace, ownWorkspace, updateWorkspace, workspaceDto } from '@/lib/crew/workspaces';
import { WS_LIMITS } from '@/lib/crew/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET: un workspace tuyo (su estado: creándose, listo, falló, archivado). */
export async function GET(_req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const { id } = await ctx.params;
    return cJson({ workspace: workspaceDto(await ownWorkspace(actor, id)) });
  });
}

const patchSchema = z.object({ name: z.string().max(WS_LIMITS.name).optional(), archived: z.boolean().optional(), seedSent: z.literal(true).optional() });

/** PATCH: renombrar, archivar (detiene la VM, los archivos quedan), reabrir o dar por mandado el pedido del issue. */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const { id } = await ctx.params;
    return cJson({ workspace: await updateWorkspace(actor, id, await parseBody(req, patchSchema)) });
  });
}

/** DELETE: borra el workspace y su VM. La rama en GitHub (si abriste un PR) queda. */
export async function DELETE(_req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const { id } = await ctx.params;
    await deleteWorkspace(actor, id);
    return cJson({ ok: true });
  });
}
