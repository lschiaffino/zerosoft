import { describe, expect, it } from 'vitest';
import { createDeal, createPipeline, createStage, listDeals, listDealsForBoard, moveDeal } from '@/lib/crm';
import { getDb } from '@/lib/db';
import { stageDays } from '@/lib/crm-stage-time';
import { CARD_PROPERTIES, DEFAULT_CARD_PROPERTIES } from '@/lib/crm-layouts-shared';
import { DEAL_COLUMNS } from '@/components/crm/tableColumns';
import en from '@/messages/en/crmStage.json';
import es from '@/messages/es/crmStage.json';
import pt from '@/messages/pt/crmStage.json';
import { makeUser } from './helpers';

// "Tiempo en la etapa" (HubSpot: idea "Time in Deal Stage"): días en la etapa actual, contados mientras sigue ahí.

const DAY = 86_400_000;
const db = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

describe('stageDays', () => {
  const now = Date.parse('2026-12-31T12:00:00Z');
  it('cuenta días enteros desde la entrada', () => {
    expect(stageDays('2026-12-31 08:00:00', { nowMs: now })).toBe(0);
    expect(stageDays('2026-12-30 12:00:00', { nowMs: now })).toBe(1);
    expect(stageDays('2026-12-19T11:00:00Z', { nowMs: now })).toBe(12);
  });
  it('nada sin fecha, en un deal cerrado, y nunca negativo', () => {
    expect(stageDays(null, { nowMs: now })).toBeNull();
    expect(stageDays('', { nowMs: now })).toBeNull();
    expect(stageDays('2026-12-01 00:00:00', { nowMs: now, closed: true })).toBeNull();
    expect(stageDays('2027-01-05 00:00:00', { nowMs: now })).toBe(0);
  });
});

describe('opciones de tarjeta y columna', () => {
  it('se ofrecen sin entrar por defecto, con texto en los tres idiomas', () => {
    expect(CARD_PROPERTIES).toContain('timeInStage');
    expect(DEFAULT_CARD_PROPERTIES).not.toContain('timeInStage');
    const col = DEAL_COLUMNS.find((c) => c.id === 'timeInStage');
    expect(col).toMatchObject({ defaultVisible: false, ns: 'crmStage', labelKey: 'timeInStage' });
    for (const m of [en, es, pt]) {
      expect(Object.keys(m).sort()).toEqual(Object.keys(en).sort());
      expect(m.timeInStage.length).toBeGreaterThan(0);
      expect(m.days).toMatch(/=0 \{[^}]+\} one \{# [^}]+\} other \{# [^}]+\}/);
    }
  });
});

describe('stage_entered_at en la tabla y el board', () => {
  async function seed(prefix: string) {
    const u = await makeUser(prefix);
    const p = await createPipeline(u.id, 'Sales');
    const a = (await createStage(u.id, p.id, { name: 'Qualify' }))!;
    const b = (await createStage(u.id, p.id, { name: 'Proposal' }))!;
    const r = await createDeal(u.id, { name: 'Stuck', amount: 100, pipelineId: p.id, stageId: a.id });
    if (!r.ok) throw new Error(r.reason);
    return { u, p, a, b, dealId: r.deal.id };
  }

  it('es la entrada a la etapa actual, y cambia al mover el deal', async () => {
    const { u, p, b, dealId } = await seed('stage-time-1');
    const entered = db(Date.now() - 12 * DAY);
    await getDb().prepare('UPDATE crm_deal_stage_history SET entered_at = ? WHERE deal_id = ?').run(entered, dealId);
    const before = (await listDeals(u.id, { pipelineId: p.id, pageSize: 10 })).rows[0];
    expect(before.stage_entered_at).toBe(entered);
    expect(stageDays(before.stage_entered_at)).toBe(12);

    const moved = await moveDeal(u.id, dealId, b.id);
    expect(moved).toBeTruthy();
    const row = (await listDeals(u.id, { pipelineId: p.id, pageSize: 10 })).rows[0];
    expect(stageDays(row.stage_entered_at)).toBe(0);
    const board = await listDealsForBoard(u.id, p.id);
    const card = board.flatMap((c) => c.deals).find((d) => d.id === dealId)!;
    expect(card.stage_entered_at).toBe(row.stage_entered_at);
  });

  it('NULL si la fila abierta del historial es de otra etapa (mejor nada que un número equivocado)', async () => {
    const { u, p, b, dealId } = await seed('stage-time-2');
    // El deal cambió de etapa por un camino que no anotó el paso (p. ej. restaurar de la papelera).
    await getDb().prepare('UPDATE crm_deals SET stage_id = ? WHERE id = ?').run(b.id, dealId);
    expect((await listDeals(u.id, { pipelineId: p.id, pageSize: 10 })).rows[0].stage_entered_at).toBeNull();
    const card = (await listDealsForBoard(u.id, p.id)).flatMap((c) => c.deals).find((d) => d.id === dealId)!;
    expect(card.stage_entered_at).toBeNull();
  });

  it('otro workspace no ve el deal ni su tiempo en la etapa', async () => {
    const { p } = await seed('stage-time-3');
    const other = await makeUser('stage-time-3-other');
    expect((await listDeals(other.id, { pipelineId: p.id, pageSize: 10 })).rows).toEqual([]);
    expect(await listDealsForBoard(other.id, p.id)).toEqual([]);
  });
});
