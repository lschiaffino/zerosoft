import { NextRequest } from 'next/server';
import { cJson, crewLimit, withCrew, type Ctx } from '@/lib/crew/http';
import { draftTaskPrText } from '@/lib/crew/core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST: redacta con el modelo el título y la descripción del PR (o el mensaje del commit que sube un seguimiento) desde
 * el diff de la tarea. Solo quien la creó. No guarda nada: vuelve para revisarlo antes de abrir o subir.
 */
export async function POST(_req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const limited = await crewLimit(`pr-text:${actor.person}`, 30, 3600);
    if (limited) return limited;
    const { id } = await ctx.params;
    return cJson({ draft: await draftTaskPrText(actor, id) });
  });
}
