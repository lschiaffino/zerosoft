import { NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew } from '@/lib/crew/http';
import { openGroupPr } from '@/lib/crew/core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  group: z.string().min(1).max(64),
  title: z.string().max(1000).optional(),
  body: z.string().max(20_000).optional(),
  draft: z.boolean().optional(),
});

/**
 * POST: junta en un solo pull request los cambios de las partes terminadas de un pedido repartido, con tu token de
 * GitHub (solo quien lo repartió). Con el PR ya abierto, le sube lo nuevo de las partes. 409 `group_conflict` con los
 * archivos que dos partes cambiaron en las mismas líneas: entonces no se abre ni se sube nada.
 */
export async function POST(req: NextRequest) {
  return withCrew(async ({ actor }) => {
    const limited = await crewLimit(`pr:${actor.person}`, 30, 3600);
    if (limited) return limited;
    const { group, ...input } = await parseBody(req, schema);
    const r = await openGroupPr(actor, group, input);
    return r.ok ? cJson({ pr: r.pr }) : cJson({ error: 'group_conflict', conflicts: r.conflicts }, 409);
  });
}
