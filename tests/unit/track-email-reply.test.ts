/**
 * Track: responderle por email a quien creó un issue por la entrada de email
 * (lib/track-email-reply.ts). Quién ve al remitente y quién le puede escribir
 * (nadie de otro workspace, ni un compañero sin acceso al team privado, ni un
 * invitado, ni un token delegado), qué sale (solo el texto escrito, en el hilo
 * y con la dirección de respuesta del issue) y qué vuelve (solo del mismo
 * remitente, una vez, sin respuestas automáticas). Datos inventados.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { realUserId, type SessionUser } from '@/lib/session';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createProject, deleteIssue, getProject, listIssueComments, updateProject } from '@/lib/track-data';
import { purgeDeletedIssue } from '@/lib/track-trash';
import { runAsTrackViewer, setGuest, setProjectVisibility } from '@/lib/track-access';
import { setTeamRole } from '@/lib/track-team-roles';
import { createIntakeAddress, parseTrackAddress, processTrackInbound, updateIntakeAddress, type TrackInboundEmail } from '@/lib/track-email-intake';
import { getRequester, replySubject, REPLIES_PER_ISSUE_HOUR } from '@/lib/track-email-reply';
import { runAsDelegated } from '@/lib/mcp/identity';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
const mail = vi.hoisted(() => ({ sent: [] as Array<Record<string, unknown>>, fail: false }));
vi.mock('@/lib/email', async (orig) => ({
  ...((await orig()) as object),
  sendEmail: async (opts: Record<string, unknown>) => {
    if (mail.fail) return { ok: false, code: 'rejected', retryable: false };
    mail.sent.push(opts);
    return { ok: true, provider: 'test' };
  },
}));

const flags = vi.hoisted(() => ({ failComment: false }));
vi.mock('@/lib/track-data', async (orig) => {
  const m = (await orig()) as typeof import('@/lib/track-data');
  return {
    ...m,
    // Para probar un corte entre el envío y el comentario.
    createIssueComment: async (...args: Parameters<typeof m.createIssueComment>) => {
      if (flags.failComment) {
        flags.failComment = false;
        throw new Error('comment_failed');
      }
      return m.createIssueComment(...args);
    },
  };
});

const route = await import('@/app/api/track/email-replies/route');

const DOMAIN = 'in.zerosoft.test';
const uid = () => crypto.randomUUID().slice(0, 8);
const URL_ = '/api/track/email-replies';
const req = (url: string, method = 'GET', body?: unknown) =>
  new NextRequest(`http://x${url}`, { method, headers: body === undefined ? undefined : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

const envBefore = process.env.CHAT_INBOUND_DOMAIN;
beforeAll(() => {
  process.env.CHAT_INBOUND_DOMAIN = DOMAIN;
});
afterAll(() => {
  if (envBefore === undefined) delete process.env.CHAT_INBOUND_DOMAIN;
  else process.env.CHAT_INBOUND_DOMAIN = envBefore;
});

function email(over: Partial<TrackInboundEmail> = {}): TrackInboundEmail {
  return {
    emailId: `e-${crypto.randomUUID()}`,
    from: 'Casey Sample <casey@customer.test>',
    subject: 'Export fails',
    text: 'Exporting to CSV times out.',
    messageId: `<${uid()}@customer.test>`,
    headers: {},
    attachments: [],
    authentication: null,
    ...over,
  };
}

const nonce = () => crypto.randomUUID().replace(/-/g, '');

async function setup(firstOver: Partial<TrackInboundEmail> = {}) {
  const owner = await makeUser('ter-owner');
  const lead = await makeUser('ter-lead');
  const dev = await makeUser('ter-dev');
  const guest = await makeUser('ter-guest');
  const stranger = await makeUser('ter-stranger');
  const team = await createTeam(owner.id, 'Acme');
  for (const u of [lead, dev, guest]) await addMember(team.id, u.id, 'member');
  const project = await createProject(owner.id, team.id, { name: 'Support', slug: `s${uid().slice(0, 4)}` });
  await updateProject(project.id, { triageEnabled: true });
  await setTeamRole(project.id, lead.id, 'owner', owner.id);
  await setGuest(team.id, guest.email, [project.id], owner.id);
  const otherTeam = await createTeam(stranger.id, 'Other');
  const address = await createIntakeAddress((await getProject(project.id))!, lead.id);
  const token = parseTrackAddress([address.address!])!;
  const first = email(firstOver);
  const created = (await processTrackInbound(token, first)) as { status: string; issueId: string };
  expect(created.status).toBe('created');
  const as = (u: { id: string }): SessionUser =>
    (u.id === owner.id ? { ...owner, team, role: 'owner', apps: '*' } : { ...owner, actingUser: u, team, role: 'member', apps: '*' }) as unknown as SessionUser;
  return {
    owner,
    lead,
    dev,
    guest,
    team,
    project,
    token,
    addressId: address.id,
    first,
    issueId: created.issueId,
    as,
    stranger: { ...stranger, team: otherTeam, role: 'owner', apps: '*' } as unknown as SessionUser,
  };
}

async function call(user: SessionUser | null, run: () => Promise<Response | undefined>) {
  session.user = user;
  const res = user ? await runAsTrackViewer(realUserId(user), run, 'app') : await run();
  if (!res) throw new Error('la ruta no respondió');
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

describe('responder por email al remitente', () => {
  it('el asunto lleva un solo Re:', () => {
    expect(replySubject('Export fails', 'x')).toBe('Re: Export fails');
    expect(replySubject('RE: Export fails', 'x')).toBe('RE: Export fails');
    expect(replySubject('', 'Your request')).toBe('Re: Your request');
  });

  it('quién ve al remitente y quién le escribe; solo sale lo escrito, en el hilo', async () => {
    const s = await setup();
    const get = () => route.GET(req(`${URL_}?issueId=${s.issueId}`));
    const post = (body = 'We found the cause and are fixing it.') => () => route.POST(req(URL_, 'POST', { issueId: s.issueId, body, nonce: nonce() }));

    expect((await call(null, get)).status).toBe(401);
    expect((await call(s.stranger, get)).status).toBe(404);
    const asGuest = await call(s.as(s.guest), get);
    // Sin veredicto DMARC del email que lo creó: sin verificar.
    expect(asGuest.body).toMatchObject({ requester: { email: 'casey@customer.test', name: 'Casey Sample', verified: false }, canReply: false });
    expect((await call(s.as(s.dev), get)).body).toMatchObject({ canReply: true });
    // Un issue que no vino por email no tiene remitente.
    const plain = await createIssue(s.project.id, s.owner.id, { title: 'Internal' }, { source: 'app' });
    expect((await call(s.as(s.dev), () => route.GET(req(`${URL_}?issueId=${plain.id}`)))).body).toEqual({ requester: null, canReply: false });

    mail.sent.length = 0;
    expect((await call(null, post())).status).toBe(401);
    expect((await call(s.stranger, post())).status).toBe(404);
    expect((await call(s.as(s.guest), post())).status).toBe(403);
    const delegated = await runAsDelegated({ real: s.dev, pinnedTeamId: s.team.id, apiPath: URL_ }, () => call(s.as(s.dev), post()));
    expect(delegated.status).toBe(403);
    expect((await call(s.as(s.dev), () => route.POST(req(URL_, 'POST', { issueId: plain.id, body: 'x', nonce: nonce() })))).status).toBe(404);
    // Sin nonce, no.
    expect((await call(s.as(s.dev), () => route.POST(req(URL_, 'POST', { issueId: s.issueId, body: 'x' })))).status).toBe(400);
    expect(mail.sent).toHaveLength(0);

    const ok = await call(s.as(s.dev), post());
    expect(ok.status).toBe(201);
    expect(mail.sent).toHaveLength(1);
    const sent = mail.sent[0] as { to: string; subject: string; text: string; replyTo: string; headers: Record<string, string>; from: string };
    const row = (await getRequester(s.issueId))!;
    expect(sent.to).toBe('casey@customer.test');
    expect(sent.subject).toBe('Re: Export fails');
    expect(sent.replyTo).toBe(`track+${row.reply_token}@${DOMAIN}`);
    expect(row.reply_token).not.toBe(s.token);
    expect(sent.headers['In-Reply-To']).toBe(s.first.messageId);
    expect(sent.text).toContain('We found the cause and are fixing it.');
    // Nada del issue (la descripción, otros comentarios) sale en el email.
    expect(sent.text).not.toContain('times out');
    const comments = await listIssueComments(s.issueId);
    expect(comments.some((c) => c.user_id === s.dev.id && c.body.includes('We found the cause'))).toBe(true);
    expect(row.replies_sent).toBe(1);

    // Si el email no sale, no queda comentario.
    mail.fail = true;
    const failed = await call(s.as(s.dev), post('Second try'));
    mail.fail = false;
    expect(failed).toMatchObject({ status: 502, body: { error: 'send_failed' } });
    expect((await listIssueComments(s.issueId)).some((c) => c.body.includes('Second try'))).toBe(false);

    // Team privado: el compañero sin acceso no lo ve ni escribe.
    await setProjectVisibility(s.project.id, 'private', s.owner.id);
    expect((await call(s.as(s.dev), get)).status).toBe(404);
    expect((await call(s.as(s.dev), post())).status).toBe(404);
    expect((await call(s.as(s.lead), get)).body).toMatchObject({ canReply: true });
  });

  it('lo que contesta el remitente entra como comentario: solo de su dirección, una vez y sin respuestas automáticas', async () => {
    const s = await setup();
    const row = (await getRequester(s.issueId))!;
    const reply = (over: Partial<TrackInboundEmail> = {}) =>
      email({ subject: 'Re: Export fails', text: 'It also fails on Firefox.\n\nOn Mon, Support wrote:\n> We found the cause', ...over });

    const first = reply();
    expect(await processTrackInbound(row.reply_token, first)).toEqual({ status: 'commented', issueId: s.issueId });
    expect(await processTrackInbound(row.reply_token, first)).toEqual({ status: 'skipped', reason: 'duplicate' });
    expect(await processTrackInbound(row.reply_token, reply({ from: 'Mallory <mallory@elsewhere.test>' }))).toEqual({ status: 'skipped', reason: 'not_requester' });
    expect(await processTrackInbound(row.reply_token, reply({ headers: { 'auto-submitted': 'auto-replied' } }))).toEqual({ status: 'skipped', reason: 'auto_submitted' });
    expect(await processTrackInbound(row.reply_token, reply({ authentication: { spf: 'fail', dkim: 'fail', dmarc: 'fail' } }))).toEqual({ status: 'skipped', reason: 'auth_failed' });
    expect(await processTrackInbound('f'.repeat(32), reply())).toEqual({ status: 'skipped', reason: 'unknown_address' });

    const comments = await listIssueComments(s.issueId);
    const added = comments.filter((c) => c.body.includes('Firefox'));
    expect(added).toHaveLength(1);
    expect(added[0].body).toContain('**From:**');
    expect(added[0].body).not.toContain('We found the cause');
    // No crea issues nuevos.
    const count = (await getDb().prepare('SELECT COUNT(*) AS n FROM track_issues WHERE project_id = ?').get(s.project.id)) as { n: number };
    expect(Number(count.n)).toBe(1);

    // El issue pasó a otro workspace: lo que llega ya no entra.
    const other = await makeUser('ter-other');
    const otherTeam = await createTeam(other.id, 'Elsewhere');
    await getDb().prepare('UPDATE track_projects SET team_id = ? WHERE id = ?').run(otherTeam.id, s.project.id);
    expect(await processTrackInbound(row.reply_token, reply({ text: 'Any news?' }))).toEqual({ status: 'skipped', reason: 'no_issue' });
  });

  it('remitente verificado solo con DMARC aprobado', async () => {
    const s = await setup({ authentication: { spf: 'pass', dkim: 'pass', dmarc: 'pass' } });
    const got = await call(s.as(s.dev), () => route.GET(req(`${URL_}?issueId=${s.issueId}`)));
    expect(got.body).toMatchObject({ requester: { verified: true } });
  });

  it('tope de respuestas por issue, aunque las mande gente distinta', async () => {
    const s = await setup();
    mail.sent.length = 0;
    for (let i = 0; i < REPLIES_PER_ISSUE_HOUR; i++) {
      const who = i % 2 ? s.dev : s.lead;
      expect((await call(s.as(who), () => route.POST(req(URL_, 'POST', { issueId: s.issueId, body: `Update ${i}`, nonce: nonce() })))).status).toBe(201);
    }
    const over = await call(s.as(s.owner), () => route.POST(req(URL_, 'POST', { issueId: s.issueId, body: 'One more', nonce: nonce() })));
    expect(over).toMatchObject({ status: 429, body: { error: 'rate_limited' } });
    expect(mail.sent).toHaveLength(REPLIES_PER_ISSUE_HOUR);
  });

  it('idempotencia: el mismo nonce no vuelve a mandar, y si el comentario falló, el reintento solo lo crea', async () => {
    const s = await setup();
    mail.sent.length = 0;
    const n = nonce();
    const send = () => call(s.as(s.dev), () => route.POST(req(URL_, 'POST', { issueId: s.issueId, body: 'Fixed in the next release.', nonce: n })));
    const first = await send();
    expect(first.status).toBe(201);
    const again = await send();
    expect(again).toMatchObject({ status: 201, body: { commentId: first.body.commentId } });
    expect(mail.sent).toHaveLength(1);
    const count = async (text: string) => (await listIssueComments(s.issueId)).filter((c) => c.body.includes(text)).length;
    expect(await count('Fixed in the next release.')).toBe(1);
    expect(mail.sent[0]).toHaveProperty('idempotencyKey');

    // Sale el email y falla el comentario: el reintento con el mismo nonce no lo manda de nuevo.
    const m = nonce();
    flags.failComment = true;
    await expect(call(s.as(s.dev), () => route.POST(req(URL_, 'POST', { issueId: s.issueId, body: 'Deploying now.', nonce: m })))).rejects.toThrow('comment_failed');
    expect(mail.sent).toHaveLength(2);
    expect(await count('Deploying now.')).toBe(0);
    const retry = await call(s.as(s.dev), () => route.POST(req(URL_, 'POST', { issueId: s.issueId, body: 'Deploying now.', nonce: m })));
    expect(retry.status).toBe(201);
    expect(mail.sent).toHaveLength(2);
    expect(await count('Deploying now.')).toBe(1);
  });

  it('borrar el issue del todo borra al remitente y sus envíos; en la papelera siguen, para restaurarlo entero', async () => {
    const s = await setup();
    await call(s.as(s.dev), () => route.POST(req(URL_, 'POST', { issueId: s.issueId, body: 'Hi', nonce: nonce() })));
    expect(await getRequester(s.issueId)).toBeTruthy();
    await deleteIssue(s.issueId);
    expect(await getRequester(s.issueId)).toBeTruthy();
    expect(await purgeDeletedIssue(s.project.id, s.issueId)).toBe(1);
    expect(await getRequester(s.issueId)).toBeUndefined();
    const sends = (await getDb().prepare('SELECT COUNT(*) AS n FROM track_email_reply_sends WHERE issue_id = ?').get(s.issueId)) as { n: number };
    expect(Number(sends.n)).toBe(0);
  });

  it('las respuestas por la dirección del issue pasan los mismos controles que la entrada: apagada, team archivado y topes', async () => {
    const s = await setup();
    const row = (await getRequester(s.issueId))!;
    const reply = (text: string) => email({ subject: 'Re: Export fails', text });
    const project = (await getProject(s.project.id))!;
    await updateIntakeAddress(project, s.addressId, { enabled: false });
    expect(await processTrackInbound(row.reply_token, reply('While off'))).toEqual({ status: 'skipped', reason: 'disabled' });
    await updateIntakeAddress(project, s.addressId, { enabled: true });
    await updateProject(s.project.id, { status: 'archived' });
    expect(await processTrackInbound(row.reply_token, reply('While archived'))).toEqual({ status: 'skipped', reason: 'no_team' });
    await updateProject(s.project.id, { status: 'active' });
    // El tope por remitente de la entrada (el email que creó el issue ya contó uno).
    let accepted = 0;
    let limited = false;
    for (let i = 0; i < 25 && !limited; i++) {
      const res = await processTrackInbound(row.reply_token, reply(`Follow up ${i}`));
      if (res.status === 'commented') accepted++;
      else {
        expect(res).toEqual({ status: 'skipped', reason: 'rate_limited' });
        limited = true;
      }
    }
    expect(limited).toBe(true);
    expect(accepted).toBeLessThan(20);
  });
});
