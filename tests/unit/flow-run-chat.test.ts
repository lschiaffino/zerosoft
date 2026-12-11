import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { createFlow, enqueueRun, runIssueId, type FlowStepDto } from '@/lib/flow';
import { buildRunChatItems, getRunChat, listIssueRuns, runTranscript, sendRunFollowUp, type RunChatAccess } from '@/lib/flow-run-chat';
import { scopeCanRun } from '@/lib/flow-run-access';
import { makeUser } from './helpers';

/**
 * Una corrida de Flow como chat con su agente (como los Loops de Linear): lo
 * que hizo paso a paso, quién ve los datos, quién le puede escribir, y el
 * seguimiento con la IA de Flow (modelo falso).
 */

const now = '2026-12-11T10:00:00.000Z';
const later = '2026-12-11T10:00:05.000Z';

function step(p: Partial<FlowStepDto> & Pick<FlowStepDto, 'nodeId' | 'nodeType'>): FlowStepDto {
  return { id: `s-${p.nodeId}`, status: 'success', input: null, output: null, error: null, startedAt: now, finishedAt: later, ...p };
}

const run = {
  id: 'r1',
  status: 'success' as const,
  createdAt: now,
  finishedAt: later,
  error: null,
  input: { issue: { id: 'i1', identifier: 'ENG-7', title: 'Login breaks' }, ranBy: { id: 'u1', name: 'Ana' }, source: 'track' },
};

describe('buildRunChatItems', () => {
  const steps: FlowStepDto[] = [
    step({ nodeId: 't', nodeType: 'trigger.manual' }),
    step({ nodeId: 'ai', nodeType: 'ai.text', input: { prompt: 'Summarize ENG-7' }, output: { text: 'It fails on Safari.' } }),
    step({ nodeId: 'agent', nodeType: 'ai.agent', input: { message: 'Triage it' }, output: { reply: 'Set to high.', tools: ['track_update_issue'], conversationId: 'c1' } }),
    step({ nodeId: 'slack', nodeType: 'app.slack', output: { ok: true } }),
    step({ nodeId: 'ok', nodeType: 'logic.approval', status: 'waiting', output: { status: 'pending', to: ['a@b.co'], subject: 'Ship?' } }),
  ];

  it('arma el chat: inicio, lo que pidió el flow, respuestas, pasos, aprobación y fin', () => {
    const items = buildRunChatItems(run, steps, [], { dataHidden: false });
    expect(items.map((i) => i.kind)).toEqual(['start', 'prompt', 'agent', 'prompt', 'agent', 'step', 'approval', 'end']);
    const start = items[0];
    expect(start.kind === 'start' && start.by).toBe('Ana');
    expect(start.kind === 'start' && start.issue?.identifier).toBe('ENG-7');
    const agent = items[4];
    expect(agent.kind === 'agent' && agent.text).toBe('Set to high.');
    expect(agent.kind === 'agent' && agent.tools).toEqual(['track_update_issue']);
    const approval = items[6];
    expect(approval.kind === 'approval' && approval.state).toBe('pending');
    expect(approval.kind === 'approval' && approval.recipients).toBe(1);
  });

  it('sin acceso a los datos: solo estados y nombres de los pasos', () => {
    const items = buildRunChatItems(run, steps, [{ id: 'm1', role: 'person', text: 'secret', meta: '{}', created_at: later, author_id: 'u1' }], {
      dataHidden: true,
    });
    const json = JSON.stringify(items);
    for (const secret of ['ENG-7', 'Ana', 'Safari', 'Set to high', 'Triage it', 'Ship?', 'secret']) expect(json).not.toContain(secret);
    expect(items.some((i) => i.kind === 'prompt' || i.kind === 'person')).toBe(false);
    expect(items.filter((i) => i.kind === 'step' || i.kind === 'agent' || i.kind === 'approval')).toHaveLength(4);
  });

  it('el error se muestra una vez, y los pasos en seco no cuentan como respuestas', () => {
    const failed = { ...run, status: 'failed' as const, error: 'boom' };
    const withStepError = buildRunChatItems(failed, [step({ nodeId: 'h', nodeType: 'action.http', status: 'failed', error: 'http_500' })], [], { dataHidden: false });
    const end = withStepError.at(-1);
    expect(end?.kind === 'end' && end.error).toBeNull();
    const dry = buildRunChatItems(run, [step({ nodeId: 'ai', nodeType: 'ai.agent', output: { dryRun: true, skipped: true, would: {} } })], [], { dataHidden: false });
    expect(dry[1].kind === 'step' && dry[1].dry).toBe(true);
  });

  it('los mensajes de seguimiento van después del fin, en orden', () => {
    const items = buildRunChatItems(
      run,
      [],
      [
        { id: 'm1', role: 'person', text: 'Why high?', meta: '{}', created_at: later, author_id: 'u1' },
        { id: 'm2', role: 'agent', text: 'Because of Safari.', meta: '{"tools":["x"]}', created_at: later, author_id: null },
      ],
      { dataHidden: false, viewerId: 'u1' },
    );
    expect(items.map((i) => i.kind)).toEqual(['start', 'end', 'person', 'reply']);
    expect(items[2].kind === 'person' && items[2].mine).toBe(true);
    expect(items[3].kind === 'reply' && items[3].tools).toEqual(['x']);
    expect(runTranscript(items)).toContain('ENG-7');
  });
});

describe('runIssueId', () => {
  it('solo el issue de Track de una corrida real', () => {
    expect(runIssueId({ issue: { id: 'i1' }, source: 'track' })).toBe('i1');
    expect(runIssueId({ issue: { id: 'i1' }, event: { type: 'issue.updated' } })).toBe('i1');
    expect(runIssueId({ issue: { id: 'i1' }, event: { type: 'issue.updated', test: true } })).toBeNull();
    expect(runIssueId({ issue: { id: 'i1' } })).toBeNull();
    expect(runIssueId({ deal: { id: 'd1' }, event: { type: 'deal.updated' } })).toBeNull();
  });
});

describe('scopeCanRun', () => {
  it('admins corren todo; miembros, solo lo marcado para ellos', () => {
    expect(scopeCanRun('all', { member_runnable: 0 })).toBe(true);
    expect(scopeCanRun('members', { member_runnable: 1 })).toBe(true);
    expect(scopeCanRun('members', { member_runnable: 0 })).toBe(false);
    expect(scopeCanRun(null, { member_runnable: 1 })).toBe(false);
  });
});

describe('chat de una corrida (con la base)', () => {
  const prev = { fake: process.env.FLOW_AI_FAKE, rl: process.env.RATE_LIMIT_DISABLED };
  beforeEach(() => {
    process.env.FLOW_AI_FAKE = '1';
    process.env.RATE_LIMIT_DISABLED = 'true';
  });
  afterEach(() => {
    process.env.FLOW_AI_FAKE = prev.fake;
    process.env.RATE_LIMIT_DISABLED = prev.rl;
  });

  async function seed() {
    const owner = await makeUser('frc');
    const f = await createFlow(owner.id, owner.id, { name: 'Triage loop' });
    if (!f.ok) throw new Error('flow');
    const input = { issue: { id: 'iss-1', identifier: 'ENG-1', title: 'Secret title' }, source: 'track', ranBy: { id: owner.id, name: 'Owner' } };
    const runId = await enqueueRun({ id: f.flow.id, user_id: owner.id }, 'manual', input, { capturedBy: owner.id });
    if (!runId) throw new Error('run');
    await getDb()
      .prepare("UPDATE flow_runs SET status = 'success', started_at = ?, finished_at = ? WHERE id = ?")
      .run(now, later, runId);
    await getDb()
      .prepare(
        `INSERT INTO flow_steps (id, run_id, node_id, node_type, status, input, output, started_at, finished_at)
         VALUES (?, ?, 'ai', 'ai.text', 'success', ?, ?, ?, ?)`,
      )
      .run(crypto.randomUUID(), runId, JSON.stringify({ prompt: 'Summarize' }), JSON.stringify({ text: 'Secret summary' }), now, later);
    return { owner, flowId: f.flow.id, runId };
  }

  const access = (personId: string, canRun: boolean, admin = false): RunChatAccess => ({ viewer: { personId, admin }, canRun: () => canRun });

  it('quien la corrió ve todo y sigue la conversación con la IA de Flow', async () => {
    const { owner, runId } = await seed();
    const chat = await getRunChat(owner.id, runId, access(owner.id, true));
    expect(chat?.blocked).toBeNull();
    expect(chat?.mode).toBe('assistant');
    expect(JSON.stringify(chat)).toContain('Secret summary');
    const res = await sendRunFollowUp(owner.id, runId, 'What did it find?', access(owner.id, true), 'en');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const kinds = res.chat.items.map((i) => i.kind);
    expect(kinds.slice(-2)).toEqual(['person', 'reply']);
  });

  it('otra persona: sin datos y sin poder escribir', async () => {
    const { owner, runId } = await seed();
    const other = access('someone-else', true, true);
    const chat = await getRunChat(owner.id, runId, other);
    expect(chat?.blocked).toBe('data_hidden');
    expect(JSON.stringify(chat)).not.toContain('Secret');
    const res = await sendRunFollowUp(owner.id, runId, 'hi', other, 'en');
    expect(res).toEqual({ ok: false, error: 'forbidden' });
    const n = (await getDb().prepare('SELECT COUNT(*) AS n FROM flow_run_messages WHERE run_id = ?').get(runId)) as { n: number };
    expect(Number(n.n)).toBe(0);
  });

  it('quien ve los datos pero no puede correr el flow no escribe', async () => {
    const { owner, runId } = await seed();
    const chat = await getRunChat(owner.id, runId, access(owner.id, false));
    expect(chat?.blocked).toBe('not_allowed');
    expect((await sendRunFollowUp(owner.id, runId, 'hi', access(owner.id, false), 'en')).ok).toBe(false);
  });

  it('otro workspace no la encuentra', async () => {
    const { runId } = await seed();
    const stranger = await makeUser('frc-x');
    expect(await getRunChat(stranger.id, runId, access(stranger.id, true, true))).toBeNull();
  });

  it('las corridas del issue, con quién puede abrirlas', async () => {
    const { owner, runId } = await seed();
    const mine = await listIssueRuns(owner.id, 'iss-1', { personId: owner.id, admin: true });
    expect(mine.map((r) => r.id)).toContain(runId);
    expect(mine.find((r) => r.id === runId)?.canOpen).toBe(true);
    const theirs = await listIssueRuns(owner.id, 'iss-1', { personId: 'someone-else', admin: false });
    expect(theirs.find((r) => r.id === runId)?.canOpen).toBe(false);
    expect(await listIssueRuns(owner.id, 'iss-other', { personId: owner.id, admin: true })).toEqual([]);
  });
});
