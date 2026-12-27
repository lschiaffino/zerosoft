import { NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, parseBody, withCrew, type Ctx } from '@/lib/crew/http';
import { workspacePrompt } from '@/lib/crew/workspaces';
import { FEEDBACK_LIMITS, LIMITS, isFeedbackId } from '@/lib/crew/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const note = z.object({
  path: z.string().min(1).max(1000),
  kind: z.enum(['add', 'del', 'ctx']),
  line: z.number().int().min(1).max(10_000_000),
  code: z.string().max(4000),
  text: z.string().max(LIMITS.note * 2),
});

const schema = z.object({
  notes: z.array(note).max(LIMITS.notes * 2).optional(),
  feedback: z.array(z.string().refine(isFeedbackId)).max(FEEDBACK_LIMITS.comments + FEEDBACK_LIMITS.checks).optional(),
});

/**
 * POST: arma el texto para el agente con tus notas del diff y lo que elegiste del PR (el texto del PR se vuelve a leer
 * de GitHub). El navegador lo pega en la terminal del agente. Nada se guarda.
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const { id } = await ctx.params;
    return cJson({ text: await workspacePrompt(actor, id, await parseBody(req, schema, 64 * 1024)) });
  });
}
