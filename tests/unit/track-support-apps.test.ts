import { createHmac } from 'crypto';
import { existsSync } from 'fs';
import path from 'path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createApiKey } from '@/lib/api-auth';
import { createIssue, createProject, getIssue, listStatuses, updateIssue } from '@/lib/track-data';
import { setProjectVisibility } from '@/lib/track-access';
import { listIssueRefs, refView, saveIntegration, upsertExternalRef } from '@/lib/track-integrations';
import { linkSupportUrls, supportOnTrackEvent, ticketIdOf, ticketRefs } from '@/lib/track-support';
import { conversationTitle, handleIntercomCanvas, verifyIntercomSignature, type CanvasResponse } from '@/lib/track-intercom-app';
import { ZENDESK_APP_FILES, zendeskAppFiles, zendeskManifest } from '@/lib/track-zendesk-app';
import { buildZip } from '@/lib/zip-writer';
import { bufferSource, listZipEntries, readZipEntry } from '@/lib/zip-reader';
import * as ticketsRoute from '@/app/api/v1/track/tickets/route';
import { makeUser } from './helpers';

vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => null,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: () => true,
}));

beforeAll(() => {
  process.env.TRACK_SUPPORT_FAKE = '1';
});

const SECRET = 'intercom-client-secret';

async function workspace() {
  const owner = await makeUser('own');
  const member = await makeUser('mem');
  const team = await createTeam(owner.id, 'Acme');
  await addMember(team.id, member.id, 'member');
  const project = await createProject(owner.id, team.id, { name: 'Web', slug: `w${crypto.randomUUID().slice(0, 5)}` });
  const row = await saveIntegration(team.id, 'intercom', { config: { adminId: '1' }, token: 'tok', secret: SECRET, createdBy: owner.id });
  return { owner, member, team, project, integrationId: row.id };
}

function canvasCall(integrationId: string, body: Record<string, unknown>, secret = SECRET) {
  const raw = JSON.stringify(body);
  return handleIntercomCanvas(integrationId, raw, createHmac('sha256', secret).update(raw).digest('hex'));
}

type Comp = Record<string, unknown> & { type: string; id?: string; text?: string; style?: string };
const comps = (res: { body: unknown }) => (res.body as CanvasResponse).canvas.content.components as Comp[];
const texts = (res: { body: unknown }) => comps(res).filter((c) => c.type === 'text').map((c) => String(c.text));
const listItems = (res: { body: unknown }) => (comps(res).find((c) => c.type === 'list')?.items as Array<{ title: string; action: { url: string } }>) ?? [];

describe('Track: app del Inbox de Intercom (Canvas Kit)', () => {
  it('firma, integración y persona', async () => {
    const w = await workspace();
    const raw = JSON.stringify({ admin: { email: w.owner.email }, conversation: { id: 1 } });
    expect(verifyIntercomSignature(SECRET, raw, createHmac('sha256', SECRET).update(raw).digest('hex'))).toBe(true);
    expect(verifyIntercomSignature(SECRET, raw, 'zz')).toBe(false);
    expect((await handleIntercomCanvas(w.integrationId, raw, '0'.repeat(64))).status).toBe(401);
    expect((await canvasCall(w.integrationId, { admin: { email: w.owner.email } }, 'other-secret')).status).toBe(401);
    expect((await canvasCall('nope', { admin: { email: w.owner.email } })).status).toBe(404);
    // Alguien de Intercom que no es parte del workspace: el canvas lo dice y no muestra issues.
    const stranger = await canvasCall(w.integrationId, { admin: { email: 'nobody@else.test' }, conversation: { id: 5 } });
    expect(stranger.status).toBe(200);
    expect(texts(stranger)[0]).toContain('nobody@else.test');
    expect(comps(stranger).some((c) => c.type === 'button')).toBe(false);
  });

  it('crea, vincula y desvincula issues de una conversación, con varios issues por conversación', async () => {
    const w = await workspace();
    const base = { workspace_id: 'abc123', admin: { email: w.member.email }, conversation: { id: 215, source: { subject: '<p>Checkout&nbsp;fails</p>' } } };
    const home = await canvasCall(w.integrationId, base);
    expect(home.status).toBe(200);
    expect(comps(home).map((c) => c.id).filter(Boolean)).toEqual(['create', 'link']);

    // Formulario de crear: el título viene de la conversación y el equipo es uno que ve.
    const form = await canvasCall(w.integrationId, { ...base, component_id: 'create' });
    expect(comps(form).find((c) => c.id === 'title')?.value).toBe('Checkout fails');
    expect((comps(form).find((c) => c.id === 'team')?.options as Array<{ id: string }>).map((o) => o.id)).toContain(w.project.id);
    // Sin título: error en el mismo formulario.
    const empty = await canvasCall(w.integrationId, { ...base, component_id: 'create_submit', input_values: { team: w.project.id, title: ' ' } });
    expect(comps(empty).find((c) => c.style === 'error')).toBeTruthy();

    const created = await canvasCall(w.integrationId, {
      ...base,
      component_id: 'create_submit',
      input_values: { team: w.project.id, title: 'Checkout fails', description: 'Customer can not pay', priority: 'high' },
    });
    const items = listItems(created);
    expect(items).toHaveLength(1);
    const issueId = items[0].action.url.split('/').pop()!;
    const issue = (await getIssue(issueId))!;
    expect(issue.source).toBe('support');
    expect(issue.priority).toBe('high');
    expect(issue.creator_id).toBe(w.member.id);
    expect(JSON.stringify(issue.description)).toContain('https://app.intercom.com/a/inbox/abc123/inbox/conversation/215');

    // Otro issue del mismo equipo, vinculado por su identificador: la conversación tiene los dos.
    const other = await createIssue(w.project.id, w.owner.id, { title: 'Payments retry' }, { source: 'app' });
    const linked = await canvasCall(w.integrationId, { ...base, component_id: 'link_submit', input_values: { issue: other.identifier.toLowerCase() } });
    expect(listItems(linked).map((i) => i.title)).toEqual([`${issue.identifier} Checkout fails`, `${other.identifier} Payments retry`]);
    const refs = await ticketRefs(w.team.id, 'intercom', '215');
    expect(refs.map((r) => r.external_id).sort()).toEqual(['215', `215~${other.id}`].sort());
    expect(refs.map((r) => ticketIdOf(r.external_id))).toEqual(['215', '215']);
    // En el issue se ve el número de la conversación, no la clave interna.
    expect(refView((await listIssueRefs(other.id, 'intercom'))[0]).externalId).toBe('215');

    // Un identificador que no existe: error en el formulario de vincular.
    const missing = await canvasCall(w.integrationId, { ...base, component_id: 'link_submit', input_values: { issue: 'NOPE-999' } });
    expect(comps(missing).find((c) => c.style === 'error')).toBeTruthy();

    // Desvincular el primero: queda el otro.
    const unlinkForm = await canvasCall(w.integrationId, { ...base, component_id: 'unlink' });
    expect((comps(unlinkForm).find((c) => c.id === 'issue')?.options as Array<{ id: string }>).map((o) => o.id)).toContain(issue.id);
    const unlinked = await canvasCall(w.integrationId, { ...base, component_id: 'unlink_submit', input_values: { issue: issue.id } });
    expect(listItems(unlinked).map((i) => i.title)).toEqual([`${other.identifier} Payments retry`]);

    // Audit log: vínculos hechos desde Intercom por la persona.
    const audit = (await getDb()
      .prepare("SELECT actor_id, via FROM track_audit_log WHERE workspace_id = ? AND entity_id = ? ORDER BY created_at")
      .all(w.team.id, other.id)) as Array<{ actor_id: string; via: string }>;
    expect(audit.some((a) => a.actor_id === w.member.id && a.via === 'intercom')).toBe(true);
  });

  it('respeta los equipos privados de la persona y habla su idioma', async () => {
    const w = await workspace();
    const secret = await createProject(w.owner.id, w.team.id, { name: 'Secret', slug: `s${crypto.randomUUID().slice(0, 5)}` });
    await setProjectVisibility(secret.id, 'private', w.owner.id);
    const hidden = await createIssue(secret.id, w.owner.id, { title: 'Hidden' }, { source: 'app' });
    const base = { admin: { email: w.member.email }, conversation: { id: 77 }, context: { locale: 'es' } };
    const form = await canvasCall(w.integrationId, { ...base, component_id: 'create' });
    expect((comps(form).find((c) => c.id === 'team')?.options as Array<{ id: string }>).map((o) => o.id)).not.toContain(secret.id);
    expect(texts(form)[0]).toBe('Crear issue');
    const denied = await canvasCall(w.integrationId, { ...base, component_id: 'link_submit', input_values: { issue: hidden.identifier } });
    expect(comps(denied).find((c) => c.style === 'error')?.text).toBe('No hay un issue con ese ID o link.');
    // Crear en un equipo privado mandando su id a mano tampoco pasa.
    const forced = await canvasCall(w.integrationId, { ...base, component_id: 'create_submit', input_values: { team: secret.id, title: 'x' } });
    expect(comps(forced).find((c) => c.style === 'error')).toBeTruthy();
    expect(Number(((await getDb().prepare('SELECT COUNT(*) AS n FROM track_issues WHERE project_id = ?').get(secret.id)) as { n: number }).n)).toBe(1);
    // Lo vinculado en el equipo privado no aparece en la conversación para quien no lo ve.
    await upsertExternalRef({ issueId: hidden.id, workspaceId: w.team.id, provider: 'intercom', externalId: '77' });
    expect(listItems(await canvasCall(w.integrationId, base))).toHaveLength(0);
    // Quien está en el equipo privado (el dueño lo hizo privado) sí lo ve.
    expect(listItems(await canvasCall(w.integrationId, { ...base, admin: { email: w.owner.email } }))).toHaveLength(1);
  });

  it('el título sale del asunto o del primer mensaje, sin HTML', () => {
    expect(conversationTitle({ conversation: { title: null, source: { subject: '', body: '<p>Hola <b>mundo</b> &amp; más</p>' } } })).toBe('Hola mundo & más');
    expect(conversationTitle({ conversation: { title: 'x'.repeat(200) } }).length).toBe(120);
  });
});

describe('Track: tickets con varios issues', () => {
  it('pegar el link de un ticket en otro issue no se lo saca al primero', async () => {
    const w = await workspace();
    const a = await createIssue(w.project.id, w.owner.id, { title: 'A' }, { source: 'app' });
    const b = await createIssue(w.project.id, w.owner.id, { title: 'B' }, { source: 'app' });
    const url = 'https://acme.zendesk.com/agent/tickets/88';
    await linkSupportUrls(a.id, w.team.id, [url]);
    await linkSupportUrls(b.id, w.team.id, [url]);
    await linkSupportUrls(b.id, w.team.id, [url]);
    expect((await ticketRefs(w.team.id, 'zendesk', '88')).map((r) => r.issue_id).sort()).toEqual([a.id, b.id].sort());
    // Un ticket parecido (880) no entra.
    await linkSupportUrls(a.id, w.team.id, ['https://acme.zendesk.com/agent/tickets/880']);
    expect(await ticketRefs(w.team.id, 'zendesk', '88')).toHaveLength(2);
  });

  it('al completar, cada ticket recibe una sola nota con su número', async () => {
    const w = await workspace();
    await saveIntegration(w.team.id, 'zendesk', { config: { subdomain: 'acme', email: 'a@acme.co' }, token: 'zd', createdBy: w.owner.id });
    const issue = await createIssue(w.project.id, w.owner.id, { title: 'Dup' }, { source: 'app' });
    // Dos claves del mismo ticket en el issue (pasa al marcar un duplicado).
    await upsertExternalRef({ issueId: issue.id, workspaceId: w.team.id, provider: 'zendesk', externalId: '42' });
    await upsertExternalRef({ issueId: issue.id, workspaceId: w.team.id, provider: 'zendesk', externalId: '42~other' });
    const done = (await listStatuses(w.project.id)).find((s) => s.category === 'done')!;
    const after = (await updateIssue(issue.id, { statusId: done.id }, w.owner.id))!;
    expect(await supportOnTrackEvent(w.team.id, { type: 'issue.updated', before: issue, after, changes: ['statusId'] }, { via: 'app' }, after)).toBe(1);
    const row = (await getDb().prepare("SELECT payload FROM track_integration_outbox WHERE workspace_id = ? AND provider = 'zendesk'").get(w.team.id)) as { payload: string };
    expect(JSON.parse(row.payload).externalId).toBe('42');
  });
});

describe('Track: API v1 de tickets (la usa la app de Zendesk)', () => {
  const call = (method: string, key: string, query = '', body?: unknown) =>
    (ticketsRoute as unknown as Record<string, (r: Request) => Promise<Response>>)[method](
      new Request(`http://x.test/api/v1/track/tickets${query}`, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'x-zerosoft-app': 'zendesk' },
      }),
    );

  it('lista, crea, vincula y desvincula con la visibilidad de la key', async () => {
    const w = await workspace();
    const { key } = await createApiKey(w.owner.id, 'Zendesk sidebar', w.member.id, ['track:read', 'track:write']);
    const q = '?provider=zendesk&ticket=501&account=acme';
    const empty = await call('GET', key, q);
    expect(empty.status).toBe(200);
    expect(((await empty.json()) as { data: unknown[] }).data).toEqual([]);

    const created = await call('POST', key, '', { provider: 'zendesk', ticket: '501', account: 'acme', ticketTitle: 'Refund', create: { projectId: w.project.id, title: 'Refund button broken' } });
    expect(created.status).toBe(200);
    const c = (await created.json()) as { issue: { id: string; identifier: string; url: string }; data: Array<{ id: string }> };
    expect(c.data.map((i) => i.id)).toEqual([c.issue.id]);
    const ref = (await listIssueRefs(c.issue.id, 'zendesk'))[0];
    expect(ref.url).toBe('https://acme.zendesk.com/agent/tickets/501');
    expect(ref.title).toBe('Refund');

    // Otra cuenta de Zendesk con el mismo número de ticket: no se mezcla.
    const otherAccount = await call('GET', key, '?provider=zendesk&ticket=501&account=globex');
    expect(((await otherAccount.json()) as { data: unknown[] }).data).toEqual([]);

    // Vincular por el link del issue.
    const other = await createIssue(w.project.id, w.owner.id, { title: 'Other' }, { source: 'app' });
    const linked = await call('POST', key, '', { provider: 'zendesk', ticket: '501', account: 'acme', issue: `https://zerosoft.ai/en/app/track/issues/${other.id}` });
    expect(((await linked.json()) as { data: unknown[] }).data).toHaveLength(2);

    // Ni issue ni create, o los dos: 400.
    expect((await call('POST', key, '', { provider: 'zendesk', ticket: '501' })).status).toBe(400);
    expect((await call('GET', key, '?provider=jira&ticket=1')).status).toBe(400);

    const removed = await call('DELETE', key, `${q}&issue=${c.issue.identifier}`);
    expect(((await removed.json()) as { data: Array<{ id: string }> }).data.map((i) => i.id)).toEqual([other.id]);
    expect((await call('DELETE', key, `${q}&issue=${c.issue.identifier}`)).status).toBe(404);

    // Una key de solo lectura no escribe; sin key, 401.
    const ro = await createApiKey(w.owner.id, 'ro', w.member.id, ['track:read']);
    expect((await call('POST', ro.key, '', { provider: 'zendesk', ticket: '501', issue: other.id })).status).toBe(403);
    expect((await call('GET', 'zs_nope', q)).status).toBe(401);
  });
});

describe('Track: paquete de la app de Zendesk', () => {
  it('manifest, traducciones, textos y archivos fijos', async () => {
    for (const name of ZENDESK_APP_FILES) expect(existsSync(path.join(process.cwd(), 'extensions/zendesk/assets', name))).toBe(true);
    const manifest = zendeskManifest('https://zerosoft.ai');
    expect(manifest.domainWhitelist).toEqual(['zerosoft.ai']);
    expect(manifest.parameters).toEqual([{ name: 'zerosoft_key', type: 'text', secure: true, required: true }]);
    const assets = Object.fromEntries(ZENDESK_APP_FILES.map((n) => [n, `file ${n}`]));
    const zip = buildZip(zendeskAppFiles('https://zerosoft.ai', assets));
    const src = bufferSource(zip);
    const entries = await listZipEntries(src);
    expect(entries.map((e) => e.name).sort()).toEqual(
      ['manifest.json', 'translations/en.json', 'translations/es.json', 'translations/pt-br.json', 'assets/strings.js', ...ZENDESK_APP_FILES.map((n) => `assets/${n}`)].sort(),
    );
    const strings = (await readZipEntry(src, entries.find((e) => e.name === 'assets/strings.js')!, 1_000_000)).toString('utf8');
    expect(strings).toContain('window.ZS_ORIGIN = "https://zerosoft.ai"');
    expect(strings).toContain('Vincular un issue existente');
    const es = JSON.parse((await readZipEntry(src, entries.find((e) => e.name === 'translations/es.json')!, 1_000_000)).toString('utf8'));
    expect(es.app.parameters.zerosoft_key.label).toBeTruthy();
    expect(() => zendeskAppFiles('https://zerosoft.ai', {})).toThrow();
  });
});
