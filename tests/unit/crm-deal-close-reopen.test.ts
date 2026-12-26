/**
 * CRM: borrar la fecha de cierre al reabrir un deal (pasa de ganado o perdido
 * a una etapa abierta), como la opción de HubSpot. Apagado por defecto: reabrir
 * conserva la fecha. Se prende por pipeline.
 */
import { describe, expect, it } from 'vitest';
import { createDeal, createPipeline, createStage, moveDeal, setPipelineCloseDateAuto, setPipelineCloseDateClearOnReopen, updateStage } from '@/lib/crm';
import { closeDateAfterMove, closeDateClearOnReopenOf, todayIn } from '@/lib/crm-deal-close';
import { moveDealWithFields } from '@/lib/crm-stage-move';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

async function pipelineFor(userId: string) {
  const p = await createPipeline(userId, 'Sales');
  const make = async (name: string, flags: { isWon?: boolean; isLost?: boolean } = {}) => {
    const s = (await createStage(userId, p.id, { name }))!;
    if (flags.isWon || flags.isLost) await updateStage(userId, s.id, flags);
    return s.id;
  };
  return { id: p.id, open: await make('New'), demo: await make('Demo'), won: await make('Won', { isWon: true }), lost: await make('Lost', { isLost: true }) };
}

async function closeDate(id: string): Promise<string | null> {
  return ((await getDb().prepare('SELECT close_date FROM crm_deals WHERE id = ?').get(id)) as { close_date: string | null }).close_date;
}

const today = () => todayIn('UTC');

describe('borrar la fecha de cierre al reabrir: la regla', () => {
  const base = { today: '2026-12-21', auto: true };
  it('reabrir la borra solo con el ajuste prendido, y sin una fecha escrita en el mismo movimiento', () => {
    expect(closeDateAfterMove({ ...base, from: 'won', to: 'open', clearOnReopen: true })).toBeNull();
    expect(closeDateAfterMove({ ...base, from: 'lost', to: 'open', clearOnReopen: true })).toBeNull();
    expect(closeDateAfterMove({ ...base, from: 'won', to: 'open' })).toBeUndefined();
    expect(closeDateAfterMove({ ...base, from: 'won', to: 'open', clearOnReopen: true, explicit: true })).toBeUndefined();
    // Funciona aunque la fecha automática al cerrar esté apagada.
    expect(closeDateAfterMove({ ...base, auto: false, from: 'lost', to: 'open', clearOnReopen: true })).toBeNull();
    // Entre etapas abiertas nunca se borra.
    expect(closeDateAfterMove({ ...base, from: 'open', to: 'open', clearOnReopen: true })).toBeUndefined();
    // Cerrar sigue poniendo hoy.
    expect(closeDateAfterMove({ ...base, from: 'open', to: 'won', clearOnReopen: true })).toBe('2026-12-21');
  });

  it('el ajuste viene apagado', () => {
    expect(closeDateClearOnReopenOf({})).toBe(false);
    expect(closeDateClearOnReopenOf(undefined)).toBe(false);
    expect(closeDateClearOnReopenOf({ close_date_clear_on_reopen: 0 })).toBe(false);
    expect(closeDateClearOnReopenOf({ close_date_clear_on_reopen: 1 })).toBe(true);
  });
});

describe('borrar la fecha de cierre al reabrir: en la base', () => {
  it('con el ajuste prendido, reabrir un deal ganado o perdido borra la fecha y lo deja en el historial', async () => {
    const u = await makeUser('reopen-clear');
    const other = await makeUser('reopen-clear-other');
    const p = await pipelineFor(u.id);
    // Otro workspace no cambia el ajuste de este pipeline.
    expect(await setPipelineCloseDateClearOnReopen(other.id, p.id, true)).toBeNull();
    const on = await setPipelineCloseDateClearOnReopen(u.id, p.id, true);
    expect((on as { close_date_clear_on_reopen?: number } | null)?.close_date_clear_on_reopen).toBe(1);

    const created = await createDeal(u.id, { name: 'D', pipelineId: p.id, stageId: p.open, closeDate: '2027-03-31' });
    if (!created.ok) throw new Error('create failed');
    const id = created.deal.id;
    await moveDeal(u.id, id, p.won);
    expect(await closeDate(id)).toBe(today());
    const reopened = await moveDeal(u.id, id, p.demo, null, undefined, 'ana@acme.test');
    expect(reopened.ok && reopened.deal.closed_at).toBeNull();
    expect(reopened.ok && reopened.deal.close_date).toBeNull();
    const history = (await getDb()
      .prepare("SELECT old_value, new_value FROM crm_property_events WHERE entity = 'deal' AND entity_id = ? AND field = 'close_date' ORDER BY rowid")
      .all(id)) as Array<{ old_value: string | null; new_value: string | null }>;
    expect(history.at(-1)).toMatchObject({ old_value: today() });
    expect(history.at(-1)?.new_value ?? '').toBe('');

    // Perdido → abierto también; y moverse entre abiertas no toca nada.
    await moveDeal(u.id, id, p.lost, null, 'price');
    expect(await closeDate(id)).toBe(today());
    await moveDeal(u.id, id, p.open);
    expect(await closeDate(id)).toBeNull();
    const n = (await getDb().prepare("SELECT COUNT(*) AS n FROM crm_property_events WHERE entity = 'deal' AND entity_id = ? AND field = 'close_date'").get(id)) as {
      n: number;
    };
    await moveDeal(u.id, id, p.demo);
    const n2 = (await getDb().prepare("SELECT COUNT(*) AS n FROM crm_property_events WHERE entity = 'deal' AND entity_id = ? AND field = 'close_date'").get(id)) as {
      n: number;
    };
    expect(n2.n).toBe(n.n);
  });

  it('apagado (por defecto) reabrir conserva la fecha; una fecha escrita al reabrir se respeta', async () => {
    const u = await makeUser('reopen-keep');
    const p = await pipelineFor(u.id);
    const created = await createDeal(u.id, { name: 'D', pipelineId: p.id, stageId: p.won, closeDate: '2026-02-10' });
    if (!created.ok) throw new Error('create failed');
    await moveDeal(u.id, created.deal.id, p.demo);
    expect(await closeDate(created.deal.id)).toBe('2026-02-10');

    await setPipelineCloseDateClearOnReopen(u.id, p.id, true);
    await setPipelineCloseDateAuto(u.id, p.id, false);
    await moveDeal(u.id, created.deal.id, p.won);
    expect(await closeDate(created.deal.id)).toBe('2026-02-10');
    const moved = await moveDealWithFields(u.id, created.deal.id, { stageId: p.open, fields: { closeDate: '2027-06-30' } }, 'ana@acme.test');
    expect(moved.ok && moved.deal.close_date).toBe('2027-06-30');
  });
});
