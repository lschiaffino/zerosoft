import { NextRequest } from 'next/server';
import { cJson, withCrew } from '@/lib/crew/http';
import { repoIssuePrefill, repoIssues } from '@/lib/crew/core';
import { CrewError, GH_ISSUE_LIMITS } from '@/lib/crew/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET ?repo=owner/name: los issues abiertos de un repo de tus cuentas de GitHub (Fleet), los más recientes primero.
 * Con `&q=`, los que coinciden (un número trae ese issue). Con `&number=`, ese issue con el título y el pedido para
 * arrancar una tarea. Lee de GitHub con tu token, solo cuando lo pedís; no escribe en la base ni en GitHub (por eso
 * sin límite propio: manda el de GitHub para ese token).
 */
export async function GET(req: NextRequest) {
  return withCrew(async ({ actor }) => {
    const params = req.nextUrl.searchParams;
    const repo = params.get('repo') ?? '';
    if (repo.length > 141) throw new CrewError('repo_not_found', 400);
    const n = params.get('number');
    if (n !== null) {
      if (!/^\d{1,9}$/.test(n)) throw new CrewError('gh_issue_not_found', 404);
      return cJson({ issue: await repoIssuePrefill(actor, repo, Number(n)) });
    }
    const q = (params.get('q') ?? '').slice(0, GH_ISSUE_LIMITS.query);
    return cJson({ issues: await repoIssues(actor, repo, q) });
  });
}
