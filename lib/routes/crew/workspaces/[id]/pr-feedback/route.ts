import { NextRequest } from 'next/server';
import { cJson, crewLimit, withCrew, type Ctx } from '@/lib/crew/http';
import { workspacePrFeedback } from '@/lib/crew/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET: los checks en rojo y los comentarios del PR del workspace, leídos de GitHub cuando lo pedís. */
export async function GET(_req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const limited = await crewLimit(`ws-prfb:${actor.person}`, 60, 3600);
    if (limited) return limited;
    const { id } = await ctx.params;
    return cJson({ feedback: await workspacePrFeedback(actor, id) });
  });
}
