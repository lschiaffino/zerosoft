import { describe, expect, it } from 'vitest';
import { createDeal, createPipeline, createStage, listDealIds, listDeals } from '@/lib/crm';
import { combineOrders, extraSortOrder, sortColumn } from '@/lib/crm-list-sort';
import { redactViewQuery, VIEW_STATE_KEYS } from '@/lib/crm-views-shared';
import { makeUser } from './helpers';

// "Ordenar por X y después por Y" en la tabla de deals (HubSpot: idea "Multi-level sorting", no planeada).

describe('sortColumn', () => {
  it('junta las dos direcciones de una misma columna', () => {
    expect(sortColumn('amount')).toBe(sortColumn('amount_asc'));
    expect(sortColumn('close_date')).toBe(sortColumn('close_date_desc'));
    expect(sortColumn('owner')).toBe(sortColumn('owner_desc'));
    expect(sortColumn('last_activity')).toBe(sortColumn('last_activity_asc'));
    expect(sortColumn('cf:tier')).toBe(sortColumn('cf:tier:desc'));
    expect(sortColumn('newest')).toBe('created');
    expect(sortColumn('oldest')).toBe('created');
    expect(sortColumn('amount')).not.toBe(sortColumn('close_date'));
    expect(sortColumn('cf:a')).not.toBe(sortColumn('cf:b'));
  });
});

describe('combineOrders', () => {
  it('saca los desempates del primero y suma el segundo entero', () => {
    expect(combineOrders('d.amount DESC, d.id', 'd.close_date IS NULL, d.close_date ASC, d.id')).toBe(
      'd.amount DESC, d.close_date IS NULL, d.close_date ASC, d.id',
    );
    expect(combineOrders('c.score DESC, c.created_at DESC, c.rowid DESC', 'c.email COLLATE NOCASE ASC, c.id')).toBe(
      'c.score DESC, c.email COLLATE NOCASE ASC, c.id',
    );
  });

  it('no corta dentro de paréntesis ni de comillas (owner, custom fields)', () => {
    const owner = extraSortOrder('d', 'owner')!;
    const out = combineOrders(owner, 'd.amount DESC, d.id');
    expect(out).toContain("COALESCE(NULLIF(ou.name, ''), ou.email)");
    expect(out.endsWith('COLLATE NOCASE ASC, d.amount DESC, d.id')).toBe(true);
    const cf = extraSortOrder('d', 'cf:tier', { tier: 'text' })!;
    expect(combineOrders(cf, 'd.amount DESC, d.id')).toBe(
      `(json_extract(d.custom, '$."tier"') IS NULL OR json_extract(d.custom, '$."tier"') = '' OR json_extract(d.custom, '$."tier"') = '[]'), json_extract(d.custom, '$."tier"') COLLATE NOCASE ASC, d.amount DESC, d.id`,
    );
  });

  it('un orden de una sola clave queda igual', () => {
    expect(combineOrders('d.created_at DESC', 'd.id')).toBe('d.created_at DESC, d.id');
  });
});

describe('vistas guardadas', () => {
  it('guardan sort2 y lo sacan si es un campo oculto para quien mira', () => {
    expect(VIEW_STATE_KEYS.deals).toContain('sort2');
    expect(redactViewQuery({ sort: 'amount', sort2: 'cf:secret' }, new Set(['secret']))).toEqual({ sort: 'amount' });
    expect(redactViewQuery({ sort: 'amount', sort2: 'cf:tier' }, new Set(['secret']))).toEqual({ sort: 'amount', sort2: 'cf:tier' });
  });
});

describe('listDeals con sort2', () => {
  async function seed(prefix: string) {
    const u = await makeUser(prefix);
    const p = await createPipeline(u.id, 'Sales');
    const s = (await createStage(u.id, p.id, { name: 'Open' })) as { id: string };
    // Tres empatan en monto; sus fechas de cierre los ordenan.
    const deals = [
      { name: 'b', amount: 500, closeDate: '2027-03-01' },
      { name: 'a', amount: 900, closeDate: '2027-05-01' },
      { name: 'c', amount: 500, closeDate: '2027-01-15' },
      { name: 'd', amount: 500, closeDate: '2027-02-10' },
      { name: 'e', amount: 100, closeDate: '2027-01-01' },
    ];
    for (const d of deals) {
      const r = await createDeal(u.id, { ...d, pipelineId: p.id, stageId: s.id });
      if (!r.ok) throw new Error(r.reason);
    }
    return { u, p };
  }

  it('desempata el monto por fecha de cierre, en las dos direcciones', async () => {
    const { u, p } = await seed('then-by-1');
    const asc = await listDeals(u.id, { pipelineId: p.id, sort: 'amount', sort2: 'close_date', pageSize: 100 });
    expect(asc.rows.map((r) => r.name)).toEqual(['a', 'c', 'd', 'b', 'e']);
    const desc = await listDeals(u.id, { pipelineId: p.id, sort: 'amount', sort2: 'close_date_desc', pageSize: 100 });
    expect(desc.rows.map((r) => r.name)).toEqual(['a', 'b', 'd', 'c', 'e']);
    // También de una página a la otra, y en los ids del "seleccionar todos" / navegación.
    const p1 = await listDeals(u.id, { pipelineId: p.id, sort: 'amount', sort2: 'close_date', page: 1, pageSize: 2 });
    const p2 = await listDeals(u.id, { pipelineId: p.id, sort: 'amount', sort2: 'close_date', page: 2, pageSize: 2 });
    expect([...p1.rows, ...p2.rows].map((r) => r.name)).toEqual(['a', 'c', 'd', 'b']);
    const ids = await listDealIds(u.id, { pipelineId: p.id, sort: 'amount', sort2: 'close_date' }, 10);
    expect(ids.ids).toEqual(asc.rows.map((r) => r.id));
  });

  it('ignora un sort2 de la misma columna, de fecha de creación o inventado', async () => {
    const { u, p } = await seed('then-by-2');
    const base = (await listDeals(u.id, { pipelineId: p.id, sort: 'amount', pageSize: 100 })).rows.map((r) => r.id);
    for (const sort2 of ['amount_asc', 'newest', 'oldest', 'constructor', 'cf:nope', "close_date; DROP TABLE crm_deals"]) {
      const rows = (await listDeals(u.id, { pipelineId: p.id, sort: 'amount', sort2, pageSize: 100 })).rows;
      expect(rows.map((r) => r.id)).toEqual(base);
    }
  });

  it('otro workspace no ve nada', async () => {
    const { p } = await seed('then-by-3');
    const other = await makeUser('then-by-other');
    const res = await listDeals(other.id, { pipelineId: p.id, sort: 'amount', sort2: 'close_date', pageSize: 100 });
    expect(res.rows).toEqual([]);
    expect(res.total).toBe(0);
  });
});
