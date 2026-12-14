import { NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, parseBody, withCrew, type Ctx } from '@/lib/crew/http';
import { deleteTask, getTask, settleTask, updateTask } from '@/lib/crew/core';
import { CrewError, LIMITS } from '@/lib/crew/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET: una tarea (tuya, o compartida con un repo que también ves) con la cola de su salida. */
export async function GET(_req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const { id } = await ctx.params;
    let task = await getTask(actor, id);
    if (!task) throw new CrewError('not_found', 404);
    // Si corre, se fija si terminó (solo lee; escribe si cambió).
    if (task.status === 'running' && (await settleTask(id).catch(() => false))) task = await getTask(actor, id);
    return cJson({ task });
  });
}

const patchSchema = z.object({ title: z.string().max(LIMITS.title).optional(), shared: z.boolean().optional() });

/** PATCH: renombrar o compartir con el workspace (solo quien la creó). */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const { id } = await ctx.params;
    const input = await parseBody(req, patchSchema);
    return cJson({ task: await updateTask(actor, id, input) });
  });
}

/** DELETE: borra la tarea y su resultado; si corría, detiene su VM. La rama y el PR en GitHub quedan. */
export async function DELETE(_req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const { id } = await ctx.params;
    await deleteTask(actor, id);
    return cJson({ ok: true });
  });
}
