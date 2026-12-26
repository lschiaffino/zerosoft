/** Import CSV de actividades: tipos, fechas, asociaciones a lo que ya existe, Record ID, visibilidad y deshacer. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createActivity, createCompany, createContact, createDeal, createPipeline, createStage } from '@/lib/crm';
import {
  importActivityType,
  importDirection,
  importDurationMinutes,
  importOutcome,
  importTaskStatus,
  parseImportDateTime,
  splitNames,
  splitRecordIds,
} from '@/lib/crm-import-activities';
import { listImportHistory, undoImport, type ImportHistoryViewer } from '@/lib/crm-import-history';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { getDb, type CrmActivityRow } from '@/lib/db';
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

type Result = { created: number; updated: number; skipped: number; errors: string[] };
async function run(body: unknown): Promise<Result> {
  const res = await importRoute.POST(post(body));
  expect(res.status).toBe(200);
  return (await res.json()) as Result;
}

async function dealNamed(ws: string, name: string): Promise<{ id: string }> {
  const pipe = await createPipeline(ws, `P ${name}`);
  const stage = (await createStage(ws, pipe.id, { name: 'Intro' }))!;
  const created = await createDeal(ws, { name, pipelineId: pipe.id, stageId: stage.id });
  if (!created.ok) throw new Error(created.reason);
  return created.deal;
}

async function activitiesOf(ws: string): Promise<CrmActivityRow[]> {
  return (await getDb().prepare('SELECT * FROM crm_activities WHERE user_id = ? ORDER BY created_at').all(ws)) as CrmActivityRow[];
}

describe('valores de actividades (puro)', () => {
  it('tipo, dirección, estado y resultado por nombre, en tres idiomas y como los exporta HubSpot', () => {
    expect(importActivityType('Note')?.type).toBe('note');
    expect(importActivityType('LLAMADA')?.type).toBe('call');
    expect(importActivityType('Reunião')?.type).toBe('meeting');
    expect(importActivityType('to-do')?.type).toBe('task');
    expect(importActivityType('INCOMING_EMAIL')).toEqual({ type: 'email', direction: 'inbound' });
    expect(importActivityType('fax')).toBeNull();
    expect(importDirection('Outgoing')).toBe('outbound');
    expect(importDirection('entrante')).toBe('inbound');
    expect(importDirection('sideways')).toBeNull();
    expect(importTaskStatus('Not started')).toBe('not_started');
    expect(importTaskStatus('COMPLETED')).toBe('completed');
    expect(importTaskStatus('hecha')).toBe('completed');
    expect(importOutcome('call', 'No answer')).toBe('no_answer');
    expect(importOutcome('call', 'Asked to call back')).toBe('Asked to call back');
    expect(importOutcome('meeting', 'NO_SHOW')).toBe('no_show');
    expect(importOutcome('meeting', 'whatever')).toBeNull();
  });

  it('duración en minutos', () => {
    expect(importDurationMinutes('30')).toBe(30);
    expect(importDurationMinutes('00:05:12')).toBe(5);
    expect(importDurationMinutes('1:30')).toBe(90);
    expect(importDurationMinutes('1h 30m')).toBe(90);
    expect(importDurationMinutes('90 sec')).toBe(2);
    expect(importDurationMinutes('a while')).toBeNull();
    expect(importDurationMinutes('5 min later')).toBeNull();
  });

  it('fecha y hora a UTC', () => {
    expect(parseImportDateTime('2026-03-04 14:30')).toBe('2026-03-04 14:30:00');
    expect(parseImportDateTime('2026-03-04T14:30:00-03:00')).toBe('2026-03-04 17:30:00');
    expect(parseImportDateTime('2026-03-04T14:30:00Z')).toBe('2026-03-04 14:30:00');
    expect(parseImportDateTime('03/04/2026 2:05 PM')).toBe('2026-03-04 14:05:00');
    expect(parseImportDateTime('25/12/2025')).toBe('2025-12-25 12:00:00');
    expect(parseImportDateTime('1772634600000')).toBe('2026-03-04 14:30:00');
    expect(parseImportDateTime('2026-02-30')).toBeNull();
    expect(parseImportDateTime('2026-03-04 25:00')).toBeNull();
    expect(parseImportDateTime('yesterday')).toBeNull();
  });
});

describe('mapeo de columnas de actividades', () => {
  it('auto-detect y los exports de HubSpot', () => {
    expect(guessMapping(['Type', 'Subject', 'Notes', 'Date', 'Email', 'Company', 'Deal'], 'activities')).toEqual([
      'activityType',
      'subject',
      'body',
      'activityDate',
      'contactEmail',
      'companyName',
      'dealName',
    ]);
    expect(
      hubspotMapping(['Record ID', 'Call title', 'Call notes', 'Activity date', 'Call outcome', 'Call duration (HH:mm:ss)', 'Associated Contact'], 'activities'),
    ).toEqual(['', 'subject', 'body', 'activityDate', 'outcome', 'duration', 'contactEmail']);
    expect(guessMapping(['Associated Contact IDs', 'Associated Company IDs', 'Associated Deal IDs'], 'activities')).toEqual([
      'contactRecordId',
      'companyRecordId',
      'dealRecordId',
    ]);
  });
});

describe('import de actividades', () => {
  it('crea notas, llamadas, reuniones y tareas asociadas a lo que existe, con su fecha; avisa lo que no encuentra', async () => {
    const w = await workspaceWithMember('aci-basic');
    const acme = await createCompany(w.owner.id, { name: 'Acme', domain: 'acme.test' });
    const ana = await createContact(w.owner.id, { firstName: 'Ana', email: 'ana@acme.test' });
    const deal = await dealNamed(w.owner.id, 'Acme renewal');
    session.user = asOwner(w.owner);
    const res = await run({
      entity: 'activities',
      mode: 'skip',
      rows: [
        { activityType: 'Note', body: '<p>Met at the <b>fair</b></p>', activityDate: '2026-03-04 14:30', contactEmail: 'Ana (ana@acme.test)' },
        { activityType: 'Call', subject: 'Intro', direction: 'outgoing', outcome: 'No answer', duration: '00:05:12', activityDate: '2026-03-05', companyDomain: 'www.acme.test', dealName: 'acme renewal' },
        { activityType: 'Meeting', subject: 'Kickoff', activityDate: '2026-03-06T10:00:00Z', outcome: 'Completed', duration: '45', dealRecordId: deal.id },
        { activityType: 'Task', subject: 'Send proposal', activityDate: '2026-03-07', taskStatus: 'Completed', ownerEmail: w.member.email },
        { activityType: 'Note', body: 'Nobody to attach', contactEmail: 'ghost@nowhere.test' },
        { activityType: 'Fax', body: 'x', contactEmail: 'ana@acme.test' },
        { activityType: 'Note', contactEmail: 'ana@acme.test' },
        { activityType: 'Note', body: 'Later', activityDate: '2099-01-01', contactEmail: 'ana@acme.test' },
      ],
    });
    expect(res.created).toBe(5);
    const errs = res.errors.join('\n');
    expect(errs).toMatch(/Row 5: no contact with that email/);
    expect(errs).toMatch(/Row 5: no contact, company or deal/);
    expect(errs).toMatch(/Row 6: activity type "Fax" not recognised/);
    expect(errs).toMatch(/Row 7: empty note/);
    expect(errs).toMatch(/Row 8: date is in the future/);
    // Sin el email de nadie en los mensajes.
    expect(errs).not.toMatch(/ghost@nowhere\.test/);

    const rows = await activitiesOf(w.owner.id);
    const note = rows.find((r) => r.type === 'note' && r.body.includes('fair'))!;
    expect(note.body).toBe('Met at the fair');
    expect(note.contact_id).toBe(ana.id);
    expect(note.created_at).toBe('2026-03-04 14:30:00');
    const call = rows.find((r) => r.type === 'call')!;
    expect(call.company_id).toBe(acme.id);
    expect(call.deal_id).toBe(deal.id);
    expect(call.direction).toBe('outbound');
    expect(call.outcome).toBe('no_answer');
    expect(call.duration_min).toBe(5);
    expect(call.created_at).toBe('2026-03-05 12:00:00');
    const meeting = rows.find((r) => r.type === 'meeting')!;
    expect(meeting.due_at).toBe('2026-03-06 10:00:00');
    expect(meeting.outcome).toBe('completed');
    expect(meeting.duration_min).toBe(45);
    const task = rows.find((r) => r.type === 'task')!;
    expect(task.due_at).toBe('2026-03-07 12:00:00');
    expect(task.done).toBe(1);
    expect(task.owner_id).toBe(w.member.id);
    // La fecha de actividad del contacto sale de la nota importada (o de una más nueva).
    const contact = (await getDb().prepare('SELECT last_activity_at FROM crm_contacts WHERE id = ?').get(ana.id)) as { last_activity_at: string | null };
    expect(contact.last_activity_at! >= '2026-03-04 14:30:00').toBe(true);
  });

  it('una celda con varios registros: el primero es el principal y los demás quedan asociados como extra', async () => {
    const w = await workspaceWithMember('aci-multi');
    const ana = await createContact(w.owner.id, { firstName: 'Ana', email: 'ana@multi.test' });
    const bo = await createContact(w.owner.id, { firstName: 'Bo', email: 'bo@multi.test' });
    const cy = await createContact(w.owner.id, { firstName: 'Cy', email: 'cy@multi.test' });
    const acme = await createCompany(w.owner.id, { name: 'Acme, Inc.', domain: 'acme-multi.test' });
    const globex = await createCompany(w.owner.id, { name: 'Globex', domain: 'globex-multi.test' });
    const d1 = await dealNamed(w.owner.id, 'Multi one');
    const d2 = await dealNamed(w.owner.id, 'Multi two');
    session.user = asOwner(w.owner);
    const res = await run({
      entity: 'activities',
      mode: 'skip',
      rows: [
        // Como el export de HubSpot: "Associated Contact" con nombre y email, separados por ";".
        { activityType: 'Call', subject: 'Group call', contactEmail: 'Ana (ana@multi.test); Bo (bo@multi.test); Nobody (nobody@multi.test)', companyName: 'Acme, Inc.; Globex', dealRecordId: `${d1.id}; ${d2.id}` },
        // Record IDs separados por comas y espacios.
        { activityType: 'Note', body: 'By ids', contactRecordId: `${cy.id}, ${ana.id} missing-id` },
      ],
    });
    expect(res.created).toBe(2);
    const errs = res.errors.join('\n');
    expect(errs).toMatch(/Row 1: 1 of 3 contact emails not found/);
    expect(errs).not.toMatch(/nobody@multi\.test/);
    expect(errs).toMatch(/Row 2: contact record ID "missing-id" not found/);

    const rows = await activitiesOf(w.owner.id);
    const links = async (id: string) =>
      (
        (await getDb().prepare('SELECT kind, record_id FROM crm_activity_links WHERE activity_id = ? ORDER BY kind, record_id').all(id)) as Array<{
          kind: string;
          record_id: string;
        }>
      ).map((l) => `${l.kind}:${l.record_id}`);
    const call = rows.find((r) => r.subject === 'Group call')!;
    expect(call.contact_id).toBe(ana.id);
    expect(call.company_id).toBe(acme.id);
    expect(call.deal_id).toBe(d1.id);
    expect(await links(call.id)).toEqual([`company:${globex.id}`, `contact:${bo.id}`, `deal:${d2.id}`].sort());
    const note = rows.find((r) => r.body === 'By ids')!;
    expect(note.contact_id).toBe(cy.id);
    expect(await links(note.id)).toEqual([`contact:${ana.id}`]);
  });

  it('separar varios valores de una celda', () => {
    expect(splitRecordIds(' 101; 102,103  104 ;101 ')).toEqual(['101', '102', '103', '104']);
    expect(splitRecordIds(undefined)).toEqual([]);
    expect(splitNames('Acme, Inc.; Globex ;; Acme, Inc.')).toEqual(['Acme, Inc.', 'Globex']);
  });

  it('dos deals con el mismo nombre: no asocia ninguno y pide el Record ID', async () => {
    const w = await workspaceWithMember('aci-dupe');
    await dealNamed(w.owner.id, 'Twin');
    await dealNamed(w.owner.id, 'Twin');
    session.user = asOwner(w.owner);
    const res = await run({ entity: 'activities', mode: 'skip', rows: [{ body: 'x', dealName: 'Twin' }] });
    expect(res.created).toBe(0);
    expect(res.errors.join('\n')).toMatch(/Row 1: several deals are called "Twin"/);
  });

  it('Record ID: "skip" no la toca, "update" la actualiza; una de otro workspace no existe', async () => {
    const w = await workspaceWithMember('aci-record');
    const c = await createContact(w.owner.id, { firstName: 'Bo', email: 'bo@x.test' });
    const a = await createActivity(w.owner.id, { type: 'note', body: 'Old', contactId: c.id });
    const foreignContact = await createContact(w.stranger.id, { firstName: 'F', email: 'f@x.test' });
    const foreign = await createActivity(w.stranger.id, { type: 'note', body: 'Foreign', contactId: foreignContact.id });
    session.user = asOwner(w.owner);
    const skip = await run({ entity: 'activities', mode: 'skip', rows: [{ recordId: a.id, body: 'New' }] });
    expect(skip.skipped).toBe(1);
    const upd = await run({
      entity: 'activities',
      mode: 'update',
      rows: [
        { recordId: a.id, body: 'New', activityDate: '2026-01-02 09:00' },
        { recordId: foreign.id, body: 'x' },
      ],
    });
    expect(upd.updated).toBe(1);
    expect(upd.errors.join('\n')).toMatch(/Row 2: record ID .* not found/);
    const after = (await getDb().prepare('SELECT body, created_at, contact_id FROM crm_activities WHERE id = ?').get(a.id)) as CrmActivityRow;
    expect(after.body).toBe('New');
    expect(after.created_at).toBe('2026-01-02 09:00:00');
    expect(after.contact_id).toBe(c.id);
    expect(((await getDb().prepare('SELECT body FROM crm_activities WHERE id = ?').get(foreign.id)) as CrmActivityRow).body).toBe('Foreign');
  });

  it('un member solo asocia registros que ve y solo actualiza actividades que ve', async () => {
    const w = await workspaceWithMember('aci-member');
    await setMemberVisibility(w.owner.id, 'mine');
    const hidden = await createContact(w.owner.id, { firstName: 'Hidden', email: 'hidden@x.test', ownerId: w.friend.id });
    const mine = await createContact(w.owner.id, { firstName: 'Mine', email: 'mine@x.test', ownerId: w.member.id });
    const hiddenNote = await createActivity(w.owner.id, { type: 'note', body: 'Secret', contactId: hidden.id });
    session.user = asMember(w.owner, w.member);
    const res = await run({
      entity: 'activities',
      mode: 'update',
      rows: [
        { body: 'To hidden', contactEmail: 'hidden@x.test' },
        { body: 'To mine', contactEmail: 'mine@x.test' },
        { recordId: hiddenNote.id, body: 'Overwritten' },
      ],
    });
    expect(res.created).toBe(1);
    expect(res.updated).toBe(0);
    const rows = await activitiesOf(w.owner.id);
    expect(rows.find((r) => r.body === 'To mine')?.contact_id).toBe(mine.id);
    expect(rows.some((r) => r.body === 'To hidden')).toBe(false);
    expect(rows.find((r) => r.id === hiddenNote.id)?.body).toBe('Secret');
  });

  it('el historial la muestra y deshacer manda a la papelera solo las actividades que creó', async () => {
    const w = await workspaceWithMember('aci-undo');
    const c = await createContact(w.owner.id, { firstName: 'Cy', email: 'cy@x.test' });
    const kept = await createActivity(w.owner.id, { type: 'note', body: 'Kept', contactId: c.id });
    session.user = asOwner(w.owner);
    await run({
      entity: 'activities',
      mode: 'update',
      rows: [
        { body: 'One', contactEmail: 'cy@x.test' },
        { activityType: 'task', subject: 'Two' },
        { recordId: kept.id, body: 'Kept, edited' },
      ],
    });
    const viewer: ImportHistoryViewer = { workspaceId: w.owner.id, personId: w.owner.id, admin: true, scope: null };
    const [item] = await listImportHistory(viewer);
    expect(item.entity).toBe('activities');
    expect(item.created).toBe(2);
    expect(item.remaining).toBe(2);
    const undo = await undoImport(viewer, item.id);
    expect(undo).toEqual({ ok: true, deleted: 2 });
    const rows = await activitiesOf(w.owner.id);
    expect(rows.map((r) => r.id)).toEqual([kept.id]);
    expect(rows[0].body).toBe('Kept, edited');
  });
});
