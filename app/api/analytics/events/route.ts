import { NextRequest, NextResponse } from 'next/server';
import { eventNames, liveEvents } from '@/lib/analytics/query';
import { actorProject, analyticsActor, isResponse } from '@/lib/analytics/http';
import { parseEventsFilters } from '@/lib/analytics/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const num = (v: string | null) => (v && /^\d{1,15}$/.test(v) ? Number(v) : null);

/**
 * Eventos del proyecto (pestaña Actividad): ?after= para lo nuevo, ?before= para lo anterior,
 * ?event= para un evento, ?filters= (JSON, filtros de propiedades), ?since= y ?until= (ms).
 */
export async function GET(req: NextRequest) {
  const actor = await analyticsActor(req, 'read');
  if (isResponse(actor)) return actor;
  const sp = req.nextUrl.searchParams;
  const project = await actorProject(actor, sp.get('project'));
  if (isResponse(project)) return project;
  if (sp.get('names') === '1') return NextResponse.json({ names: await eventNames(project) });
  const filters = parseEventsFilters(sp.get('filters'));
  if (filters === null) return NextResponse.json({ error: 'invalid_filters' }, { status: 400 });
  const events = await liveEvents(project, {
    after: num(sp.get('after')),
    before: num(sp.get('before')),
    event: sp.get('event')?.slice(0, 200) || null,
    distinctId: sp.get('distinct_id')?.slice(0, 200) || null,
    filters,
    since: num(sp.get('since')),
    until: num(sp.get('until')),
    limit: num(sp.get('limit')) ?? 100,
  });
  return NextResponse.json({ events });
}
