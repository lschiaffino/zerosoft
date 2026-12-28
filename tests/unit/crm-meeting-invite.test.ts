/**
 * CRM: reunión agendada desde la ficha con invitación de calendario (lib/crm-meeting-invite.ts). El alta manda la
 * invitación a cada invitado y la copia a quien organiza; cambiar el horario manda la actualización; quitar a todos
 * o borrar una reunión por venir manda la cancelación. Datos inventados.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createContact } from '@/lib/crm';
import { getDb } from '@/lib/db';
import { buildIcs } from '@/lib/ics';
import { cleanInvitees, cleanTimeZone } from '@/lib/crm-meeting-invite';
import type { SessionUser } from '@/lib/session';
import { asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const activitiesRoute = await import('@/app/api/crm/activities/route');
const activityRoute = await import('@/lib/routes/crm/activities/[id]/route');

const MAIL = path.join(os.tmpdir(), `zs-crm-invite-mail-${process.pid}.jsonl`);
let savedCapture: string | undefined;
beforeAll(() => {
  savedCapture = process.env.EMAIL_CAPTURE_FILE;
  process.env.EMAIL_CAPTURE_FILE = MAIL;
});
afterAll(() => {
  if (savedCapture === undefined) delete process.env.EMAIL_CAPTURE_FILE;
  else process.env.EMAIL_CAPTURE_FILE = savedCapture;
  fs.rmSync(MAIL, { force: true });
});
beforeEach(() => {
  session.user = null;
  fs.rmSync(MAIL, { force: true });
});

type Mail = { to: string; subject: string; attachments: string[]; replyTo: string | null };
const mails = (): Mail[] =>
  fs.existsSync(MAIL)
    ? fs
        .readFileSync(MAIL, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l) as Mail)
    : [];

const json = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const post = (body: unknown) => activitiesRoute.POST(json('http://x/api/crm/activities', 'POST', body));
const patch = (id: string, body: unknown) =>
  activityRoute.PATCH(json(`http://x/api/crm/activities/${id}`, 'PATCH', body), { params: Promise.resolve({ id }) });
const del = (id: string) => activityRoute.DELETE(json(`http://x/api/crm/activities/${id}`, 'DELETE'), { params: Promise.resolve({ id }) });

const row = async (id: string) =>
  (await getDb().prepare('SELECT invite_to, invite_seq FROM crm_activities WHERE id = ?').get(id)) as { invite_to: string; invite_seq: number } | undefined;

describe('invitación de calendario de una reunión', () => {
  it('alta, cambio de horario, cambio de invitados y borrado', async () => {
    const w = await workspaceWithMember('mtg-invite');
    const contact = await createContact(w.owner.id, { firstName: 'Ana', email: 'ana@client-invite.example' });
    session.user = asOwner(w.owner);
    const organizer = w.owner.email.toLowerCase();

    const res = await post({
      type: 'meeting',
      subject: 'Demo',
      contactId: contact.id,
      dueAt: '2031-03-10T15:00:00.000Z',
      durationMin: 45,
      inviteTo: ['ana@client-invite.example', 'Ana@client-invite.example', 'beto@client-invite.example'],
      inviteTimeZone: 'America/Argentina/Buenos_Aires',
    });
    expect(res.status).toBe(201);
    const created = (await res.json()) as { id: string; invites_sent: number };
    expect(created.invites_sent).toBe(3);
    const sent = mails();
    expect(sent.map((m) => m.to.toLowerCase()).sort()).toEqual(['ana@client-invite.example', 'beto@client-invite.example', organizer].sort());
    for (const m of sent) {
      expect(m.attachments).toEqual(['invite.ics']);
      expect(m.replyTo?.toLowerCase()).toBe(organizer);
    }
    const r1 = await row(created.id);
    expect(JSON.parse(r1!.invite_to)).toEqual({ to: ['ana@client-invite.example', 'beto@client-invite.example'], tz: 'America/Argentina/Buenos_Aires' });
    expect(r1!.invite_seq).toBe(0);

    // Cambiar el horario manda la actualización (SEQUENCE 1).
    fs.rmSync(MAIL, { force: true });
    expect((await patch(created.id, { dueAt: '2031-03-11T15:00:00.000Z' })).status).toBe(200);
    expect(mails()).toHaveLength(3);
    expect((await row(created.id))!.invite_seq).toBe(1);

    // Editar el texto no manda nada.
    fs.rmSync(MAIL, { force: true });
    await patch(created.id, { body: 'Agenda' });
    expect(mails()).toHaveLength(0);

    // Sacar a Beto: él recibe la cancelación y Ana la actualización.
    fs.rmSync(MAIL, { force: true });
    await patch(created.id, { inviteTo: ['ana@client-invite.example'] });
    const swap = mails();
    expect(swap.filter((m) => m.to === 'beto@client-invite.example').map((m) => m.attachments[0])).toEqual(['cancel.ics']);
    expect(swap.filter((m) => m.to === 'ana@client-invite.example').map((m) => m.attachments[0])).toEqual(['invite.ics']);
    expect(JSON.parse((await row(created.id))!.invite_to).to).toEqual(['ana@client-invite.example']);

    // Borrar la reunión por venir: cancelación.
    fs.rmSync(MAIL, { force: true });
    expect((await del(created.id)).status).toBe(204);
    const cancel = mails();
    expect(cancel.map((m) => m.to.toLowerCase()).sort()).toEqual(['ana@client-invite.example', organizer].sort());
    expect(cancel.every((m) => m.attachments[0] === 'cancel.ics')).toBe(true);
  });

  it('vaciar los invitados cancela; sin fecha, otro tipo o un email inválido no se invita', async () => {
    const w = await workspaceWithMember('mtg-invite-b');
    session.user = asOwner(w.owner);
    const res = await post({ type: 'meeting', subject: 'Call', dueAt: '2031-05-01T12:00:00.000Z', inviteTo: ['zoe@client-invite.example'] });
    const id = ((await res.json()) as { id: string }).id;
    fs.rmSync(MAIL, { force: true });
    await patch(id, { inviteTo: [] });
    expect(mails().every((m) => m.attachments[0] === 'cancel.ics')).toBe(true);
    expect((await row(id))!.invite_to).toBe('');

    expect((await post({ type: 'meeting', subject: 'x', inviteTo: ['zoe@client-invite.example'] })).status).toBe(400);
    expect((await post({ type: 'note', body: 'x', dueAt: '2031-05-01T12:00:00.000Z', inviteTo: ['zoe@client-invite.example'] })).status).toBe(400);
    const bad = await post({ type: 'meeting', subject: 'x', dueAt: '2031-05-01T12:00:00.000Z', inviteTo: ['not an email'] });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe('invalid_email');
  });
});

describe('helpers', () => {
  it('limpia emails y zonas horarias', () => {
    expect(cleanInvitees([' a@x.io ', 'A@x.io', '', 'b@y.io'])).toEqual(['a@x.io', 'b@y.io']);
    expect(cleanInvitees(['a@x.io', 'nope'])).toBeNull();
    expect(cleanInvitees(['a@x.io\r\nBCC: c@z.io'])).toBeNull();
    expect(cleanTimeZone('Not/AZone')).toBe('UTC');
    expect(cleanTimeZone('Europe/Madrid')).toBe('Europe/Madrid');
  });
  it('el .ics es una invitación con el organizador y los invitados', () => {
    const ics = buildIcs({
      uid: 'crm-meeting-1@zerosoft.ai',
      sequence: 2,
      method: 'REQUEST',
      start: new Date('2031-01-01T10:00:00Z'),
      end: new Date('2031-01-01T10:30:00Z'),
      title: 'Demo',
      organizer: { name: 'Org', email: 'org@x.io' },
      attendee: { name: 'a@x.io', email: 'a@x.io' },
      guests: ['b@x.io'],
    });
    expect(ics).toContain('METHOD:REQUEST');
    expect(ics).toContain('SEQUENCE:2');
    expect(ics).toContain('mailto:b@x.io');
  });
});
