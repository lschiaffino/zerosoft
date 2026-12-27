/** Export por mail de las vistas grandes (lib/crm-export-jobs.ts): pedido, corrida en segundo plano, archivo, mail y vencimiento. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { UserRow } from '@/lib/db';
import { getDb } from '@/lib/db';
import { createActivity, createContact } from '@/lib/crm';
import { createTicket, ensureTicketStages } from '@/lib/crm-tickets';
import { addMember, createTeam } from '@/lib/teams';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { runWithExportCap, viewExportCap, BACKGROUND_EXPORT_CAP } from '@/lib/crm-export-cap';
import { EXPORT_VIEW_CAP } from '@/lib/crm-list-matching';
import { getUserTimeZone, runWithTimeZone } from '@/lib/user-tz';
import enCrm from '@/messages/en/crm.json';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role: string }) => u.role === 'owner' || u.role === 'admin',
}));

const mails = vi.hoisted(() => [] as Array<{ to: string; subject: string; text: string }>);
vi.mock('@/lib/email', async (orig) => ({
  ...(await orig<typeof import('@/lib/email')>()),
  sendEmail: async (m: { to: string; subject: string; text: string }) => {
    mails.push(m);
    return { ok: true, provider: 'mock' };
  },
}));

function enT() {
  const lookup = (key: string): unknown => key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), enCrm);
  return Object.assign((key: string) => {
    const v = lookup(key);
    return typeof v === 'string' ? v : key;
  }, { has: (key: string) => typeof lookup(key) === 'string' });
}
vi.mock('next-intl/server', () => ({ getTranslations: async () => enT() }));

const exportRoute = await import('@/app/api/crm/export/route');
const ticketsRoute = await import('@/app/api/crm/tickets/export/route');
const meetingsRoute = await import('@/app/api/crm/meetings/export/route');
const handlers = { view: exportRoute.GET, tickets: ticketsRoute.GET, meetings: meetingsRoute.GET };
const jobs = await import('@/lib/crm-export-jobs');

beforeEach(() => {
  session.user = null;
  mails.length = 0;
});

function actAs(owner: UserRow, person: UserRow, role: 'owner' | 'member', caps: string[] = []) {
  session.user =
    person.id === owner.id
      ? { ...owner, role: 'owner', apps: '*', caps: [], team: null }
      : { ...owner, actingUser: person, role, apps: '*', caps, team: null };
}
const me = () => session.user as never;
const get = (url: string) => new NextRequest(url, { headers: { 'accept-language': 'en' } }) as never;

async function workspace(tag: string) {
  const owner = await makeUser(`xj-${tag}-own`);
  const m1 = await makeUser(`xj-${tag}-m1`);
  const team = await createTeam(owner.id, 'Sales');
  await addMember(team.id, m1.id, 'member');
  for (const name of ['Ana', 'Bruno', 'Carla']) await createContact(owner.id, { firstName: name, lastName: tag, email: `${name.toLowerCase()}@${tag}.test`, ownerId: name === 'Carla' ? owner.id : m1.id });
  return { owner, m1 };
}

const list = (tag: string) => new URLSearchParams({ q: tag, sort: 'name' }).toString();

describe('tope de "Exportar la vista"', () => {
  it('la descarga directa usa EXPORT_VIEW_CAP; solo el export en segundo plano lo sube', async () => {
    expect(viewExportCap()).toBe(EXPORT_VIEW_CAP);
    expect(await runWithExportCap(BACKGROUND_EXPORT_CAP, async () => viewExportCap())).toBe(BACKGROUND_EXPORT_CAP);
    const { owner } = await workspace('cap');
    actAs(owner, owner, 'owner');
    const url = `http://x/api/crm/export?entity=contacts&format=csv&layout=readable&list=${encodeURIComponent(list('cap'))}`;
    const direct = await exportRoute.GET(get(url));
    expect(direct.headers.get('x-export-cap')).toBe(String(EXPORT_VIEW_CAP));
    expect(direct.headers.get('x-export-count')).toBe('3');
    // Con un tope de 2 la vista se corta y lo dice: total 3, count 2.
    const capped = await runWithExportCap(2, () => exportRoute.GET(get(url)));
    expect(capped.headers.get('x-export-total')).toBe('3');
    expect(capped.headers.get('x-export-count')).toBe('2');
  });

  it('la zona horaria fijada para un trabajo manda sobre la de la request', async () => {
    expect(await getUserTimeZone()).toBe('UTC');
    expect(await runWithTimeZone('America/Argentina/Buenos_Aires', () => getUserTimeZone())).toBe('America/Argentina/Buenos_Aires');
    expect(await runWithTimeZone('Not/AZone', () => getUserTimeZone())).toBe('UTC');
  });
});

describe('export por mail', () => {
  it('valida el pedido y el permiso de exportar', async () => {
    const { owner, m1 } = await workspace('val');
    actAs(owner, m1, 'member');
    await expect(jobs.createExportJob(me(), { entity: 'contacts', format: 'csv', list: '' }, { locale: 'en', timeZone: 'UTC' })).rejects.toMatchObject({ code: 'forbidden' });
    actAs(owner, owner, 'owner');
    const bad = [
      { entity: 'activities', format: 'csv', list: '' },
      { entity: 'tasks', format: 'csv', list: '' },
      { entity: 'contacts', format: 'json', list: '' },
      { entity: 'contacts', format: 'csv', list: 5 },
      { entity: 'contacts', format: 'csv', list: '', columns: 'name' },
      { entity: 'contacts', format: 'csv', list: '', columns: ['a,b'] },
    ];
    for (const input of bad) {
      await expect(jobs.createExportJob(me(), input, { locale: 'en', timeZone: 'UTC' })).rejects.toMatchObject({ code: 'invalid_input' });
    }
    // Hasta 3 en curso por persona.
    for (let i = 0; i < jobs.MAX_PENDING_PER_PERSON; i++) await jobs.createExportJob(me(), { entity: 'contacts', format: 'csv', list: '' }, { locale: 'en', timeZone: 'UTC' });
    await expect(jobs.createExportJob(me(), { entity: 'deals', format: 'csv', list: '' }, { locale: 'en', timeZone: 'UTC' })).rejects.toMatchObject({ code: 'too_many' });
  });

  it('arma la vista completa como quien lo pidió, la guarda, manda el mail y solo esa persona la baja', async () => {
    const { owner, m1 } = await workspace('run');
    // El member ve solo lo suyo: el archivo sale con su alcance, no con el del owner.
    await setMemberVisibility(owner.id, 'mine');
    actAs(owner, m1, 'member', ['crm.export']);
    const job = await jobs.createExportJob(me(), { entity: 'contacts', format: 'xlsx', list: list('run'), columns: ['name', 'email'] }, { locale: 'es', timeZone: 'America/Argentina/Buenos_Aires' });
    expect(job.status).toBe('queued');

    expect(await jobs.runExportJob(job.id, exportRoute.GET)).toBe('done');
    // Ya terminado: otra corrida no lo vuelve a tomar.
    expect(await jobs.runExportJob(job.id, exportRoute.GET)).toBeNull();

    const done = (await jobs.getExportJob(me(), job.id))!;
    expect(done.status).toBe('done');
    expect(done.rows).toBe(2);
    expect(done.total).toBe(2);
    expect(done.filename).toMatch(/^crm-contacts-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(done.expiresAt).not.toBeNull();

    const file = (await jobs.readExportFile(me(), job.id))!;
    expect(file.mime).toContain('spreadsheetml');
    expect(file.data.subarray(0, 2).toString()).toBe('PK');

    // El mail, en el idioma de quien lo pidió y con el link a CRM › Exports.
    expect(mails).toHaveLength(1);
    expect(mails[0].to).toBe(m1.email);
    expect(mails[0].subject).toBe('Tu export del CRM está listo');
    expect(mails[0].text).toContain(`/es/app/crm/exports?job=${job.id}`);

    // Nadie más lo ve ni lo baja: ni el owner del workspace.
    actAs(owner, owner, 'owner');
    expect(await jobs.getExportJob(me(), job.id)).toBeNull();
    expect(await jobs.readExportFile(me(), job.id)).toBeNull();
    expect(await jobs.listExportJobs(me())).toEqual([]);
    // Y si le sacan el permiso de exportar, tampoco quien lo pidió.
    actAs(owner, m1, 'member');
    expect(await jobs.readExportFile(me(), job.id)).toBeNull();
  });

  it('un export que no se puede armar queda fallado y avisa; el cron toma lo que quedó en cola y borra lo vencido', async () => {
    const { owner } = await workspace('cron');
    actAs(owner, owner, 'owner');
    const broken = await jobs.createExportJob(me(), { entity: 'obj:does-not-exist', format: 'csv', list: '' }, { locale: 'en', timeZone: 'UTC' });
    const ok = await jobs.createExportJob(me(), { entity: 'contacts', format: 'csv', list: list('cron') }, { locale: 'en', timeZone: 'UTC' });

    const res = await jobs.processExportJobs(exportRoute.GET, { limit: 50 });
    expect(res.ran).toBeGreaterThanOrEqual(2);
    expect((await jobs.getExportJob(me(), broken.id))).toMatchObject({ status: 'failed', error: 'not_found' });
    expect(mails.find((m) => m.subject === 'Your CRM export could not be prepared')).toBeTruthy();
    const csv = (await jobs.readExportFile(me(), ok.id))!;
    const lines = csv.data.toString('utf8').replace(/^﻿/, '').trim().split(/\r\n/);
    expect(lines).toHaveLength(4);

    // A los EXPORT_FILE_DAYS días el archivo se borra y el pedido queda vencido.
    const later = new Date(Date.now() + (jobs.EXPORT_FILE_DAYS + 1) * 86_400_000);
    await jobs.processExportJobs(exportRoute.GET, { now: later, limit: 50 });
    expect(await jobs.getExportJob(me(), ok.id)).toMatchObject({ status: 'expired' });
    expect(await jobs.readExportFile(me(), ok.id)).toBeNull();
    const row = (await getDb().prepare('SELECT file_ref FROM crm_export_jobs WHERE id = ?').get(ok.id)) as { file_ref: string | null };
    expect(row.file_ref).toBeNull();
  });

  it('tickets y reuniones también salen por mail, con su export propio y el tope del segundo plano', async () => {
    const { owner } = await workspace('tkm');
    await ensureTicketStages(owner.id);
    await createTicket(owner.id, { name: 'Urgent one', priority: 'urgent', source: 'chat' });
    await createTicket(owner.id, { name: 'Calm one', priority: 'low' });
    await createActivity(owner.id, { type: 'meeting', subject: 'Kickoff', dueAt: '2030-01-10 15:00', durationMin: 30 });
    actAs(owner, owner, 'owner');
    // La descarga directa de los dos usa el tope de 10.000; en segundo plano sube.
    expect((await ticketsRoute.GET(get('http://x/api/crm/tickets/export'))).headers.get('x-export-cap')).toBe(String(EXPORT_VIEW_CAP));
    const meetingsCapped = await runWithExportCap(BACKGROUND_EXPORT_CAP, () => meetingsRoute.GET(get('http://x/api/crm/meetings/export?list=')));
    expect(meetingsCapped.headers.get('x-export-cap')).toBe(String(BACKGROUND_EXPORT_CAP));

    const tickets = await jobs.createExportJob(
      me(),
      { entity: 'tickets', format: 'csv', list: 'sv=all&m=1&priority=urgent', columns: ['name', 'source', 'priority'] },
      { locale: 'en', timeZone: 'UTC' },
    );
    // Reuniones salen en CSV aunque se pida Excel, como su descarga directa.
    const meetings = await jobs.createExportJob(me(), { entity: 'meetings', format: 'xlsx', list: '' }, { locale: 'en', timeZone: 'UTC' });
    expect(meetings.format).toBe('csv');
    // Con solo el handler de /api/crm/export, un pedido de tickets no se corre ni gasta intentos.
    expect(await jobs.runExportJob(tickets.id, exportRoute.GET)).toBe('queued');
    expect(await jobs.getExportJob(me(), tickets.id)).toMatchObject({ status: 'queued' });

    expect(await jobs.runExportJob(tickets.id, handlers)).toBe('done');
    expect(await jobs.runExportJob(meetings.id, handlers)).toBe('done');
    const t = (await jobs.readExportFile(me(), tickets.id))!;
    expect(t.filename).toMatch(/^crm-tickets-\d{4}-\d{2}-\d{2}\.csv$/);
    const tRows = t.data.toString('utf8').replace(/^\uFEFF/, '').trim().split(/\r\n/).map((l) => l.split(','));
    expect(tRows[0]).toEqual(['Ticket ID', 'Ticket name', 'Description', 'Source', 'Priority']);
    expect(tRows.slice(1).map((r) => r[1])).toEqual(['Urgent one']);
    const m = (await jobs.readExportFile(me(), meetings.id))!;
    expect(m.filename).toMatch(/^crm-meetings-.*\.csv$/);
    const mText = m.data.toString('utf8');
    expect(mText.split(/\r\n/)[0]).toContain('subject');
    expect(mText).toContain('Kickoff');
    expect(await jobs.getExportJob(me(), meetings.id)).toMatchObject({ status: 'done', rows: 1, total: 1 });
  });

  it('una corrida trabada se retoma cuando vence su reserva', async () => {
    const { owner } = await workspace('stuck');
    actAs(owner, owner, 'owner');
    const job = await jobs.createExportJob(me(), { entity: 'contacts', format: 'csv', list: list('stuck') }, { locale: 'en', timeZone: 'UTC' });
    await getDb().prepare(`UPDATE crm_export_jobs SET status = 'running', attempts = 1, locked_until = '2000-01-01 00:00:00' WHERE id = ?`).run(job.id);
    expect(await jobs.runExportJob(job.id, exportRoute.GET)).toBe('done');
  });
});
