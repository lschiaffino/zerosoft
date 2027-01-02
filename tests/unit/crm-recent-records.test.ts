/**
 * Registros del CRM vistos hace poco en ⌘K: el navegador guarda solo ids y /api/crm/recent los resuelve con el
 * acceso de ahora. Un registro de otro workspace, uno que la visibilidad oculta o uno borrado no sale; sin sesión o
 * sin la app del CRM, nada.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCompany, createContact, createDeal, createPipeline, createStage } from '@/lib/crm';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { createTicket } from '@/lib/crm-tickets';
import { createLead } from '@/lib/crm-leads';
import { parseRecentRefs, CRM_RECENT_MAX } from '@/lib/crm-recent';
import { crmRecordFromPath, parseStored, pushRecentRecord, recentRecordCmdkItems } from '@/components/crm/recentRecords';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const route = await import('@/app/api/crm/recent/route');
const get = async (r: string) => {
  const res = await route.GET(new NextRequest(`http://test.local/api/crm/recent?r=${encodeURIComponent(r)}`));
  return { status: res.status, body: (await res.json()) as { rows?: Array<{ kind: string; id: string; label: string; meta: string }> } };
};

beforeEach(() => {
  session.user = null;
});

describe('crmRecordFromPath', () => {
  it('contact, company, deal, ticket and lead pages are records; new, duplicates and lists are not', () => {
    expect(crmRecordFromPath('/app/crm/contacts/abc-1')).toEqual({ kind: 'contact', id: 'abc-1' });
    expect(crmRecordFromPath('/app/crm/companies/c_2/')).toEqual({ kind: 'company', id: 'c_2' });
    expect(crmRecordFromPath('/app/crm/deals/d3')).toEqual({ kind: 'deal', id: 'd3' });
    expect(crmRecordFromPath('/app/crm/tickets/t4')).toEqual({ kind: 'ticket', id: 't4' });
    expect(crmRecordFromPath('/app/crm/leads/l5')).toEqual({ kind: 'lead', id: 'l5' });
    for (const p of ['/app/crm/contacts/new', '/app/crm/companies/duplicates', '/app/crm/deals', '/app/crm/tickets', '/app/crm/leads/board', '/app/crm/contacts/a/b', '/app/crm/objects/x', '/app/track/issues/x', '/app/crm/deals/a%20b']) {
      expect(crmRecordFromPath(p)).toBeNull();
    }
  });
});

describe('the list in the browser', () => {
  it('newest first, no repeats, capped', () => {
    let list: string[] = [];
    list = pushRecentRecord(list, { kind: 'contact', id: 'a' });
    list = pushRecentRecord(list, { kind: 'deal', id: 'b' });
    list = pushRecentRecord(list, { kind: 'contact', id: 'a' });
    expect(list).toEqual(['contact:a', 'deal:b']);
    for (let i = 0; i < 20; i++) list = pushRecentRecord(list, { kind: 'company', id: `c${i}` });
    expect(list).toHaveLength(CRM_RECENT_MAX);
    expect(list[0]).toBe('company:c19');
  });

  it('a broken or foreign value reads as empty', () => {
    expect(parseStored('not json')).toEqual([]);
    expect(parseStored(null)).toEqual([]);
    expect(parseStored(JSON.stringify(['contact:a', 'evil:<x>', 5, 'deal:b', 'ticket:t', 'lead:l']))).toEqual(['contact:a', 'deal:b', 'ticket:t', 'lead:l']);
  });

  it('palette rows: name, kind and detail, and the record link', () => {
    const rows = recentRecordCmdkItems(
      [
        { kind: 'deal', id: 'd1', label: 'Big deal', meta: 'USD 100' },
        { kind: 'company', id: 'c1', label: 'Acme', meta: '' },
        { kind: 'ticket', id: 't1', label: 'Login broken', meta: 'New' },
        { kind: 'lead', id: 'l1', label: 'Inbound lead', meta: '' },
      ],
      (k) => ({ contact: 'Contact', company: 'Company', deal: 'Deal', ticket: 'Ticket', lead: 'Lead' })[k],
    );
    expect(rows).toEqual([
      { group: 'crmRecent', label: 'Big deal', meta: 'Deal · USD 100', href: '/app/crm/deals/d1' },
      { group: 'crmRecent', label: 'Acme', meta: 'Company', href: '/app/crm/companies/c1' },
      { group: 'crmRecent', label: 'Login broken', meta: 'Ticket · New', href: '/app/crm/tickets/t1' },
      { group: 'crmRecent', label: 'Inbound lead', meta: 'Lead', href: '/app/crm/leads/l1' },
    ]);
  });
});

describe('parseRecentRefs', () => {
  it('keeps valid refs in order, drops garbage and repeats', () => {
    expect(parseRecentRefs('deal:x,contact:y,deal:x,lead:z,contact:,company:a:b,company:ok, contact:"1",ticket:t,object:o')).toEqual([
      { kind: 'deal', id: 'x' },
      { kind: 'contact', id: 'y' },
      { kind: 'lead', id: 'z' },
      { kind: 'company', id: 'ok' },
      { kind: 'ticket', id: 't' },
    ]);
  });
});

describe('GET /api/crm/recent', () => {
  it('resolves what the viewer can see, in the order asked; nothing for others', async () => {
    const w = await workspaceWithMember('crm-recent');
    const ws = w.owner.id;
    const mine = await createContact(ws, { firstName: 'Recent', lastName: 'Member', email: 'rm@example.test', ownerId: w.member.id });
    const ownersOnly = await createContact(ws, { firstName: 'Owner', lastName: 'Only', ownerId: ws });
    const company = await createCompany(ws, { name: 'Recent Co', domain: 'recent.example', ownerId: w.member.id });
    const p = await createPipeline(ws, 'Recent pipe');
    const s = (await createStage(ws, p.id, { name: 'Open' }))!;
    const created = await createDeal(ws, { pipelineId: p.id, stageId: s.id, name: 'Recent deal', amount: 1200, ownerId: w.member.id });
    if (!created.ok) throw new Error('deal');
    const deal = created.deal;
    const refs = `deal:${deal.id},contact:${ownersOnly.id},company:${company.id},contact:${mine.id},contact:missing`;

    // Sin sesión.
    expect((await get(refs)).status).toBe(401);

    // El owner ve todo, en el orden pedido; lo que no existe no sale.
    session.user = asOwner(w.owner);
    const all = await get(refs);
    expect(all.status).toBe(200);
    expect(all.body.rows!.map((r) => `${r.kind}:${r.label}`)).toEqual(['deal:Recent deal', 'contact:Owner Only', 'company:Recent Co', 'contact:Recent Member']);
    expect(all.body.rows![0].meta).toContain('1200');
    expect(all.body.rows![3].meta).toBe('rm@example.test');

    // Con "solo los propios", la persona no ve el contacto del owner.
    await setMemberVisibility(ws, 'mine');
    session.user = asMember(w.owner, w.member);
    const member = await get(refs);
    expect(member.body.rows!.map((r) => r.id)).toEqual([deal.id, company.id, mine.id]);
    // Otra persona del equipo, sin registros propios: nada.
    session.user = asMember(w.owner, w.friend);
    expect((await get(refs)).body.rows).toEqual([]);

    // Otro workspace: nada, aunque pida los ids.
    session.user = asOwner(w.stranger);
    expect((await get(refs)).body.rows).toEqual([]);

    // Sin la app del CRM: prohibido.
    session.user = asMember(w.owner, w.member, 'member', ['track']);
    expect((await get(refs)).status).toBe(403);
  });

  it('tickets and leads: name and stage, with the same owner visibility as their pages', async () => {
    const w = await workspaceWithMember('crm-recent-tl');
    const ws = w.owner.id;
    const ticket = await createTicket(ws, { name: 'Recent ticket', ownerId: w.member.id });
    const ownersTicket = await createTicket(ws, { name: 'Owner ticket', ownerId: ws });
    const lead = await createLead(ws, { name: 'Recent lead', ownerId: w.member.id });
    const ownersLead = await createLead(ws, { name: 'Owner lead', ownerId: ws });
    const refs = `lead:${lead.id},ticket:${ticket.id},ticket:${ownersTicket.id},lead:${ownersLead.id},ticket:missing`;

    session.user = asOwner(w.owner);
    const all = await get(refs);
    expect(all.status).toBe(200);
    expect(all.body.rows!.map((r) => `${r.kind}:${r.label}`)).toEqual(['lead:Recent lead', 'ticket:Recent ticket', 'ticket:Owner ticket', 'lead:Owner lead']);
    // El dato de la derecha es la etapa en la que está.
    for (const r of all.body.rows!) expect(r.meta).not.toBe('');

    // Con "solo los propios", la persona ve solo los suyos; otra del equipo, ninguno.
    await setMemberVisibility(ws, 'mine');
    session.user = asMember(w.owner, w.member);
    expect((await get(refs)).body.rows!.map((r) => r.id)).toEqual([lead.id, ticket.id]);
    session.user = asMember(w.owner, w.friend);
    expect((await get(refs)).body.rows).toEqual([]);

    // Otro workspace: nada, aunque pida los ids.
    session.user = asOwner(w.stranger);
    expect((await get(refs)).body.rows).toEqual([]);
  });
});
