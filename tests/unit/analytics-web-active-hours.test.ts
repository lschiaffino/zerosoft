import { afterAll, describe, expect, it } from 'vitest';
import { nanoid } from 'nanoid';
import { getDb, upsertUser } from '@/lib/db';
import { storeEvents } from '@/lib/analytics/ingest';
import type { CleanEvent } from '@/lib/analytics/ingest-core';
import { createProject, updateProject } from '@/lib/analytics/projects';
import { runWeb } from '@/lib/analytics/query';
import { activeHoursGrid } from '@/lib/analytics/web-core';
import { cellStrength } from '@/components/analytics/WebActiveHours';

/** Horas activas del tablero web: visitantes y pageviews por día y hora, en la zona del proyecto. */
const created: string[] = [];
afterAll(async () => {
  for (const id of created) {
    await getDb().prepare('DELETE FROM analytics_events WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_sessions WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_projects WHERE id = ?').run(id);
  }
});

let n = 0;
const pv = (who: string, ts: number): CleanEvent => ({
  event: '$pageview',
  distinctId: who,
  properties: { $pathname: '/', $session_id: `s-${who}-${ts}` },
  ts,
  uuid: `ah-${nanoid(6)}-${n++}`,
  set: null,
  setOnce: null,
});

describe('activeHoursGrid', () => {
  it('puts Monday first and ignores what is not a day or an hour', () => {
    const g = activeHoursGrid([
      { dow: 1, hour: 9, visitors: 2, views: 5 }, // lunes
      { dow: 0, hour: 23, visitors: 1, views: 1 }, // domingo
      { dow: 7, hour: 1, visitors: 9, views: 9 },
      { dow: 2, hour: 24, visitors: 9, views: 9 },
    ]);
    expect(g.visitors).toHaveLength(7);
    expect(g.visitors.every((r) => r.length === 24)).toBe(true);
    expect(g.visitors[0][9]).toBe(2);
    expect(g.pageviews[0][9]).toBe(5);
    expect(g.visitors[6][23]).toBe(1);
    expect(g.visitors.flat().reduce((a, b) => a + b, 0)).toBe(3);
  });

  it('shades cells from 10% to 85%, and empty cells not at all', () => {
    expect(cellStrength(0, 10)).toBe(0);
    expect(cellStrength(10, 10)).toBe(85);
    expect(cellStrength(1, 10)).toBe(18);
    expect(cellStrength(3, 0)).toBe(0);
  });
});

describe('active hours in the web overview', () => {
  it('counts by day and hour in the project time zone', async () => {
    const user = await upsertUser({ email: `an-hours-${nanoid(8)}@test.dev` });
    let project = await createProject(user.id, user.id, 'Hours');
    created.push(project.id);
    project = (await updateProject(project.workspace_id, project.id, { tzName: 'America/Argentina/Buenos_Aires' }))!;

    // Ayer a las 15:00 UTC = 12:00 en Buenos Aires (UTC−3, sin horario de verano).
    const now = Date.now();
    const day = new Date(now - 24 * 3600_000);
    const at = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 15, 0, 0);
    await storeEvents(project, [pv('a', at), pv('a', at + 60_000), pv('b', at + 120_000)], null);

    const web = await runWeb(project, { kind: 'web', dateRange: { from: '-7d' }, compare: false }, now);
    const local = new Date(at - 3 * 3600_000);
    const row = (local.getUTCDay() + 6) % 7;
    expect(web.activeHours.visitors[row][12]).toBe(2);
    expect(web.activeHours.pageviews[row][12]).toBe(3);
    expect(web.activeHours.pageviews.flat().reduce((a, b) => a + b, 0)).toBe(3);
  });
});
