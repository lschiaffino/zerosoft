import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { createCompany, createContact, createDeal, createPipeline, createStage } from '@/lib/crm';
import { addMember, createTeam } from '@/lib/teams';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { createApiKey } from '@/lib/api-auth';
import { cleanEventUrl, listAppEventItems, withRecordAppEvents } from '@/lib/crm-app-events';
import { createLead } from '@/lib/crm-leads';
import { createTicket } from '@/lib/crm-tickets';
import { createObject, createRecord } from '@/lib/crm-objects';
import { buildRecordTimeline } from '@/lib/crm-timeline';
import { restoreTrash, trashRecords } from '@/lib/crm-trash';
import { applyFilters } from '@/components/crm/timelineModel';
import { makeUser } from './helpers';

const v1Events = await import('@/app/api/v1/crm/timeline-events/route');
const v1Event = await import('@/lib/routes/v1/crm/timeline-events/[id]/route');

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const send = (url: string, method: string, body: unknown, key: string) =>
  new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as never;
const get = (url: string, key: string) => new NextRequest(url, { headers: { authorization: `Bearer ${key}` } }) as never;

async function workspace() {
  const owner = await makeUser('ev-own');
  const m1 = await makeUser('ev-m1');
  const m2 = await makeUser('ev-m2');
  const team = await createTeam(owner.id, 'Sales');
  await addMember(team.id, m1.id, 'member');
  await addMember(team.id, m2.id, 'member');
  const c1 = await createContact(owner.id, { firstName: 'One', email: `one-${owner.id}@acme.io`, ownerId: m1.id });
  const c2 = await createContact(owner.id, { firstName: 'Two', email: `two-${owner.id}@acme.io`, ownerId: m2.id });
  const co = await createCompany(owner.id, { name: 'Acme', ownerId: m1.id });
  const pipeline = await createPipeline(owner.id, 'Sales');
  const stage = (await createStage(owner.id, pipeline.id, { name: 'New' }))!;
  const d = await createDeal(owner.id, { name: 'Deal', pipelineId: pipeline.id, stageId: stage.id, ownerId: m1.id });
  if (!d.ok) throw new Error('deal');
  const ownerKey = (await createApiKey(owner.id, 'owner')).key;
  const m1Key = (await createApiKey(owner.id, 'm1', m1.id)).key;
  const m2Key = (await createApiKey(owner.id, 'm2', m2.id)).key;
  return { owner, m1, m2, c1, c2, co, deal: d.deal, ownerKey, m1Key, m2Key };
}

async function post(body: unknown, key: string) {
  const res = await v1Events.POST(send('http://x/api/v1/crm/timeline-events', 'POST', body, key));
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe('eventos de apps en el timeline', () => {
  it('crea por id o por email, con detalles y link, y sale en el timeline de la ficha', async () => {
    const w = await workspace();
    const a = await post(
      {
        objectType: 'contact',
        email: `ONE-${w.owner.id}@acme.io`,
        app: 'Billing',
        eventType: 'invoice.paid',
        title: 'Invoice paid',
        body: 'Paid by card',
        url: 'https://billing.example.com/i/1',
        details: [{ label: 'Amount', value: 'USD 10' }],
        occurredAt: '2026-12-01T10:00:00Z',
      },
      w.ownerKey,
    );
    expect(a.status).toBe(201);
    expect(a.json).toMatchObject({ object_type: 'contact', record_id: w.c1.id, app: 'Billing', occurred_at: '2026-12-01 10:00:00' });
    expect((await post({ objectType: 'deal', recordId: w.deal.id, app: 'Support', title: 'Ticket opened' }, w.ownerKey)).status).toBe(201);
    expect((await post({ objectType: 'company', recordId: w.co.id, app: 'Support', title: 'Account review' }, w.ownerKey)).status).toBe(201);

    const items = await listAppEventItems(w.owner.id, 'contact', w.c1.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ type: 'app', subject: 'Invoice paid', external: true, app_event: { app: 'Billing', url: 'https://billing.example.com/i/1' } });

    const user = { ...w.owner, role: 'owner', team: null } as never;
    const tl = await buildRecordTimeline(user, { kind: 'contact', id: w.c1.id }, { ownerScope: null, chatReader: null });
    expect(tl.items.some((i) => i.type === 'app')).toBe(true);
    // Un evento del contacto no sube a la empresa ni al deal.
    const coTl = await buildRecordTimeline(user, { kind: 'company', id: w.co.id }, { ownerScope: null, chatReader: null });
    expect(coTl.items.filter((i) => i.type === 'app').map((i) => i.subject)).toEqual(['Account review']);

    const list = (await (await v1Events.GET(get(`http://x/api/v1/crm/timeline-events?objectType=deal&recordId=${w.deal.id}`, w.ownerKey))).json()) as {
      events: Array<{ title: string }>;
    };
    expect(list.events.map((e) => e.title)).toEqual(['Ticket opened']);
  });

  it('externalId actualiza en vez de duplicar', async () => {
    const w = await workspace();
    const first = await post({ objectType: 'contact', recordId: w.c1.id, app: 'Billing', title: 'Invoice sent', externalId: 'inv_1' }, w.ownerKey);
    const again = await post({ objectType: 'contact', recordId: w.c1.id, app: 'Billing', title: 'Invoice paid', externalId: 'inv_1' }, w.ownerKey);
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(again.json.id).toBe(first.json.id);
    // Otra app con el mismo id es otro evento.
    expect((await post({ objectType: 'contact', recordId: w.c1.id, app: 'Other', title: 'x', externalId: 'inv_1' }, w.ownerKey)).status).toBe(201);
    expect((await listAppEventItems(w.owner.id, 'contact', w.c1.id)).map((i) => i.subject).sort()).toEqual(['Invoice paid', 'x']);
  });

  it('valida: registro que falta, link que no es http, otro workspace', async () => {
    const w = await workspace();
    const other = await workspace();
    expect((await post({ objectType: 'company', app: 'X', title: 'y' }, w.ownerKey)).json).toMatchObject({ error: { code: 'missing_record' } });
    expect((await post({ objectType: 'contact', recordId: w.c1.id, app: 'X', title: 'y', url: 'javascript:alert(1)' }, w.ownerKey)).status).toBe(400);
    expect((await post({ objectType: 'contact', recordId: other.c1.id, app: 'X', title: 'y' }, w.ownerKey)).status).toBe(404);
    expect((await post({ objectType: 'deal', recordId: w.c1.id, app: 'X', title: 'y' }, w.ownerKey)).status).toBe(404);
    expect(cleanEventUrl('data:text/html,hi')).toBe('');
    expect(cleanEventUrl(' https://a.example/x ')).toBe('https://a.example/x');
  });

  it('respeta la visibilidad por owner y los permisos para borrar', async () => {
    const w = await workspace();
    await setMemberVisibility(w.owner.id, 'mine');
    // m1 no ve el contacto de m2: no puede escribirle ni leerlo.
    expect((await post({ objectType: 'contact', recordId: w.c2.id, app: 'X', title: 'y' }, w.m1Key)).status).toBe(404);
    const onTwo = await post({ objectType: 'contact', recordId: w.c2.id, app: 'X', title: 'secret' }, w.ownerKey);
    const id = onTwo.json.id as string;
    expect((await v1Events.GET(get(`http://x/api/v1/crm/timeline-events?objectType=contact&recordId=${w.c2.id}`, w.m1Key))).status).toBe(404);
    expect((await v1Event.GET(get('http://x', w.m1Key), ctx(id))).status).toBe(404);
    expect((await v1Event.DELETE(send('http://x', 'DELETE', undefined, w.m1Key), ctx(id))).status).toBe(404);

    // m1 escribe en su contacto; m2 no lo ve; otro member que lo ve pero no lo escribió no lo borra.
    await setMemberVisibility(w.owner.id, 'all');
    const mine = await post({ objectType: 'contact', recordId: w.c1.id, app: 'X', title: 'mine' }, w.m1Key);
    expect(mine.status).toBe(201);
    expect((await v1Event.DELETE(send('http://x', 'DELETE', undefined, w.m2Key), ctx(mine.json.id as string))).status).toBe(403);
    expect((await v1Event.DELETE(send('http://x', 'DELETE', undefined, w.m1Key), ctx(mine.json.id as string))).status).toBe(204);
    // El owner borra cualquiera.
    expect((await v1Event.DELETE(send('http://x', 'DELETE', undefined, w.ownerKey), ctx(id))).status).toBe(204);
    expect((await v1Event.GET(get('http://x', w.ownerKey), ctx(id))).status).toBe(404);
  });

  it('la papelera se lleva los eventos con el registro y los devuelve al restaurar', async () => {
    const w = await workspace();
    await post({ objectType: 'contact', recordId: w.c1.id, app: 'X', title: 'kept' }, w.ownerKey);
    const ws = w.owner.id;
    expect(await trashRecords(ws, 'contact', [w.c1.id])).toBe(1);
    expect(await getDb().prepare('SELECT 1 FROM crm_app_events WHERE contact_id = ?').get(w.c1.id)).toBeUndefined();
    const entry = (await getDb().prepare('SELECT id FROM crm_trash WHERE user_id = ? ORDER BY rowid DESC LIMIT 1').get(ws)) as { id: string };
    expect((await restoreTrash(ws, entry.id)).ok).toBe(true);
    expect((await listAppEventItems(ws, 'contact', w.c1.id)).map((i) => i.subject)).toEqual(['kept']);
  });

  it('leads, tickets y registros de objetos propios: escribir, leer, ordenar en la ficha, visibilidad y papelera', async () => {
    const w = await workspace();
    const ws = w.owner.id;
    const lead = await createLead(ws, { name: 'Inbound', ownerId: w.m2.id });
    const ticket = await createTicket(ws, { name: 'Printer', ownerId: w.m2.id });
    const made = await createObject(ws, { singular: 'Vehicle', plural: 'Vehicles' });
    if (!made.ok) throw new Error('object');
    const truck = await createRecord(ws, made.object.id, { name: 'Truck', ownerId: w.m2.id });
    const targets = [
      ['lead', lead.id],
      ['ticket', ticket.id],
      ['object_record', truck.id],
    ] as const;
    for (const [objectType, recordId] of targets) {
      const r = await post({ objectType, recordId, app: 'Fleet', title: `On ${objectType}`, occurredAt: '2026-12-02T10:00:00Z' }, w.ownerKey);
      expect(r.status).toBe(201);
      expect(r.json).toMatchObject({ object_type: objectType, record_id: recordId });
      const list = (await (await v1Events.GET(get(`http://x/api/v1/crm/timeline-events?objectType=${objectType}&recordId=${recordId}`, w.ownerKey))).json()) as {
        events: Array<{ title: string }>;
      };
      expect(list.events.map((e) => e.title)).toEqual([`On ${objectType}`]);
      expect((await v1Event.GET(get('http://x', w.ownerKey), ctx(r.json.id as string))).status).toBe(200);
    }
    // Un id de otro tipo no cuela: el lead no es un ticket.
    expect((await post({ objectType: 'ticket', recordId: lead.id, app: 'X', title: 'y' }, w.ownerKey)).status).toBe(404);

    // La ficha los mezcla con sus actividades: fijadas primero y después lo más nuevo.
    const acts = [
      { id: 'pin', pinned: 1 as const, due_at: null, created_at: '2026-11-01 09:00:00' },
      { id: 'new', pinned: 0 as const, due_at: null, created_at: '2026-12-05 09:00:00' },
      { id: 'old', pinned: 0 as const, due_at: null, created_at: '2026-11-20 09:00:00' },
    ];
    const merged = await withRecordAppEvents(ws, 'lead', lead.id, acts);
    expect(merged.map((i) => ('type' in i && i.type === 'app' ? 'app' : i.id))).toEqual(['pin', 'new', 'app', 'old']);
    expect(await withRecordAppEvents(ws, 'ticket', 'nope', acts)).toEqual(acts);

    // Con visibilidad "lo mío", m1 no ve los registros de m2: ni escribe ni lee sus eventos.
    await setMemberVisibility(ws, 'mine');
    for (const [objectType, recordId] of targets) {
      expect((await post({ objectType, recordId, app: 'X', title: 'y' }, w.m1Key)).status).toBe(404);
      expect((await v1Events.GET(get(`http://x/api/v1/crm/timeline-events?objectType=${objectType}&recordId=${recordId}`, w.m1Key))).status).toBe(404);
      expect((await post({ objectType, recordId, app: 'X', title: 'mine' }, w.m2Key)).status).toBe(201);
    }
    await setMemberVisibility(ws, 'all');

    // La papelera se los lleva con el registro y los devuelve al restaurar.
    for (const [entity, recordId, col] of [
      ['lead', lead.id, 'lead_id'],
      ['ticket', ticket.id, 'ticket_id'],
      ['object_record', truck.id, 'object_record_id'],
    ] as const) {
      expect(await trashRecords(ws, entity, [recordId])).toBe(1);
      expect(await getDb().prepare(`SELECT 1 FROM crm_app_events WHERE ${col} = ?`).get(recordId)).toBeUndefined();
      const entry = (await getDb().prepare('SELECT id FROM crm_trash WHERE user_id = ? ORDER BY rowid DESC LIMIT 1').get(ws)) as { id: string };
      expect((await restoreTrash(ws, entry.id)).ok).toBe(true);
      expect((await listAppEventItems(ws, entity, recordId)).map((i) => i.subject).sort()).toEqual([`On ${entity}`, 'mine']);
    }
  });

  it('filtro del timeline: casilla propia en Toda la actividad, fuera de las otras pestañas', () => {
    const item = { id: 'app-1', type: 'app', subject: 'Invoice paid', body: '', due_at: null, created_at: '2026-12-01 10:00:00', done: 0 as const, pinned: 0 as const, app_event: { app: 'Billing', details: [{ label: 'Plan', value: 'Pro' }] } };
    const base = { tab: 'all' as const, types: [], users: null, query: '', associated: true };
    expect(applyFilters([item], base)).toHaveLength(1);
    expect(applyFilters([item], { ...base, apps: false })).toHaveLength(0);
    expect(applyFilters([item], { ...base, tab: 'note' })).toHaveLength(0);
    expect(applyFilters([item], { ...base, query: 'billing pro' })).toHaveLength(1);
  });
});
