import { beforeAll, describe, expect, it } from 'vitest';
import { upsertUser } from '@/lib/db';
import { createProject, type ProjectRow } from '@/lib/analytics/projects';
import { createDashboard, createInsight, DASHBOARD_MAX_INSIGHTS, getDashboard, setDashboardInsight, updateDashboard } from '@/lib/analytics/records';
import { insightQuerySchema } from '@/lib/analytics/types';

/**
 * Poner o sacar un insight de un tablero desde la pantalla del insight: sobre
 * la lista del momento, sin mover lo que ya estaba y con el tope de 50.
 */
describe('pulse: tableros de un insight', () => {
  let project: ProjectRow;
  let other: ProjectRow;
  const query = insightQuerySchema.parse({ kind: 'trends', series: [{ event: '$pageview' }], dateRange: { from: '-7d' } });

  beforeAll(async () => {
    await upsertUser({ id: 'idash-owner', email: 'idash-owner@test.local', name: 'Owner' });
    project = await createProject('idash-owner', 'idash-owner', 'Insight dashboards');
    other = await createProject('idash-owner', 'idash-owner', 'Other');
  });

  it('agrega al final, no duplica y saca solo ese insight', async () => {
    const a = await createInsight(project.id, 'idash-owner', { name: 'A', query });
    const b = await createInsight(project.id, 'idash-owner', { name: 'B', query });
    const d = await createDashboard(project.id, 'idash-owner', { name: 'Growth' });
    await updateDashboard(project.id, d.id, { insightIds: [a.id] });

    const added = await setDashboardInsight(project.id, d.id, b.id, true);
    expect(added !== 'full' && added?.insightIds).toEqual([a.id, b.id]);
    // Otra vez: no cambia el orden ni duplica.
    const again = await setDashboardInsight(project.id, d.id, b.id, true);
    expect(again !== 'full' && again?.insightIds).toEqual([a.id, b.id]);

    const removed = await setDashboardInsight(project.id, d.id, a.id, false);
    expect(removed !== 'full' && removed?.insightIds).toEqual([b.id]);
    expect((await getDashboard(project.id, d.id))?.insightIds).toEqual([b.id]);
  });

  it('no cruza proyectos: tablero o insight de otro proyecto da null', async () => {
    const mine = await createInsight(project.id, 'idash-owner', { name: 'Mine', query });
    const theirs = await createInsight(other.id, 'idash-owner', { name: 'Theirs', query });
    const d = await createDashboard(project.id, 'idash-owner', { name: 'Mine' });
    const od = await createDashboard(other.id, 'idash-owner', { name: 'Theirs' });
    expect(await setDashboardInsight(project.id, d.id, theirs.id, true)).toBeNull();
    expect(await setDashboardInsight(project.id, od.id, mine.id, true)).toBeNull();
    expect((await getDashboard(other.id, od.id))?.insightIds).toEqual([]);
  });

  it(`un tablero con ${DASHBOARD_MAX_INSIGHTS} insights avisa que está lleno`, async () => {
    const d = await createDashboard(project.id, 'idash-owner', { name: 'Full' });
    const ids: string[] = [];
    for (let i = 0; i < DASHBOARD_MAX_INSIGHTS; i++) ids.push((await createInsight(project.id, 'idash-owner', { name: `I${i}`, query })).id);
    await updateDashboard(project.id, d.id, { insightIds: ids });
    const extra = await createInsight(project.id, 'idash-owner', { name: 'Extra', query });
    expect(await setDashboardInsight(project.id, d.id, extra.id, true)).toBe('full');
    // Sacar uno sigue andando.
    const r = await setDashboardInsight(project.id, d.id, ids[0], false);
    expect(r !== 'full' && r?.insightIds.length).toBe(DASHBOARD_MAX_INSIGHTS - 1);
  });
});
