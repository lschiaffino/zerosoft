import { NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew } from '@/lib/crew/http';
import { notifyPref, saveNotifyPref } from '@/lib/crew/notify';
import { CREW_NOTIFY } from '@/lib/crew/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET: las preferencias de Crew de quien pide en este workspace. `notify`: cuándo avisarle que una tarea suya terminó. */
export async function GET() {
  return withCrew(async ({ actor }) => cJson({ notify: await notifyPref(actor.ws, actor.person) }));
}

const putSchema = z.object({ notify: z.enum(CREW_NOTIFY) });

/**
 * PUT: cambia cuándo avisarle a quien pide que una tarea suya terminó: 'all' (lista o falló), 'failed' (solo si falló)
 * u 'off'. El aviso llega a la bandeja de la suite y, si prendió los avisos del navegador, como push.
 */
export async function PUT(req: NextRequest) {
  return withCrew(async ({ actor }) => {
    const limited = await crewLimit(`prefs:${actor.person}`, 30, 60);
    if (limited) return limited;
    const input = await parseBody(req, putSchema, 1024);
    return cJson({ notify: await saveNotifyPref(actor, input.notify) });
  });
}
