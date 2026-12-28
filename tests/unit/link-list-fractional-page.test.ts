import { describe, expect, it } from 'vitest';
import { createLink, listLinks } from '@/lib/links';
import { parseLinkListQuery } from '@/lib/link-api-query';
import { makeUser } from './helpers';

const slug = (p: string) => `${p}${crypto.randomUUID().slice(0, 6)}`;

// ?page=1.5 o ?pageSize=2.5 (web, API privada, /api/v1, límite del MCP) llegaban
// como LIMIT/OFFSET con decimales y SQLite cortaba con "datatype mismatch".
describe('listLinks con página o tamaño no enteros', () => {
  it('redondea hacia abajo en vez de romper la consulta', async () => {
    const u = await makeUser('fracpage');
    for (const p of ['fa', 'fb', 'fc']) {
      const r = await createLink(u.id, { url: `https://example.com/${p}`, slug: slug(p) });
      if (!r.ok) throw new Error('setup');
    }

    const bySize = await listLinks(u.id, { pageSize: 2.5 });
    expect(bySize).toMatchObject({ total: 3, page: 1, pageSize: 2 });
    expect(bySize.links).toHaveLength(2);

    const byPage = await listLinks(u.id, { page: 1.5, pageSize: 2 });
    expect(byPage).toMatchObject({ page: 1, pageSize: 2 });
    expect(byPage.links).toHaveLength(2);

    const fromApi = await listLinks(u.id, parseLinkListQuery(new URLSearchParams('page=2.7&pageSize=2.9')));
    expect(fromApi).toMatchObject({ page: 2, pageSize: 2 });
    expect(fromApi.links).toHaveLength(1);
  });

  it('un tamaño menor que 1 sigue siendo 1', async () => {
    const u = await makeUser('fracpagemin');
    await createLink(u.id, { url: 'https://example.com/min', slug: slug('mn') });
    const res = await listLinks(u.id, { pageSize: 0.4 });
    expect(res.pageSize).toBe(1);
    expect(res.links).toHaveLength(1);
  });
});
