/**
 * Track — issues por email (lib/track-email-intake.ts): la dirección, el
 * asunto y el cuerpo, un issue por email (reintentos y respuestas no
 * duplican), lo que se descarta, los topes, la plantilla (también vieja),
 * triage prendido o no, quién queda como creador, que un token de un
 * workspace nunca crea nada en otro, quién ve y quién cambia las direcciones,
 * y el webhook con CHAT_INBOUND_FAKE.
 */
import { createHash } from 'crypto';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createProject, createStatus, deleteStatus, getIssue, getProject, listIssueActivities, listIssueAttachments, listStatuses, updateProject } from '@/lib/track-data';
import { addProjectAccess, setGuest, setProjectVisibility } from '@/lib/track-access';
import { createLabel } from '@/lib/track-labels';
import { createTemplate } from '@/lib/track-templates';
import { setTeamRole } from '@/lib/track-team-roles';
import {
  createIntakeAddress,
  intakeBody,
  intakeTitle,
  listIntakeAddresses,
  parseTrackAddress,
  processTrackInbound,
  referencedMessageIds,
  composeIntakeDescription,
  senderLine,
  TRACK_EMAIL_DAILY,
  TRACK_EMAIL_SENDER_DAILY,
  trackIntakeAddress,
  updateIntakeAddress,
  type TrackInboundEmail,
} from '@/lib/track-email-intake';
import { renderTrackMarkdown } from '@/lib/track-markdown';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
const events = vi.hoisted(() => ({ emitted: [] as string[] }));
vi.mock('@/lib/events', () => ({
  emitEvent: async (_ws: string, type: string) => void events.emitted.push(type),
  emitEventSoon: async (_ws: string, type: string) => void events.emitted.push(type),
}));

const route = await import('@/lib/routes/track/projects/[id]/email-intake/route');
const inbound = await import('@/app/api/chat/inbound-email/route');

const DOMAIN = 'in.zerosoft.test';
const uid = () => crypto.randomUUID().slice(0, 8);
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, body?: unknown) =>
  new NextRequest('http://x/api/track/projects/p/email-intake', {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==', 'base64');

const envBefore = { domain: process.env.CHAT_INBOUND_DOMAIN, uploads: process.env.UPLOADS_DIR };
beforeAll(() => {
  process.env.CHAT_INBOUND_DOMAIN = DOMAIN;
  // Los adjuntos (modo local, cifrados) van a un tmp, no al árbol del repo.
  process.env.UPLOADS_DIR = path.join(os.tmpdir(), `zs-track-intake-${process.pid}`);
});
afterAll(() => {
  if (envBefore.domain === undefined) delete process.env.CHAT_INBOUND_DOMAIN;
  else process.env.CHAT_INBOUND_DOMAIN = envBefore.domain;
  if (envBefore.uploads === undefined) delete process.env.UPLOADS_DIR;
  else process.env.UPLOADS_DIR = envBefore.uploads;
  delete process.env.CHAT_INBOUND_FAKE;
});

/**
 * Workspace A con owner (admin), `lead` (dueño del team), `dev` (miembro),
 * `guest` (invitado al team) y otro workspace B (`stranger`) con su team.
 */
async function setup() {
  const owner = await makeUser('tei-owner');
  const lead = await makeUser('tei-lead');
  const dev = await makeUser('tei-dev');
  const guest = await makeUser('tei-guest');
  const stranger = await makeUser('tei-stranger');
  const team = await createTeam(owner.id, 'Acme');
  for (const u of [lead, dev, guest]) await addMember(team.id, u.id, 'member');
  const project = await createProject(owner.id, team.id, { name: 'Support', slug: `s${uid().slice(0, 4)}` });
  await updateProject(project.id, { triageEnabled: true });
  await setTeamRole(project.id, lead.id, 'owner', owner.id);
  await setGuest(team.id, guest.email, [project.id], owner.id);
  const otherTeam = await createTeam(stranger.id, 'Other');
  const otherProject = await createProject(stranger.id, otherTeam.id, { name: 'Other', slug: `o${uid().slice(0, 4)}` });
  await updateProject(otherProject.id, { triageEnabled: true });
  const as = {
    admin: { ...owner, team, role: 'owner', apps: '*' },
    lead: { ...owner, actingUser: lead, team, role: 'member', apps: '*' },
    dev: { ...owner, actingUser: dev, team, role: 'member', apps: '*' },
    guest: { ...owner, actingUser: guest, team, role: 'member', apps: '*' },
    stranger: { ...stranger, team: otherTeam, role: 'owner', apps: '*' },
  };
  return { owner, lead, dev, guest, stranger, team, project: (await getProject(project.id))!, otherProject: (await getProject(otherProject.id))!, as };
}

async function intake(projectId: string, actorId: string, templateId: string | null = null) {
  const project = (await getProject(projectId))!;
  const row = await createIntakeAddress(project, actorId, templateId);
  return { row, token: parseTrackAddress([row.address!])! };
}

function email(over: Partial<TrackInboundEmail> = {}): TrackInboundEmail {
  return {
    emailId: `e-${crypto.randomUUID()}`,
    from: 'Casey Sample <casey@customer.test>',
    subject: 'Checkout button does nothing',
    text: 'Clicking pay does nothing.\n\nOn Mon, someone wrote:\n> old text',
    messageId: `<${uid()}@customer.test>`,
    headers: {},
    attachments: [],
    authentication: null,
    ...over,
  };
}

async function issueCount(projectId: string): Promise<number> {
  const row = (await getDb().prepare('SELECT COUNT(*) AS n FROM track_issues WHERE project_id = ?').get(projectId)) as { n: number };
  return Number(row.n);
}

describe('dirección, asunto y cuerpo (puro)', () => {
  it('lee track+<token>@ de nuestro dominio y nada más', () => {
    const token = 'a'.repeat(32);
    expect(trackIntakeAddress(token, DOMAIN)).toBe(`track+${token}@${DOMAIN}`);
    expect(parseTrackAddress([`Support <TRACK+${token}@IN.ZEROSOFT.TEST>`], DOMAIN)).toBe(token);
    expect(parseTrackAddress(['someone@customer.test', `track+${token}@${DOMAIN}`], DOMAIN)).toBe(token);
    expect(parseTrackAddress([`track+${token}@other.test`], DOMAIN)).toBeNull();
    expect(parseTrackAddress([`notes+${'a'.repeat(24)}@${DOMAIN}`], DOMAIN)).toBeNull();
    expect(parseTrackAddress([`track+${token.slice(1)}@${DOMAIN}`], DOMAIN)).toBeNull();
    expect(parseTrackAddress([`track+${token}x@${DOMAIN}`], DOMAIN)).toBeNull();
    expect(parseTrackAddress([`track+${token}@${DOMAIN}`], null)).toBeNull();
  });

  it('el asunto pierde Re:/Fwd: y el cuerpo el texto citado, salvo en un reenvío', () => {
    expect(intakeTitle('Re: Fwd:  Login   broken')).toBe('Login broken');
    expect(intakeTitle('RE: AW: Fw: RV: Factura')).toBe('Factura');
    expect(intakeTitle('Re[2]: Status')).toBe('Status');
    expect(intakeTitle('Report: weekly')).toBe('Report: weekly');
    expect(intakeBody('Bug', 'It fails.\n\nOn Tue, Sam wrote:\n> before')).toBe('It fails.');
    expect(intakeBody('Fwd: Bug', 'See below.\n\n---------- Forwarded message ---------\nFrom: a@b.test\n\nThe original request')).toContain('The original request');
    expect(referencedMessageIds({ 'in-reply-to': '<a@x.test>', references: '<b@x.test> <a@x.test>' })).toEqual(['<a@x.test>', '<b@x.test>']);
  });

  it('el remitente no puede inyectar Markdown en la línea "De:"', () => {
    // Ni link, ni énfasis, ni una dirección web o un email que se vuelvan link solos: se lee como texto (el email con
    // "_" entero, no cortado en otro).
    for (const name of ['[click](https://evil.test) *x*', 'https://evil.test', 'www.evil.test', 'ana@evil.test']) {
      const html = renderTrackMarkdown(composeIntakeDescription({ sender: senderLine({ name, email: 'a_b@c.test' }), body: '', notSaved: [], strings: { from: 'From: {sender}' } as never }));
      expect(html, name).not.toMatch(/<a |<em>|<strong>/);
      expect(html, name).toContain('evil');
      expect(html, name).toContain('a_b@c.test');
    }
    // Un nombre con "$&" no cambia el texto de alrededor.
    expect(composeIntakeDescription({ sender: senderLine({ name: 'A $& B', email: 'a@c.test' }), body: '', notSaved: [], strings: { from: 'From: {sender}' } as never })).toBe('From: A $& B (a\\@c\\.test)');
  });
});

describe('del email al issue', () => {
  it('crea el issue en triage con origen email, el asunto, el cuerpo sin citas, la línea "De:" y el adjunto', async () => {
    const s = await setup();
    const project = s.project;
    const { token } = await intake(project.id, s.lead.id);
    const res = await processTrackInbound(token, email({ attachments: [{ filename: 'screen.png', contentType: 'image/png', data: PNG }] }));
    expect(res.status).toBe('created');
    const issue = (await getIssue((res as { issueId: string }).issueId))!;
    expect(issue.project_id).toBe(project.id);
    expect(issue.source).toBe('email');
    expect(issue.triage).toBe(1);
    expect(issue.title).toBe('Checkout button does nothing');
    // Guardado sin formato (así no se vuelve link); se lee entero.
    expect(renderTrackMarkdown(issue.description)).toContain('casey@customer.test');
    expect(issue.description).toContain('Clicking pay does nothing.');
    expect(issue.description).not.toContain('old text');
    // Remitente de afuera: crea el dueño del workspace.
    expect(issue.creator_id).toBe(s.owner.id);
    const files = await listIssueAttachments(issue.id);
    expect(files.map((f) => f.filename)).toEqual(['screen.png']);
    expect(files[0].url).toBe(`/api/track/issues/${issue.id}/attachments/${files[0].id}`);
    const created = (await listIssueActivities(issue.id)).find((a) => a.type === 'created');
    expect(JSON.parse(created!.meta).source).toBe('email');
  });

  it('el mismo email dos veces (reintento del webhook) crea un solo issue', async () => {
    const s = await setup();
    const project = s.project;
    const { token } = await intake(project.id, s.lead.id);
    const e = email();
    expect((await processTrackInbound(token, e)).status).toBe('created');
    expect(await processTrackInbound(token, e)).toEqual({ status: 'skipped', reason: 'duplicate' });
    // Mismo Message-ID con otro id de Resend: tampoco.
    expect(await processTrackInbound(token, { ...e, emailId: `e-${uid()}` })).toEqual({ status: 'skipped', reason: 'duplicate' });
    expect(await issueCount(project.id)).toBe(1);
  });

  it('una respuesta a un email que ya creó un issue no crea otro (la del remitente es un comentario); una que cita otra cosa sí', async () => {
    const s = await setup();
    const project = s.project;
    const { token } = await intake(project.id, s.lead.id);
    const first = email();
    const created = await processTrackInbound(token, first);
    expect(created.status).toBe('created');
    const reply = email({ subject: 'Re: Checkout button does nothing', headers: { 'in-reply-to': first.messageId!, references: first.messageId! } });
    expect(await processTrackInbound(token, reply)).toEqual({ status: 'commented', issueId: (created as { issueId: string }).issueId });
    const other = email({ from: 'someone@else.test', subject: 'Re: Checkout button does nothing', headers: { 'in-reply-to': first.messageId!, references: first.messageId! } });
    expect(await processTrackInbound(token, other)).toEqual({ status: 'skipped', reason: 'not_requester' });
    const unrelated = email({ headers: { 'in-reply-to': '<elsewhere@customer.test>' } });
    expect((await processTrackInbound(token, unrelated)).status).toBe('created');
    expect(await issueCount(project.id)).toBe(2);
  });

  it('descarta respuestas automáticas, rebotes, DMARC fallido y lo que sale de nuestro dominio', async () => {
    const s = await setup();
    const project = s.project;
    const { token } = await intake(project.id, s.lead.id);
    expect(await processTrackInbound(token, email({ headers: { 'auto-submitted': 'auto-replied' } }))).toEqual({ status: 'skipped', reason: 'auto_submitted' });
    expect(await processTrackInbound(token, email({ headers: { precedence: 'bulk' } }))).toEqual({ status: 'skipped', reason: 'auto_submitted' });
    expect(await processTrackInbound(token, email({ from: 'MAILER-DAEMON@customer.test' }))).toEqual({ status: 'skipped', reason: 'bounce' });
    expect(await processTrackInbound(token, email({ headers: { 'return-path': '<>' } }))).toEqual({ status: 'skipped', reason: 'bounce' });
    expect(await processTrackInbound(token, email({ authentication: { spf: 'pass', dkim: 'pass', dmarc: 'fail' } }))).toEqual({ status: 'skipped', reason: 'auth_failed' });
    expect(await processTrackInbound(token, email({ from: `loop@${DOMAIN}` }))).toEqual({ status: 'skipped', reason: 'own_sender' });
    expect(await processTrackInbound(token, email({ from: 'not an address' }))).toEqual({ status: 'skipped', reason: 'invalid_sender' });
    expect(await processTrackInbound(token, email({ subject: '', text: '' }))).toEqual({ status: 'skipped', reason: 'empty' });
    expect(await issueCount(project.id)).toBe(0);
  });

  it('respeta el tope diario por dirección', async () => {
    const s = await setup();
    const project = s.project;
    const { row, token } = await intake(project.id, s.lead.id);
    const day = 86_400_000;
    const start = Math.floor(Date.now() / day) * day;
    await getDb()
      .prepare('INSERT INTO rate_limits (key, window_start, count, expires_at) VALUES (?, ?, ?, ?) ON CONFLICT (key, window_start) DO UPDATE SET count = excluded.count')
      .run(`track-email:${row.id}`, start, TRACK_EMAIL_DAILY, start + day);
    expect(await processTrackInbound(token, email())).toEqual({ status: 'skipped', reason: 'rate_limited' });
    expect(await issueCount(project.id)).toBe(0);
  });

  it('un remitente que pasó su tope no gasta el de la dirección; issue.created sale una sola vez; un Message-ID repetido entra una vez', async () => {
    const s = await setup();
    const project = s.project;
    const { row, token } = await intake(project.id, s.lead.id);
    const day = 86_400_000;
    const start = Math.floor(Date.now() / day) * day;
    const senderKey = `track-email-from:${row.id}:${createHash('sha256').update('loud@spam.test').digest('hex').slice(0, 24)}`;
    await getDb()
      .prepare('INSERT INTO rate_limits (key, window_start, count, expires_at) VALUES (?, ?, ?, ?) ON CONFLICT (key, window_start) DO UPDATE SET count = excluded.count')
      .run(senderKey, start, TRACK_EMAIL_SENDER_DAILY, start + day);
    for (let i = 0; i < 5; i++) expect(await processTrackInbound(token, email({ from: 'loud@spam.test' }))).toEqual({ status: 'skipped', reason: 'rate_limited' });
    const used = (await getDb().prepare('SELECT COALESCE(SUM(count), 0) AS n FROM rate_limits WHERE key = ?').get(`track-email:${row.id}`)) as { n: number };
    expect(Number(used.n)).toBe(0);
    // Otro remitente entra, y el evento sale una sola vez por issue.
    events.emitted = [];
    expect((await processTrackInbound(token, email())).status).toBe('created');
    // createIssue lo emite después (fuera de un request, apenas termina): una vez, no dos.
    await vi.waitFor(() => expect(events.emitted.filter((t) => t === 'issue.created')).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 200));
    expect(events.emitted.filter((t) => t === 'issue.created')).toHaveLength(1);
    // El mismo email que llega a la vez con dos ids de Resend: un issue.
    const messageId = `<${uid()}@customer.test>`;
    const before = await issueCount(project.id);
    const both = await Promise.all([processTrackInbound(token, email({ messageId })), processTrackInbound(token, email({ messageId }))]);
    expect(both.filter((r) => r.status === 'created')).toHaveLength(1);
    expect(await issueCount(project.id)).toBe(before + 1);
  });

  it('una dirección apagada o rotada deja de crear issues', async () => {
    const s = await setup();
    const project = s.project;
    const { row, token } = await intake(project.id, s.lead.id);
    await updateIntakeAddress(project, row.id, { enabled: false });
    expect(await processTrackInbound(token, email())).toEqual({ status: 'skipped', reason: 'disabled' });
    await updateIntakeAddress(project, row.id, { enabled: true });
    const rotated = (await updateIntakeAddress(project, row.id, { rotate: true }))!;
    expect(rotated.address).not.toBe(row.address);
    expect(await processTrackInbound(token, email())).toEqual({ status: 'skipped', reason: 'unknown_address' });
    const fresh = parseTrackAddress([rotated.address!])!;
    expect((await processTrackInbound(fresh, email())).status).toBe('created');
    expect(await processTrackInbound('f'.repeat(32), email())).toEqual({ status: 'skipped', reason: 'unknown_address' });
  });

  it('la dirección de una plantilla aplica sus propiedades; las viejas quedan sin poner', async () => {
    const s = await setup();
    const project = s.project;
    const status = await createStatus(project.id, { name: `Inbox ${uid()}`, category: 'todo' });
    const label = await createLabel(s.team.id, { name: `email-${uid()}` });
    if (!label.ok) throw new Error('label');
    const tpl = await createTemplate(project, { name: 'Bug', priority: 'high', assigneeId: s.dev.id, estimate: 3, statusId: status.id, labels: [{ id: label.label.id }] });
    const { token } = await intake(project.id, s.lead.id, tpl.id);
    const res = (await processTrackInbound(token, email())) as { issueId: string };
    const issue = (await getIssue(res.issueId))!;
    expect(issue.priority).toBe('high');
    expect(issue.assignee_id).toBe(s.dev.id);
    expect(issue.estimate).toBe(3);
    expect(issue.status_id).toBe(status.id);
    expect(JSON.parse(issue.labels).map((l: { id: string }) => l.id)).toEqual([label.label.id]);
    // El email pone el título y la descripción, no la plantilla.
    expect(issue.title).toBe('Checkout button does nothing');

    // Plantilla vieja: el estado se borró y el asignado ya no está en el team.
    const stale = await createTemplate(project, { name: 'Old', priority: 'low', assigneeId: s.stranger.id, statusId: status.id });
    await deleteStatus(status.id);
    const old = await intake(project.id, s.lead.id, stale.id);
    const res2 = (await processTrackInbound(old.token, email())) as { issueId: string };
    const issue2 = (await getIssue(res2.issueId))!;
    expect(issue2.priority).toBe('low');
    expect(issue2.assignee_id).toBeNull();
    expect((await listStatuses(project.id)).some((st) => st.id === issue2.status_id)).toBe(true);
  });

  it('con triage apagado va al estado por defecto del team', async () => {
    const s = await setup();
    const project = s.project;
    await updateProject(project.id, { triageEnabled: false });
    const { token } = await intake(project.id, s.lead.id);
    const res = (await processTrackInbound(token, email())) as { issueId: string };
    const issue = (await getIssue(res.issueId))!;
    expect(issue.triage).toBe(0);
    expect(issue.status_id).not.toBeNull();
  });

  it('crea como la persona del workspace solo si el email pasó DMARC; un invitado o alguien de afuera no', async () => {
    const s = await setup();
    const project = s.project;
    const { token } = await intake(project.id, s.lead.id);
    const pass = { spf: 'pass', dkim: 'pass', dmarc: 'pass' };
    const asDev = (await processTrackInbound(token, email({ from: `Dev <${s.dev.email}>`, authentication: pass }))) as { issueId: string };
    expect((await getIssue(asDev.issueId))!.creator_id).toBe(s.dev.id);
    const unverified = (await processTrackInbound(token, email({ from: s.dev.email, authentication: null }))) as { issueId: string };
    expect((await getIssue(unverified.issueId))!.creator_id).toBe(s.owner.id);
    const asGuest = (await processTrackInbound(token, email({ from: s.guest.email, authentication: pass }))) as { issueId: string };
    expect((await getIssue(asGuest.issueId))!.creator_id).toBe(s.owner.id);
    // Alguien de otro workspace: el From no elige nada, el issue va al team del token.
    const asStranger = (await processTrackInbound(token, email({ from: s.stranger.email, authentication: pass }))) as { issueId: string };
    const issue = (await getIssue(asStranger.issueId))!;
    expect(issue.creator_id).toBe(s.owner.id);
    expect(issue.project_id).toBe(project.id);
  });

  it('en un team privado, quien no lo ve no queda como creador', async () => {
    const s = await setup();
    const project = s.project;
    await setProjectVisibility(project.id, 'private', s.owner.id);
    await addProjectAccess(project.id, s.lead.id, s.owner.id);
    const { token } = await intake(project.id, s.lead.id);
    const pass = { spf: 'pass', dkim: 'pass', dmarc: 'pass' };
    const res = (await processTrackInbound(token, email({ from: s.dev.email, authentication: pass }))) as { issueId: string };
    const creator = (await getIssue(res.issueId))!.creator_id;
    expect(creator).not.toBe(s.dev.id);
    expect([s.owner.id, s.lead.id]).toContain(creator);
  });

  it('un token del workspace A nunca crea nada en B', async () => {
    const s = await setup();
    const project = s.project;
    const a = await intake(project.id, s.lead.id);
    const b = await intake(s.otherProject.id, s.stranger.id);
    const before = await issueCount(s.otherProject.id);
    expect((await processTrackInbound(a.token, email({ from: s.stranger.email }))).status).toBe('created');
    expect(await issueCount(s.otherProject.id)).toBe(before);
    expect(await issueCount(project.id)).toBe(1);
    // Con las dos direcciones en el mismo email, manda la primera.
    expect(parseTrackAddress([a.row.address!, b.row.address!])).toBe(a.token);
    // La dirección de B solo crea en B.
    expect((await processTrackInbound(b.token, email())).status).toBe('created');
    expect(await issueCount(project.id)).toBe(1);
    expect(await issueCount(s.otherProject.id)).toBe(before + 1);
  });
});

describe('quién ve y quién cambia las direcciones', () => {
  it('anónimo 401, otro workspace 404, invitado 403, miembro ve y no cambia, dueño del team y admin cambian', async () => {
    const s = await setup();
    const project = s.project;
    const call = async (who: keyof typeof s.as | null, method: 'GET' | 'POST' | 'PATCH', body?: unknown) => {
      session.user = who ? s.as[who] : null;
      try {
        const res = method === 'GET' ? await route.GET(req('GET'), params(project.id)) : method === 'POST' ? await route.POST(req('POST', body), params(project.id)) : await route.PATCH(req('PATCH', body), params(project.id));
        return res;
      } finally {
        session.user = null;
      }
    };
    expect((await call(null, 'GET')).status).toBe(401);
    expect((await call('stranger', 'GET')).status).toBe(404);
    expect((await call('stranger', 'POST', {})).status).toBe(404);
    expect((await call('guest', 'GET')).status).toBe(403);
    expect((await call('guest', 'POST', {})).status).toBe(403);
    expect((await call('dev', 'POST', {})).status).toBe(403);

    const created = await call('lead', 'POST', {});
    expect(created.status).toBe(201);
    const row = (await created.json()) as { id: string; address: string };
    expect(row.address).toMatch(new RegExp(`^track\\+[a-f0-9]{32}@${DOMAIN.replace(/\./g, '\\.')}$`));

    const seen = await call('dev', 'GET');
    expect(seen.status).toBe(200);
    const list = (await seen.json()) as { canManage: boolean; available: boolean; rows: Array<{ id: string; address: string }> };
    expect(list.canManage).toBe(false);
    expect(list.available).toBe(true);
    expect(list.rows.map((r) => r.address)).toEqual([row.address]);
    expect((await call('dev', 'PATCH', { addressId: row.id, enabled: false })).status).toBe(403);
    expect((await call('guest', 'PATCH', { addressId: row.id, rotate: true })).status).toBe(403);
    expect((await call('stranger', 'PATCH', { addressId: row.id, rotate: true })).status).toBe(404);

    const off = await call('admin', 'PATCH', { addressId: row.id, enabled: false });
    expect(off.status).toBe(200);
    expect(((await off.json()) as { enabled: boolean }).enabled).toBe(false);
    const rotated = await call('lead', 'PATCH', { addressId: row.id, rotate: true });
    expect(((await rotated.json()) as { address: string }).address).not.toBe(row.address);
    expect((await call('lead', 'PATCH', { addressId: row.id })).status).toBe(400);

    // Una dirección o una plantilla de otro team no se tocan desde este.
    const other = await createIntakeAddress(s.otherProject, s.stranger.id);
    expect((await call('admin', 'PATCH', { addressId: other.id, enabled: false })).status).toBe(404);
    const foreignTpl = await createTemplate(s.otherProject, { name: 'Foreign' });
    expect((await call('admin', 'POST', { templateId: foreignTpl.id })).status).toBe(400);
    expect((await call('admin', 'PATCH', { addressId: row.id, templateId: foreignTpl.id })).status).toBe(400);
    expect((await listIntakeAddresses(s.otherProject.id)).map((r) => r.enabled)).toEqual([true]);
  });

  it('sin dominio de entrada no se crean direcciones', async () => {
    const s = await setup();
    const project = s.project;
    delete process.env.CHAT_INBOUND_DOMAIN;
    try {
      session.user = s.as.admin;
      const list = (await (await route.GET(req('GET'), params(project.id))).json()) as { available: boolean };
      expect(list.available).toBe(false);
      expect((await route.POST(req('POST', {}), params(project.id))).status).toBe(409);
    } finally {
      session.user = null;
      process.env.CHAT_INBOUND_DOMAIN = DOMAIN;
    }
  });
});

describe('webhook (CHAT_INBOUND_FAKE)', () => {
  it('un email a track+… crea el issue una vez, con su adjunto', async () => {
    const s = await setup();
    const project = s.project;
    const { row } = await intake(project.id, s.lead.id);
    process.env.CHAT_INBOUND_FAKE = '1';
    const event = {
      type: 'email.received',
      data: {
        email_id: `e-${crypto.randomUUID()}`,
        from: 'Casey Sample <casey@customer.test>',
        to: ['support@customer.test'],
        received_for: [row.address],
        message_id: `<${uid()}@customer.test>`,
        subject: 'Fwd: Export fails',
        text: 'Export to CSV fails with an error.',
        headers: {},
        attachments_content: [{ filename: 'log.txt', content_type: 'text/plain', content: Buffer.from('trace').toString('base64') }],
      },
    };
    const post = () => inbound.POST(new Request('http://x/api/chat/inbound-email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(event) }));
    const first = await post();
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ ok: true, track: 'created' });
    expect(await (await post()).json()).toEqual({ ok: true, track: 'skipped', reason: 'duplicate' });
    const issues = (await getDb().prepare("SELECT id, title, source FROM track_issues WHERE project_id = ?").all(project.id)) as Array<{ id: string; title: string; source: string }>;
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ title: 'Export fails', source: 'email' });
    expect((await listIssueAttachments(issues[0].id)).map((f) => f.filename)).toEqual(['log.txt']);
    delete process.env.CHAT_INBOUND_FAKE;
  });
});
