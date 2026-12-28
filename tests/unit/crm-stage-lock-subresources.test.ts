/**
 * CRM: "limitar quién edita deals en estas etapas" también en lo que cuelga
 * del deal: line items, archivos, splits, respuestas de playbook y propuestas
 * de la IA tras una llamada. Un miembro fuera de la lista recibe 403
 * `stage_locked` y nada cambia; la persona de la lista, admins y owners
 * editan; un deal en otra etapa no se bloquea; anónimo y otro workspace
 * siguen sin ver el deal.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createActivity, createDeal, createPipeline, createStage, getDeal, setPipelineRules } from '@/lib/crm';
import { addLineItem, listLineItems } from '@/lib/crm-products';
import { createRecordFile, listRecordFiles } from '@/lib/crm-files';
import { getSplits } from '@/lib/crm-splits';
import { createPlaybook } from '@/lib/crm-playbooks';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const lineItemsRoute = await import('@/lib/routes/crm/deals/[id]/line-items/route');
const lineItemRoute = await import('@/lib/routes/crm/deals/[id]/line-items/[itemId]/route');
const filesRoute = await import('@/lib/routes/crm/deals/[id]/files/route');
const splitsRoute = await import('@/lib/routes/crm/deals/[id]/splits/route');
const runsRoute = await import('@/lib/routes/crm/playbooks/[id]/runs/route');
const followupRoute = await import('@/lib/routes/crm/ai/followups/[id]/route');

beforeEach(() => {
  session.user = null;
});

const ctx = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) });
const req = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }) as never;

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const owner = { ...asOwner(w.owner), workspace: w.team } as SessionUser;
  const member = { ...asMember(w.owner, w.member), workspace: w.team } as SessionUser;
  const friend = { ...asMember(w.owner, w.friend), workspace: w.team } as SessionUser;
  const admin = { ...asMember(w.owner, w.friend, 'admin'), workspace: w.team } as SessionUser;
  const p = await createPipeline(w.owner.id, 'Sales');
  await getDb().prepare('DELETE FROM crm_stages WHERE pipeline_id = ?').run(p.id);
  const demo = (await createStage(w.owner.id, p.id, { name: 'Demo' }))!;
  const contract = (await createStage(w.owner.id, p.id, { name: 'Contract' }))!;
  // Contract: solo `friend` (además de owners y admins) edita.
  await setPipelineRules(w.owner.id, p.id, { edit: { stageIds: [contract.id], people: [w.friend.id] } });
  const newDeal = async (stageId: string) => {
    const r = await createDeal(w.owner.id, { pipelineId: p.id, stageId, name: 'Deal', amount: 100, ownerId: w.member.id });
    if (!r.ok) throw new Error('deal');
    return r.deal;
  };
  const playbook = await createPlaybook(
    w.owner.id,
    {
      name: 'Discovery',
      body: '',
      questions: [
        { id: 'q1', label: 'Budget?', type: 'number', options: [], property: 'deal:amount' },
        { id: 'q2', label: 'Notes?', type: 'text', options: [], property: '' },
      ],
      entities: ['deal'],
    },
    w.owner.id,
  );
  return { w, owner, member, friend, admin, demo, contract, newDeal, playbook };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** Una propuesta de la IA (propiedad del deal) de `personId`, colgada de una llamada. */
async function fieldFollowup(s: Setup, dealId: string, personId: string): Promise<string> {
  const call = await createActivity(s.w.owner.id, { type: 'call', subject: 'Call', body: 'x', dealId });
  const id = crypto.randomUUID();
  await getDb()
    .prepare(
      `INSERT INTO crm_ai_followups (id, user_id, activity_id, person_id, kind, position, payload, reason, status)
       VALUES (?, ?, ?, ?, 'field', 0, ?, '', 'pending')`,
    )
    .run(id, s.w.owner.id, call.id, personId, JSON.stringify({ entity: 'deal', recordId: dealId, recordName: 'Deal', key: 'amount', value: 777 }));
  return id;
}

/** Corre cada escritura como `user` sobre `dealId`; devuelve los status. */
async function writes(s: Setup, user: SessionUser, dealId: string) {
  session.user = user;
  const ws = s.w.owner.id;
  const item = await addLineItem(ws, dealId, { name: 'Seat', quantity: 1, unitPrice: 10 });
  const file = await createRecordFile(ws, 'deal', dealId, { filename: 'a.pdf', contentType: 'application/pdf', size: 1, url: 'https://x.test/a.pdf' });
  const fu = await fieldFollowup(s, dealId, user.actingUser?.id ?? user.id);
  const fd = new FormData();
  fd.append('file', new File(['x'], 'b.pdf', { type: 'application/pdf' }));
  const base = `http://t/api/crm/deals/${dealId}`;
  return {
    addItem: (await lineItemsRoute.POST(req(`${base}/line-items`, 'POST', { name: 'Extra', quantity: 1, unitPrice: 5 }), ctx({ id: dealId }))).status,
    editItem: (await lineItemRoute.PATCH(req(`${base}/line-items/${item.id}`, 'PATCH', { quantity: 3 }), ctx({ id: dealId, itemId: item.id }))).status,
    deleteItem: (await lineItemRoute.DELETE(req(`${base}/line-items/${item.id}`, 'DELETE'), ctx({ id: dealId, itemId: item.id }))).status,
    upload: ((await filesRoute.POST!(new NextRequest(`${base}/files`, { method: 'POST', body: fd }) as never, ctx({ id: dealId }))) as Response).status,
    deleteFile: ((await filesRoute.DELETE!(req(`${base}/files?fileId=${file.id}`, 'DELETE'), ctx({ id: dealId }))) as Response).status,
    splits: (
      await splitsRoute.PUT(
        req(`${base}/splits`, 'PUT', { splits: [{ ownerId: s.w.member.id, percent: 50 }, { ownerId: s.w.friend.id, percent: 50 }] }),
        ctx({ id: dealId }),
      )
    ).status,
    playbook: (
      await runsRoute.POST(
        req(`http://t/api/crm/playbooks/${s.playbook.id}/runs`, 'POST', { entity: 'deal', entityId: dealId, answers: { q1: '900' } }),
        ctx({ id: s.playbook.id }),
      )
    ).status,
    followup: (await followupRoute.PATCH(req(`http://t/api/crm/ai/followups/${fu}`, 'PATCH', { action: 'apply' }), ctx({ id: fu }))).status,
  };
}

describe('candado por etapa en lo que cuelga del deal', () => {
  it('miembro fuera de la lista: 403 stage_locked en todo y el deal queda igual', async () => {
    const s = await setup('lock-sub-member');
    const deal = await s.newDeal(s.contract.id);
    const status = await writes(s, s.member, deal.id);
    expect(status).toEqual({ addItem: 403, editItem: 403, deleteItem: 403, upload: 403, deleteFile: 403, splits: 403, playbook: 403, followup: 403 });

    const ws = s.w.owner.id;
    const items = (await listLineItems(ws, deal.id))!.items;
    expect(items.map((i) => [i.name, i.quantity])).toEqual([['Seat', 1]]);
    expect(await listRecordFiles(ws, 'deal', deal.id)).toHaveLength(1);
    expect(await getSplits(ws, deal.id)).toEqual([]);
    // El monto sale de los line items (el de la fixture): ni el playbook ni la IA lo cambiaron.
    expect((await getDeal(ws, deal.id))!.deal.amount).toBe(10);
    // La propuesta sigue pendiente (no se marcó aplicada).
    const fu = (await getDb().prepare("SELECT status FROM crm_ai_followups WHERE user_id = ? AND kind = 'field'").get(ws)) as { status: string };
    expect(fu.status).toBe('pending');
    // El error es el del candado, para que la UI muestre su texto.
    session.user = s.member;
    const res = await lineItemsRoute.POST(req(`http://t/api/crm/deals/${deal.id}/line-items`, 'POST', { name: 'X' }), ctx({ id: deal.id }));
    expect(await res.json()).toEqual({ error: 'stage_locked' });
  });

  it('un playbook sin respuestas a propiedades se registra igual en un deal cerrado para la persona', async () => {
    const s = await setup('lock-sub-pb');
    const deal = await s.newDeal(s.contract.id);
    session.user = s.member;
    const res = await runsRoute.POST(
      req(`http://t/api/crm/playbooks/${s.playbook.id}/runs`, 'POST', { entity: 'deal', entityId: deal.id, answers: { q2: 'Talked' } }),
      ctx({ id: s.playbook.id }),
    );
    expect(res.status).toBe(201);
  });

  it('miembro en un deal de otra etapa: edita como siempre', async () => {
    const s = await setup('lock-sub-open');
    const deal = await s.newDeal(s.demo.id);
    const status = await writes(s, s.member, deal.id);
    expect(status).toEqual({ addItem: 201, editItem: 200, deleteItem: 204, upload: status.upload, deleteFile: 204, splits: 200, playbook: 201, followup: 200 });
    // Subir depende del almacenamiento del entorno; lo que importa es que no lo frena el candado.
    expect(status.upload).not.toBe(403);
    expect((await getDeal(s.w.owner.id, deal.id))!.deal.amount).toBe(777);
  });

  it('la persona de la lista, admins y owners editan en la etapa cerrada', async () => {
    const s = await setup('lock-sub-allowed');
    for (const [name, user] of [
      ['friend', s.friend],
      ['admin', s.admin],
      ['owner', s.owner],
    ] as const) {
      const deal = await s.newDeal(s.contract.id);
      const status = await writes(s, user, deal.id);
      expect({ name, ...status, upload: status.upload === 403 }).toEqual({
        name,
        addItem: 201,
        editItem: 200,
        deleteItem: 204,
        upload: false,
        deleteFile: 204,
        splits: 200,
        playbook: 201,
        followup: 200,
      });
    }
  });

  it('anónimo 401 y otro workspace 404, como antes', async () => {
    const s = await setup('lock-sub-acl');
    const deal = await s.newDeal(s.contract.id);
    for (const [user, code] of [
      [null, 401],
      [asOwner(s.w.stranger), 404],
    ] as const) {
      session.user = user;
      expect((await lineItemsRoute.POST(req(`http://t/api/crm/deals/${deal.id}/line-items`, 'POST', { name: 'X' }), ctx({ id: deal.id }))).status).toBe(code);
      expect((await splitsRoute.PUT(req(`http://t/api/crm/deals/${deal.id}/splits`, 'PUT', { splits: [] }), ctx({ id: deal.id }))).status).toBe(code);
      expect(((await filesRoute.DELETE!(req(`http://t/api/crm/deals/${deal.id}/files?fileId=x`, 'DELETE'), ctx({ id: deal.id }))) as Response).status).toBe(code);
    }
  });
});
