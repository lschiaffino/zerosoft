import { beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createIssueComment, createProject, getIssue, listStatuses, updateIssue } from '@/lib/track-data';
import { processOutbox } from '@/lib/track-integrations';
import {
  addMsteamsChannel,
  fakeMsteamsPosts,
  isMsteamsToken,
  msteamsMessageText,
  parseMsteamsWebhookUrl,
  signMsteamsBody,
  verifyMsteamsSignature,
} from '@/lib/track-msteams';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));

const settingsRoute = await import('@/app/api/track/integrations/msteams/route');
const outgoingRoute = await import('@/app/api/track/msteams/outgoing/route');

async function postSettings(req: NextRequest): Promise<Response> {
  const res = await settingsRoute.POST(req);
  if (!res) throw new Error('no response');
  return res;
}

const HOOK = 'https://acme.webhook.office.com/webhookb2/abc@def/IncomingWebhook/123/456';
const TOKEN = Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');

beforeAll(() => {
  process.env.TRACK_MSTEAMS_FAKE = '1';
  process.env.RATE_LIMIT_DISABLED = 'true';
});

async function setup() {
  const owner = await makeUser('mst-own');
  const member = await makeUser('mst-mem');
  const team = await createTeam(owner.id, 'Teams Co');
  await addMember(team.id, member.id);
  const project = await createProject(owner.id, team.id, { name: 'Web', slug: `web-${crypto.randomUUID().slice(0, 6)}` });
  return { owner, member, team, project };
}

function settings(body?: unknown) {
  return new NextRequest('http://x/api/track/integrations/msteams', body === undefined ? {} : { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
}

/** Los avisos salen en after() (fuera de un request, sin esperar): se espera lo que llega al falso. */
async function waitPosts(channelId: string, n: number) {
  for (let i = 0; i < 80; i++) {
    await processOutbox({ limit: 50 });
    const got = fakeMsteamsPosts.filter((p) => p.channelId === channelId);
    if (got.length >= n) return got;
    await new Promise((r) => setTimeout(r, 25));
  }
  return fakeMsteamsPosts.filter((p) => p.channelId === channelId);
}

describe('Microsoft Teams: piezas sueltas', () => {
  it('acepta solo URLs de webhooks de Microsoft por https', () => {
    expect(parseMsteamsWebhookUrl(HOOK)).toBe(HOOK);
    expect(parseMsteamsWebhookUrl('https://prod-12.westus.logic.azure.com:443/workflows/abc/triggers/manual/paths/invoke?sig=x')).toContain('logic.azure.com');
    expect(parseMsteamsWebhookUrl('https://default1.ab.environment.api.powerplatform.com/powerautomate/automations/direct/workflows/x')).toBeTruthy();
    expect(parseMsteamsWebhookUrl('http://acme.webhook.office.com/webhookb2/x')).toBeNull();
    expect(parseMsteamsWebhookUrl('https://webhook.office.com.evil.example/x')).toBeNull();
    expect(parseMsteamsWebhookUrl('https://evil.example/acme.webhook.office.com')).toBeNull();
    expect(parseMsteamsWebhookUrl('https://u:p@acme.webhook.office.com/x')).toBeNull();
    expect(parseMsteamsWebhookUrl('https://acme.webhook.office.com:8443/x')).toBeNull();
    expect(parseMsteamsWebhookUrl('not a url')).toBeNull();
  });

  it('firma HMAC como Teams y rechaza lo alterado', () => {
    const body = JSON.stringify({ type: 'message', text: 'hola' });
    const sig = signMsteamsBody(TOKEN, body);
    expect(verifyMsteamsSignature(TOKEN, body, sig)).toBe(true);
    expect(verifyMsteamsSignature(TOKEN, `${body} `, sig)).toBe(false);
    expect(verifyMsteamsSignature(TOKEN, body, sig.replace('HMAC ', 'Bearer '))).toBe(false);
    expect(verifyMsteamsSignature(null, body, sig)).toBe(false);
    expect(isMsteamsToken(TOKEN)).toBe(true);
    expect(isMsteamsToken('short')).toBe(false);
    expect(isMsteamsToken('not base64 at all!!')).toBe(false);
  });

  it('saca la mención y el HTML del mensaje', () => {
    expect(msteamsMessageText('<at>Track</at>&nbsp;Login fails on <b>Safari</b>')).toBe('Login fails on Safari');
    expect(msteamsMessageText('<p><at>Track</at> Title</p><p>More &amp; details</p>')).toBe('Title\nMore & details');
  });
});

describe('Microsoft Teams: avisos a canales', () => {
  it('manda una tarjeta por cada evento elegido y no los otros', async () => {
    const s = await setup();
    const id = await addMsteamsChannel(s.team.id, { projectId: s.project.id, name: 'Eng', webhookUrl: HOOK, events: ['issue_created', 'status_changed'], locale: 'es', createdBy: s.owner.id });
    const issue = await createIssue(s.project.id, s.owner.id, { title: 'Falla el login' }, { source: 'api' });
    const [created] = await waitPosts(id, 1);
    const card = JSON.stringify(created.card);
    expect(card).toContain(`${issue.identifier} Falla el login`);
    expect(card).toContain('Nuevo issue en Web');
    expect(card).toContain(`/app/track/issues/${issue.id}`);
    expect(created.host).toBe('acme.webhook.office.com');

    const done = (await listStatuses(s.project.id)).find((x) => x.category === 'done')!;
    await updateIssue(issue.id, { statusId: done.id }, s.owner.id);
    await createIssueComment(issue.id, s.owner.id, { body: 'no va' });
    const posts = await waitPosts(id, 2);
    expect(JSON.stringify(posts[1].card)).toContain(`Pasó a ${done.name}`);
    // Sin issue_done ni comment_created elegidos: no hay más.
    await new Promise((r) => setTimeout(r, 150));
    await processOutbox({ limit: 50 });
    expect(fakeMsteamsPosts.filter((p) => p.channelId === id)).toHaveLength(2);
  });

  it('un canal borrado o un webhook que ya no existe no se reintenta', async () => {
    const s = await setup();
    const gone = await addMsteamsChannel(s.team.id, { projectId: s.project.id, name: 'Old', webhookUrl: `${HOOK}/gone`, events: ['issue_created'], locale: 'en', createdBy: s.owner.id });
    await createIssue(s.project.id, s.owner.id, { title: 'x' }, { source: 'api' });
    let row: { status: string; last_error: string | null } | undefined;
    for (let i = 0; i < 80 && row?.status !== 'skipped' && row?.status !== 'failed'; i++) {
      await processOutbox({ limit: 50 });
      row = (await getDb()
        .prepare("SELECT status, last_error FROM track_integration_outbox WHERE workspace_id = ? AND provider = 'msteams' AND payload LIKE ?")
        .get(s.team.id, `%${gone}%`)) as typeof row;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(row?.status).not.toBe('pending');
    expect(row?.last_error).toContain('http_404');
  });
});

describe('Microsoft Teams: ajustes y entrada', () => {
  it('solo admins, URL validada y nunca devuelta', async () => {
    const s = await setup();
    session.user = { ...s.member, id: s.owner.id, actingUser: s.member, team: s.team, role: 'member' };
    expect((await postSettings(settings({ action: 'addChannel', projectId: s.project.id, name: 'Eng', webhookUrl: HOOK, events: ['issue_created'] }))).status).toBe(403);
    session.user = { ...s.owner, team: s.team, role: 'owner' };
    const bad = await postSettings(settings({ action: 'addChannel', projectId: s.project.id, name: 'Eng', webhookUrl: 'https://evil.example/hook', events: ['issue_created'] }));
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe('invalid_webhook');
    const ok = await postSettings(settings({ action: 'addChannel', projectId: s.project.id, name: 'Eng', webhookUrl: HOOK, events: ['issue_created'], locale: 'en' }));
    expect(ok.status).toBe(200);
    const text = await ok.text();
    expect(text).not.toContain('webhookb2');
    const data = JSON.parse(text) as { channels: Array<{ id: string; host: string; name: string }> };
    expect(data.channels).toHaveLength(1);
    expect(data.channels[0].host).toBe('acme.webhook.office.com');
    const test = await postSettings(settings({ action: 'testChannel', id: data.channels[0].id }));
    expect(test.status).toBe(200);
    expect(fakeMsteamsPosts.some((p) => p.channelId === data.channels[0].id && JSON.stringify(p.card).includes('Track is connected'))).toBe(true);
    session.user = null;
  });

  it('una mención firmada crea el issue en el team por defecto y responde con el link', async () => {
    const s = await setup();
    session.user = { ...s.owner, team: s.team, role: 'owner' };
    const enabled = (await (await postSettings(settings({ action: 'outgoing', defaultProjectId: s.project.id, locale: 'en' }))).json()) as {
      outgoing: { id: string; callbackUrl: string; hasSecret: boolean };
    };
    expect(enabled.outgoing.hasSecret).toBe(false);
    expect(enabled.outgoing.callbackUrl).toContain(`/api/track/msteams/outgoing?i=${enabled.outgoing.id}`);
    const callback = `http://x/api/track/msteams/outgoing?i=${enabled.outgoing.id}`;
    const body = JSON.stringify({ type: 'message', text: '<at>Track</at> Checkout is slow\nOn mobile only', from: { id: '29:1', name: 'Dana' } });

    // Sin token todavía: contesta qué falta y no crea nada.
    const pending = await outgoingRoute.POST(new NextRequest(callback, { method: 'POST', body, headers: { authorization: signMsteamsBody(TOKEN, body) } }));
    expect(((await pending.json()) as { text: string }).text).toContain('security token');

    expect((await postSettings(settings({ action: 'outgoing', token: 'nope' }))).status).toBe(400);
    expect((await postSettings(settings({ action: 'outgoing', token: TOKEN }))).status).toBe(200);
    session.user = null;

    const forged = await outgoingRoute.POST(new NextRequest(callback, { method: 'POST', body, headers: { authorization: signMsteamsBody(Buffer.from('x'.repeat(32)).toString('base64'), body) } }));
    expect(forged.status).toBe(401);

    const res = await outgoingRoute.POST(new NextRequest(callback, { method: 'POST', body, headers: { authorization: signMsteamsBody(TOKEN, body) } }));
    expect(res.status).toBe(200);
    const reply = (await res.json()) as { type: string; text: string };
    expect(reply.type).toBe('message');
    const m = /\(https?:\/\/[^)]*\/app\/track\/issues\/([^)]+)\)/.exec(reply.text);
    expect(m).toBeTruthy();
    const issue = await getIssue(m![1]);
    expect(issue?.project_id).toBe(s.project.id);
    expect(issue?.title).toBe('Checkout is slow');
    expect(issue?.source).toBe('msteams');
    expect(issue?.creator_id).toBe(s.owner.id);
    expect(JSON.stringify(issue?.description)).toContain('Dana');

    const helpBody = JSON.stringify({ type: 'message', text: '<at>Track</at> help' });
    const help = await outgoingRoute.POST(new NextRequest(callback, { method: 'POST', body: helpBody, headers: { authorization: signMsteamsBody(TOKEN, helpBody) } }));
    expect(((await help.json()) as { text: string }).text).toContain('Mention me');

    expect((await outgoingRoute.POST(new NextRequest('http://x/api/track/msteams/outgoing?i=nope', { method: 'POST', body }))).status).toBe(404);
  });
});
