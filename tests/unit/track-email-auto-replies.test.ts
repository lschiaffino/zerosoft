/**
 * Track: respuestas automáticas a quien pidió algo por la entrada de email (lib/track-email-reply.ts, como Linear
 * Asks). Las direcciones nuevas las traen prendidas; salen una vez por issue y tipo (recibido, completado,
 * cancelado), solo a un remitente que pasó DMARC, con el texto propio o el de siempre, en el hilo y con
 * Auto-Submitted; apagadas o con la dirección apagada no salen; un miembro no las cambia. Datos inventados.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createProject, getIssue, getProject, listStatuses, updateProject } from '@/lib/track-data';
import { setTeamRole } from '@/lib/track-team-roles';
import { createIntakeAddress, listIntakeAddresses, parseTrackAddress, processTrackInbound, updateIntakeAddress, type TrackInboundEmail } from '@/lib/track-email-intake';
import { autoReplyOnStatusChange, autoReplyText, getRequester, requesterView, sendAutoReply } from '@/lib/track-email-reply';
import { handleTrackEvent } from '@/lib/track-events';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
const mail = vi.hoisted(() => ({ sent: [] as Array<Record<string, unknown>> }));
vi.mock('@/lib/email', async (orig) => ({
  ...((await orig()) as object),
  sendEmail: async (opts: Record<string, unknown>) => {
    mail.sent.push(opts);
    return { ok: true, provider: 'test' };
  },
}));

const route = await import('@/lib/routes/track/projects/[id]/email-intake/route');

const DOMAIN = 'in.zerosoft.test';
const uid = () => crypto.randomUUID().slice(0, 8);
const PASS = { spf: 'pass', dkim: 'pass', dmarc: 'pass' };

const envBefore = process.env.CHAT_INBOUND_DOMAIN;
beforeAll(() => {
  process.env.CHAT_INBOUND_DOMAIN = DOMAIN;
});
afterAll(() => {
  if (envBefore === undefined) delete process.env.CHAT_INBOUND_DOMAIN;
  else process.env.CHAT_INBOUND_DOMAIN = envBefore;
});

async function setup() {
  const owner = await makeUser('tea-owner');
  const lead = await makeUser('tea-lead');
  const dev = await makeUser('tea-dev');
  const team = await createTeam(owner.id, 'Acme');
  for (const u of [lead, dev]) await addMember(team.id, u.id, 'member');
  const project = await createProject(owner.id, team.id, { name: 'Support', slug: `a${uid().slice(0, 4)}` });
  await updateProject(project.id, { triageEnabled: true });
  await setTeamRole(project.id, lead.id, 'owner', owner.id);
  const row = await createIntakeAddress((await getProject(project.id))!, lead.id);
  const token = parseTrackAddress([row.address!])!;
  const as = {
    lead: { ...owner, actingUser: lead, team, role: 'member', apps: '*' },
    dev: { ...owner, actingUser: dev, team, role: 'member', apps: '*' },
  };
  return { owner, lead, team, project: (await getProject(project.id))!, row, token, as };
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
    authentication: PASS,
    ...over,
  };
}

async function created(token: string, over: Partial<TrackInboundEmail> = {}): Promise<string> {
  const res = await processTrackInbound(token, email(over));
  expect(res.status).toBe('created');
  return (res as { issueId: string }).issueId;
}

const autos = () => mail.sent.filter((m) => (m.headers as Record<string, string> | undefined)?.['Auto-Submitted'] === 'auto-replied');

describe('respuestas automáticas', () => {
  it('una dirección nueva las trae prendidas; "recibido" sale una vez, en el hilo, con el ID del issue', async () => {
    const s = await setup();
    expect((await listIntakeAddresses(s.project.id))[0].autoReplies).toEqual({ created: true, done: true, canceled: true });
    mail.sent = [];
    const messageId = `<${uid()}@customer.test>`;
    const issueId = await created(s.token, { messageId });
    const issue = (await getIssue(issueId))!;
    expect(autos()).toHaveLength(1);
    const m = autos()[0];
    expect(m.to).toBe('casey@customer.test');
    expect(m.subject).toBe('Re: Checkout button does nothing');
    expect(String(m.text)).toContain(issue.identifier);
    expect((m.headers as Record<string, string>)['In-Reply-To']).toBe(messageId);
    expect(String(m.replyTo)).toMatch(/^track\+[a-f0-9]{32}@/);
    // Otra vez el mismo tipo: no.
    expect(await sendAutoReply(issueId, 'created')).toEqual({ sent: false, reason: 'already_sent' });
    expect(requesterView((await getRequester(issueId))!).autoSent).toEqual(['created']);
  });

  it('a un remitente que no pasó DMARC no le sale ninguna', async () => {
    const s = await setup();
    mail.sent = [];
    const issueId = await created(s.token, { authentication: null });
    expect(autos()).toHaveLength(0);
    expect(await sendAutoReply(issueId, 'done')).toEqual({ sent: false, reason: 'unverified' });
  });

  it('al completar y al cancelar sale la suya, una vez; apagada o con la dirección apagada, no', async () => {
    const s = await setup();
    const statuses = await listStatuses(s.project.id);
    const done = statuses.find((x) => x.category === 'done')!;
    const issueId = await created(s.token);
    const before = (await getIssue(issueId))!;
    mail.sent = [];
    // Por el camino de los eventos de Track (lo que usa la app al cambiar el estado).
    await handleTrackEvent({ type: 'issue.updated', before, after: { ...before, status_id: done.id, status_category: 'done' }, changes: ['status'], actorId: s.lead.id }, { via: 'app' });
    expect(autos()).toHaveLength(1);
    expect(String(autos()[0].text)).toContain(before.identifier);
    // Reabrir y volver a completar: no sale de nuevo.
    await autoReplyOnStatusChange(issueId, 'started', 'done');
    expect(autos()).toHaveLength(1);

    // Cancelar con la de cancelado apagada: no sale; prendida, sí.
    await updateIntakeAddress(s.project, s.row.id, { autoReplies: { canceled: false } });
    await autoReplyOnStatusChange(issueId, 'done', 'cancelled');
    expect(autos()).toHaveLength(1);
    await updateIntakeAddress(s.project, s.row.id, { autoReplies: { canceled: true } });
    await autoReplyOnStatusChange(issueId, 'done', 'cancelled');
    expect(autos()).toHaveLength(2);

    // Con la dirección apagada no sale nada.
    const other = await created(s.token);
    await updateIntakeAddress(s.project, s.row.id, { enabled: false });
    mail.sent = [];
    expect(await sendAutoReply(other, 'done')).toEqual({ sent: false, reason: 'off' });
    expect(autos()).toHaveLength(0);
  });

  it('el texto propio reemplaza al de siempre, con {id} y {title}; vacío vuelve al de siempre', async () => {
    const s = await setup();
    await updateIntakeAddress(s.project, s.row.id, { autoTexts: { created: 'Thanks! Ticket {id}: {title}' } });
    expect((await listIntakeAddresses(s.project.id))[0].autoTexts.created).toBe('Thanks! Ticket {id}: {title}');
    mail.sent = [];
    const issueId = await created(s.token);
    const issue = (await getIssue(issueId))!;
    expect(String(autos()[0].text).startsWith(`Thanks! Ticket ${issue.identifier}: Checkout button does nothing`)).toBe(true);
    await updateIntakeAddress(s.project, s.row.id, { autoTexts: { created: '   ' } });
    expect((await listIntakeAddresses(s.project.id))[0].autoTexts.created).toBeNull();
    // Un título con "$&" no cambia el texto de alrededor.
    expect(autoReplyText('A {title} B', { identifier: 'X-1', title: '$& x' })).toBe('A $& x B');
  });

  it('las cambian el dueño del team y no un miembro; texto demasiado largo 400', async () => {
    const s = await setup();
    const patch = async (who: Record<string, unknown>, body: unknown) => {
      session.user = who;
      try {
        return await route.PATCH(
          new NextRequest('http://x/api/track/projects/p/email-intake', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
          { params: Promise.resolve({ id: s.project.id }) },
        );
      } finally {
        session.user = null;
      }
    };
    expect((await patch(s.as.dev, { addressId: s.row.id, autoReplies: { created: false } })).status).toBe(403);
    expect((await patch(s.as.lead, { addressId: s.row.id, autoTexts: { done: 'x'.repeat(2_001) } })).status).toBe(400);
    const ok = await patch(s.as.lead, { addressId: s.row.id, autoReplies: { created: false } });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { autoReplies: Record<string, boolean> }).autoReplies).toEqual({ created: false, done: true, canceled: true });
    // Una dirección que ya existía antes de esta función queda apagada (la migración no prende nada).
    await getDb().prepare('UPDATE track_email_intake_addresses SET auto_created = 0, auto_done = 0, auto_canceled = 0 WHERE id = ?').run(s.row.id);
    mail.sent = [];
    await created(s.token);
    expect(autos()).toHaveLength(0);
  });
});
