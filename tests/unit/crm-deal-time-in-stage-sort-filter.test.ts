import { describe, expect, it } from 'vitest';
import { createDeal, createPipeline, createStage, listDeals, listDealsForBoard } from '@/lib/crm';
import { getDb } from '@/lib/db';
import { TIME_IN_STAGE_SORTS } from '@/lib/crm-stage-time';
import { sortColumn } from '@/lib/crm-list-sort';
import enCrm from '@/messages/en/crm.json';
import esCrm from '@/messages/es/crm.json';
import ptCrm from '@/messages/pt/crm.json';
import en from '@/messages/en/crmStage.json';
import es from '@/messages/es/crmStage.json';
import pt from '@/messages/pt/crmStage.json';
import { makeUser } from './helpers';

// Ordenar y filtrar deals por tiempo en la etapa (HubSpot Ideas "Time in Deal Stage" y
// "DEALS: Add filters for entered stage date"): encontrar los deals parados hace más de N días.

const DAY = 86_400_000;
const db = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

async function seed(prefix: string) {
  const u = await makeUser(prefix);
  const p = await createPipeline(u.id, 'Sales');
  const a = (await createStage(u.id, p.id, { name: 'Qualify' }))!;
  const ids: Record<string, string> = {};
  for (const [name, days] of [['Fresh', 1], ['Stuck', 30], ['Middle', 9], ['Closed', 60], ['NoHistory', 0]] as const) {
    const r = await createDeal(u.id, { name, amount: 100, pipelineId: p.id, stageId: a.id });
    if (!r.ok) throw new Error(r.reason);
    ids[name] = r.deal.id;
    await getDb().prepare('UPDATE crm_deal_stage_history SET entered_at = ? WHERE deal_id = ?').run(db(Date.now() - days * DAY - 3_600_000), r.deal.id);
  }
  await getDb().prepare("UPDATE crm_deals SET closed_at = datetime('now') WHERE id = ?").run(ids.Closed);
  await getDb().prepare('DELETE FROM crm_deal_stage_history WHERE deal_id = ?').run(ids.NoHistory);
  return { u, p, ids };
}

const names = (rows: Array<{ name: string }>) => rows.map((r) => r.name);

describe('orden por tiempo en la etapa', () => {
  it('el más parado primero (o el más nuevo); cerrados y sin fecha al final en los dos', async () => {
    const { u, p } = await seed('tis-sort-1');
    const longest = await listDeals(u.id, { pipelineId: p.id, sort: 'time_in_stage', pageSize: 10 });
    expect(names(longest.rows).slice(0, 3)).toEqual(['Stuck', 'Middle', 'Fresh']);
    expect(names(longest.rows).slice(3).sort()).toEqual(['Closed', 'NoHistory']);
    const shortest = await listDeals(u.id, { pipelineId: p.id, sort: 'time_in_stage_asc', pageSize: 10 });
    expect(names(shortest.rows).slice(0, 3)).toEqual(['Fresh', 'Middle', 'Stuck']);
    expect(names(shortest.rows).slice(3).sort()).toEqual(['Closed', 'NoHistory']);
  });

  it('desempata en "Después por" (mismo monto → el más parado primero)', async () => {
    const { u, p } = await seed('tis-sort-2');
    const rows = await listDeals(u.id, { pipelineId: p.id, sort: 'amount', sort2: 'time_in_stage', pageSize: 10 });
    expect(names(rows.rows).slice(0, 3)).toEqual(['Stuck', 'Middle', 'Fresh']);
  });

  it('las dos direcciones son la misma columna (para "Después por")', () => {
    expect(TIME_IN_STAGE_SORTS.map(sortColumn)).toEqual(['time_in_stage', 'time_in_stage']);
  });
});

describe('filtro "Tiempo en la etapa (días)"', () => {
  it('más de N días trae solo los abiertos parados; los cerrados no cuentan', async () => {
    const { u, p } = await seed('tis-filter-1');
    const gt = await listDeals(u.id, { pipelineId: p.id, filters: [{ f: 'timeInStage', o: 'gt', v: '7' }], sort: 'time_in_stage', pageSize: 10 });
    expect(names(gt.rows)).toEqual(['Stuck', 'Middle']);
    const between = await listDeals(u.id, { pipelineId: p.id, filters: [{ f: 'timeInStage', o: 'between', v: '5', v2: '10' }], pageSize: 10 });
    expect(names(between.rows)).toEqual(['Middle']);
    const lte = await listDeals(u.id, { pipelineId: p.id, filters: [{ f: 'timeInStage', o: 'lte', v: '1' }], pageSize: 10 });
    expect(names(lte.rows)).toEqual(['Fresh']);
  });

  it('también filtra el board', async () => {
    const { u, p } = await seed('tis-filter-2');
    const board = await listDealsForBoard(u.id, p.id, undefined, { filters: [{ f: 'timeInStage', o: 'gte', v: '30' }] });
    expect(board.flatMap((c) => c.deals).map((d) => d.name)).toEqual(['Stuck']);
  });

  it('otro workspace no ve nada, ni ordenando ni filtrando', async () => {
    const { p } = await seed('tis-filter-3');
    const other = await makeUser('tis-filter-3-other');
    expect((await listDeals(other.id, { pipelineId: p.id, sort: 'time_in_stage', pageSize: 10 })).rows).toEqual([]);
    expect((await listDeals(other.id, { pipelineId: p.id, filters: [{ f: 'timeInStage', o: 'gt', v: '0' }], pageSize: 10 })).rows).toEqual([]);
  });
});

describe('textos', () => {
  it('en los tres idiomas', () => {
    for (const m of [en, es, pt]) {
      expect(m.sortLongest.length).toBeGreaterThan(0);
      expect(m.sortShortest.length).toBeGreaterThan(0);
    }
    for (const m of [enCrm, esCrm, ptCrm]) expect(m.filters.field.timeInStage.length).toBeGreaterThan(0);
  });
});
