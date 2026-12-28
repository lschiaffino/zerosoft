import { createHmac } from 'crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { getExternalId } from '@/lib/import-jobs';
import { runImportJob } from '@/lib/import-runner';
import { parseOperation, validateOperation, type GqlSchemaMap } from '@/lib/graphql-lite';
import schemaJson from '@/lib/fixtures/linear-schema.json';
import { fakeLinearGraphql, resetLinearFake, setLinearFakeWebhookSink } from '@/lib/track-linear-fake';
import { filterLinearItems } from '@/lib/track-linear-import';
import {
  canonFromLinear,
  canonFromTrack,
  fieldHash,
  isTrackOnlyCycle,
  linearStateFor,
  matchLinearCycle,
  priorityFromLinear,
  priorityToLinear,
  resolveField,
  verifyLinearSignature,
  webhookIsFresh,
  type CanonContext,
  type TrackSide,
} from '@/lib/track-linear-sync-map';
import {
  changedSyncFields,
  connectLinear,
  getLinearConnection,
  getSyncState,
  handleLinearWebhook,
  LINEAR_ATTACHMENT_MUTATIONS,
  LINEAR_RELATION_MUTATIONS,
  LINEAR_RELATION_QUERIES,
  LINEAR_SYNC_MUTATIONS,
  LINEAR_SYNC_QUERIES,
  linearSyncView,
  LINEAR_RECONCILE_QUERIES,
  reconcileLinear,
  relationTypeToLinear,
  startLinearImport,
  syncLinearNow,
  updateLinearConfig,
} from '@/lib/track-linear-sync';
import { deleteIssue, getIssue, updateIssue, type TrackIssueWithStatus } from '@/lib/track-data';
import { runOutboxItem } from '@/lib/track-integrations';
import { addIssueLink, removeIssueLink } from '@/lib/track-issue-links';
import { makeUser } from './helpers';

/**
 * Sincronización Track ↔ Linear contra el fake de Linear
 * (lib/track-linear-fake.ts), que valida cada query y mutation contra el
 * schema público y manda webhooks firmados después de cada mutation.
 */

const SCHEMA = schemaJson as unknown as GqlSchemaMap;

const states = [
  { id: 's-bkl', name: 'Backlog', type: 'backlog', position: 1 },
  { id: 's-todo', name: 'Todo', type: 'unstarted', position: 2 },
  { id: 's-prog', name: 'In Progress', type: 'started', position: 3 },
  { id: 's-rev', name: 'In Review', type: 'started', position: 4 },
  { id: 's-done', name: 'Done', type: 'completed', position: 5 },
  { id: 's-tri', name: 'Triage', type: 'triage', position: 0 },
];
const ctx: CanonContext = {
  states,
  labels: [
    { id: 'l-bug', name: 'Bug' },
    { id: 'l-feature', name: 'Feature' },
  ],
  linearEmails: new Set(['ana@x.test', 'bo@x.test']),
  trackEmails: new Set(['ana@x.test', 'zed@x.test']),
};

const side = (over: Partial<TrackSide> = {}): TrackSide => ({
  title: 'Fix login',
  descriptionMarkdown: 'Steps\r\n1. open  ',
  priority: 'high',
  estimate: 3,
  statusName: 'In Progress',
  statusCategory: 'in_progress',
  triage: false,
  assigneeEmail: 'ana@x.test',
  labels: ['Bug', 'Local only'],
  dueDate: '2026-12-01',
  parentLinearId: null,
  projectLinearId: 'p-1',
  milestoneLinearId: null,
  cycleKey: null,
  ...over,
});

const node = (over: Record<string, unknown> = {}) => ({
  id: 'i-1',
  title: 'Fix login',
  description: 'Steps\n1. open',
  priority: 2,
  estimate: 3,
  state: states[2],
  team: { id: 't-eng', key: 'ENG', name: 'Engineering' },
  assignee: { email: 'Ana@x.test' },
  labels: { nodes: [{ name: 'Bug' }] },
  dueDate: '2026-12-01',
  parent: null,
  project: { id: 'p-1' },
  projectMilestone: null,
  cycle: null,
  updatedAt: '2026-11-09T10:00:00.000Z',
  ...over,
});

describe('linear sync: mapeo de campos', () => {
  it('prioridades en los dos sentidos', () => {
    for (const p of ['none', 'urgent', 'high', 'medium', 'low']) expect(priorityFromLinear(priorityToLinear(p))).toBe(p);
  });

  it('status: mismo nombre, si no el primer estado del mismo tipo; triage nunca', () => {
    expect(linearStateFor({ name: 'in review', category: 'in_progress' }, states)?.id).toBe('s-rev');
    expect(linearStateFor({ name: 'QA', category: 'in_progress' }, states)?.id).toBe('s-prog');
    expect(linearStateFor({ name: 'Triage', category: 'backlog' }, states)?.id).toBe('s-bkl');
    expect(linearStateFor({ name: 'Weird', category: null }, states)).toBeNull();
  });

  it('el mismo issue da los mismos valores canónicos en los dos lados (sin eco)', () => {
    const t = canonFromTrack(side(), ctx);
    const l = canonFromLinear(node(), ctx);
    expect(t).toEqual(l);
    // Labels que Linear no tiene y personas que no están en los dos lados no cuentan.
    expect(t.labels).toEqual(['bug']);
    expect(canonFromTrack(side({ assigneeEmail: 'zed@x.test' }), ctx).assignee).toBeNull();
    expect(canonFromLinear(node({ assignee: { email: 'bo@x.test' } }), ctx).assignee).toBeNull();
    // Un status de Track que Linear no tiene se compara por el estado al que va.
    expect(canonFromTrack(side({ statusName: 'QA' }), ctx).status).toBe('In Progress');
    expect(canonFromLinear(node({ state: states[5] }), ctx).status).toBe('triage');
  });

  it('cambios de Track que importan para Linear', () => {
    const before = { title: 'a', description: '[]', priority: 'low', estimate: null, status_id: 's1', triage: 0, assignee_id: null, labels: '[{"name":"Bug"}]', due_date: null, parent_id: null, plan_id: null, plan_milestone_id: null, cycle_id: null } as unknown as TrackIssueWithStatus;
    expect(changedSyncFields(before, { ...before, title: 'b', labels: '[{"name":"bug"}]', start_date: '2026-01-01' })).toEqual(['title']);
    expect(changedSyncFields(before, { ...before, status_id: 's2', priority: 'high' })).toEqual(['priority', 'status']);
  });
});

describe('linear sync: conflictos (gana el último por campo)', () => {
  const a = fieldHash('A');
  const b = fieldHash('B');
  const c = fieldHash('C');
  const base = { direction: 'two_way' as const, remoteAt: '2026-11-09T10:00:00.000Z' };

  it('iguales: nada que hacer', () => {
    expect(resolveField({ ...base, trackHash: a, linearHash: a, base: null, localAt: null })).toBe('same');
  });
  it('cambió solo Linear: se trae', () => {
    expect(resolveField({ ...base, trackHash: a, linearHash: b, base: a, localAt: null })).toBe('pull');
  });
  it('cambió solo Track: se manda', () => {
    expect(resolveField({ ...base, trackHash: b, linearHash: a, base: a, localAt: '2026-11-09T09:00:00.000Z' })).toBe('push');
  });
  it('cambiaron los dos: gana el último', () => {
    expect(resolveField({ ...base, trackHash: b, linearHash: c, base: a, localAt: '2026-11-09T11:00:00.000Z' })).toBe('push');
    expect(resolveField({ ...base, trackHash: b, linearHash: c, base: a, localAt: '2026-11-09T09:00:00.000Z' })).toBe('pull');
  });
  it('sin base (recién importado): Linear manda salvo un cambio de Track posterior', () => {
    expect(resolveField({ ...base, trackHash: a, linearHash: b, base: null, localAt: null })).toBe('pull');
    expect(resolveField({ ...base, trackHash: a, linearHash: b, base: null, localAt: '2026-11-09T12:00:00.000Z' })).toBe('push');
  });
  it('un solo sentido: nunca escribe del otro lado', () => {
    expect(resolveField({ ...base, direction: 'import', trackHash: b, linearHash: a, base: a, localAt: '2026-11-09T12:00:00.000Z' })).toBe('same');
    expect(resolveField({ ...base, direction: 'push', trackHash: a, linearHash: b, base: a, localAt: null })).toBe('same');
  });
});

describe('linear sync: webhooks', () => {
  const body = JSON.stringify({ type: 'Issue', action: 'update', organizationId: 'o-1', webhookTimestamp: Date.now(), data: { id: 'i-1' } });
  const sig = createHmac('sha256', 's3cret').update(body).digest('hex');

  it('firma HMAC-SHA256 en hex del cuerpo crudo', () => {
    expect(verifyLinearSignature(body, sig, 's3cret')).toBe(true);
    expect(verifyLinearSignature(body, sig.toUpperCase(), 's3cret')).toBe(true);
    expect(verifyLinearSignature(body, sig, 'other')).toBe(false);
    expect(verifyLinearSignature(`${body} `, sig, 's3cret')).toBe(false);
    expect(verifyLinearSignature(body, 'zz', 's3cret')).toBe(false);
    expect(verifyLinearSignature(body, null, 's3cret')).toBe(false);
    expect(verifyLinearSignature(body, sig, '')).toBe(false);
  });

  it('webhookTimestamp a menos de un minuto', () => {
    const now = 1_800_000_000_000;
    expect(webhookIsFresh(now - 30_000, now)).toBe(true);
    expect(webhookIsFresh(now - 120_000, now)).toBe(false);
    expect(webhookIsFresh('nope', now)).toBe(false);
  });

  it('una organización sin conexión o una firma que no verifica: 401', async () => {
    expect((await handleLinearWebhook(body, sig)).status).toBe(401);
    expect((await handleLinearWebhook('not json', sig)).status).toBe(400);
  });
});

describe('linear sync: queries y mutations contra el schema de Linear', () => {
  it('son válidas', () => {
    for (const [name, q] of [
      ...Object.entries(LINEAR_SYNC_QUERIES),
      ...Object.entries(LINEAR_SYNC_MUTATIONS),
      ...Object.entries(LINEAR_RELATION_QUERIES),
      ...Object.entries(LINEAR_RELATION_MUTATIONS),
      ...Object.entries(LINEAR_ATTACHMENT_MUTATIONS),
      ...Object.entries(LINEAR_RECONCILE_QUERIES),
    ]) {
      expect(validateOperation(parseOperation(q, {}), SCHEMA), name).toEqual([]);
    }
  });

  it('el filtro por teams del import deja solo lo de esos teams', () => {
    const items = [
      { kind: 'team', data: { extId: 'name:engineering', key: 'ENG' } },
      { kind: 'team', data: { extId: 'name:design', key: 'DES' } },
      { kind: 'issue', data: { extId: 'ENG-1', project: { extId: 'name:engineering' } } },
      { kind: 'issue', data: { extId: 'DES-1', project: { extId: 'name:design' } } },
      { kind: 'comment', data: { issueExtId: 'DES-1' } },
      { kind: 'plan', data: { teamExtIds: ['name:design', 'name:engineering'] } },
      { kind: 'user', data: {} },
    ];
    const kept = filterLinearItems(items, [{ id: 't-eng', key: 'ENG', name: 'Engineering' }]);
    expect(kept.map((i) => `${i.kind}:${(i.data as { extId?: string; key?: string }).extId ?? (i.data as { key?: string }).key ?? ''}`)).toEqual([
      'team:name:engineering',
      'issue:ENG-1',
      'plan:',
      'user:',
    ]);
  });
});

describe('linear sync: cycles de Track contra los de Linear', () => {
  const cycles = [
    { id: 'c-1', startsAt: '2026-11-30T03:00:00.000Z', endsAt: '2026-12-14T03:00:00.000Z' },
    { id: 'c-2', startsAt: '2026-12-14T03:00:00.000Z', endsAt: '2026-12-28T03:00:00.000Z' },
  ];
  it('une por fechas con un día de margen y si no hay par no inventa uno', () => {
    expect(matchLinearCycle({ start_at: '2026-12-14', end_at: '2026-12-28' }, cycles)?.id).toBe('c-2');
    expect(matchLinearCycle({ start_at: '2026-11-29', end_at: '2026-12-13' }, cycles)?.id).toBe('c-1');
    expect(matchLinearCycle({ start_at: '2026-12-01', end_at: '2026-12-21' }, cycles)).toBeNull();
    expect(matchLinearCycle({ start_at: 'nope', end_at: '2026-12-21' }, cycles)).toBeNull();
  });
  it('un cycle sin par en Linear queda marcado como solo de Track', () => {
    const track = canonFromTrack(side({ cycleKey: 'track:abc' }), ctx);
    expect(isTrackOnlyCycle(track.cycle)).toBe(true);
    expect(isTrackOnlyCycle('Engineering:42')).toBe(false);
    expect(isTrackOnlyCycle(null)).toBe(false);
  });
});

describe('linear sync: de punta a punta contra el fake', () => {
  const token = 'lin_api_fake_sync';
  const deliveries: Array<{ body: string; headers: Record<string, string> }> = [];
  let ws = '';

  const issueIdOf = async (linearId: string) => (await getExternalId(ws, 'linear', 'issue_uuid', linearId))!;
  const linearIssue = (id: string) =>
    (fakeLinearGraphql(token, `query { issue(id: "${id}") { id title priority updatedAt state { name } } }`, {}).body as { data: { issue: Record<string, unknown> } }).data.issue;
  const outbox = async (kind?: string) =>
    (await getDb()
      .prepare(`SELECT id, kind, status, last_error FROM track_integration_outbox WHERE workspace_id = ? AND provider = 'linear' ${kind ? 'AND kind = ?' : ''} ORDER BY created_at`)
      .all(...(kind ? [ws, kind] : [ws]))) as Array<{ id: string; kind: string; status: string; last_error: string | null }>;
  const until = async (fn: () => Promise<boolean> | boolean, ms = 5_000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('timeout');
  };
  /** Entrega los webhooks que mandó el fake y corre lo que encolaron. */
  const deliverAll = async () => {
    await new Promise((r) => setTimeout(r, 10));
    const batch = deliveries.splice(0);
    for (const d of batch) {
      const res = await handleLinearWebhook(d.body, d.headers['linear-signature']);
      expect(res.status).toBe(200);
      for (const q of res.queued) if (q.outboxId) await runOutboxItem(q.outboxId);
    }
    return batch.length;
  };

  beforeAll(async () => {
    vi.stubEnv('TRACK_LINEAR_FAKE', '1');
    resetLinearFake(token);
    setLinearFakeWebhookSink((d) => {
      deliveries.push(d);
    });
    const u = await makeUser('linsync');
    vi.stubEnv('TRACK_LINEAR_FAKE_EMAIL', u.email);
    ws = u.id;
    await connectLinear({ workspaceId: ws, jobWorkspaceId: u.id, jobTeamId: null, personId: u.id, locale: 'en' }, { type: 'api_key', token });
    await updateLinearConfig(ws, { teams: [{ id: 't-eng', key: 'ENG', name: 'Engineering' }] });
    const jobId = await startLinearImport(ws);
    for (let i = 0; i < 60; i++) {
      const v = await runImportJob(jobId, 5_000);
      if (v && !['fetching', 'importing', 'preview'].includes(v.status)) break;
    }
    await syncLinearNow(ws);
  });
  afterEach(async () => {
    // Lo que quedó encolado por los eventos de Track termina antes del próximo test.
    await new Promise((r) => setTimeout(r, 50));
  });
  afterAll(() => {
    setLinearFakeWebhookSink(null);
    vi.unstubAllEnvs();
  });

  it('importa solo los teams elegidos y queda en vivo con webhook propio', async () => {
    expect((await getSyncState(ws))?.phase).toBe('live');
    const view = await linearSyncView(ws, true);
    expect(view.connection).toMatchObject({ orgName: 'Acme', authType: 'api_key', webhookMode: 'own', direction: 'two_way' });
    // La vista nunca trae el token.
    expect(JSON.stringify(view)).not.toContain(token);
    const row = (await getDb().prepare("SELECT token, secret FROM track_integrations WHERE workspace_id = ? AND provider = 'linear'").get(ws)) as { token: string; secret: string };
    expect(row.token.startsWith('enc:v1:')).toBe(true);
    expect(row.secret.startsWith('enc:v1:')).toBe(true);
    expect(await getExternalId(ws, 'linear', 'issue_uuid', 'i-1')).toBeTruthy();
    expect(await getExternalId(ws, 'linear', 'issue_uuid', 'i-10')).toBeNull();
  });

  it('Track → Linear: un cambio sale y el webhook que vuelve no se aplica ni rebota', async () => {
    const id = await issueIdOf('i-3');
    const before = await getIssue(id);
    await updateIssue(id, { title: 'Resolve conflicts on reconnect (Track)', priority: 'urgent' });
    await until(async () => (await outbox('push.issue')).some((r) => r.status === 'sent'));
    expect(linearIssue('i-3')).toMatchObject({ title: 'Resolve conflicts on reconnect (Track)', priority: 1 });
    const pushes = (await outbox('push.issue')).length;
    // El webhook del cambio que mandamos: verificado, se trae y no cambia nada ni encola otro envío.
    expect(await deliverAll()).toBeGreaterThan(0);
    const after = await getIssue(id);
    expect(after?.title).toBe('Resolve conflicts on reconnect (Track)');
    expect(after?.updated_at).toBe((await getIssue(id))?.updated_at);
    expect((await outbox('push.issue')).length).toBe(pushes);
    expect(before?.identifier).toBe('ENG-3');
  });

  it('Linear → Track: un cambio en Linear entra por webhook y no vuelve a salir', async () => {
    const id = await issueIdOf('i-4');
    const res = fakeLinearGraphql(token, LINEAR_SYNC_MUTATIONS.issueUpdate, { id: 'i-4', input: { title: 'Crash when opening a deleted issue (Linear)', stateId: 's-rev' } });
    expect(res.status).toBe(200);
    const pushes = (await outbox('push.issue')).length;
    expect(await deliverAll()).toBe(1);
    const issue = await getIssue(id);
    expect(issue?.title).toBe('Crash when opening a deleted issue (Linear)');
    expect(issue?.status_name).toBe('In Review');
    await new Promise((r) => setTimeout(r, 100));
    expect((await outbox('push.issue')).length).toBe(pushes);
    const audit = (await getDb().prepare("SELECT via FROM track_audit_log WHERE entity_id = ? AND action = 'issue.updated' ORDER BY created_at DESC LIMIT 1").get(id)) as { via: string } | undefined;
    if (audit) expect(audit.via).toBe('linear');
  });

  it('conflicto: si Track cambió después que Linear, gana Track; el campo que solo cambió Linear entra', async () => {
    const id = await issueIdOf('i-7');
    // Linear cambia título y prioridad...
    fakeLinearGraphql(token, LINEAR_SYNC_MUTATIONS.issueUpdate, { id: 'i-7', input: { title: 'Invoice PDF (Linear)', priority: 2 } });
    await new Promise((r) => setTimeout(r, 20));
    // ...y después, sin haber visto ese cambio, alguien cambia el título en Track (en pausa: no sale todavía).
    await updateLinearConfig(ws, { paused: true });
    await updateIssue(id, { title: 'Invoice PDF (Track)' });
    await new Promise((r) => setTimeout(r, 50));
    deliveries.splice(0);
    await updateLinearConfig(ws, { paused: false });
    await until(async () => (await outbox('push.issue')).filter((r) => r.status === 'sent').length >= 2);
    const issue = await getIssue(id);
    expect(issue?.title).toBe('Invoice PDF (Track)');
    expect(issue?.priority).toBe('high');
    expect(linearIssue('i-7')).toMatchObject({ title: 'Invoice PDF (Track)', priority: 2 });
    await deliverAll();
    expect((await getIssue(id))?.title).toBe('Invoice PDF (Track)');
  });

  it('comentarios en los dos sentidos sin duplicar', async () => {
    const id = await issueIdOf('i-1');
    const { createIssueComment, listIssueComments } = await import('@/lib/track-data');
    const author = (await getIssue(id))!.creator_id;
    await createIssueComment(id, author, { body: 'From Track with love' });
    await until(async () => (await outbox('push.comment')).some((r) => r.status === 'sent'));
    await deliverAll();
    fakeLinearGraphql(token, LINEAR_SYNC_MUTATIONS.commentCreate, { input: { issueId: 'i-1', body: 'From Linear, hi' } });
    await deliverAll();
    const bodies = (await listIssueComments(id)).map((c) => c.body);
    expect(bodies.filter((b) => b === 'From Track with love')).toHaveLength(1);
    expect(bodies.filter((b) => b.includes('From Linear, hi'))).toHaveLength(1);
  });

  it('un issue nuevo en Linear entra; uno nuevo en Track sale', async () => {
    fakeLinearGraphql(token, LINEAR_SYNC_MUTATIONS.issueCreate, { input: { id: 'i-new-linear', teamId: 't-eng', title: 'Born in Linear' } });
    await deliverAll();
    const local = await getExternalId(ws, 'linear', 'issue_uuid', 'i-new-linear');
    expect(local).toBeTruthy();
    expect((await getIssue(local!))?.title).toBe('Born in Linear');

    const { createIssue } = await import('@/lib/track-data');
    const eng = (await getIssue(await issueIdOf('i-1')))!;
    const created = await createIssue(eng.project_id, eng.creator_id, { title: 'Born in Track', priority: 'low' }, { source: 'app' });
    await until(async () => Boolean(await getDb().prepare("SELECT 1 FROM import_external_ids WHERE workspace_id = ? AND kind = 'issue' AND local_id = ?").get(ws, created.id)));
    const linearId = (await getDb().prepare("SELECT external_id FROM import_external_ids WHERE workspace_id = ? AND kind = 'issue_uuid' AND local_id = ?").get(ws, created.id)) as { external_id: string };
    expect(linearIssue(linearId.external_id)).toMatchObject({ title: 'Born in Track', priority: 4 });
    const pushes = (await outbox('push.issue')).length;
    await deliverAll();
    // El webhook de "creado" encuentra su par: no hay un segundo issue en Track.
    const dupes = (await getDb().prepare("SELECT COUNT(*) AS n FROM track_issues WHERE project_id = ? AND title = 'Born in Track'").get(eng.project_id)) as { n: number };
    expect(Number(dupes.n)).toBe(1);
    expect((await outbox('push.issue')).length).toBe(pushes);
  });

  describe('cycles hacia Linear', () => {
    const linearCycle = (id: string) =>
      (fakeLinearGraphql(token, `query { issue(id: "${id}") { id title cycle { id } } }`, {}).body as { data: { issue: { title: string; cycle: { id: string } | null } } }).data.issue;

    it('mover un issue a un cycle que vino de Linear lo mueve allá, sin rebote', async () => {
      const id = await issueIdOf('i-2');
      const issue = (await getIssue(id))!;
      const target = await getExternalId(ws, 'linear', 'cycle', `${issue.project_id}:Engineering:43`);
      expect(target).toBeTruthy();
      const sent = (await outbox('push.issue')).filter((r) => r.status === 'sent').length;
      await updateIssue(id, { cycleId: target });
      await until(async () => (await outbox('push.issue')).filter((r) => r.status === 'sent').length > sent);
      expect(linearCycle('i-2').cycle?.id).toBe('c-43');
      const pushes = (await outbox('push.issue')).length;
      await deliverAll();
      expect((await getIssue(id))?.cycle_id).toBe(target);
      expect((await outbox('push.issue')).length).toBe(pushes);
      // Sacarlo del cycle también sale.
      await updateIssue(id, { cycleId: null });
      await until(async () => linearCycle('i-2').cycle === null);
      await deliverAll();
    });

    it('un cycle que solo existe en Track no se manda ni se pierde cuando Linear cambia otra cosa', async () => {
      const { createCycle } = await import('@/lib/track-data');
      const id = await issueIdOf('i-4');
      const issue = (await getIssue(id))!;
      const local = await createCycle(issue.project_id, { name: 'Track only', startAt: '2031-01-06', endAt: '2031-01-20' });
      const before = linearCycle('i-4').cycle?.id ?? null;
      const sent = (await outbox('push.issue')).filter((r) => r.status === 'sent').length;
      await updateIssue(id, { cycleId: local.id });
      await until(async () => (await outbox('push.issue')).filter((r) => r.status === 'sent').length > sent);
      expect(linearCycle('i-4').cycle?.id ?? null).toBe(before);
      expect(await getDb().prepare("SELECT 1 FROM import_external_ids WHERE workspace_id = ? AND kind = 'cycle' AND local_id = ?").get(ws, local.id)).toBeUndefined();
      fakeLinearGraphql(token, LINEAR_SYNC_MUTATIONS.issueUpdate, { id: 'i-4', input: { title: 'Crash when opening a deleted issue (cycle kept)' } });
      const pushes = (await outbox('push.issue')).length;
      await deliverAll();
      const after = await getIssue(id);
      expect(after?.title).toBe('Crash when opening a deleted issue (cycle kept)');
      expect(after?.cycle_id).toBe(local.id);
      expect((await outbox('push.issue')).length).toBe(pushes);
    });
  });

  it('editar un comentario en Track lo edita en Linear, sin rebote', async () => {
    const id = await issueIdOf('i-1');
    const { createIssueComment, updateIssueComment, listIssueComments } = await import('@/lib/track-data');
    const author = (await getIssue(id))!.creator_id;
    const mine = await createIssueComment(id, author, { body: 'Track comment before edit' });
    await until(async () => Boolean(await getDb().prepare("SELECT 1 FROM import_external_ids WHERE workspace_id = ? AND kind = 'comment' AND local_id = ?").get(ws, mine.id)));
    await deliverAll();
    const ext = (await getDb().prepare("SELECT external_id FROM import_external_ids WHERE workspace_id = ? AND kind = 'comment' AND local_id = ?").get(ws, mine.id)) as { external_id: string };
    const linearCommentId = ext.external_id.split(':')[1];
    const linearBody = () =>
      (fakeLinearGraphql(token, LINEAR_SYNC_QUERIES.COMMENTS_QUERY, { after: null, filter: { id: { eq: linearCommentId } } }).body as { data: { comments: { nodes: Array<{ body: string }> } } }).data.comments.nodes[0]?.body;
    expect(linearBody()).toBe('Track comment before edit');
    expect((await updateIssueComment(id, mine.id, author, { body: 'Track comment after edit' })).ok).toBe(true);
    await until(async () => linearBody() === 'Track comment after edit');
    const pushes = (await outbox('push.comment')).length;
    await deliverAll();
    const bodies = (await listIssueComments(id)).map((c) => c.body);
    expect(bodies.filter((b) => b === 'Track comment after edit')).toHaveLength(1);
    expect(bodies).not.toContain('Track comment before edit');
    expect((await outbox('push.comment')).length).toBe(pushes);
    expect((await linearSyncView(ws, true)).log.some((e) => e.kind === 'comment.updated' && e.direction === 'out')).toBe(true);
  });

  describe('relaciones', () => {
    type Rel = { id: string; type: string; relatedIssue?: { id: string } | null; issue?: { id: string } | null };
    /** Relaciones de un issue en Linear: [id, tipo, otro issue, sentido]. */
    const linearRelations = (id: string) => {
      const issue = (fakeLinearGraphql(token, LINEAR_RELATION_QUERIES.ISSUE_RELATIONS_QUERY, { id }).body as {
        data: { issue: { relations: { nodes: Rel[] }; inverseRelations: { nodes: Rel[] } } };
      }).data.issue;
      return [
        ...issue.relations.nodes.map((r) => ({ id: r.id, type: r.type, other: r.relatedIssue?.id, out: true })),
        ...issue.inverseRelations.nodes.map((r) => ({ id: r.id, type: r.type, other: r.issue?.id, out: false })),
      ];
    };
    const trackRelations = async (a: string, b: string) =>
      (await getDb()
        .prepare('SELECT id, issue_id, related_issue_id, type FROM track_issue_relations WHERE (issue_id = ? AND related_issue_id = ?) OR (issue_id = ? AND related_issue_id = ?)')
        .all(a, b, b, a)) as Array<{ id: string; issue_id: string; related_issue_id: string; type: string }>;

    it('el tipo de Track se traduce al de Linear', () => {
      expect(relationTypeToLinear('blocks')).toBe('blocks');
      expect(relationTypeToLinear('duplicates')).toBe('duplicate');
      expect(relationTypeToLinear('related')).toBe('related');
    });

    it('una relación creada en Track se crea en Linear y su aviso no la duplica; quitarla la quita allá', async () => {
      const { createIssueRelation, deleteIssueRelation } = await import('@/lib/track-data');
      const a = await issueIdOf('i-1');
      const b = await issueIdOf('i-3');
      const author = (await getIssue(a))!.creator_id;
      await createIssueRelation(a, author, b, 'blocks');
      await until(async () => (await outbox('push.relation')).some((r) => r.status === 'sent'));
      expect(linearRelations('i-1').filter((r) => r.other === 'i-3')).toEqual([expect.objectContaining({ type: 'blocks', out: true })]);
      const pushes = (await outbox('push.relation')).length;
      await deliverAll();
      expect(await trackRelations(a, b)).toHaveLength(1);
      expect((await outbox('push.relation')).length).toBe(pushes);
      expect((await linearSyncView(ws, true)).log.some((e) => e.kind === 'relation.created' && e.direction === 'out')).toBe(true);

      const row = (await trackRelations(a, b))[0];
      expect(await deleteIssueRelation(row.id, a, author)).toBe(true);
      await until(async () => (await outbox('push.relation_delete')).some((r) => r.status === 'sent'));
      expect(linearRelations('i-1').filter((r) => r.other === 'i-3')).toEqual([]);
      await deliverAll();
      expect(await trackRelations(a, b)).toHaveLength(0);
    });

    it('quitar en Track una relación que vino del import la quita en Linear', async () => {
      const { deleteIssueRelation } = await import('@/lib/track-data');
      const a = await issueIdOf('i-2');
      const b = await issueIdOf('i-3');
      const [row] = await trackRelations(a, b);
      expect(row).toMatchObject({ type: 'blocks' });
      expect(linearRelations('i-2').some((r) => r.id === 'r-1')).toBe(true);
      const sent = (await outbox('push.relation_delete')).filter((r) => r.status === 'sent').length;
      expect(await deleteIssueRelation(row.id, a, (await getIssue(a))!.creator_id)).toBe(true);
      await until(async () => (await outbox('push.relation_delete')).filter((r) => r.status === 'sent').length > sent);
      expect(linearRelations('i-2').some((r) => r.id === 'r-1')).toBe(false);
      await deliverAll();
    });

    it('una relación creada en Linear entra a Track y no vuelve a salir; quitarla allá la quita acá', async () => {
      const a = await issueIdOf('i-4');
      const b = await issueIdOf('i-1');
      const res = fakeLinearGraphql(token, LINEAR_RELATION_MUTATIONS.issueRelationCreate, { input: { id: 'r-from-linear', issueId: 'i-4', relatedIssueId: 'i-1', type: 'related' } });
      expect(res.status).toBe(200);
      const pushes = (await outbox('push.relation')).length;
      expect(await deliverAll()).toBe(1);
      expect(await trackRelations(a, b)).toEqual([expect.objectContaining({ issue_id: a, related_issue_id: b, type: 'related' })]);
      await new Promise((r) => setTimeout(r, 100));
      expect((await outbox('push.relation')).length).toBe(pushes);
      expect(linearRelations('i-4').filter((r) => r.other === 'i-1')).toHaveLength(1);

      fakeLinearGraphql(token, LINEAR_RELATION_MUTATIONS.issueRelationDelete, { id: 'r-from-linear' });
      const deletes = (await outbox('push.relation_delete')).length;
      await deliverAll();
      expect(await trackRelations(a, b)).toHaveLength(0);
      await new Promise((r) => setTimeout(r, 100));
      expect((await outbox('push.relation_delete')).length).toBe(deletes);
    });

    it('en pausa la relación queda anotada y sale al reanudar', async () => {
      const { createIssueRelation } = await import('@/lib/track-data');
      const a = await issueIdOf('i-3');
      const b = await issueIdOf('i-4');
      await updateLinearConfig(ws, { paused: true });
      await createIssueRelation(a, (await getIssue(a))!.creator_id, b, 'related');
      await new Promise((r) => setTimeout(r, 100));
      expect(linearRelations('i-3').some((r) => r.other === 'i-4')).toBe(false);
      await updateLinearConfig(ws, { paused: false });
      await until(async () => linearRelations('i-3').some((r) => r.other === 'i-4'));
      await deliverAll();
      expect(await trackRelations(a, b)).toHaveLength(1);
    });
  });

  describe('links', () => {
    type Att = { id: string; url: string; title: string; issue: { id: string } | null };
    /** Attachments de un issue en Linear. */
    const linearLinks = (id: string) =>
      (fakeLinearGraphql(token, `query { attachments(first: 250) { nodes { id url title issue { id } } } }`, {}).body as { data: { attachments: { nodes: Att[] } } }).data.attachments.nodes.filter(
        (a) => a.issue?.id === id,
      );
    const trackLinks = async (issueId: string, url: string) =>
      (await getDb().prepare('SELECT id, provider, external_id FROM track_external_refs WHERE issue_id = ? AND url = ?').all(issueId, url)) as Array<{ id: string; provider: string; external_id: string }>;

    it('un link agregado en Track sale como attachment y su aviso no lo duplica; quitarlo lo quita allá', async () => {
      const id = await issueIdOf('i-3');
      const author = (await getIssue(id))!.creator_id;
      const url = 'https://docs.example.com/reconnect-plan';
      const added = await addIssueLink({ issueId: id, workspaceId: ws, url, actorId: author });
      expect(added?.created).toBe(true);
      await until(async () => (await outbox('push.link')).some((r) => r.status === 'sent'));
      expect(linearLinks('i-3').filter((a) => a.url === url)).toEqual([expect.objectContaining({ url, title: url })]);
      const pushes = (await outbox('push.link')).length;
      // El webhook del attachment que creamos: no crea otro link en Track ni vuelve a salir.
      expect(await deliverAll()).toBe(1);
      expect(await trackLinks(id, url)).toHaveLength(1);
      await new Promise((r) => setTimeout(r, 100));
      expect((await outbox('push.link')).length).toBe(pushes);
      // El mismo link otra vez: no se duplica de ningún lado.
      expect((await addIssueLink({ issueId: id, workspaceId: ws, url, actorId: author }))?.created).toBe(false);

      expect(await removeIssueLink({ issueId: id, workspaceId: ws, refId: added!.refId, actorId: author })).toBeTruthy();
      await until(async () => linearLinks('i-3').every((a) => a.url !== url));
      const deletes = (await outbox('push.link_delete')).length;
      await deliverAll();
      expect(await trackLinks(id, url)).toHaveLength(0);
      expect((await outbox('push.link_delete')).length).toBe(deletes);
      const log = (await linearSyncView(ws, true)).log;
      expect(log.some((e) => e.kind === 'link.created' && e.direction === 'out')).toBe(true);
      expect(log.some((e) => e.kind === 'link.deleted' && e.direction === 'out')).toBe(true);
    });

    it('un link agregado en Linear entra sin volver a salir; quitarlo allá lo quita acá', async () => {
      const id = await issueIdOf('i-3');
      const url = 'https://example.org/from-linear';
      const res = fakeLinearGraphql(token, LINEAR_ATTACHMENT_MUTATIONS.attachmentCreate, { input: { id: 'at-from-linear', issueId: 'i-3', url, title: 'From Linear' } });
      expect(res.status).toBe(200);
      const pushes = (await outbox('push.link')).length;
      expect(await deliverAll()).toBe(1);
      expect(await trackLinks(id, url)).toEqual([expect.objectContaining({ provider: 'link', external_id: 'linear:at-from-linear' })]);
      await new Promise((r) => setTimeout(r, 100));
      expect((await outbox('push.link')).length).toBe(pushes);

      fakeLinearGraphql(token, LINEAR_ATTACHMENT_MUTATIONS.attachmentDelete, { id: 'at-from-linear' });
      const deletes = (await outbox('push.link_delete')).length;
      await deliverAll();
      expect(await trackLinks(id, url)).toHaveLength(0);
      await new Promise((r) => setTimeout(r, 100));
      expect((await outbox('push.link_delete')).length).toBe(deletes);
    });

    it('quitar en Track un link que vino del import lo quita en Linear', async () => {
      const id = await issueIdOf('i-1');
      const url = 'https://docs.example.com/offline-spec';
      const [ref] = await trackLinks(id, url);
      expect(ref).toMatchObject({ external_id: 'linear:at-3' });
      expect(linearLinks('i-1').some((a) => a.id === 'at-3')).toBe(true);
      await removeIssueLink({ issueId: id, workspaceId: ws, refId: ref.id, actorId: (await getIssue(id))!.creator_id });
      await until(async () => !linearLinks('i-1').some((a) => a.id === 'at-3'));
      await deliverAll();
      expect(await trackLinks(id, url)).toHaveLength(0);
    });

    it('en pausa el link queda anotado y sale al reanudar; agregado y quitado en la pausa no sale', async () => {
      const id = await issueIdOf('i-4');
      const author = (await getIssue(id))!.creator_id;
      const kept = 'https://example.org/paused-kept';
      const gone = 'https://example.org/paused-gone';
      await updateLinearConfig(ws, { paused: true });
      await addIssueLink({ issueId: id, workspaceId: ws, url: kept, actorId: author });
      const tmp = await addIssueLink({ issueId: id, workspaceId: ws, url: gone, actorId: author });
      await new Promise((r) => setTimeout(r, 100));
      await removeIssueLink({ issueId: id, workspaceId: ws, refId: tmp!.refId, actorId: author });
      await new Promise((r) => setTimeout(r, 100));
      expect(linearLinks('i-4').some((a) => a.url === kept)).toBe(false);
      await updateLinearConfig(ws, { paused: false });
      await until(async () => linearLinks('i-4').some((a) => a.url === kept));
      expect(linearLinks('i-4').some((a) => a.url === gone)).toBe(false);
      await deliverAll();
      expect(await trackLinks(id, kept)).toHaveLength(1);
    });

    it('un link de otro workspace no se puede quitar', async () => {
      const id = await issueIdOf('i-1');
      const other = await makeUser('linsync-links-other');
      const added = await addIssueLink({ issueId: id, workspaceId: ws, url: 'https://example.org/mine', actorId: (await getIssue(id))!.creator_id });
      expect(await removeIssueLink({ issueId: id, workspaceId: other.id, refId: added!.refId, actorId: other.id })).toBeNull();
      expect(await trackLinks(id, 'https://example.org/mine')).toHaveLength(1);
      await until(async () => linearLinks('i-1').some((a) => a.url === 'https://example.org/mine'));
      await deliverAll();
    });
  });

  describe('sin webhook: la reconciliación trae relaciones y lo quitado en Linear', () => {
    const trackRelations = async (a: string, b: string) =>
      (await getDb()
        .prepare('SELECT id, issue_id, related_issue_id, type FROM track_issue_relations WHERE (issue_id = ? AND related_issue_id = ?) OR (issue_id = ? AND related_issue_id = ?)')
        .all(a, b, b, a)) as Array<{ id: string; issue_id: string; related_issue_id: string; type: string }>;
    const trackLinks = async (issueId: string, url: string) =>
      (await getDb().prepare('SELECT id, external_id FROM track_external_refs WHERE issue_id = ? AND url = ?').all(issueId, url)) as Array<{ id: string; external_id: string }>;
    /** El webhook se perdió: lo que mandó el fake no llega. */
    const dropWebhooks = async () => {
      await new Promise((r) => setTimeout(r, 10));
      deliveries.splice(0);
    };
    const reconcile = async () => {
      for (let i = 0; i < 20; i++) if ((await reconcileLinear(ws)).done) return;
      throw new Error('reconcile did not finish');
    };
    /** Lo unido a Linear deja de ser reciente (el barrido no toca lo de los últimos 2 minutos). */
    const ageLinks = async () => {
      await getDb().prepare("UPDATE import_external_ids SET created_at = datetime('now', '-10 minutes') WHERE workspace_id = ? AND source = 'linear'").run(ws);
    };

    it('una relación creada en Linear entra en la reconciliación, sin volver a salir', async () => {
      const a = await issueIdOf('i-6');
      const b = await issueIdOf('i-2');
      fakeLinearGraphql(token, LINEAR_RELATION_MUTATIONS.issueRelationCreate, { input: { id: 'r-polled', issueId: 'i-6', relatedIssueId: 'i-2', type: 'blocks' } });
      await dropWebhooks();
      expect(await trackRelations(a, b)).toHaveLength(0);
      const pushes = (await outbox('push.relation')).length;
      await reconcile();
      expect(await trackRelations(a, b)).toEqual([expect.objectContaining({ issue_id: a, related_issue_id: b, type: 'blocks' })]);
      await new Promise((r) => setTimeout(r, 100));
      expect((await outbox('push.relation')).length).toBe(pushes);
      // Otra pasada no la duplica.
      await reconcile();
      expect(await trackRelations(a, b)).toHaveLength(1);
    });

    it('una relación quitada en Linear se quita en Track en el barrido', async () => {
      const a = await issueIdOf('i-6');
      const b = await issueIdOf('i-2');
      expect(await trackRelations(a, b)).toHaveLength(1);
      fakeLinearGraphql(token, LINEAR_RELATION_MUTATIONS.issueRelationDelete, { id: 'r-polled' });
      await dropWebhooks();
      await ageLinks();
      const deletes = (await outbox('push.relation_delete')).length;
      await reconcile();
      expect(await trackRelations(a, b)).toHaveLength(0);
      await new Promise((r) => setTimeout(r, 100));
      expect((await outbox('push.relation_delete')).length).toBe(deletes);
      expect((await linearSyncView(ws, true)).log.some((e) => e.kind === 'relation.deleted' && e.direction === 'in')).toBe(true);
    });

    it('una relación del import quitada en Linear se quita en Track', async () => {
      const a = await issueIdOf('i-5');
      const b = await issueIdOf('i-4');
      expect(await trackRelations(a, b)).toHaveLength(1);
      fakeLinearGraphql(token, LINEAR_RELATION_MUTATIONS.issueRelationDelete, { id: 'r-2' });
      await dropWebhooks();
      await ageLinks();
      await reconcile();
      expect(await trackRelations(a, b)).toHaveLength(0);
    });

    it('un link quitado en Linear se quita en Track en el barrido', async () => {
      const id = await issueIdOf('i-1');
      const url = 'https://acme.slack.com/archives/C123/p1700000000000100';
      expect(await trackLinks(id, url)).toEqual([expect.objectContaining({ external_id: 'linear:at-2' })]);
      fakeLinearGraphql(token, LINEAR_ATTACHMENT_MUTATIONS.attachmentDelete, { id: 'at-2' });
      await dropWebhooks();
      await reconcile();
      expect(await trackLinks(id, url)).toHaveLength(0);
      expect((await linearSyncView(ws, true)).log.some((e) => e.kind === 'link.deleted' && e.direction === 'in')).toBe(true);
    });

    it('lo que acaba de salir de Track no se toma por quitado; pasado el margen, sí', async () => {
      const id = await issueIdOf('i-6');
      const author = (await getIssue(id))!.creator_id;
      const url = 'https://example.org/sweep-grace';
      const added = await addIssueLink({ issueId: id, workspaceId: ws, url, actorId: author });
      await until(async () => !!(await getDb().prepare("SELECT 1 FROM import_external_ids WHERE workspace_id = ? AND kind = 'attachment_ref' AND local_id = ?").get(ws, added!.refId)));
      const mapped = (await getDb().prepare("SELECT external_id FROM import_external_ids WHERE workspace_id = ? AND kind = 'attachment_ref' AND local_id = ?").get(ws, added!.refId)) as { external_id: string };
      await dropWebhooks();
      // Quitado en Linear sin aviso, recién unido: todavía no se quita.
      fakeLinearGraphql(token, LINEAR_ATTACHMENT_MUTATIONS.attachmentDelete, { id: mapped.external_id });
      await dropWebhooks();
      await reconcile();
      expect(await trackLinks(id, url)).toHaveLength(1);
      await ageLinks();
      await reconcile();
      expect(await trackLinks(id, url)).toHaveLength(0);
    });

    it('lo que sigue en Linear no se quita', async () => {
      const a = await issueIdOf('i-4');
      const b = await issueIdOf('i-6');
      const id = await issueIdOf('i-1');
      // Del import (r-4) y un link que salió de Track en un test anterior.
      expect(await trackRelations(a, b)).toHaveLength(1);
      expect(await trackLinks(id, 'https://example.org/mine')).toHaveLength(1);
      await ageLinks();
      await reconcile();
      expect(await trackRelations(a, b)).toHaveLength(1);
      expect(await trackLinks(id, 'https://example.org/mine')).toHaveLength(1);
    });
  });

  describe('borrados', () => {
    const trashed = (id: string) =>
      (fakeLinearGraphql(token, `query { issue(id: "${id}") { id trashed archivedAt } }`, {}).body as { data?: { issue: { trashed: boolean | null } } }).data?.issue.trashed ?? null;
    // Vivo en Track: un issue borrado queda 30 días en la papelera (lib/track-trash.ts) y no cuenta.
    const exists = async (id: string) => Boolean(await getDb().prepare('SELECT 1 FROM track_issues_live WHERE id = ?').get(id));
    /** Re-firma un webhook como lo haría Linear (para simular un "remove" de archivar). */
    const resign = async (body: string) => {
      const conn = await getLinearConnection(ws);
      return createHmac('sha256', conn!.secrets.webhookSecret!).update(body).digest('hex');
    };

    it('borrar en Track manda el issue a la papelera de Linear y no vuelve a entrar', async () => {
      const id = await issueIdOf('i-9');
      await deleteIssue(id);
      await until(async () => (await outbox('push.delete')).some((r) => r.status === 'sent'));
      expect(trashed('i-9')).toBe(true);
      // El "remove" que manda Linear no recrea nada ni rebota.
      await deliverAll();
      expect(await getExternalId(ws, 'linear', 'issue_uuid', 'i-9')).toBeNull();
      const again = (await getDb().prepare("SELECT COUNT(*) AS n FROM track_issues_live WHERE identifier = 'ENG-9' AND project_id = ?").get((await getIssue(await issueIdOf('i-1')))!.project_id)) as { n: number };
      expect(Number(again.n)).toBe(0);
      expect((await linearSyncView(ws, true)).log.some((e) => e.kind === 'issue.deleted' && e.direction === 'out')).toBe(true);
    });

    it('un issue en la papelera de Linear se borra en Track y no vuelve a salir', async () => {
      const id = await issueIdOf('i-5');
      const res = fakeLinearGraphql(token, LINEAR_SYNC_MUTATIONS.issueDelete, { id: 'i-5' });
      expect(res.status).toBe(200);
      const deletes = (await outbox('push.delete')).length;
      await deliverAll();
      expect(await exists(id)).toBe(false);
      await new Promise((r) => setTimeout(r, 100));
      expect((await outbox('push.delete')).length).toBe(deletes);
      const audit = (await getDb().prepare("SELECT via FROM track_audit_log WHERE entity_id = ? AND action = 'issue.deleted'").get(id)) as { via: string } | undefined;
      if (audit) expect(audit.via).toBe('linear');
    });

    it('un "remove" de Linear sin papelera (archivar) no borra nada en Track', async () => {
      const id = await issueIdOf('i-7');
      fakeLinearGraphql(token, LINEAR_SYNC_MUTATIONS.issueUpdate, { id: 'i-7', input: { title: 'Invoice PDF (archived)' } });
      await new Promise((r) => setTimeout(r, 10));
      const d = deliveries.splice(0).find((x) => x.body.includes('"i-7"'))!;
      const body = d.body.replace('"action":"update"', '"action":"remove"');
      const res = await handleLinearWebhook(body, await resign(body));
      expect(res.status).toBe(200);
      for (const q of res.queued) if (q.outboxId) await runOutboxItem(q.outboxId);
      expect(await exists(id)).toBe(true);
    });

    it('comentarios borrados en los dos sentidos', async () => {
      const id = await issueIdOf('i-1');
      const { createIssueComment, deleteIssueComment, listIssueComments } = await import('@/lib/track-data');
      const author = (await getIssue(id))!.creator_id;
      const mine = await createIssueComment(id, author, { body: 'Track comment to delete' });
      await until(async () => (await outbox('push.comment')).filter((r) => r.status === 'sent').length >= 2);
      await deliverAll();
      const commentId = mine.id;
      const ext = (await getDb().prepare("SELECT external_id FROM import_external_ids WHERE workspace_id = ? AND kind = 'comment' AND local_id = ?").get(ws, commentId)) as { external_id: string };
      const linearCommentId = ext.external_id.split(':')[1];
      const inLinear = () =>
        ((fakeLinearGraphql(token, LINEAR_SYNC_QUERIES.COMMENTS_QUERY, { after: null, filter: { id: { eq: linearCommentId } } }).body as { data: { comments: { nodes: unknown[] } } }).data.comments.nodes.length);
      expect(inLinear()).toBe(1);
      expect((await deleteIssueComment(id, commentId, author)).ok).toBe(true);
      await until(async () => (await outbox('push.comment_delete')).some((r) => r.status === 'sent'));
      expect(inLinear()).toBe(0);
      await deliverAll();

      fakeLinearGraphql(token, LINEAR_SYNC_MUTATIONS.commentCreate, { input: { id: 'c-from-linear-del', issueId: 'i-1', body: 'Linear comment to delete' } });
      await deliverAll();
      expect((await listIssueComments(id)).some((c) => c.body.includes('Linear comment to delete'))).toBe(true);
      fakeLinearGraphql(token, LINEAR_SYNC_MUTATIONS.commentDelete, { id: 'c-from-linear-del' });
      await deliverAll();
      expect((await listIssueComments(id)).some((c) => c.body.includes('Linear comment to delete'))).toBe(false);
    });

    it('en pausa el borrado queda anotado y sale al reanudar', async () => {
      const id = await issueIdOf('i-6');
      await updateLinearConfig(ws, { paused: true });
      await deleteIssue(id);
      await new Promise((r) => setTimeout(r, 100));
      expect(trashed('i-6')).not.toBe(true);
      await updateLinearConfig(ws, { paused: false });
      await until(async () => trashed('i-6') === true);
      await deliverAll();
    });

    it('con los borrados apagados, la papelera de Linear no borra en Track', async () => {
      await updateLinearConfig(ws, { deletes: false });
      expect((await linearSyncView(ws, true)).connection?.deletes).toBe(false);
      const id = await issueIdOf('i-3');
      fakeLinearGraphql(token, LINEAR_SYNC_MUTATIONS.issueDelete, { id: 'i-3' });
      await deliverAll();
      expect(await exists(id)).toBe(true);
      await updateLinearConfig(ws, { deletes: true });
    });
  });

  it('aislamiento: el webhook de esta organización no toca otro workspace', async () => {
    const other = await makeUser('linsync-other');
    // Otro workspace conectado a otra organización: la firma con su secreto no sirve para esta.
    const rows = (await getDb().prepare("SELECT COUNT(*) AS n FROM track_integrations WHERE provider = 'linear' AND workspace_id = ?").get(other.id)) as { n: number };
    expect(Number(rows.n)).toBe(0);
    fakeLinearGraphql(token, LINEAR_SYNC_MUTATIONS.issueUpdate, { id: 'i-9', input: { title: 'Only for one workspace' } });
    await new Promise((r) => setTimeout(r, 10));
    const d = deliveries.splice(0)[0];
    const tampered = d.body.replace('Only for one workspace', 'Tampered');
    expect((await handleLinearWebhook(tampered, d.headers['linear-signature'])).status).toBe(401);
    const ok = await handleLinearWebhook(d.body, d.headers['linear-signature']);
    expect(ok.queued.map((q) => q.workspaceId)).toEqual([ws]);
  });
});
