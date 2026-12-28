import { beforeAll, describe, expect, it } from 'vitest';
import { upsertUser } from '@/lib/db';
import { matchProperty } from '@/lib/analytics/flags-core';
import { filterSql } from '@/lib/analytics/sql-build';
import { createProject, type ProjectRow } from '@/lib/analytics/projects';
import { storeEvents } from '@/lib/analytics/ingest';
import { runTrends } from '@/lib/analytics/query';
import { MAX_FILTER_VALUES, filterValues, insightQuerySchema, propertyFilterSchema, valueForOp, type PropertyFilter } from '@/lib/analytics/types';

describe('pulse: varios valores por filtro (puros)', () => {
  it('filterValues: lista sin vacíos o el valor suelto', () => {
    expect(filterValues(['pro', '', 'team'])).toEqual(['pro', 'team']);
    expect(filterValues([1, 'x'])).toEqual(['1', 'x']);
    expect(filterValues('pro')).toEqual(['pro']);
    expect(filterValues(null)).toEqual([]);
    expect(filterValues('')).toEqual([]);
    expect(filterValues([])).toEqual([]);
  });

  it(`el esquema acepta hasta ${MAX_FILTER_VALUES} valores`, () => {
    const many = Array.from({ length: MAX_FILTER_VALUES }, (_, i) => `v${i}`);
    expect(propertyFilterSchema.safeParse({ key: 'plan', op: 'eq', value: many }).success).toBe(true);
    expect(propertyFilterSchema.safeParse({ key: 'plan', op: 'eq', value: [...many, 'one-more'] }).success).toBe(false);
  });

  it('matchProperty: igual a cualquiera y distinto de todos, sin distinguir mayúsculas', () => {
    const props = { plan: 'Team', seats: 10 };
    expect(matchProperty({ key: 'plan', op: 'eq', value: ['pro', 'team'] }, props)).toBe(true);
    expect(matchProperty({ key: 'plan', op: 'eq', value: ['pro', 'free'] }, props)).toBe(false);
    expect(matchProperty({ key: 'plan', op: 'neq', value: ['pro', 'free'] }, props)).toBe(true);
    expect(matchProperty({ key: 'plan', op: 'neq', value: ['pro', 'TEAM'] }, props)).toBe(false);
    expect(matchProperty({ key: 'seats', op: 'eq', value: ['5', '10'] }, props)).toBe(true);
    // Sin la propiedad: igual no coincide, distinto sí (como con un solo valor).
    expect(matchProperty({ key: 'missing', op: 'eq', value: ['a', 'b'] }, props)).toBe(false);
    expect(matchProperty({ key: 'missing', op: 'neq', value: ['a', 'b'] }, props)).toBe(true);
    // Una lista vacía: igual no deja pasar nada, distinto no filtra.
    expect(matchProperty({ key: 'plan', op: 'eq', value: [] }, props)).toBe(false);
    expect(matchProperty({ key: 'plan', op: 'neq', value: [] }, props)).toBe(true);
  });

  it('filterSql: IN con un parámetro por valor', () => {
    const f = filterSql({ key: 'plan', op: 'eq', value: ['pro', "x'); DROP TABLE t; --"], type: 'event' });
    expect(f.sql).toMatch(/IN \(lower\(\?\), lower\(\?\)\)$/);
    expect(f.args.slice(-2)).toEqual(['pro', "x'); DROP TABLE t; --"]);
    expect(filterSql({ key: 'plan', op: 'eq', value: [], type: 'event' }).sql).toBe('0');
    expect(filterSql({ key: 'plan', op: 'neq', value: [], type: 'event' }).sql).toBe('1');
  });

  it('valueForOp: la lista sigue entre igual y distinto, y pasa a un valor para el resto', () => {
    expect(valueForOp('neq', ['pro', 'team'], 'eq')).toEqual(['pro', 'team']);
    expect(valueForOp('contains', ['pro', 'team'], 'eq')).toBe('pro');
    expect(valueForOp('between', ['pro', 'team'], 'eq')).toEqual(['', '']);
    expect(valueForOp('eq', ['10', '20'], 'between')).toBe('');
  });
});

describe('pulse: varios valores por filtro sobre libsql', () => {
  let project: ProjectRow;
  const now = Date.now();
  const ev = (distinctId: string, props: Record<string, unknown>) => ({ event: 'signup', distinctId, properties: props, ts: now - 3_600_000, uuid: null, set: null, setOnce: null });

  beforeAll(async () => {
    await upsertUser({ id: 'mv-owner', email: 'mv-owner@test.local', name: 'Owner' });
    project = await createProject('mv-owner', 'mv-owner', 'Multi value');
    await storeEvents(
      project,
      [
        ev('a', { plan: 'free', $current_url: 'https://acme.test/' }),
        ev('b', { plan: 'Pro', $current_url: 'https://acme.test/pricing' }),
        ev('c', { plan: 'team', $current_url: 'https://acme.test/docs' }),
        ev('d', { plan: 'enterprise', $current_url: 'https://acme.test/pricing' }),
        ev('e', { $current_url: 'https://acme.test/blog' }),
      ],
      null,
    );
  });

  const total = async (filters: Partial<PropertyFilter>[]) => {
    const q = insightQuerySchema.parse({ kind: 'trends', series: [{ event: 'signup' }], dateRange: { from: '-7d' }, filters });
    return (await runTrends(project, q as never)).series[0].total;
  };

  it('igual a cualquiera de la lista, en propiedades JSON y en columnas propias', async () => {
    expect(await total([{ key: 'plan', op: 'eq', value: ['pro', 'team'] }])).toBe(2);
    expect(await total([{ key: 'plan', op: 'eq', value: ['pro'] }])).toBe(1);
    expect(await total([{ key: '$pathname', op: 'eq', value: ['/pricing', '/docs'] }])).toBe(3);
  });

  it('distinto de todos, con los que no tienen la propiedad adentro', async () => {
    expect(await total([{ key: 'plan', op: 'neq', value: ['pro', 'team'] }])).toBe(3);
    expect(await total([{ key: 'plan', op: 'neq', value: ['free', 'pro', 'team', 'enterprise'] }])).toBe(1);
  });
});
