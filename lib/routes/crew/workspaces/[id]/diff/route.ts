import { NextRequest } from 'next/server';
import { cJson, withCrew, type Ctx } from '@/lib/crew/http';
import { workspaceDiff } from '@/lib/crew/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET: los cambios del workspace contra su commit base, leídos de la VM en el momento (nada se guarda). */
export async function GET(_req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const { id } = await ctx.params;
    return cJson(await workspaceDiff(actor, id));
  });
}
