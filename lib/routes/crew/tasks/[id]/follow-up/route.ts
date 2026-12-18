import { after, NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew, type Ctx } from '@/lib/crew/http';
import { followUpTask, startTask } from '@/lib/crew/core';
import { runnerState } from '@/lib/crew/runner';
import { LIMITS } from '@/lib/crew/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noteSchema = z.object({
  path: z.string().min(1).max(500),
  kind: z.enum(['add', 'del', 'ctx']),
  line: z.number().int().min(1),
  code: z.string().max(LIMITS.noteCode * 4).default(''),
  text: z.string().min(1).max(LIMITS.note),
});
const followUpSchema = z
  .object({ prompt: z.string().max(LIMITS.prompt).default(''), notes: z.array(noteSchema).max(LIMITS.notes).default([]) })
  .refine((v) => v.prompt.trim().length > 0 || v.notes.length > 0, { message: 'prompt_required' });

/**
 * POST: un pedido de seguimiento sobre una tarea terminada (solo quien la creó), con las notas en líneas del diff que
 * dejó al revisar (van dentro del pedido; alcanza con notas y sin texto). Retoma en la misma rama con los
 * cambios que ya hizo el agente: la tarea vuelve a la cola y su VM nueva arranca después de responder (si no
 * llega, la arranca el cron).
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const limited = runnerState().fake ? null : await crewLimit(`create:${actor.person}`, 60, 3600);
    if (limited) return limited;
    const { id } = await ctx.params;
    const input = await parseBody(req, followUpSchema, 96 * 1024);
    const task = await followUpTask(actor, id, input);
    after(() => startTask(task.id).catch(() => null));
    return cJson({ task });
  });
}
