import { NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew } from '@/lib/crew/http';
import { saveSpendLimit, spendState } from '@/lib/crew/spend';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET: lo que gastaron los agentes de Crew del workspace este mes (UTC), el tope del mes si hay uno, si se llegó y si
 * quien pide puede cambiarlo.
 */
export async function GET() {
  return withCrew(async ({ actor }) => cJson({ spend: await spendState(actor.ws), canEdit: !!actor.admin }));
}

const putSchema = z.object({ limitUsd: z.union([z.number(), z.string().max(20), z.null()]) });

/**
 * PUT: pone o cambia el tope mensual en dólares (hasta dos decimales, de 0.01 a 100000); null o '' lo saca. Solo
 * dueñas y admins. Con el tope alcanzado no arrancan tareas ni seguimientos nuevos hasta el mes que viene.
 */
export async function PUT(req: NextRequest) {
  return withCrew(async ({ actor }) => {
    const limited = await crewLimit(`spend:${actor.person}`, 20, 60);
    if (limited) return limited;
    const input = await parseBody(req, putSchema, 1024);
    return cJson({ spend: await saveSpendLimit(actor, input.limitUsd), canEdit: true });
  });
}
