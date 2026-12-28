import { NextRequest } from 'next/server';
import { cJson, withCrew, type Ctx } from '@/lib/crew/http';
import { cancelTask } from '@/lib/crew/core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST: cancela una tarea en cola o corriendo y detiene su VM (solo quien la creó). */
export async function POST(_req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const { id } = await ctx.params;
    return cJson({ task: await cancelTask(actor, id) });
  });
}
