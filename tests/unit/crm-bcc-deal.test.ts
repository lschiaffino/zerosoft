/**
 * CRM, dirección BCC: a qué negocio se asocia el email registrado (ajuste
 * bcc_deal, como HubSpot). Por defecto, el negocio abierto más reciente del
 * contacto que la persona ve (sin ganados ni perdidos, sin pipelines ocultos
 * ni negocios de otros con visibilidad "mine"); con "none", a ninguno. El
 * ajuste lo cambia solo un admin (PATCH /api/crm/email-settings). Datos
 * inventados.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/session';
import { getDb } from '@/lib/db';
import { createContact, createDeal, createPipeline, createStage } from '@/lib/crm';
import { makeScope, setMemberVisibility } from '@/lib/crm-visibility';
import { getBccDeal, getCrmBccAddress, parseCrmBccAddress, processCrmBccInbound, recentOpenDeal, setBccDeal, type CrmBccInboundEmail } from '@/lib/crm-bcc';
import { emailSettingsSchema } from '@/lib/crm-email-schema';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('@/lib/events', () => ({ emitEvent: async () => undefined, emitEventSoon: async () => undefined }));

const settingsRoute = await import('@/app/api/crm/email-settings/route');

const DOMAIN = 'in.zerosoft.test';
const uid = () => crypto.randomUUID().slice(0, 8);
const envBefore = process.env.CHAT_INBOUND_DOMAIN;
beforeAll(() => {
  process.env.CHAT_INBOUND_DOMAIN = DOMAIN;
});
afterAll(() => {
  if (envBefore === undefined) delete process.env.CHAT_INBOUND_DOMAIN;
  else process.env.CHAT_INBOUND_DOMAIN = envBefore;
});
beforeEach(() => {
  session.user = null;
});

function email(from: string, to: string): CrmBccInboundEmail {
  return {
    emailId: `e-${crypto.randomUUID()}`,
    from,
    to: [to],
    cc: [],
    subject: 'Proposal',
    text: 'Here it is.',
    messageId: `<${uid()}@mail.acme.test>`,
    headers: {},
    authentication: null,
  };
}

async function setup() {
  const w = await workspaceWithMember('bcc-deal');
  const ws = w.owner.id;
  const pipeline = await createPipeline(ws, 'Sales');
  const open = (await createStage(ws, pipeline.id, { name: 'Open' }))!;
  const won = (await createStage(ws, pipeline.id, { name: 'Won' }))!;
  await getDb().prepare('UPDATE crm_stages SET is_won = 1 WHERE id = ?').run(won.id);
  const contact = await createContact(ws, { email: `buyer-${uid()}@customer.test` });
  let n = 0;
  /** Negocio del contacto con fecha de alta creciente (el último es el más reciente). */
  async function deal(stageId: string, ownerId?: string, pipelineId = pipeline.id) {
    const r = await createDeal(ws, { name: `Deal ${uid()}`, pipelineId, stageId, contactIds: [contact.id], ownerId });
    if (!r.ok) throw new Error(r.reason);
    await getDb().prepare('UPDATE crm_deals SET created_at = ? WHERE id = ?').run(`2026-01-0${++n} 10:00:00`, r.deal.id);
    return r.deal.id;
  }
  return { w, ws, pipeline, open, won, contact, deal };
}

async function activityDeal(emailId: string): Promise<string | null> {
  const row = (await getDb()
    .prepare('SELECT a.deal_id FROM crm_emails e JOIN crm_activities a ON a.id = e.activity_id WHERE e.id = ?')
    .get(emailId)) as { deal_id: string | null };
  return row.deal_id;
}

describe('negocio del email registrado', () => {
  it('por defecto: el abierto más reciente del contacto (no uno ganado aunque sea más nuevo)', async () => {
    const s = await setup();
    await s.deal(s.open.id);
    const newestOpen = await s.deal(s.open.id);
    await s.deal(s.won.id);
    expect(await getBccDeal(s.ws)).toBe('recent_open');
    const token = parseCrmBccAddress([(await getCrmBccAddress(s.ws, s.w.owner.id)).address!])!;
    const res = await processCrmBccInbound(token, email(s.w.owner.email!, s.contact.email));
    expect(res).toMatchObject({ status: 'logged', dealId: newestOpen });
    if (res.status !== 'logged') throw new Error('not logged');
    expect(await activityDeal(res.emailId)).toBe(newestOpen);
  });

  it('con "none" no se asocia a ningún negocio; sin negocios abiertos, tampoco', async () => {
    const s = await setup();
    await s.deal(s.open.id);
    await setBccDeal(s.ws, 'none');
    const token = parseCrmBccAddress([(await getCrmBccAddress(s.ws, s.w.owner.id)).address!])!;
    const res = await processCrmBccInbound(token, email(s.w.owner.email!, s.contact.email));
    expect(res).toMatchObject({ status: 'logged', dealId: null });
    if (res.status !== 'logged') throw new Error('not logged');
    expect(await activityDeal(res.emailId)).toBeNull();

    await setBccDeal(s.ws, 'recent_open');
    const other = await createContact(s.ws, { email: `nodeal-${uid()}@customer.test` });
    expect(await processCrmBccInbound(token, email(s.w.owner.email!, other.email))).toMatchObject({ status: 'logged', dealId: null });
  });

  it('solo negocios que la persona ve: con "mine", no el de otro aunque sea más nuevo; ni uno de un pipeline oculto', async () => {
    const s = await setup();
    await setMemberVisibility(s.ws, 'mine');
    // El contacto es de la persona (lo ve); el negocio más nuevo es del owner (no lo ve).
    await getDb().prepare('UPDATE crm_contacts SET owner_id = ? WHERE id = ?').run(s.w.member.id, s.contact.id);
    const mine = await s.deal(s.open.id, s.w.member.id);
    await s.deal(s.open.id, s.w.owner.id);
    const token = parseCrmBccAddress([(await getCrmBccAddress(s.ws, s.w.member.id)).address!])!;
    const res = await processCrmBccInbound(token, email(s.w.member.email!, s.contact.email));
    expect(res).toMatchObject({ status: 'logged', dealId: mine });

    // Pipeline oculto: recentOpenDeal con ese alcance no lo devuelve.
    const hiddenPipeline = await createPipeline(s.ws, 'Hidden');
    const hiddenStage = (await createStage(s.ws, hiddenPipeline.id, { name: 'Open' }))!;
    const hidden = await s.deal(hiddenStage.id, s.w.member.id, hiddenPipeline.id);
    expect(await recentOpenDeal(s.ws, [s.contact.id], null)).toBe(hidden);
    expect(await recentOpenDeal(s.ws, [s.contact.id], makeScope('all', [hiddenPipeline.id]))).not.toBe(hidden);
    expect(await recentOpenDeal(s.ws, [s.contact.id], makeScope([s.w.member.id], [hiddenPipeline.id]))).toBe(mine);
  });
});

describe('ajuste (PATCH /api/crm/email-settings)', () => {
  const patch = (body: unknown) =>
    settingsRoute.PATCH(new Request('http://x/api/crm/email-settings', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never);

  it('el schema acepta solo los dos modos', () => {
    expect(emailSettingsSchema.safeParse({ bccDeal: 'recent_open' }).success).toBe(true);
    expect(emailSettingsSchema.safeParse({ bccDeal: 'none' }).success).toBe(true);
    expect(emailSettingsSchema.safeParse({ bccDeal: 'all' }).success).toBe(false);
  });

  it('anónimo 401, miembro 403, owner lo cambia y GET lo devuelve', async () => {
    const s = await setup();
    session.user = null;
    expect((await patch({ bccDeal: 'none' })).status).toBe(401);
    session.user = asMember(s.w.owner, s.w.member);
    expect((await patch({ bccDeal: 'none' })).status).toBe(403);
    expect(await getBccDeal(s.ws)).toBe('recent_open');
    session.user = asOwner(s.w.owner);
    const res = await patch({ bccDeal: 'none' });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { bccDeal: string }).bccDeal).toBe('none');
    expect(((await (await settingsRoute.GET()).json()) as { bccDeal: string }).bccDeal).toBe('none');
    expect(await getBccDeal(s.ws)).toBe('none');
  });
});
