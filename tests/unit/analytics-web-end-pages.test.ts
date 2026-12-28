import { afterAll, describe, expect, it } from 'vitest';
import { nanoid } from 'nanoid';
import { getDb, upsertUser } from '@/lib/db';
import { handleCapture } from '@/lib/analytics/ingest-http';
import { createProject, type ProjectRow } from '@/lib/analytics/projects';
import { runWeb } from '@/lib/analytics/query';

/** Páginas de salida del tablero web: la última página vista de cada visita. */
const created: string[] = [];
afterAll(async () => {
  for (const id of created) {
    await getDb().prepare('DELETE FROM analytics_events WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_sessions WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_projects WHERE id = ?').run(id);
  }
});

async function setup(): Promise<ProjectRow> {
  const user = await upsertUser({ email: `an-end-${nanoid(8)}@test.dev` });
  const project = await createProject(user.id, user.id, 'End pages');
  created.push(project.id);
  return project;
}

const capture = (key: string, event: string, who: string, properties: Record<string, unknown>) =>
  handleCapture(
    new Request('http://x/api/ingest/e', {
      method: 'POST',
      headers: { 'user-agent': 'Mozilla/5.0 Chrome/130.0 Safari/537.36', origin: 'http://shop.test', 'x-forwarded-for': '203.0.113.1' },
      body: JSON.stringify({ api_key: key, event, distinct_id: who, properties }),
    }),
  );
const tick = () => new Promise((r) => setTimeout(r, 5));
const rows = (r: Array<{ key: string; visitors: number; views: number }>) => r.map((x) => [x.key, x.visitors, x.views]).sort();

describe('end pages', () => {
  it('lists the last page of each visit, next to the first one', async () => {
    const project = await setup();
    const k = project.public_key;
    for (const path of ['/', '/pricing', '/signup']) {
      await capture(k, '$pageview', 'a', { $session_id: 'sa', $pathname: path });
      await tick();
    }
    // Un evento que no es un pageview, después, no cambia la página de salida.
    await capture(k, 'clicked', 'a', { $session_id: 'sa', $pathname: '/signup-modal' });
    await capture(k, '$pageview', 'b', { $session_id: 'sb', $pathname: '/pricing' });
    await tick();
    await capture(k, '$pageview', 'c', { $session_id: 'sc', $pathname: '/' });
    await tick();
    await capture(k, '$pageview', 'c', { $session_id: 'sc', $pathname: '/pricing' });

    const web = await runWeb(project, { kind: 'web', dateRange: { from: '-1d' }, compare: false });
    expect(rows(web.entries)).toEqual([
      ['/', 2, 2],
      ['/pricing', 1, 1],
    ]);
    expect(rows(web.exits)).toEqual([
      ['/pricing', 2, 2],
      ['/signup', 1, 1],
    ]);
  });

  it('follows the page filters: only visits with a matching pageview', async () => {
    const project = await setup();
    const k = project.public_key;
    await capture(k, '$pageview', 'a', { $session_id: 'sa', $pathname: '/blog' });
    await tick();
    await capture(k, '$pageview', 'a', { $session_id: 'sa', $pathname: '/signup' });
    await capture(k, '$pageview', 'b', { $session_id: 'sb', $pathname: '/docs' });
    const web = await runWeb(project, { kind: 'web', dateRange: { from: '-1d' }, compare: false, filters: [{ key: 'path', value: '/blog' }] });
    expect(rows(web.exits)).toEqual([['/signup', 1, 1]]);
  });
});
