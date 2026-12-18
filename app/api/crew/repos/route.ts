import { NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew } from '@/lib/crew/http';
import { listRepoEnvs, listRepos, saveRepoEnv } from '@/lib/crew/core';
import { runnerState } from '@/lib/crew/runner';
import { workspaceModelKeys } from '@/lib/crew/keys';
import { LIMITS } from '@/lib/crew/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET: repos de tus cuentas de GitHub (Fleet) y si este servidor puede correr agentes (qué falta, nunca valores).
 * Con ?envs=1, también el entorno de cada repo (el comando que prepara la VM) y si quien pide puede cambiarlo.
 */
export async function GET(req: NextRequest) {
  return withCrew(async ({ actor }) => {
    if (new URL(req.url).searchParams.get('envs') === '1') {
      const { envs, canEdit } = await listRepoEnvs(actor);
      return cJson({ envs, canEdit });
    }
    const { repos, connections } = await listRepos(actor);
    return cJson({ repos, connections, runner: runnerState(await workspaceModelKeys(actor.ws)) });
  });
}

const putSchema = z.object({ repo: z.string().max(140), setup: z.string().max(LIMITS.setup * 2) });

/**
 * PUT: guarda el entorno de un repo del workspace (vacío lo borra). Solo dueñas y admins, y solo un repo que tienen en
 * una de sus cuentas de GitHub. Corre en las tareas que arrancan después, de cualquier persona del workspace.
 */
export async function PUT(req: NextRequest) {
  return withCrew(async ({ actor }) => {
    const limited = await crewLimit(`env:${actor.person}`, 30, 60);
    if (limited) return limited;
    const input = await parseBody(req, putSchema);
    return cJson({ env: await saveRepoEnv(actor, input.repo, input.setup) });
  });
}
