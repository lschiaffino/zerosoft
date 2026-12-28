/** Import CSV de tickets: alta, etapa/prioridad/fuente por nombre, asociaciones, Record ID, permisos y deshacer. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createContact, createCustomField } from '@/lib/crm';
import { setFieldPermissions } from '@/lib/crm-field-perms';
import { listImportHistory, undoImport, type ImportHistoryViewer } from '@/lib/crm-import-history';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { createTicket, createTicketPipeline, ensureTicketStages, getTicket, listTickets } from '@/lib/crm-tickets';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { guessMapping, hubspotMapping } from '@/components/crm/csv';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const importRoute = await import('@/app/api/crm/import/route');

beforeEach(() => {
  session.user = null;
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const post = (body: unknown) =>
  new NextRequest('http://localhost/api/crm/import', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

function ownerViewer(ws: string): ImportHistoryViewer {
  return { workspaceId: ws, personId: ws, admin: true, scope: null };
}

describe('mapeo de columnas de tickets', () => {
  it('auto-detect y el export de tickets de HubSpot', () => {
    expect(guessMapping(['Subject', 'Description', 'Status', 'Priority', 'Email', 'Company'], 'tickets')).toEqual([
      'name',
      'description',
      'stage',
      'priority',
      'contactEmail',
      'companyName',
    ]);
    expect(hubspotMapping(['Ticket ID', 'Ticket name', 'Ticket status', 'Pipeline', 'Ticket owner', 'Create date'], 'tickets')).toEqual([
      '',
      'name',
      'stage',
      'pipeline',
      'ownerEmail',
      '',
    ]);
  });
});

describe('import de tickets', () => {
  it('crea tickets con etapa, prioridad y fuente por nombre, contacto por email y empresa; avisa lo que no encuentra', async () => {
    const w = await workspaceWithMember('tki-basic');
    const stages = await ensureTicketStages(w.owner.id, { new: 'New', waiting_contact: 'Waiting on contact', waiting_us: 'Waiting on us', closed: 'Closed' });
    const existing = await createContact(w.owner.id, { firstName: 'Ana', email: 'ana@acme.test' });
    session.user = asOwner(w.owner);
    const res = await importRoute.POST(
      post({
        entity: 'tickets',
        mode: 'skip',
        rows: [
          { name: 'Cannot log in', description: 'Reset mail never arrives', stage: 'waiting on us', priority: 'High', source: 'Email', contactEmail: 'ana@acme.test', companyName: 'Acme' },
          { name: 'New person', contactEmail: 'Bob Stone <bob@new.test>', priority: 'P9', stage: 'Nope' },
          { description: 'no name' },
        ],
      }),
    );
    expect(res.status).toBe(200);
    const result = (await res.json()) as { created: number; errors: string[] };
    expect(result.created).toBe(2);
    expect(result.errors.join('\n')).toMatch(/Row 2: priority "P9" not found/);
    expect(result.errors.join('\n')).toMatch(/Row 2: stage "Nope" not found/);
    expect(result.errors.join('\n')).toMatch(/Row 3: missing ticket name/);
    const { rows } = await listTickets(w.owner.id, { sort: 'name' });
    const login = rows.find((r) => r.name === 'Cannot log in')!;
    expect(login.stage_id).toBe(stages.find((s) => s.name === 'Waiting on us')!.id);
    expect(login.priority).toBe('high');
    expect(login.source).toBe('email');
    expect(login.contact_id).toBe(existing.id);
    expect(login.company_name).toBe('Acme');
    const bob = rows.find((r) => r.name === 'New person')!;
    expect(bob.contact_email).toBe('bob@new.test');
    expect(bob.stage_id).toBe(stages[0].id);
    expect(bob.owner_id).toBe(w.owner.id);
  });

  it('el pipeline por nombre: la etapa se busca en él, o va a su primera abierta; mover con Record ID', async () => {
    const w = await workspaceWithMember('tki-pipe');
    await ensureTicketStages(w.owner.id);
    const billing = await createTicketPipeline(w.owner.id, { name: 'Billing', stages: [{ name: 'Triage' }, { name: 'New' }, { name: 'Done', kind: 'closed' }] });
    const t = await createTicket(w.owner.id, { name: 'Move me' });
    session.user = asOwner(w.owner);
    const res = (await (
      await importRoute.POST(
        post({
          entity: 'tickets',
          mode: 'update',
          rows: [
            { name: 'Refund', pipeline: 'billing', stage: 'Done' },
            { name: 'Card', pipeline: 'Billing', stage: 'Nope' },
            { name: 'Other', pipeline: 'Ghost' },
            { recordId: t.id, pipeline: 'Billing' },
          ],
        }),
      )
    ).json()) as { created: number; updated: number; errors: string[] };
    expect(res.created).toBe(3);
    expect(res.updated).toBe(1);
    expect(res.errors.join('\n')).toMatch(/Row 2: stage "Nope" not found/);
    expect(res.errors.join('\n')).toMatch(/Row 3: pipeline "Ghost" not found/);
    const byName = async (q: string) => (await listTickets(w.owner.id, { q })).rows[0];
    expect((await byName('Refund')).stage_id).toBe(billing.stages[2].id);
    expect((await byName('Card')).stage_id).toBe(billing.stages[0].id);
    expect((await byName('Other')).pipeline_id).not.toBe(billing.id);
    expect((await getTicket(w.owner.id, t.id))!.stage_id).toBe(billing.stages[0].id);
  });

  it('Record ID: "skip" no toca el ticket, "update" lo actualiza; un id de otro workspace no existe', async () => {
    const w = await workspaceWithMember('tki-record');
    await ensureTicketStages(w.owner.id);
    const t = await createTicket(w.owner.id, { name: 'Old name', priority: 'low' });
    const foreign = await createTicket(w.stranger.id, { name: 'Foreign' });
    session.user = asOwner(w.owner);
    const skip = (await (await importRoute.POST(post({ entity: 'tickets', mode: 'skip', rows: [{ recordId: t.id, name: 'New name' }] }))).json()) as { skipped: number };
    expect(skip.skipped).toBe(1);
    expect((await getTicket(w.owner.id, t.id))!.name).toBe('Old name');
    const upd = (await (await importRoute.POST(post({ entity: 'tickets', mode: 'update', rows: [{ recordId: t.id, name: 'New name', priority: 'urgent' }, { recordId: foreign.id, name: 'x' }] }))).json()) as {
      updated: number;
      errors: string[];
    };
    expect(upd.updated).toBe(1);
    expect(upd.errors.join('\n')).toMatch(/Row 2: record ID .* not found/);
    const after = (await getTicket(w.owner.id, t.id))!;
    expect(after.name).toBe('New name');
    expect(after.priority).toBe('urgent');
    expect((await getTicket(w.stranger.id, foreign.id))!.name).toBe('Foreign');
  });

  it('un member: no actualiza tickets que no ve, no vincula contactos que no ve y no escribe campos de solo lectura', async () => {
    const w = await workspaceWithMember('tki-member');
    await ensureTicketStages(w.owner.id);
    await setMemberVisibility(w.owner.id, 'mine');
    const locked = await createCustomField(w.owner.id, { entity: 'tickets', name: 'sla', label: 'SLA', type: 'text' });
    await createCustomField(w.owner.id, { entity: 'tickets', name: 'tier', label: 'Tier', type: 'text' });
    await setFieldPermissions(w.owner.id, locked.id, [{ subject: 'role:member', access: 'read' }]);
    const others = await createTicket(w.owner.id, { name: 'Not yours', ownerId: w.friend.id });
    await createContact(w.owner.id, { firstName: 'Hidden', email: 'hidden@x.test', ownerId: w.friend.id });
    session.user = asMember(w.owner, w.member);
    const res = (await (
      await importRoute.POST(
        post({
          entity: 'tickets',
          mode: 'update',
          rows: [
            { recordId: others.id, name: 'Taken over' },
            { name: 'Member ticket', contactEmail: 'hidden@x.test', 'custom.sla': 'gold', 'custom.tier': 'pro' },
          ],
        }),
      )
    ).json()) as { created: number; errors: string[] };
    expect(res.created).toBe(1);
    expect(res.errors.join('\n')).toMatch(/Row 1: record ID .* not found/);
    expect(res.errors.join('\n')).toMatch(/Row 2: contact "hidden@x.test" not linked/);
    expect((await getTicket(w.owner.id, others.id))!.name).toBe('Not yours');
    const mine = (await listTickets(w.owner.id, { q: 'Member ticket' })).rows[0];
    expect(mine.owner_id).toBe(w.member.id);
    expect(mine.contact_id).toBeNull();
    expect(JSON.parse(mine.custom)).toEqual({ tier: 'pro' });
  });

  it('el historial lo muestra y deshacer borra los tickets creados (y el contacto que creó)', async () => {
    const w = await workspaceWithMember('tki-undo');
    await ensureTicketStages(w.owner.id);
    session.user = asOwner(w.owner);
    await importRoute.POST(post({ entity: 'tickets', mode: 'skip', rows: [{ name: 'Undo me', contactEmail: 'undo@x.test' }] }));
    const [item] = await listImportHistory(ownerViewer(w.owner.id));
    expect(item.entity).toBe('tickets');
    expect(item.remaining).toBe(2);
    const undo = await undoImport(ownerViewer(w.owner.id), item.id);
    expect(undo).toEqual({ ok: true, deleted: 2 });
    expect((await listTickets(w.owner.id, { q: 'Undo me' })).total).toBe(0);
    expect(await getDb().prepare("SELECT 1 FROM crm_contacts WHERE user_id = ? AND email = 'undo@x.test'").get(w.owner.id)).toBeUndefined();
  });
});
