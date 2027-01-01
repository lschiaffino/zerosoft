import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { ISSUE_SORTS } from '@/lib/track-views';
import { COUNTABLE_GROUPS, listAllIssues, MY_ISSUES_TABS, type MyIssuesTab } from '@/lib/track-data';
import { decodeFilter, tzOffsetParam } from '@/lib/track-filter';
import { dayParam, pageParams, sortParam, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const group = (v: string | null) => ((COUNTABLE_GROUPS as readonly string[]).includes(v ?? '') ? (v as string) : undefined);

/** Issues de todos los proyectos activos del workspace (página Issues), paginados. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const sp = req.nextUrl.searchParams;
  const { page, pageSize } = pageParams(sp);
  const result = await listAllIssues(user.team?.id ?? null, user.id, {
    sort: sortParam(sp, ISSUE_SORTS),
    q: sp.get('q') ?? undefined,
    filter: decodeFilter(sp.get('filter')),
    today: dayParam(sp.get('today')),
    tzOffset: tzOffsetParam(sp.get('tz')),
    topLevel: sp.get('topLevel') === '1',
    // Lista compartida: ?mine=assigned|created|subscribed|activity|reviews (Mis issues), ?planId= (project), ?projectId= (team).
    mine: (MY_ISSUES_TABS as readonly string[]).includes(sp.get('mine') ?? '') ? { userId: realUserId(user), tab: sp.get('mine') as MyIssuesTab } : undefined,
    planId: sp.get('planId') ?? undefined,
    projectId: sp.get('projectId') ?? undefined,
    // ?subTeams=1 con projectId: también los issues de sus sub-teams (vista de un team padre).
    subTeams: sp.get('subTeams') === '1',
    // ?cycleId=: la vista de trabajo de un cycle (los issues que tiene hoy).
    cycleId: sp.get('cycleId') || undefined,
    // ?labelId=a,b: la página de un label (issues con alguno de esos labels).
    labelIds: sp.get('labelId')?.split(',').map((v) => v.trim()).filter(Boolean).slice(0, 50) || undefined,
    // Pestañas del team (All / Active / Backlog): status permitidos.
    statusId: sp.get('statusId')?.split(',').map((v) => v.trim()).filter(Boolean) || undefined,
    // Totales reales por grupo y sub-grupo para los encabezados de la lista.
    groupBy: group(sp.get('groupBy')),
    subGroupBy: group(sp.get('subGroupBy')),
    completed: sp.get('completed') === 'none' || sp.get('completed') === 'week' ? (sp.get('completed') as 'none' | 'week') : undefined,
    page,
    pageSize,
  });
  return NextResponse.json(result);
}
