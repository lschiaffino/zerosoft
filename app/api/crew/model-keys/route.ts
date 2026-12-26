import { NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew } from '@/lib/crew/http';
import { deleteModelKey, listModelKeys, saveModelKey, workspaceModelKeys } from '@/lib/crew/keys';
import { runnerState } from '@/lib/crew/runner';
import { MODEL_PROVIDERS } from '@/lib/crew/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET: las claves propias del modelo del workspace (sin el valor: si hay, sus últimos 4, quién y cuándo) y qué corre. */
export async function GET() {
  return withCrew(async ({ actor }) => {
    const [{ keys, canEdit }, own] = await Promise.all([listModelKeys(actor), workspaceModelKeys(actor.ws)]);
    return cJson({ keys, canEdit, runner: runnerState(own) });
  });
}

const putSchema = z.object({ provider: z.enum(MODEL_PROVIDERS), key: z.string().max(400) });

/**
 * PUT: guarda o reemplaza la clave de un proveedor (anthropic, openai). Solo dueñas y admins. Las tareas que arranquen
 * después, de cualquier persona del workspace, corren con ella.
 */
export async function PUT(req: NextRequest) {
  return withCrew(async ({ actor }) => {
    const limited = await crewLimit(`model-key:${actor.person}`, 20, 60);
    if (limited) return limited;
    const input = await parseBody(req, putSchema, 4096);
    const key = await saveModelKey(actor, input.provider, input.key);
    return cJson({ key, runner: runnerState(await workspaceModelKeys(actor.ws)) });
  });
}

/** DELETE ?provider=anthropic|openai: borra la clave; las tareas siguientes vuelven a la del servidor (si hay). */
export async function DELETE(req: NextRequest) {
  return withCrew(async ({ actor }) => {
    const limited = await crewLimit(`model-key:${actor.person}`, 20, 60);
    if (limited) return limited;
    const provider = z.enum(MODEL_PROVIDERS).safeParse(new URL(req.url).searchParams.get('provider'));
    if (!provider.success) return cJson({ error: 'invalid_input' }, 400);
    const key = await deleteModelKey(actor, provider.data);
    return cJson({ key, runner: runnerState(await workspaceModelKeys(actor.ws)) });
  });
}
