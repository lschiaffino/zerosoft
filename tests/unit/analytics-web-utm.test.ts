import { afterAll, describe, expect, it } from 'vitest';
import { nanoid } from 'nanoid';
import { getDb, upsertUser } from '@/lib/db';
import { handleCapture } from '@/lib/analytics/ingest-http';
import { createProject, type ProjectRow } from '@/lib/analytics/projects';
import { runWeb } from '@/lib/analytics/query';
import { webFiltersSql } from '@/lib/analytics/web-core';
import { parseWebFilters } from '@/lib/analytics/web-more';
import { WEB_FILTER_KEYS } from '@/lib/analytics/more-types';
import { webQuerySchema } from '@/lib/analytics/types';

/** Tile UTM del tablero web: source, medium, campaign, content y term, por visita y como filtro. */
const created: string[] = [];
afterAll(async () => {
  for (const id of created) {
    await getDb().prepare('DELETE FROM analytics_events WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_sessions WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_projects WHERE id = ?').run(id);
  }
});

async function setup(): Promise<ProjectRow> {
  const user = await upsertUser({ email: `an-utm-${nanoid(8)}@test.dev` });
  const project = await createProject(user.id, user.id, 'UTM');
  created.push(project.id);
  return project;
}

const capture = (key: string, who: string, properties: Record<string, unknown>) =>
  handleCapture(
    new Request('http://x/api/ingest/e', {
      method: 'POST',
      headers: { 'user-agent': 'Mozilla/5.0 Chrome/130.0 Safari/537.36', origin: 'http://shop.test', 'x-forwarded-for': '203.0.113.1' },
      body: JSON.stringify({ api_key: key, event: '$pageview', distinct_id: who, properties }),
    }),
  );

const keys = (rows: Array<{ key: string; visitors: number; views: number }>) => rows.map((r) => [r.key, r.visitors, r.views]);

describe('UTM tile', () => {
  it('counts medium, campaign, content and term from the first page of each visit', async () => {
    const project = await setup();
    const k = project.public_key;
    // a: llega por un newsletter con los cinco parámetros y navega a otra página (que no los tiene).
    await capture(k, 'a', { $session_id: 'sa', $pathname: '/landing', utm_source: 'news', utm_medium: 'email', utm_campaign: 'winter', utm_content: 'hero', utm_term: 'shoes' });
    await new Promise((r) => setTimeout(r, 5));
    await capture(k, 'a', { $session_id: 'sa', $pathname: '/two' });
    // b: anuncio, sin content ni term (un term vacío no cuenta).
    await capture(k, 'b', { $session_id: 'sb', $pathname: '/landing', utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'winter', utm_term: '  ' });
    // c: directo.
    await capture(k, 'c', { $session_id: 'sc', $pathname: '/' });

    const web = await runWeb(project, { kind: 'web', dateRange: { from: '-1d' }, compare: false });
    expect(keys(web.utmSources).sort()).toEqual([
      ['google', 1, 1],
      ['news', 1, 2],
    ]);
    expect(keys(web.utmMediums).sort()).toEqual([
      ['cpc', 1, 1],
      ['email', 1, 2],
    ]);
    expect(keys(web.utmCampaigns)).toEqual([['winter', 2, 3]]);
    expect(keys(web.utmContents)).toEqual([['hero', 1, 2]]);
    expect(keys(web.utmTerms)).toEqual([['shoes', 1, 2]]);
  });

  it('filters the whole page by a UTM value, per visit', async () => {
    const project = await setup();
    const k = project.public_key;
    await capture(k, 'a', { $session_id: 'sa', $pathname: '/landing', utm_medium: 'email', utm_content: 'hero' });
    await new Promise((r) => setTimeout(r, 5));
    await capture(k, 'a', { $session_id: 'sa', $pathname: '/two' });
    await capture(k, 'b', { $session_id: 'sb', $pathname: '/other', utm_medium: 'cpc', utm_content: 'footer' });

    const byContent = await runWeb(project, { kind: 'web', dateRange: { from: '-1d' }, compare: false, filters: [{ key: 'utm_content', value: 'hero' }] });
    // La visita entera cuenta: también /two, que no lleva el parámetro.
    expect(byContent.pages.map((p) => p.key).sort()).toEqual(['/landing', '/two']);
    expect(byContent.stats.visitors.value).toBe(1);
    const byMedium = await runWeb(project, { kind: 'web', dateRange: { from: '-1d' }, compare: false, filters: [{ key: 'utm_medium', value: 'cpc' }] });
    expect(byMedium.pages.map((p) => p.key)).toEqual(['/other']);
    expect(keys(byMedium.utmContents)).toEqual([['footer', 1, 1]]);
  });
});

describe('UTM filters in SQL and in the URL', () => {
  it('content and term come from the event properties, as parameters', () => {
    const f = webFiltersSql([
      { key: 'utm_term', value: "x' OR 1=1 --" },
      { key: 'utm_campaign', value: '(none)' },
    ]);
    expect(f.sql).toBe(`NULLIF(trim(json_extract(e.properties, '$.utm_term')), '') = ? AND e.utm_campaign IS NULL`);
    expect(f.args).toEqual(["x' OR 1=1 --"]);
  });
  it('?f= takes the new keys', () => {
    expect(parseWebFilters(['utm_medium:email', 'utm_term:a:b', 'utm_nope:x'])).toEqual([
      { key: 'utm_medium', value: 'email' },
      { key: 'utm_term', value: 'a:b' },
    ]);
  });
});

describe('web query schema', () => {
  it('accepts every page filter key', () => {
    const filters = WEB_FILTER_KEYS.map((key) => ({ key, value: 'x' }));
    expect(webQuerySchema.parse({ kind: 'web', filters }).filters).toHaveLength(WEB_FILTER_KEYS.length);
  });
});
