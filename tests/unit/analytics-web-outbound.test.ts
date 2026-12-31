import { afterAll, describe, expect, it } from 'vitest';
import { nanoid } from 'nanoid';
import { getDb, upsertUser } from '@/lib/db';
import { handleCapture } from '@/lib/analytics/ingest-http';
import { createProject, type ProjectRow } from '@/lib/analytics/projects';
import { runWeb } from '@/lib/analytics/query';
import { outboundHref, outboundSql } from '@/lib/analytics/web-core';

/** Clics salientes del tablero web: clics del autocapture en links a otros sitios. */
const created: string[] = [];
afterAll(async () => {
  for (const id of created) {
    await getDb().prepare('DELETE FROM analytics_events WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_sessions WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_projects WHERE id = ?').run(id);
  }
});

async function setup(): Promise<ProjectRow> {
  const user = await upsertUser({ email: `an-out-${nanoid(8)}@test.dev` });
  const project = await createProject(user.id, user.id, 'Outbound');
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
const click = (key: string, who: string, href: string, extra: Record<string, unknown> = {}) =>
  capture(key, '$autocapture', who, { $session_id: `s-${who}`, $host: 'shop.test', $pathname: '/', $event_type: 'click', $el_tag: 'a', $el_href: href, ...extra });
const rows = (r: Array<{ key: string; visitors: number; views: number }>) => r.map((x) => [x.key, x.visitors, x.views]).sort();

const CASES: Array<[href: string | null, host: string | null, expected: string | null]> = [
  ['https://github.com/acme', 'shop.test', 'https://github.com/acme'],
  ['https://github.com/acme#readme', 'shop.test', 'https://github.com/acme'],
  ['HTTP://Docs.Example.com', 'shop.test', 'HTTP://Docs.Example.com'],
  ['https://example.com:8443/x', 'example.com', null],
  ['https://www.shop.test/pricing', 'shop.test', null],
  ['https://shop.test/pricing', 'www.shop.test:3000', null],
  ['https://blog.shop.test/', 'shop.test', 'https://blog.shop.test/'],
  ['/pricing', 'shop.test', null],
  ['mailto:hi@shop.test', 'shop.test', null],
  ['tel:+5491100000000', 'shop.test', null],
  ['//cdn.test/x', 'shop.test', null],
  ['https://', 'shop.test', null],
  ['https://github.com', null, 'https://github.com'],
  [null, 'shop.test', null],
];

describe('outboundHref', () => {
  it.each(CASES)('%s from %s', (href, host, expected) => {
    expect(outboundHref(href, host)).toBe(expected);
  });

  it('gives the same answer in SQL', async () => {
    const values = CASES.filter(([href]) => href !== null)
      .map(() => 'SELECT ? AS href, ? AS site, ? AS i')
      .join(' UNION ALL ');
    const args = CASES.filter(([href]) => href !== null).flatMap(([href, host], i) => [href, host, i]);
    const got = (await getDb().prepare(`SELECT i, url, outbound FROM (${outboundSql(values)})`).all(...args)) as Array<{ i: number; url: string; outbound: number }>;
    const byIndex = new Map(got.map((r) => [Number(r.i), r]));
    CASES.filter(([href]) => href !== null).forEach(([href, host], i) => {
      const r = byIndex.get(i);
      const sql = r && Number(r.outbound) === 1 ? r.url : null;
      expect(sql, `${href} from ${host}`).toBe(outboundHref(href, host));
    });
  });
});

describe('outbound clicks on the web dashboard', () => {
  it('counts clicks and people per external link, without internal links or other events', async () => {
    const project = await setup();
    const k = project.public_key;
    await click(k, 'a', 'https://github.com/acme');
    await click(k, 'a', 'https://github.com/acme#stars');
    await click(k, 'b', 'https://github.com/acme');
    await click(k, 'b', 'https://twitter.com/acme');
    // Adentro del sitio, sin link o sin ser un clic: no cuentan.
    await click(k, 'a', '/pricing');
    await click(k, 'a', 'https://www.shop.test/docs');
    await capture(k, '$autocapture', 'a', { $session_id: 's-a', $host: 'shop.test', $event_type: 'click', $el_tag: 'button' });
    await capture(k, '$autocapture', 'a', { $session_id: 's-a', $host: 'shop.test', $event_type: 'submit', $el_href: 'https://evil.test/' });
    await capture(k, 'clicked_out', 'a', { $session_id: 's-a', $host: 'shop.test', $el_href: 'https://custom.test/' });

    const web = await runWeb(project, { kind: 'web', dateRange: { from: '-1d' }, compare: false });
    expect(rows(web.outboundClicks)).toEqual([
      ['https://github.com/acme', 2, 3],
      ['https://twitter.com/acme', 1, 1],
    ]);
  });

  it('follows the page filters: the page of the click and the source of its visit', async () => {
    const project = await setup();
    const k = project.public_key;
    await capture(k, '$pageview', 'a', { $session_id: 's-a', $host: 'shop.test', $pathname: '/blog', utm_source: 'newsletter' });
    await click(k, 'a', 'https://github.com/acme', { $pathname: '/blog' });
    await capture(k, '$pageview', 'b', { $session_id: 's-b', $host: 'shop.test', $pathname: '/docs' });
    await click(k, 'b', 'https://twitter.com/acme', { $pathname: '/docs' });

    const byPath = await runWeb(project, { kind: 'web', dateRange: { from: '-1d' }, compare: false, filters: [{ key: 'path', value: '/docs' }] });
    expect(rows(byPath.outboundClicks)).toEqual([['https://twitter.com/acme', 1, 1]]);
    const bySource = await runWeb(project, { kind: 'web', dateRange: { from: '-1d' }, compare: false, filters: [{ key: 'utm', value: 'newsletter' }] });
    expect(rows(bySource.outboundClicks)).toEqual([['https://github.com/acme', 1, 1]]);
  });
});
