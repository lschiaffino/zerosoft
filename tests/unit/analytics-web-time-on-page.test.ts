import { afterAll, describe, expect, it } from 'vitest';
import { nanoid } from 'nanoid';
import { getDb, upsertUser } from '@/lib/db';
import { handleCapture } from '@/lib/analytics/ingest-http';
import { createProject, type ProjectRow } from '@/lib/analytics/projects';
import { runWeb, TIME_ON_PAGE_CAP_MS } from '@/lib/analytics/query';

/** Tiempo promedio en cada página del tablero web: del pageview al siguiente de la misma visita. */
const created: string[] = [];
afterAll(async () => {
  for (const id of created) {
    await getDb().prepare('DELETE FROM analytics_events WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_sessions WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_projects WHERE id = ?').run(id);
  }
});

async function setup(): Promise<ProjectRow> {
  const user = await upsertUser({ email: `an-top-${nanoid(8)}@test.dev` });
  const project = await createProject(user.id, user.id, 'Time on page');
  created.push(project.id);
  return project;
}

/** Una visita en un lote, con los tiempos explícitos (ms desde `start`). */
async function visit(key: string, who: string, start: number, views: Array<[path: string, atMs: number, extra?: Record<string, unknown>]>, event = '$pageview') {
  const res = await handleCapture(
    new Request('http://x/api/ingest/e', {
      method: 'POST',
      headers: { 'user-agent': 'Mozilla/5.0 Chrome/130.0 Safari/537.36', origin: 'http://shop.test', 'x-forwarded-for': '203.0.113.1' },
      body: JSON.stringify({
        api_key: key,
        batch: views.map(([path, at, extra]) => ({
          event,
          distinct_id: who,
          timestamp: new Date(start + at).toISOString(),
          properties: { $session_id: `s-${who}`, $host: 'shop.test', $pathname: path, ...extra },
        })),
      }),
    }),
  );
  expect(res.status).toBe(200);
}

describe('time on page', () => {
  it('averages the time to the next page of the same visit, without the last page', async () => {
    const project = await setup();
    const k = project.public_key;
    const start = Date.now() - 3 * 60 * 60_000;
    // a: / 10 s, /pricing 30 s, /signup es la última (no cuenta).
    await visit(k, 'a', start, [
      ['/', 0],
      ['/pricing', 10_000],
      ['/signup', 40_000],
    ]);
    // b: / 20 s y /pricing es la última.
    await visit(k, 'b', start, [
      ['/', 0],
      ['/pricing', 20_000],
    ]);
    // Un evento que no es un pageview en el medio no corta el tiempo.
    await visit(k, 'b', start, [['/pricing', 25_000]], 'clicked');

    const web = await runWeb(project, { kind: 'web', dateRange: { from: '-24h' }, compare: false });
    expect(web.timeOnPage).toEqual({ '/': 15, '/pricing': 30 });
  });

  it('caps a forgotten tab at the session timeout', async () => {
    const project = await setup();
    const start = Date.now() - 5 * 60 * 60_000;
    await visit(project.public_key, 'c', start, [
      ['/docs', 0],
      ['/docs/api', 3 * 60 * 60_000],
    ]);
    const web = await runWeb(project, { kind: 'web', dateRange: { from: '-24h' }, compare: false });
    expect(web.timeOnPage).toEqual({ '/docs': TIME_ON_PAGE_CAP_MS / 1000 });
  });

  it('follows the page filters', async () => {
    const project = await setup();
    const k = project.public_key;
    const start = Date.now() - 2 * 60 * 60_000;
    await visit(k, 'd', start, [
      ['/', 0, { utm_source: 'newsletter' }],
      ['/blog', 40_000],
    ]);
    await visit(k, 'e', start, [
      ['/', 0],
      ['/blog', 10_000],
    ]);
    const web = await runWeb(project, { kind: 'web', dateRange: { from: '-24h' }, compare: false, filters: [{ key: 'utm', value: 'newsletter' }] });
    expect(web.timeOnPage).toEqual({ '/': 40 });
  });
});
