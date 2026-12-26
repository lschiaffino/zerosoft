import { NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew, type Ctx } from '@/lib/crew/http';
import { crewFake, setWorkspacePreview, workspacePreview } from '@/lib/crew/runner';
import { workspaceForTerminal } from '@/lib/crew/workspaces';
import { PREVIEW_PORTS } from '@/lib/crew/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET: el puerto que la VM del workspace muestra ahora y su dirección, o `preview: null`. Solo la dueña. */
export async function GET(_req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const { id } = await ctx.params;
    const row = await workspaceForTerminal(actor, id);
    return cJson({ preview: await workspacePreview(row.sandbox_name) });
  });
}

const schema = z.object({ port: z.number().int().min(PREVIEW_PORTS.min).max(PREVIEW_PORTS.max).nullable() });

/**
 * PUT { port }: expone ese puerto de la VM (reemplaza al anterior) para verlo en la pestaña Vista previa; `null` deja
 * de exponerlo. La dirección es pública mientras está prendida. No escribe en la base.
 */
export async function PUT(req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const limited = crewFake() ? null : await crewLimit(`ws-preview:${actor.person}`, 60, 3600);
    if (limited) return limited;
    const { id } = await ctx.params;
    const { port } = await parseBody(req, schema);
    const row = await workspaceForTerminal(actor, id);
    return cJson({ preview: await setWorkspacePreview(row.sandbox_name, port) });
  });
}
