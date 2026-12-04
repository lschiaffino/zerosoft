import { beforeAll, describe, expect, it } from 'vitest';
import { upsertUser } from '@/lib/db';
import { matchProperty } from '@/lib/analytics/flags-core';
import { filterSql } from '@/lib/analytics/sql-build';
import { createProject, type ProjectRow } from '@/lib/analytics/projects';
import { storeEvents } from '@/lib/analytics/ingest';
import { runTrends } from '@/lib/analytics/query';
import { filterRange, insightQuerySchema, propertyFilterSchema, valueForOp, type PropertyFilter } from '@/lib/analytics/types';

describe('pulse: operadores de filtro (puros)', () => {
  it('filterRange lee dos números, en cualquier orden, y rechaza lo demás', () => {
    expect(filterRange([10, 20])).toEqual([10, 20]);
    expect(filterRange(['20', '10'])).toEqual([10, 20]);
    expect(filterRange(['1.5', 3])).toEqual([1.5, 3]);
    expect(filterRange(['', '10'])).toBeNull();
    expect(filterRange(['a', '10'])).toBeNull();
    expect(filterRange([1])).toBeNull();
    expect(filterRange('1,2')).toBeNull();
    expect(filterRange(null)).toBeNull();
  });

  it('el esquema acepta los operadores nuevos y un rango de dos valores', () => {
    expect(propertyFilterSchema.parse({ key: 'amount', op: 'between', value: [1, 5] })).toMatchObject({ op: 'between', value: [1, 5] });
    expect(propertyFilterSchema.parse({ key: 'url', op: 'starts_with', value: 'https://' })).toMatchObject({ op: 'starts_with' });
    // Entre con otra cantidad de valores que dos no deja pasar nada.
    expect(filterSql({ key: 'amount', op: 'between', value: [1, 2, 3], type: 'event' }).sql).toBe('0');
    expect(propertyFilterSchema.safeParse({ key: 'amount', op: 'regex', value: '.*' }).success).toBe(false);
  });

  it('matchProperty (flags y encuestas): empieza con y termina con, sin distinguir mayúsculas', () => {
    const props = { email: 'Ana@Acme.com', plan: 'pro' };
    expect(matchProperty({ key: 'email', op: 'starts_with', value: 'ana@' }, props)).toBe(true);
    expect(matchProperty({ key: 'email', op: 'starts_with', value: 'acme' }, props)).toBe(false);
    expect(matchProperty({ key: 'email', op: 'ends_with', value: '@ACME.COM' }, props)).toBe(true);
    expect(matchProperty({ key: 'email', op: 'ends_with', value: '.org' }, props)).toBe(false);
    expect(matchProperty({ key: 'missing', op: 'starts_with', value: '' }, props)).toBe(false);
  });

  it('matchProperty: mayor o igual, menor o igual, entre y no entre', () => {
    const props = { seats: 10, price: '19.5', name: 'x' };
    expect(matchProperty({ key: 'seats', op: 'gte', value: 10 }, props)).toBe(true);
    expect(matchProperty({ key: 'seats', op: 'gt', value: 10 }, props)).toBe(false);
    expect(matchProperty({ key: 'seats', op: 'lte', value: '10' }, props)).toBe(true);
    expect(matchProperty({ key: 'seats', op: 'lt', value: 10 }, props)).toBe(false);
    expect(matchProperty({ key: 'seats', op: 'gte', value: '' }, props)).toBe(false);
    expect(matchProperty({ key: 'price', op: 'between', value: [19.5, 30] }, props)).toBe(true);
    expect(matchProperty({ key: 'price', op: 'between', value: ['30', '10'] }, props)).toBe(true);
    expect(matchProperty({ key: 'price', op: 'between', value: [20, 30] }, props)).toBe(false);
    expect(matchProperty({ key: 'price', op: 'not_between', value: [20, 30] }, props)).toBe(true);
    expect(matchProperty({ key: 'price', op: 'not_between', value: [10, 30] }, props)).toBe(false);
    // Sin valor numérico o sin rango completo no coincide ninguno de los dos.
    expect(matchProperty({ key: 'name', op: 'not_between', value: [1, 2] }, props)).toBe(false);
    expect(matchProperty({ key: 'missing', op: 'not_between', value: [1, 2] }, props)).toBe(false);
    expect(matchProperty({ key: 'price', op: 'between', value: ['', 30] }, props)).toBe(false);
  });

  it('filterSql escapa los comodines de LIKE y manda todo como parámetro', () => {
    const f = filterSql({ key: 'path', op: 'starts_with', value: '50%_off', type: 'event' });
    expect(f.args.at(-1)).toBe('50\\%\\_off%');
    expect(f.sql).not.toContain('50');
    const e = filterSql({ key: 'path', op: 'ends_with', value: "'; DROP TABLE x; --", type: 'event' });
    expect(e.args.at(-1)).toBe("%'; DROP TABLE x; --");
    expect(filterSql({ key: 'n', op: 'between', value: ['a', 2], type: 'event' }).sql).toBe('0');
    expect(filterSql({ key: 'n', op: 'gte', value: 'x', type: 'event' }).sql).toBe('0');
  });

  it('valueForOp: al pasar a entre arranca un rango vacío y al volver deja texto', () => {
    expect(valueForOp('between', 'pro', 'eq')).toEqual(['', '']);
    expect(valueForOp('not_between', [1, 2], 'between')).toEqual([1, 2]);
    expect(valueForOp('eq', ['1', '2'], 'between')).toBe('');
    expect(valueForOp('contains', 'pro', 'eq')).toBe('pro');
    expect(valueForOp('is_set', 'pro', 'eq')).toBe('');
  });
});

describe('pulse: operadores de filtro sobre libsql', () => {
  let project: ProjectRow;
  const now = Date.now();
  const H = 3_600_000;
  const ev = (distinctId: string, props: Record<string, unknown>) => ({ event: 'purchase', distinctId, properties: props, ts: now - H, uuid: null, set: null, setOnce: null });

  beforeAll(async () => {
    await upsertUser({ id: 'fo-owner', email: 'fo-owner@test.local', name: 'Owner' });
    project = await createProject('fo-owner', 'fo-owner', 'Operators');
    await storeEvents(
      project,
      [
        ev('a', { amount: 5, sku: 'PRO-monthly', $current_url: 'https://shop.test/checkout/pro' }),
        ev('b', { amount: 10, sku: 'pro-yearly', $current_url: 'https://shop.test/checkout/team' }),
        ev('c', { amount: 25.5, sku: 'team-monthly', $current_url: 'https://other.test/pay' }),
        ev('d', { amount: '40', sku: 'TEAM-yearly', $current_url: 'https://shop.test/blog' }),
        ev('e', { sku: '50%_off', $current_url: 'https://shop.test/' }),
      ],
      null,
    );
  });

  const total = async (filters: Partial<PropertyFilter>[]) => {
    const q = insightQuerySchema.parse({ kind: 'trends', series: [{ event: 'purchase' }], dateRange: { from: '-7d' }, filters });
    const r = await runTrends(project, q as never);
    return r.series[0].total;
  };

  it('empieza con y termina con, en columnas propias y en propiedades JSON', async () => {
    expect(await total([{ key: 'sku', op: 'starts_with', value: 'pro' }])).toBe(2);
    expect(await total([{ key: 'sku', op: 'ends_with', value: 'YEARLY' }])).toBe(2);
    expect(await total([{ key: '$current_url', op: 'starts_with', value: 'https://shop.test/checkout' }])).toBe(2);
    expect(await total([{ key: 'sku', op: 'starts_with', value: '50%_' }])).toBe(1);
    expect(await total([{ key: 'sku', op: 'starts_with', value: '50' }, { key: 'sku', op: 'ends_with', value: 'off' }])).toBe(1);
  });

  it('mayor o igual, menor o igual, entre y no entre (números y texto numérico)', async () => {
    expect(await total([{ key: 'amount', op: 'gte', value: 10 }])).toBe(3);
    expect(await total([{ key: 'amount', op: 'lte', value: '10' }])).toBe(2);
    expect(await total([{ key: 'amount', op: 'between', value: [10, 40] }])).toBe(3);
    expect(await total([{ key: 'amount', op: 'between', value: ['30', '6'] }])).toBe(2);
    // Sin la propiedad no cuenta en ninguno de los dos.
    expect(await total([{ key: 'amount', op: 'not_between', value: [6, 30] }])).toBe(2);
    expect(await total([{ key: 'amount', op: 'between', value: ['', 30] }])).toBe(0);
  });
});
