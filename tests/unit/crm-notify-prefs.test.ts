/**
 * CRM: avisos por persona, por evento y canal (bandeja / email). Valores por
 * defecto, cambios parciales que se guardan como diferencia, la puerta
 * createCrmNotification (bandeja apagada no crea; email prendido manda uno
 * corto, salvo en los eventos que mandan el suyo), el aviso nuevo de "te
 * asignaron un registro" desde las rutas de contactos, empresas y deals, y el
 * acceso a /api/crm/notify-prefs (anónimo 401, cada persona los suyos). Datos
 * inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCompany, createContact, createDeal, createPipeline, createStage } from '@/lib/crm';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import {
  CRM_NOTIFY_CHANNELS,
  CRM_NOTIFY_EVENTS,
  crmNotifyPrefsDiff,
  defaultCrmNotifyPrefs,
  mergeCrmNotifyPrefs,
  OPT_IN_EVENTS,
  OWN_EMAIL_EVENTS,
} from '@/lib/crm-notify-prefs-shared';
import { createCrmNotification, crmNotifyAllows, getCrmNotifyPrefs, setCrmNotifyPrefs } from '@/lib/crm-notify-prefs';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
const sent = vi.hoisted(() => [] as Array<{ to: string; subject: string; text: string; html?: string }>);
vi.mock('@/lib/email', async (orig) => ({
  ...((await orig()) as object),
  sendEmail: async (opts: { to: string; subject: string; text: string; html?: string }) => {
    sent.push(opts);
    return { ok: true };
  },
}));

const prefsRoute = await import('@/app/api/crm/notify-prefs/route');
const contactRoute = await import('@/lib/routes/crm/contacts/[id]/route');
const companyRoute = await import('@/lib/routes/crm/companies/[id]/route');
const dealRoute = await import('@/lib/routes/crm/deals/[id]/route');

beforeEach(() => {
  session.user = null;
  sent.length = 0;
});

const uid = () => Math.random().toString(36).slice(2, 8);
const json = (url: string, method: string, body: unknown) =>
  new NextRequest(url, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const assignedTo = (personId: string, recordId: string) =>
  getDb().prepare("SELECT title, href FROM notifications WHERE user_id = ? AND type = 'crm_assigned' AND source_id = ?").all(personId, recordId) as Promise<
    Array<{ title: string; href: string }>
  >;

describe('avisos del CRM: preferencias (puro)', () => {
  it('por defecto todo a la bandeja (salvo los que hay que pedir); email solo en los eventos que ya mandaban el suyo', () => {
    const d = defaultCrmNotifyPrefs();
    expect(Object.keys(d)).toEqual([...CRM_NOTIFY_EVENTS]);
    for (const e of CRM_NOTIFY_EVENTS) {
      expect(Object.keys(d[e])).toEqual([...CRM_NOTIFY_CHANNELS]);
      expect(d[e].inbox).toBe(!OPT_IN_EVENTS.has(e));
      expect(d[e].email).toBe(OWN_EMAIL_EVENTS.has(e));
    }
    expect([...OWN_EMAIL_EVENTS].sort()).toEqual(['mention', 'taskDue']);
    expect([...OPT_IN_EVENTS]).toEqual(['dataQuality']);
  });

  it('merge ignora eventos, canales y valores que no existen; el diff guarda solo lo distinto', () => {
    const next = mergeCrmNotifyPrefs(defaultCrmNotifyPrefs(), {
      quote: { email: true },
      mention: { email: false, inbox: 'yes' },
      nope: { inbox: false },
      follow: { sms: true },
    });
    expect(next.quote).toEqual({ inbox: true, email: true });
    expect(next.mention).toEqual({ inbox: true, email: false });
    expect(crmNotifyPrefsDiff(next)).toEqual({ quote: { email: true }, mention: { email: false } });
    expect(crmNotifyPrefsDiff(defaultCrmNotifyPrefs())).toEqual({});
    expect(mergeCrmNotifyPrefs(defaultCrmNotifyPrefs(), 'garbage')).toEqual(defaultCrmNotifyPrefs());
  });
});

describe('avisos del CRM: guardar y la puerta', () => {
  it('cambios parciales que se suman; cada persona tiene los suyos', async () => {
    const w = await workspaceWithMember('notify-prefs');
    await setCrmNotifyPrefs(w.member.id, { form: { inbox: false } });
    await setCrmNotifyPrefs(w.member.id, { form: { email: true } });
    expect((await getCrmNotifyPrefs(w.member.id)).form).toEqual({ inbox: false, email: true });
    expect((await getCrmNotifyPrefs(w.friend.id)).form).toEqual({ inbox: true, email: false });
    expect(await crmNotifyAllows(w.member.id, 'form', 'inbox')).toBe(false);
    const saved = (await getDb().prepare('SELECT prefs FROM crm_notify_prefs WHERE user_id = ?').get(w.member.id)) as { prefs: string };
    expect(JSON.parse(saved.prefs)).toEqual({ form: { inbox: false, email: true } });
  });

  it('bandeja apagada no crea el aviso; email prendido manda uno corto; menciones no mandan un segundo email', async () => {
    const w = await workspaceWithMember('notify-gate');
    const payload = (sourceId: string) => ({ userId: w.member.id, type: 'crm_quote' as const, title: 'Quote Q-1 accepted', href: '/app/crm/quotes/q1', sourceType: 'crm_quote', sourceId });

    expect(await createCrmNotification('quote', payload('q-a'))).not.toBeNull();
    expect(sent).toHaveLength(0);

    await setCrmNotifyPrefs(w.member.id, { quote: { inbox: false, email: true } });
    expect(await createCrmNotification('quote', payload('q-b'))).toBeNull();
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe(w.member.email);
    expect(sent[0].text).toContain('/app/crm/quotes/q1');

    // Con unlessUnread, uno sin leer del mismo origen no repite aviso ni email.
    await setCrmNotifyPrefs(w.member.id, { follow: { email: true } });
    const f = { userId: w.member.id, type: 'crm_follow' as const, title: 'Activity', sourceType: 'crm_deal', sourceId: `d-${uid()}` };
    expect(await createCrmNotification('follow', f, { unlessUnread: true })).not.toBeNull();
    expect(await createCrmNotification('follow', f, { unlessUnread: true })).toBeNull();
    expect(sent).toHaveLength(2);

    await setCrmNotifyPrefs(w.member.id, { mention: { email: true } });
    await createCrmNotification('mention', { userId: w.member.id, type: 'mention', title: 'Mentioned', sourceType: 'crm_note', sourceId: 'n1' });
    expect(sent).toHaveLength(2);
  });
});

describe('avisos del CRM: te asignaron un registro', () => {
  it('cambiar el responsable avisa al nuevo; a uno mismo, sin cambio o con la bandeja apagada no', async () => {
    const w = await workspaceWithMember('notify-assign');
    const ws = w.owner.id;
    const contact = await createContact(ws, { firstName: 'Ada', lastName: `Quill ${uid()}`, email: `ada-${uid()}@example.test` });
    const company = await createCompany(ws, { name: `Larch ${uid()}` });
    const p = await createPipeline(ws, 'Sales');
    const st = (await createStage(ws, p.id, { name: 'Open' }))!;
    const created = await createDeal(ws, { name: `Deal ${uid()}`, amount: 100, pipelineId: p.id, stageId: st.id });
    if (!created.ok) throw new Error(created.reason);
    const deal = created.deal;
    const patch = (route: typeof dealRoute, path: string, id: string, body: unknown) =>
      route.PATCH(json(`http://x/api/crm/${path}/${id}`, 'PATCH', body), { params: Promise.resolve({ id }) });

    session.user = asOwner(w.owner);
    expect((await patch(dealRoute, 'deals', deal.id, { ownerId: w.member.id })).status).toBe(200);
    const got = await assignedTo(w.member.id, deal.id);
    expect(got).toHaveLength(1);
    expect(got[0].href).toBe(`/app/crm/deals/${deal.id}`);
    expect(got[0].title).toContain(deal.name);

    // Mismo responsable otra vez: nada nuevo.
    expect((await patch(dealRoute, 'deals', deal.id, { ownerId: w.member.id, name: deal.name })).status).toBe(200);
    expect(await assignedTo(w.member.id, deal.id)).toHaveLength(1);

    // Contacto y empresa también.
    expect((await patch(contactRoute as unknown as typeof dealRoute, 'contacts', contact.id, { ownerId: w.member.id })).status).toBe(200);
    expect((await patch(companyRoute as unknown as typeof dealRoute, 'companies', company.id, { ownerId: w.member.id })).status).toBe(200);
    expect(await assignedTo(w.member.id, contact.id)).toHaveLength(1);
    expect(await assignedTo(w.member.id, company.id)).toHaveLength(1);

    // Quien se asigna algo a sí mismo no recibe nada.
    session.user = asMember(w.owner, w.friend);
    expect((await patch(companyRoute as unknown as typeof dealRoute, 'companies', company.id, { ownerId: w.friend.id })).status).toBe(200);
    expect(await assignedTo(w.friend.id, company.id)).toHaveLength(0);

    // Con la bandeja apagada para "assigned" no llega; con el email prendido, llega el email.
    await setCrmNotifyPrefs(w.friend.id, { assigned: { inbox: false, email: true } });
    session.user = asOwner(w.owner);
    expect((await patch(contactRoute as unknown as typeof dealRoute, 'contacts', contact.id, { ownerId: w.friend.id })).status).toBe(200);
    expect(await assignedTo(w.friend.id, contact.id)).toHaveLength(0);
    expect(sent.map((m) => m.to)).toEqual([w.friend.email]);
  });
});

describe('avisos del CRM: /api/crm/notify-prefs', () => {
  it('anónimo 401; cada persona lee y cambia los suyos; un evento o canal que no existe es 400', async () => {
    const w = await workspaceWithMember('notify-route');
    const put = (body: unknown) => prefsRoute.PUT(json('http://x/api/crm/notify-prefs', 'PUT', body));
    expect((await prefsRoute.GET()).status).toBe(401);
    expect((await put({ quote: { email: true } })).status).toBe(401);

    session.user = asMember(w.owner, w.member);
    const res = await put(Object.fromEntries(CRM_NOTIFY_EVENTS.map((e) => [e, { email: true }])));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { prefs: Record<string, { inbox: boolean; email: boolean }>; events: string[] };
    expect(body.events).toEqual([...CRM_NOTIFY_EVENTS]);
    for (const e of CRM_NOTIFY_EVENTS) expect(body.prefs[e]).toEqual({ inbox: !OPT_IN_EVENTS.has(e), email: true });
    expect((await put({ nope: { email: true } })).status).toBe(400);
    expect((await put({ quote: { sms: true } })).status).toBe(400);
    expect((await put({ quote: { email: 'yes' } })).status).toBe(400);

    // Los del member no son los del owner del workspace ni los de otra persona.
    session.user = asOwner(w.owner);
    const own = (await (await prefsRoute.GET()).json()) as { prefs: Record<string, { email: boolean }> };
    expect(own.prefs.quote.email).toBe(false);
    expect((await getCrmNotifyPrefs(w.friend.id)).quote.email).toBe(false);
  });
});
