import { afterAll, describe, expect, it } from 'vitest';
import { nanoid } from 'nanoid';
import { getDb, upsertUser } from '@/lib/db';
import { parseIngestBody } from '@/lib/analytics/ingest-core';
import { storeEvents } from '@/lib/analytics/ingest';
import { createProject, getProject, type ProjectRow } from '@/lib/analytics/projects';
import { computePaths, pathsDrillPeople } from '@/lib/analytics/compute';
import { runPaths } from '@/lib/analytics/query';
import { publicResult } from '@/lib/analytics/share-view';
import { pathsQuerySchema, type PathsResult } from '@/lib/analytics/types';

/** Filas de un camino: cada sesión con su persona y sus páginas en orden. */
function rows(visits: Array<[session: string, person: string | null, pages: string[]]>) {
  return visits.flatMap(([session, person, pages]) => pages.map((path, i) => ({ session, person, path, ts: i })));
}

describe('Pulse: personas de un paso de un camino', () => {
  const data = rows([
    ['s1', 'ana', ['/', '/pricing', '/signup']],
    ['s2', 'beto', ['/', '/pricing']],
    ['s3', 'ana', ['/', '/pricing']],
    ['s4', 'caro', ['/', '/blog']],
    ['s5', null, ['/', '/pricing']],
  ]);

  it('una transición: la gente de esas sesiones, primero la de más sesiones', () => {
    expect(pathsDrillPeople(data, 4, null, null, { step: 0, from: '/', to: '/pricing' })).toEqual(['ana', 'beto']);
    expect(pathsDrillPeople(data, 4, null, null, { step: 1, from: '/pricing', to: '/signup' })).toEqual(['ana']);
  });

  it('sin destino: todos los que pasaron por ese nodo en ese paso', () => {
    expect(pathsDrillPeople(data, 4, null, null, { step: 0, from: '/' })).toEqual(['ana', 'beto', 'caro']);
    // El mismo nodo en otro paso no cuenta.
    expect(pathsDrillPeople(data, 4, null, null, { step: 1, from: '/' })).toEqual([]);
  });

  it('cuenta las mismas sesiones que el enlace del resultado', () => {
    const r = computePaths(data, 4, null);
    const link = r.links.find((l) => l.step === 0 && l.to === '/pricing');
    // 4 sesiones, una sin persona: 2 personas distintas.
    expect(link?.count).toBe(4);
    expect(pathsDrillPeople(data, 4, null, null, { step: 0, from: '/', to: '/pricing' })).toHaveLength(2);
  });

  it('respeta el inicio, el final y el tope de personas', () => {
    // Con inicio en /pricing, el paso 0 es /pricing.
    expect(pathsDrillPeople(data, 4, '/pricing', null, { step: 0, from: '/pricing', to: '/signup' })).toEqual(['ana']);
    // Con final en /blog, solo la sesión que llega ahí.
    expect(pathsDrillPeople(data, 4, null, '/blog', { step: 0, from: '/' })).toEqual(['caro']);
    expect(pathsDrillPeople(data, 4, null, null, { step: 0, from: '/' }, 1)).toEqual(['ana']);
  });

  it('un camino entero: solo las sesiones con ese mismo camino', () => {
    expect(pathsDrillPeople(data, 4, null, null, { path: ['/', '/pricing'] })).toEqual(['ana', 'beto']);
    expect(pathsDrillPeople(data, 4, null, null, { path: ['/', '/pricing', '/signup'] })).toEqual(['ana']);
    // Un prefijo no alcanza.
    expect(pathsDrillPeople(data, 4, null, null, { path: ['/'] })).toEqual([]);
    // Cuenta las mismas sesiones que la fila de caminos más comunes.
    const top = computePaths(data, 4, null).topPaths.find((p) => p.path.join(' ') === '/ /pricing');
    expect(top?.count).toBe(3);
  });

  it('el esquema acepta el pedido y rechaza un paso fuera de rango', () => {
    expect(pathsQuerySchema.safeParse({ kind: 'paths', drill: { path: ['/', '/x'] } }).success).toBe(true);
    expect(pathsQuerySchema.safeParse({ kind: 'paths', drill: { path: [] } }).success).toBe(false);
    expect(pathsQuerySchema.safeParse({ kind: 'paths', drill: { step: 0, from: '/', to: '/x' } }).success).toBe(true);
    expect(pathsQuerySchema.safeParse({ kind: 'paths', drill: { step: 6, from: '/' } }).success).toBe(false);
  });

  it('los links públicos no llevan la gente', () => {
    const r: PathsResult = { kind: 'paths', links: [], topPaths: [], sessions: 0, truncated: false, drillPersons: ['ana'] };
    expect((publicResult(r) as PathsResult).drillPersons).toBeUndefined();
  });
});

const created: string[] = [];
afterAll(async () => {
  for (const id of created) {
    await getDb().prepare('DELETE FROM analytics_events WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_projects WHERE id = ?').run(id);
  }
});

describe('Pulse: drill de caminos contra la base', () => {
  it('devuelve las personas del paso pedido', async () => {
    const user = await upsertUser({ email: `pulse-paths-drill-${nanoid(8)}@test.dev` });
    const project = await createProject(user.id, user.id, 'P');
    created.push(project.id);
    const fresh = (await getProject(project.workspace_id, project.id)) as ProjectRow;
    const now = Date.now();
    const visits: Array<[string, string, string[]]> = [
      ['s1', 'd-a', ['/', '/pricing', '/signup']],
      ['s2', 'd-b', ['/', '/pricing']],
      ['s3', 'd-a', ['/', '/pricing']],
      ['s4', 'd-c', ['/', '/blog']],
    ];
    const batch = visits.flatMap(([session, distinct, pages]) =>
      pages.map((pathname, i) => ({
        event: '$pageview',
        distinct_id: distinct,
        timestamp: new Date(now - 600_000 + i * 1000).toISOString(),
        properties: { $session_id: session, $pathname: pathname, $current_url: `https://ex.com${pathname}` },
      })),
    );
    const parsed = parseIngestBody(JSON.stringify({ api_key: fresh.public_key, batch }));
    if (!parsed.ok) throw new Error(parsed.error);
    await storeEvents(fresh, parsed.events, null);

    const base = { kind: 'paths', dateRange: { from: '-24h' } };
    const signup = await runPaths(fresh, pathsQuerySchema.parse({ ...base, drill: { step: 1, from: '/pricing', to: '/signup' } }), now);
    expect(signup.drillPersons).toHaveLength(1);
    const pricing = await runPaths(fresh, pathsQuerySchema.parse({ ...base, drill: { step: 0, from: '/', to: '/pricing' } }), now);
    // d-a tiene dos sesiones por ese paso: va primera.
    expect(pricing.drillPersons).toHaveLength(2);
    expect(pricing.drillPersons?.[0]).toBe(signup.drillPersons?.[0]);
    // El drill no trae el resultado completo.
    expect(pricing.links).toEqual([]);
    // Sin drill, no hay personas en el resultado.
    const plain = await runPaths(fresh, pathsQuerySchema.parse(base), now);
    expect(plain.drillPersons).toBeUndefined();
    expect(plain.links.find((l) => l.step === 0 && l.to === '/pricing')?.count).toBe(3);
  });
});
