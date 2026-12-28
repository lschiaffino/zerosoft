/**
 * Track: dirección propia del equipo para la entrada por email (como las "custom email addresses" de Linear Asks).
 * Qué dirección se acepta, quién la cambia, que el primer email reenviado desde ella marque el reenvío como andando,
 * que el código de confirmación de Gmail se guarde sin crear un issue (y solo lo vea quien administra), el dominio de
 * salida con el proveedor y el DNS simulados (TRACK_EMAIL_DOMAINS_FAKE: un dominio "dns-ok." tiene todo cargado), y
 * que las respuestas salgan desde la dirección propia solo con el dominio verificado en ese workspace. Datos
 * inventados.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createProject, getProject, updateProject } from '@/lib/track-data';
import { projectWorkspaceId } from '@/lib/track-labels';
import { setTeamRole } from '@/lib/track-team-roles';
import {
  createIntakeAddress,
  gmailForwardingCode,
  listIntakeAddresses,
  normalizeCustomEmail,
  parseTrackAddress,
  processTrackInbound,
  recipientsInclude,
  updateIntakeAddress,
  type TrackInboundEmail,
} from '@/lib/track-email-intake';
import { checkEmailDomain, domainRecords, emailDomainOf, setupEmailDomain, verifiedSenderFor } from '@/lib/track-email-domains';
import { sendRequesterReply } from '@/lib/track-email-reply';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
const mail = vi.hoisted(() => ({ sent: [] as Array<Record<string, unknown>>, rejectFrom: null as string | null }));
vi.mock('@/lib/email', async (orig) => ({
  ...((await orig()) as object),
  sendEmail: async (opts: Record<string, unknown>) => {
    if (mail.rejectFrom && String(opts.from).includes(mail.rejectFrom)) return { ok: false, code: 'rejected', retryable: false };
    mail.sent.push(opts);
    return { ok: true, provider: 'test' };
  },
}));

const route = await import('@/lib/routes/track/projects/[id]/email-intake/route');

const DOMAIN = 'in.zerosoft.test';
const uid = () => crypto.randomUUID().slice(0, 8);
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, body?: unknown) =>
  new NextRequest('http://x/api/track/projects/p/email-intake', {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const envBefore = { domain: process.env.CHAT_INBOUND_DOMAIN, fake: process.env.TRACK_EMAIL_DOMAINS_FAKE };
beforeAll(() => {
  process.env.CHAT_INBOUND_DOMAIN = DOMAIN;
  process.env.TRACK_EMAIL_DOMAINS_FAKE = '1';
});
afterAll(() => {
  if (envBefore.domain === undefined) delete process.env.CHAT_INBOUND_DOMAIN;
  else process.env.CHAT_INBOUND_DOMAIN = envBefore.domain;
  if (envBefore.fake === undefined) delete process.env.TRACK_EMAIL_DOMAINS_FAKE;
  else process.env.TRACK_EMAIL_DOMAINS_FAKE = envBefore.fake;
});

async function setup() {
  const owner = await makeUser('tec-owner');
  const lead = await makeUser('tec-lead');
  const dev = await makeUser('tec-dev');
  const stranger = await makeUser('tec-stranger');
  const team = await createTeam(owner.id, 'Acme');
  for (const u of [lead, dev]) await addMember(team.id, u.id, 'member');
  const project = await createProject(owner.id, team.id, { name: 'Support', slug: `c${uid().slice(0, 4)}` });
  await updateProject(project.id, { triageEnabled: true });
  await setTeamRole(project.id, lead.id, 'owner', owner.id);
  const otherTeam = await createTeam(stranger.id, 'Other');
  const otherProject = await createProject(stranger.id, otherTeam.id, { name: 'Other', slug: `x${uid().slice(0, 4)}` });
  const as = {
    lead: { ...owner, actingUser: lead, team, role: 'member', apps: '*' },
    dev: { ...owner, actingUser: dev, team, role: 'member', apps: '*' },
  };
  return { owner, lead, dev, stranger, team, project: (await getProject(project.id))!, otherProject: (await getProject(otherProject.id))!, as };
}

function email(over: Partial<TrackInboundEmail> = {}): TrackInboundEmail {
  return {
    emailId: `e-${crypto.randomUUID()}`,
    from: 'Casey Sample <casey@customer.test>',
    subject: 'Checkout button does nothing',
    text: 'Clicking pay does nothing.',
    messageId: `<${uid()}@customer.test>`,
    headers: {},
    attachments: [],
    authentication: null,
    ...over,
  };
}

async function call(user: Record<string, unknown>, method: 'GET' | 'PATCH', projectId: string, body?: unknown) {
  session.user = user;
  try {
    return method === 'GET' ? await route.GET(req('GET'), params(projectId)) : await route.PATCH(req('PATCH', body), params(projectId));
  } finally {
    session.user = null;
  }
}

describe('puro', () => {
  it('acepta un email común en minúscula y no uno nuestro', () => {
    expect(normalizeCustomEmail('  Support@Acme.Test ', DOMAIN)).toBe('support@acme.test');
    expect(normalizeCustomEmail('not an email', DOMAIN)).toBeNull();
    expect(normalizeCustomEmail(`help@${DOMAIN}`, DOMAIN)).toBeNull();
    expect(normalizeCustomEmail(`help@sub.${DOMAIN}`, DOMAIN)).toBeNull();
    expect(emailDomainOf('Support@Acme.Test')).toBe('acme.test');
    expect(recipientsInclude(['Support <SUPPORT@acme.test>', 'x@y.test'], 'support@acme.test')).toBe(true);
    expect(recipientsInclude(['other@acme.test'], 'support@acme.test')).toBe(false);
  });

  it('lee el código de Gmail solo de forwarding-noreply@google.com con DMARC aprobado', () => {
    const gmail = { from: 'Gmail Team <forwarding-noreply@google.com>', subject: '(#123456789) Gmail Forwarding Confirmation - Receive Mail from a@b.test', text: '', authentication: { spf: 'pass', dkim: 'pass', dmarc: 'pass' } };
    expect(gmailForwardingCode(gmail)).toBe('123456789');
    expect(gmailForwardingCode({ ...gmail, authentication: null })).toBeNull();
    expect(gmailForwardingCode({ ...gmail, from: 'forwarding-noreply@evil.test' })).toBeNull();
  });
});

describe('dirección propia', () => {
  it('el dueño del team la carga; un miembro no; inválida 400; repetida en el workspace 409', async () => {
    const s = await setup();
    const a = await createIntakeAddress(s.project, s.lead.id);
    const b = await createIntakeAddress(s.project, s.lead.id);
    expect((await call(s.as.dev, 'PATCH', s.project.id, { addressId: a.id, customEmail: 'support@acme.test' })).status).toBe(403);
    expect((await call(s.as.lead, 'PATCH', s.project.id, { addressId: a.id, customEmail: 'nope' })).status).toBe(400);
    const ok = await call(s.as.lead, 'PATCH', s.project.id, { addressId: a.id, customEmail: 'Support@Acme.test' });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { customEmail: string }).customEmail).toBe('support@acme.test');
    const dup = await call(s.as.lead, 'PATCH', s.project.id, { addressId: b.id, customEmail: 'support@acme.test' });
    expect(dup.status).toBe(409);
    expect(((await dup.json()) as { error: string }).error).toBe('custom_taken');
    // Quitarla.
    const cleared = await call(s.as.lead, 'PATCH', s.project.id, { addressId: a.id, customEmail: null });
    expect(((await cleared.json()) as { customEmail: string | null }).customEmail).toBeNull();
  });

  it('el primer email reenviado desde ella marca el reenvío; otra dirección propia vuelve a esperar', async () => {
    const s = await setup();
    const row = await createIntakeAddress(s.project, s.lead.id);
    const token = parseTrackAddress([row.address!])!;
    await updateIntakeAddress(s.project, row.id, { customEmail: 'support@acme.test' });
    // Directo a track+…: todavía no se sabe si el reenvío anda.
    expect((await processTrackInbound(token, email({ to: [row.address!] }))).status).toBe('created');
    expect((await listIntakeAddresses(s.project.id))[0].customSeenAt).toBeNull();
    expect((await processTrackInbound(token, email({ to: ['Support <support@acme.test>'] }))).status).toBe('created');
    expect((await listIntakeAddresses(s.project.id))[0].customSeenAt).not.toBeNull();
    await updateIntakeAddress(s.project, row.id, { customEmail: 'help@acme.test' });
    expect((await listIntakeAddresses(s.project.id))[0].customSeenAt).toBeNull();
  });

  it('el código de Gmail se guarda sin crear un issue y solo lo ve quien administra', async () => {
    const s = await setup();
    const row = await createIntakeAddress(s.project, s.lead.id);
    const token = parseTrackAddress([row.address!])!;
    await updateIntakeAddress(s.project, row.id, { customEmail: 'support@acme.test' });
    const res = await processTrackInbound(
      token,
      email({ from: 'Gmail Team <forwarding-noreply@google.com>', subject: '(#987654321) Gmail Forwarding Confirmation', authentication: { spf: 'pass', dkim: 'pass', dmarc: 'pass' } }),
    );
    expect(res).toEqual({ status: 'skipped', reason: 'forwarding_confirmation' });
    const n = (await getDb().prepare('SELECT COUNT(*) AS n FROM track_issues WHERE project_id = ?').get(s.project.id)) as { n: number };
    expect(Number(n.n)).toBe(0);
    const asLead = (await (await call(s.as.lead, 'GET', s.project.id)).json()) as { rows: Array<{ gmailCode: string | null }> };
    expect(asLead.rows[0].gmailCode).toBe('987654321');
    const asDev = (await (await call(s.as.dev, 'GET', s.project.id)).json()) as { rows: Array<{ gmailCode: string | null }> };
    expect(asDev.rows[0].gmailCode).toBeNull();
  });
});

describe('responder desde la dirección propia', () => {
  it('sin DNS queda pendiente (falta el TXT) y las respuestas salen con el remitente de la app', async () => {
    const s = await setup();
    const row = await createIntakeAddress(s.project, s.lead.id);
    await updateIntakeAddress(s.project, row.id, { customEmail: 'support@acme.test' });
    const setup1 = await call(s.as.lead, 'PATCH', s.project.id, { addressId: row.id, replyDomain: 'setup' });
    expect(setup1.status).toBe(200);
    const body = (await setup1.json()) as { domain: { domain: string; verified: boolean; records: Array<{ type: string; name: string }> } };
    expect(body.domain).toMatchObject({ domain: 'acme.test', verified: false });
    // El TXT de propiedad del workspace primero, después los del proveedor.
    expect(body.domain.records[0]).toMatchObject({ type: 'TXT', name: '_zerosoft-verify.acme.test' });
    expect(body.domain.records.length).toBeGreaterThan(1);
    const checked = await call(s.as.lead, 'PATCH', s.project.id, { addressId: row.id, replyDomain: 'check' });
    expect(((await checked.json()) as { domain: { verified: boolean; reason: string } }).domain).toMatchObject({ verified: false, reason: 'txt_missing' });
    expect(await verifiedSenderFor(projectWs(s), 'support@acme.test')).toBeNull();
    // Un miembro no da de alta dominios.
    expect((await call(s.as.dev, 'PATCH', s.project.id, { addressId: row.id, replyDomain: 'check' })).status).toBe(403);
    // Sin dirección propia no hay dominio que mirar.
    const plain = await createIntakeAddress(s.project, s.lead.id);
    expect((await call(s.as.lead, 'PATCH', s.project.id, { addressId: plain.id, replyDomain: 'setup' })).status).toBe(400);
  });

  it('con el dominio verificado la respuesta sale desde la dirección propia; si el proveedor la rechaza, sale con la de la app', async () => {
    const s = await setup();
    const row = await createIntakeAddress(s.project, s.lead.id);
    const token = parseTrackAddress([row.address!])!;
    await updateIntakeAddress(s.project, row.id, { customEmail: 'support@dns-ok.acme.test' });
    const ws = projectWs(s);
    await setupEmailDomain(ws, 'dns-ok.acme.test', s.lead.id);
    expect((await checkEmailDomain(ws, 'dns-ok.acme.test'))!.verified).toBe(true);
    expect(await verifiedSenderFor(ws, 'support@dns-ok.acme.test')).toBe('support@dns-ok.acme.test');

    const created = await processTrackInbound(token, email({ to: ['support@dns-ok.acme.test'] }));
    const issueId = (created as { issueId: string }).issueId;
    mail.sent = [];
    const sent = await sendRequesterReply({ issueId, project: s.project, author: { id: s.lead.id, name: 'Lee Lead' }, body: 'Fixed, thanks.', nonce: uid() });
    expect(sent.ok).toBe(true);
    expect(mail.sent[0].from).toBe('"Lee Lead" <support@dns-ok.acme.test>');
    // Las respuestas del remitente siguen volviendo por la dirección del issue.
    expect(String(mail.sent[0].replyTo)).toMatch(/^track\+[a-f0-9]{32}@/);

    // El proveedor deja de aceptar el dominio: vuelve a pendiente y sale con el remitente de la app.
    mail.sent = [];
    mail.rejectFrom = 'dns-ok.acme.test';
    try {
      const again = await sendRequesterReply({ issueId, project: s.project, author: { id: s.lead.id, name: 'Lee Lead' }, body: 'One more thing.', nonce: uid() });
      expect(again.ok).toBe(true);
    } finally {
      mail.rejectFrom = null;
    }
    expect(String(mail.sent[0].from)).not.toContain('dns-ok.acme.test');
    expect(await verifiedSenderFor(ws, 'support@dns-ok.acme.test')).toBeNull();
  });

  it('el TXT es del workspace: otro workspace no verifica el mismo dominio ni manda desde él', async () => {
    const s = await setup();
    const ws = projectWs(s);
    const mine = await setupEmailDomain(ws, 'dns-ok.shared.test', s.lead.id);
    expect((await checkEmailDomain(ws, 'dns-ok.shared.test'))!.verified).toBe(true);
    const otherWs = projectWorkspaceId(s.otherProject)!;
    await expect(setupEmailDomain(otherWs, 'dns-ok.shared.test', s.stranger.id)).rejects.toMatchObject({ code: 'domain_taken' });
    expect(await verifiedSenderFor(otherWs, 'support@dns-ok.shared.test')).toBeNull();
    expect(domainRecords({ domain: 'x.test', verify_token: 'abc', records: '[]' })[0].value).toBe('zerosoft-verify=abc');
    expect(mine.records[0].value).not.toBe('zerosoft-verify=abc');
  });
});

function projectWs(s: Awaited<ReturnType<typeof setup>>): string {
  return projectWorkspaceId(s.project)!;
}
