import { NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew } from '@/lib/crew/http';
import { draftPlan } from '@/lib/crew/core';
import { LIMITS } from '@/lib/crew/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  repo: z.string().min(3).max(141),
  baseBranch: z.string().max(LIMITS.branch).optional(),
  request: z.string().min(1).max(LIMITS.prompt),
});

/**
 * POST: el coordinador propone cómo repartir un pedido grande en partes (de 2 a 6) que corren en paralelo, cada una en
 * su tarea. Solo un repo de tus cuentas de GitHub. No guarda nada: vuelve para revisarlo y editarlo antes de crear.
 */
export async function POST(req: NextRequest) {
  return withCrew(async ({ actor }) => {
    const limited = await crewLimit(`plan:${actor.person}`, 30, 3600);
    if (limited) return limited;
    const input = await parseBody(req, schema);
    return cJson({ parts: await draftPlan(actor, input) });
  });
}
