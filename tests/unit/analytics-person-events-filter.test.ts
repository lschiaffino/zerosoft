import { beforeAll, describe, expect, it } from 'vitest';
import { upsertUser } from '@/lib/db';
import { createProject, type ProjectRow } from '@/lib/analytics/projects';
import { storeEvents } from '@/lib/analytics/ingest';
import { personEventNames, personEvents, personIdByDistinctId } from '@/lib/analytics/persons';

/**
 * La línea de tiempo de una persona en Pulse se filtra por evento y por texto
 * (en el evento, la ruta o la URL), y paginar con ?before sigue el filtro.
 */
describe('pulse: filtros de la línea de tiempo de una persona', () => {
  let project: ProjectRow;
  let ana: string;
  const base = Date.UTC(2026, 0, 10, 12);
  const ev = (event: string, distinctId: string, ts: number, properties: Record<string, unknown> = {}) => ({ event, distinctId, properties, ts, uuid: null, set: null, setOnce: null });

  beforeAll(async () => {
    await upsertUser({ id: 'pev-owner', email: 'pev-owner@test.local', name: 'Owner' });
    project = await createProject('pev-owner', 'pev-owner', 'Person events');
    await storeEvents(
      project,
      [
        ev('$pageview', 'ana', base, { $current_url: 'https://shop.test/pricing', $pathname: '/pricing' }),
        ev('$pageview', 'ana', base + 1_000, { $current_url: 'https://shop.test/docs/start', $pathname: '/docs/start' }),
        ev('$pageview', 'ana', base + 2_000, { $current_url: 'https://shop.test/pricing', $pathname: '/pricing' }),
        ev('purchase', 'ana', base + 3_000, { $current_url: 'https://shop.test/checkout', $pathname: '/checkout' }),
        ev('100%_done', 'ana', base + 4_000),
        ev('purchase', 'bob', base + 5_000),
      ],
      null,
    );
    ana = (await personIdByDistinctId(project.id, 'ana'))!;
  });

  it('sin filtro devuelve todo lo de la persona, lo más nuevo primero', async () => {
    const all = await personEvents(project.id, ana);
    expect(all.map((e) => e.event)).toEqual(['100%_done', 'purchase', '$pageview', '$pageview', '$pageview']);
  });

  it('filtra por nombre exacto de evento', async () => {
    const r = await personEvents(project.id, ana, { event: 'purchase' });
    expect(r).toHaveLength(1);
    expect(r[0].distinctId).toBe('ana');
    expect((await personEvents(project.id, ana, { event: 'purch' })).length).toBe(0);
  });

  it('busca texto en el evento, la ruta o la URL, sin distinguir mayúsculas', async () => {
    expect((await personEvents(project.id, ana, { q: 'PRICING' })).map((e) => e.pathname)).toEqual(['/pricing', '/pricing']);
    expect((await personEvents(project.id, ana, { q: 'checkout' })).map((e) => e.event)).toEqual(['purchase']);
    expect((await personEvents(project.id, ana, { q: 'shop.test/docs' })).map((e) => e.pathname)).toEqual(['/docs/start']);
    // % y _ se buscan como texto, no como comodines.
    expect((await personEvents(project.id, ana, { q: '100%' })).map((e) => e.event)).toEqual(['100%_done']);
    expect((await personEvents(project.id, ana, { q: '%' })).map((e) => e.event)).toEqual(['100%_done']);
  });

  it('combina evento y texto, y la paginación respeta el filtro', async () => {
    const r = await personEvents(project.id, ana, { event: '$pageview', q: 'pricing' });
    expect(r).toHaveLength(2);
    const page1 = await personEvents(project.id, ana, { event: '$pageview', limit: 1 });
    const page2 = await personEvents(project.id, ana, { event: '$pageview', limit: 5, before: page1[0].ts });
    expect(page1).toHaveLength(1);
    expect(page2.map((e) => e.event)).toEqual(['$pageview', '$pageview']);
    expect(page2.every((e) => e.ts < page1[0].ts)).toBe(true);
  });

  it('filtra por propiedades del evento e ignora las de la persona', async () => {
    const byPath = await personEvents(project.id, ana, { filters: [{ key: '$pathname', op: 'eq', value: '/PRICING', type: 'event' }] });
    expect(byPath.map((e) => e.pathname)).toEqual(['/pricing', '/pricing']);
    const both = await personEvents(project.id, ana, { event: '$pageview', filters: [{ key: '$pathname', op: 'starts_with', value: '/docs', type: 'event' }] });
    expect(both.map((e) => e.pathname)).toEqual(['/docs/start']);
    // Un filtro de persona no recorta su propia línea de tiempo.
    expect(await personEvents(project.id, ana, { filters: [{ key: 'plan', op: 'eq', value: 'x', type: 'person' }] })).toHaveLength(5);
  });

  it('no mezcla eventos de otras personas', async () => {
    expect((await personEvents(project.id, ana, { event: 'purchase' })).map((e) => e.distinctId)).toEqual(['ana']);
  });

  it('lista los eventos de la persona con su cantidad, los más frecuentes primero', async () => {
    expect(await personEventNames(project.id, ana)).toEqual([
      { event: '$pageview', count: 3 },
      { event: '100%_done', count: 1 },
      { event: 'purchase', count: 1 },
    ]);
  });
});
