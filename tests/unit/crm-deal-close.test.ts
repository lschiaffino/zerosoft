import { describe, expect, it } from 'vitest';
import { createDeal, createPipeline, createStage, getCrmOverview, moveDeal, setPipelineCloseDateAuto, updateStage } from '@/lib/crm';
import { closeDateAfterMove, closeDateAutoOf, closedOnCreate, stageKind, todayIn } from '@/lib/crm-deal-close';
import { moveDealWithFields } from '@/lib/crm-stage-move';
import { getDb, type CrmDealRow } from '@/lib/db';
import { makeUser } from './helpers';

/** Pipeline con una etapa abierta, otra abierta, ganado, otro ganado y perdido. */
async function pipelineFor(userId: string) {
  const p = await createPipeline(userId, 'Sales');
  const make = async (name: string, flags: { isWon?: boolean; isLost?: boolean } = {}) => {
    const s = (await createStage(userId, p.id, { name }))!;
    if (flags.isWon || flags.isLost) await updateStage(userId, s.id, flags);
    return s.id;
  };
  return {
    id: p.id,
    open: await make('New'),
    demo: await make('Demo'),
    won: await make('Won', { isWon: true }),
    wonUpsell: await make('Won upsell', { isWon: true }),
    lost: await make('Lost', { isLost: true }),
  };
}

async function deal(id: string): Promise<CrmDealRow> {
  return (await getDb().prepare('SELECT * FROM crm_deals WHERE id = ?').get(id)) as CrmDealRow;
}

const today = () => todayIn('UTC');

describe('cerrar un deal: las reglas', () => {
  it('el tipo de etapa', () => {
    expect(stageKind({ is_won: 1, is_lost: 0 })).toBe('won');
    expect(stageKind({ is_won: 0, is_lost: 1 })).toBe('lost');
    expect(stageKind({ is_won: 0, is_lost: 0 })).toBe('open');
    expect(stageKind(undefined)).toBe('open');
  });

  it('hoy en la zona de quien mira', () => {
    // 20 de diciembre, 01:30 UTC: en Buenos Aires todavía es 19.
    const at = new Date('2026-12-20T01:30:00Z');
    expect(todayIn('America/Argentina/Buenos_Aires', at)).toBe('2026-12-19');
    expect(todayIn('UTC', at)).toBe('2026-12-20');
    expect(todayIn('Asia/Tokyo', at)).toBe('2026-12-20');
    expect(todayIn('No/Existe', at)).toBe('2026-12-20');
  });

  it('la fecha de cierre pasa a hoy al ganar o perder, y entre ganado y perdido', () => {
    const base = { today: '2026-12-20', auto: true };
    expect(closeDateAfterMove({ ...base, from: 'open', to: 'won' })).toBe('2026-12-20');
    expect(closeDateAfterMove({ ...base, from: 'open', to: 'lost' })).toBe('2026-12-20');
    expect(closeDateAfterMove({ ...base, from: 'won', to: 'lost' })).toBe('2026-12-20');
    expect(closeDateAfterMove({ ...base, from: 'lost', to: 'won' })).toBe('2026-12-20');
  });

  it('no cambia entre etapas del mismo tipo, al reabrir, con el ajuste apagado ni si se escribió en el movimiento', () => {
    const base = { today: '2026-12-20', auto: true };
    expect(closeDateAfterMove({ ...base, from: 'won', to: 'won' })).toBeUndefined();
    expect(closeDateAfterMove({ ...base, from: 'open', to: 'open' })).toBeUndefined();
    expect(closeDateAfterMove({ ...base, from: 'won', to: 'open' })).toBeUndefined();
    expect(closeDateAfterMove({ ...base, from: 'open', to: 'won', auto: false })).toBeUndefined();
    expect(closeDateAfterMove({ ...base, from: 'open', to: 'won', explicit: true })).toBeUndefined();
  });

  it('un deal que nace cerrado: con fecha pasada cuenta ese día; sin fecha, ahora y con la de hoy', () => {
    const base = { today: '2026-12-20', now: '2026-12-20 15:00:00', auto: true };
    expect(closedOnCreate({ ...base, kind: 'open', closeDate: '2027-01-31' })).toEqual({ closedAt: null, closeDate: '2027-01-31' });
    expect(closedOnCreate({ ...base, kind: 'open', closeDate: undefined })).toEqual({ closedAt: null, closeDate: null });
    expect(closedOnCreate({ ...base, kind: 'won', closeDate: '2026-11-30' })).toEqual({ closedAt: '2026-11-30 00:00:00', closeDate: '2026-11-30' });
    expect(closedOnCreate({ ...base, kind: 'lost', closeDate: null })).toEqual({ closedAt: '2026-12-20 15:00:00', closeDate: '2026-12-20' });
    // Una fecha futura no adelanta el cierre: se cerró ahora y la fecha queda como se escribió.
    expect(closedOnCreate({ ...base, kind: 'won', closeDate: '2027-02-01' })).toEqual({ closedAt: '2026-12-20 15:00:00', closeDate: '2027-02-01' });
    // Con el ajuste apagado no se inventa una fecha.
    expect(closedOnCreate({ ...base, kind: 'won', closeDate: null, auto: false })).toEqual({ closedAt: '2026-12-20 15:00:00', closeDate: null });
  });

  it('el ajuste del pipeline viene prendido', () => {
    expect(closeDateAutoOf({ close_date_auto: 1 })).toBe(true);
    expect(closeDateAutoOf({})).toBe(true);
    expect(closeDateAutoOf(undefined)).toBe(true);
    expect(closeDateAutoOf({ close_date_auto: 0 })).toBe(false);
  });
});

describe('cerrar un deal: en la base', () => {
  it('un deal creado en ganado o perdido nace cerrado y no cuenta como pipeline abierto', async () => {
    const u = await makeUser('close-create');
    const p = await pipelineFor(u.id);
    const open = await createDeal(u.id, { name: 'Abierto', pipelineId: p.id, stageId: p.open, amount: 100 });
    const won = await createDeal(u.id, { name: 'Ganado', pipelineId: p.id, stageId: p.won, amount: 500 });
    const lost = await createDeal(u.id, { name: 'Perdido', pipelineId: p.id, stageId: p.lost, amount: 900, closeDate: '2026-01-15' });
    if (!open.ok || !won.ok || !lost.ok) throw new Error('create failed');

    expect(open.deal.closed_at).toBeNull();
    expect(open.deal.close_date).toBeNull();
    expect(won.deal.closed_at).toBeTruthy();
    expect(won.deal.close_date).toBe(today());
    expect(lost.deal.closed_at).toBe('2026-01-15 00:00:00');
    expect(lost.deal.close_date).toBe('2026-01-15');

    const overview = await getCrmOverview(u.id);
    expect(overview.openDealsCount).toBe(1);
    expect(overview.openDealsAmount).toBe(100);
    expect(overview.wonThisMonth).toEqual({ count: 1, amount: 500 });
  });

  it('al ganar un deal su fecha de cierre pasa a hoy; reabrirlo la conserva', async () => {
    const u = await makeUser('close-move');
    const p = await pipelineFor(u.id);
    const created = await createDeal(u.id, { name: 'D', pipelineId: p.id, stageId: p.open, closeDate: '2027-03-31' });
    if (!created.ok) throw new Error('create failed');
    const id = created.deal.id;

    // Entre etapas abiertas no cambia.
    await moveDeal(u.id, id, p.demo);
    expect((await deal(id)).close_date).toBe('2027-03-31');

    const won = await moveDeal(u.id, id, p.won, null, undefined, 'ana@acme.test');
    expect(won.ok && won.deal.close_date).toBe(today());
    expect(won.ok && won.deal.closed_at).toBeTruthy();
    // Queda en el historial de la propiedad.
    const history = (await getDb()
      .prepare("SELECT old_value, new_value, actor_email FROM crm_property_events WHERE entity = 'deal' AND entity_id = ? AND field = 'close_date'")
      .all(id)) as Array<{ old_value: string; new_value: string; actor_email: string }>;
    expect(history).toEqual([{ old_value: '2027-03-31', new_value: today(), actor_email: 'ana@acme.test' }]);

    // Reabrir: sigue cerrado ese día en la fecha, pero ya no está cerrado.
    const reopened = await moveDeal(u.id, id, p.demo);
    expect(reopened.ok && reopened.deal.closed_at).toBeNull();
    expect(reopened.ok && reopened.deal.close_date).toBe(today());
  });

  it('entre dos etapas de ganado no cambia; de ganado a perdido, sí', async () => {
    const u = await makeUser('close-kinds');
    const p = await pipelineFor(u.id);
    const created = await createDeal(u.id, { name: 'D', pipelineId: p.id, stageId: p.won, closeDate: '2026-02-10' });
    if (!created.ok) throw new Error('create failed');
    const id = created.deal.id;
    await moveDeal(u.id, id, p.wonUpsell);
    expect((await deal(id)).close_date).toBe('2026-02-10');
    await moveDeal(u.id, id, p.lost, null, 'price');
    expect((await deal(id)).close_date).toBe(today());
  });

  it('con el ajuste del pipeline apagado la fecha queda como estaba', async () => {
    const u = await makeUser('close-off');
    const other = await makeUser('close-off-other');
    const p = await pipelineFor(u.id);
    // Otro workspace no puede cambiar el ajuste de este pipeline.
    expect(await setPipelineCloseDateAuto(other.id, p.id, false)).toBeNull();
    const off = await setPipelineCloseDateAuto(u.id, p.id, false);
    expect((off as { close_date_auto?: number } | null)?.close_date_auto).toBe(0);

    const created = await createDeal(u.id, { name: 'D', pipelineId: p.id, stageId: p.open, closeDate: '2027-03-31' });
    if (!created.ok) throw new Error('create failed');
    await moveDeal(u.id, created.deal.id, p.won);
    const after = await deal(created.deal.id);
    expect(after.close_date).toBe('2027-03-31');
    expect(after.closed_at).toBeTruthy();
    // Y un deal creado en ganado sin fecha no recibe una inventada.
    const born = await createDeal(u.id, { name: 'E', pipelineId: p.id, stageId: p.won });
    expect(born.ok && born.deal.close_date).toBeNull();
    expect(born.ok && born.deal.closed_at).toBeTruthy();
  });

  it('la fecha de cierre escrita en el mismo movimiento se respeta', async () => {
    const u = await makeUser('close-explicit');
    const p = await pipelineFor(u.id);
    const created = await createDeal(u.id, { name: 'D', pipelineId: p.id, stageId: p.open });
    if (!created.ok) throw new Error('create failed');
    const moved = await moveDealWithFields(u.id, created.deal.id, { stageId: p.won, fields: { closeDate: '2026-12-01' } }, 'ana@acme.test');
    expect(moved.ok && moved.deal.close_date).toBe('2026-12-01');
  });
});
