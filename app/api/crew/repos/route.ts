import { cJson, withCrew } from '@/lib/crew/http';
import { listRepos } from '@/lib/crew/core';
import { runnerState } from '@/lib/crew/runner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET: repos de tus cuentas de GitHub (Fleet) y si este servidor puede correr agentes (qué falta, nunca valores). */
export async function GET() {
  return withCrew(async ({ actor }) => {
    const { repos, connections } = await listRepos(actor);
    return cJson({ repos, connections, runner: runnerState() });
  });
}
