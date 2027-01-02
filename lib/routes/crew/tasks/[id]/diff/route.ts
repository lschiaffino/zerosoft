import { NextRequest } from 'next/server';
import { cJson, crewLimit, withCrew, type Ctx } from '@/lib/crew/http';
import { getDiff, taskBaseFile } from '@/lib/crew/core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET: el diff de los cambios del agente contra la rama base y la lista de archivos. Con `?path=`, ese archivo del diff
 * como estaba en el commit base (`{ file: { path, text } }`), leído de GitHub con tu cuenta, para ver las líneas sin
 * cambios entre bloques: solo quien creó la tarea.
 */
export async function GET(req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const { id } = await ctx.params;
    const path = req.nextUrl.searchParams.get('path');
    if (path === null) return cJson(await getDiff(actor, id));
    const limited = await crewLimit(`diff-file:${actor.person}`, 300, 3600);
    if (limited) return limited;
    return cJson({ file: await taskBaseFile(actor, id, path) });
  });
}
