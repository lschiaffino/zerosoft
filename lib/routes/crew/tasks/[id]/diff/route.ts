import { NextRequest } from 'next/server';
import { cJson, withCrew, type Ctx } from '@/lib/crew/http';
import { getDiff } from '@/lib/crew/core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET: el diff de los cambios del agente contra la rama base y la lista de archivos. */
export async function GET(_req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const { id } = await ctx.params;
    return cJson(await getDiff(actor, id));
  });
}
