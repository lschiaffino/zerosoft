/**
 * CRM: una actividad registrada en un contacto con su empresa principal y su deal abierto (lo que manda el
 * composer con "Asociar también a") queda en los tres y la ve el timeline de cada uno como propia. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCompany, createContact, createDeal, createPipeline, createStage } from '@/lib/crm';
import { listRecordActivities } from '@/lib/crm-timeline';
import type { SessionUser } from '@/lib/session';
import { asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const activitiesRoute = await import('@/app/api/crm/activities/route');

beforeEach(() => {
  session.user = null;
});

const post = (body: unknown) =>
  new NextRequest('http://x/api/crm/activities', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

describe('actividad asociada sola a la empresa y el deal del contacto', () => {
  it('la nota queda propia en el contacto, la empresa y el deal', async () => {
    const w = await workspaceWithMember('auto-assoc');
    const ws = w.owner.id;
    const company = await createCompany(ws, { name: 'Auto Co' });
    const contact = await createContact(ws, { firstName: 'Ada', companyId: company.id, ownerId: ws });
    const p = await createPipeline(ws, 'Sales');
    const open = (await createStage(ws, p.id, { name: 'Open' }))!;
    const d = await createDeal(ws, { name: 'Open deal', pipelineId: p.id, stageId: open.id, contactIds: [contact.id], ownerId: ws });
    if (!d.ok) throw new Error('deal');
    session.user = asOwner(w.owner);
    const res = await activitiesRoute.POST(
      post({ type: 'note', body: 'zq both', bodyFormat: 'md', contactId: contact.id, companyId: company.id, dealId: d.deal.id, ownerId: ws }),
    );
    expect(res.status).toBe(201);
    const id = ((await res.json()) as { id: string }).id;
    for (const rec of [
      { kind: 'contact' as const, id: contact.id },
      { kind: 'company' as const, id: company.id },
      { kind: 'deal' as const, id: d.deal.id },
    ]) {
      const row = (await listRecordActivities(ws, rec)).rows.find((r) => r.id === id);
      expect(row?.rollup, rec.kind).toBe(0);
    }
  });
});
