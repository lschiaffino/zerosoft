import { after, NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew, type Ctx } from '@/lib/crew/http';
import { followUpTask, startTask } from '@/lib/crew/core';
import { runnerState } from '@/lib/crew/runner';
import { FEEDBACK_LIMITS, LIMITS, isFeedbackId } from '@/lib/crew/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noteSchema = z.object({
  path: z.string().min(1).max(500),
  kind: z.enum(['add', 'del', 'ctx']),
  line: z.number().int().min(1),
  // Con rango, una línea de código por renglón (cleanNotes las vuelve a recortar).
  code: z.string().max((LIMITS.noteCode + 2) * LIMITS.noteRange).default(''),
  text: z.string().min(1).max(LIMITS.note),
  /** La primera línea de una nota sobre un rango; `kind` y `line` son la última. */
  from: z.object({ kind: z.enum(['add', 'del', 'ctx']), line: z.number().int().min(1) }).optional(),
});
const followUpSchema = z
  .object({
    prompt: z.string().max(LIMITS.prompt).default(''),
    notes: z.array(noteSchema).max(LIMITS.notes).default([]),
    // Checks y comentarios del PR que eligió: solo los ids; el servidor los vuelve a leer de GitHub.
    feedback: z
      .array(z.string().refine(isFeedbackId))
      .max(FEEDBACK_LIMITS.checks + FEEDBACK_LIMITS.comments)
      .default([]),
    /** Cambia el modelo (o el nivel de razonamiento de Codex) desde esta ronda; sin él, sigue con el de antes y '' vuelve al del agente. */
    model: z.string().max(20).optional(),
  })
  .refine((v) => v.prompt.trim().length > 0 || v.notes.length > 0 || v.feedback.length > 0, { message: 'prompt_required' });

/**
 * POST: un pedido de seguimiento sobre una tarea terminada (solo quien la creó), con las notas en líneas del diff que
 * dejó al revisar y los checks en rojo y comentarios del PR que eligió (van dentro del pedido; alcanza con eso y sin
 * texto). Retoma en la misma rama con los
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
