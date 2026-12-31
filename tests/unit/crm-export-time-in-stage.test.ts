/**
 * "Exportar la vista" con la columna "Tiempo en la etapa" (crmStage) a la vista:
 * antes se caía del archivo sin aviso. Sale con los mismos días que la tabla
 * (vacío en un deal cerrado) y con su nombre, no con la clave.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import enCrm from '@/messages/en/crm.json';
import enStage from '@/messages/en/crmStage.json';
import { createDeal, createPipeline, createStage } from '@/lib/crm';
import { getDb } from '@/lib/db';
import { readablePlan } from '@/lib/crm-export-readable';
import { INDEX_TABLES } from '@/components/crm/tableColumns';
import type { SessionUser } from '@/lib/session';
import { asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

/** Un `t` como el de next-intl sobre los mensajes reales en inglés (con `has`). */
function tFor(messages: unknown) {
  const lookup = (key: string): unknown => key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), messages);
  const t = (key: string) => {
    const v = lookup(key);
    return typeof v === 'string' ? v : key;
  };
  return Object.assign(t, { has: (key: string) => typeof lookup(key) === 'string' });
}
vi.mock('next-intl/server', () => ({
  getTranslations: async (opts?: { namespace?: string }) => tFor(opts?.namespace === 'crmStage' ? enStage : enCrm),
}));

const exportRoute = await import('@/app/api/crm/export/route');
const get = (qs: string) => exportRoute.GET(new NextRequest(`http://test.local/api/crm/export?${qs}`));

beforeEach(() => {
  session.user = null;
});

const DAY = 86_400_000;
const dbTime = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
const csvRows = (text: string) =>
  text
    .replace(/^\uFEFF/, '')
    .trim()
    .split('\r\n')
    .map((l) => l.split(','));

describe('readablePlan: every table column reaches the file', () => {
  const t = tFor(enCrm);
  const labels = { timeInStage: enStage.timeInStage };
  for (const entity of ['contacts', 'companies', 'deals'] as const) {
    it(`${entity}: no column of Edit columns is dropped`, () => {
      const ids = INDEX_TABLES[entity].columns.map((c) => c.id);
      const plan = readablePlan(entity, [], t, ids, labels);
      const got = plan.flatMap((c) => (c.type === 'builtin' ? [c.id] : []));
      expect([...got].sort()).toEqual([...new Set(['recordId', ...ids])].sort());
      // Ningún encabezado es una clave sin traducir.
      for (const c of plan) expect(c.label).not.toMatch(/^[a-z][a-zA-Z]*(\.[a-zA-Z]+)*$/);
    });
  }

  it('deals: Time in stage keeps its place and its name, and counts as a number', () => {
    const plan = readablePlan('deals', [], t, ['name', 'timeInStage', 'stage'], labels);
    expect(plan.map((c) => c.label)).toEqual(['Record ID', 'Deal', 'Time in stage', 'Stage']);
    expect(plan[2]).toMatchObject({ type: 'builtin', id: 'timeInStage', kind: 'number' });
  });
});

describe('GET /api/crm/export with Time in stage', () => {
  it('the days in the current stage, blank for a closed deal; another workspace gets nothing', async () => {
    const w = await workspaceWithMember('rx-stage');
    const p = await createPipeline(w.owner.id, 'Stage time export');
    const s = (await createStage(w.owner.id, p.id, { name: 'Proposal' }))!;
    const stuck = await createDeal(w.owner.id, { pipelineId: p.id, stageId: s.id, name: 'Stuck deal', amount: 10 });
    const fresh = await createDeal(w.owner.id, { pipelineId: p.id, stageId: s.id, name: 'Fresh deal', amount: 20 });
    const closed = await createDeal(w.owner.id, { pipelineId: p.id, stageId: s.id, name: 'Closed deal', amount: 30 });
    if (!stuck.ok || !fresh.ok || !closed.ok) throw new Error('seed');
    const db = getDb();
    await db.prepare('UPDATE crm_deal_stage_history SET entered_at = ? WHERE deal_id = ?').run(dbTime(Date.now() - 12 * DAY - 60_000), stuck.deal.id);
    await db.prepare('UPDATE crm_deal_stage_history SET entered_at = ? WHERE deal_id = ?').run(dbTime(Date.now() - 40 * DAY), closed.deal.id);
    await db.prepare("UPDATE crm_deals SET closed_at = datetime('now') WHERE id = ?").run(closed.deal.id);

    session.user = asOwner(w.owner);
    const list = encodeURIComponent(`pipeline=${p.id}`);
    const qs = `entity=deals&format=csv&list=${list}&columns=${encodeURIComponent('name,timeInStage')}`;
    const res = await get(qs);
    expect(res.status).toBe(200);
    const [header, ...rows] = csvRows(await res.text());
    expect(header).toEqual(['Record ID', 'Deal', 'Time in stage']);
    const byName = new Map(rows.map((r) => [r[1], r[2]]));
    expect(byName.get('Stuck deal')).toBe('12');
    expect(byName.get('Fresh deal')).toBe('0');
    expect(byName.get('Closed deal')).toBe('');

    // Otro workspace, con la misma query: ni los deals ni sus días.
    const other = await workspaceWithMember('rx-stage-other');
    session.user = asOwner(other.owner);
    const theirs = await get(qs);
    if (theirs.status === 200) {
      const text = await theirs.text();
      expect(text).not.toContain('Stuck deal');
      expect(text).not.toContain(stuck.deal.id);
    } else {
      expect(theirs.status).toBeGreaterThanOrEqual(400);
    }
  });
});
