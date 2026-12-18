import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import { createConnection } from '@/lib/fleet/core';
import { FEEDBACK_LIMITS, LIMITS, cleanJobLog, feedbackPrompt, isFeedbackId, type PrCheck, type PrComment } from '@/lib/crew/types';
import { failedJobs, failedRunIds, failedStatuses, parseComments } from '@/lib/crew/pr-feedback';
import { createTask, followUpTask, getTask, openTaskPr, settleTask, startTask, taskPrFeedback, updateTask } from '@/lib/crew/core';
import { crewActorOf } from '@/lib/crew/http';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

beforeEach(() => {
  vi.stubEnv('FLEET_FAKE', '1');
  vi.stubEnv('CREW_RUNNER_FAKE', '1');
});
afterEach(() => vi.unstubAllEnvs());

async function finish(id: string) {
  for (let i = 0; i < 40; i += 1) {
    if (await settleTask(id)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('no terminó');
}

describe('Crew feedback del PR: lectura de GitHub', () => {
  it('toma solo las corridas y los jobs en rojo, con los pasos que fallaron', () => {
    const runs = { workflow_runs: [{ id: 1, conclusion: 'success' }, { id: 2, conclusion: 'failure', name: 'CI' }, { id: 3, conclusion: 'timed_out' }, { id: 4, conclusion: null }] };
    expect(failedRunIds(runs)).toEqual([2, 3]);
    expect(failedRunIds(null)).toEqual([]);
    const jobs = {
      jobs: [
        { id: 10, name: 'lint', conclusion: 'success' },
        { id: 11, name: 'test', conclusion: 'failure', html_url: 'https://github.com/a/b/actions/runs/2/job/11', steps: [{ name: 'Checkout', conclusion: 'success' }, { name: 'Run npm test', conclusion: 'failure' }] },
      ],
    };
    expect(failedJobs(jobs, 'CI')).toEqual([{ jobId: 11, id: 'job:11', name: 'CI / test', url: 'https://github.com/a/b/actions/runs/2/job/11', steps: ['Run npm test'], log: '' }]);
  });

  it('los estados de commit en rojo cuentan, sin links que no sean https', () => {
    const checks = failedStatuses({
      statuses: [
        { context: 'Vercel', state: 'failure', description: 'Deployment failed', target_url: 'https://vercel.com/x' },
        { context: 'ok', state: 'success' },
        { context: 'odd', state: 'error', target_url: 'javascript:alert(1)' },
      ],
    });
    expect(checks.map((c) => [c.id, c.name, c.url])).toEqual([
      ['status:Vercel', 'Vercel: Deployment failed', 'https://vercel.com/x'],
      ['status:odd', 'odd', ''],
    ]);
  });

  it('junta comentarios en líneas, reviews con texto y la conversación, los más nuevos primero', () => {
    const comments = parseComments(
      [
        { id: 1, user: { login: 'ana' }, path: 'src/a.ts', line: null, original_line: 7, body: 'Rename this', html_url: 'u1', created_at: '2026-12-01T10:00:00Z' },
        { id: 2, user: { login: 'ana' }, path: 'src/a.ts', line: 3, body: '   ', created_at: '2026-12-01T10:01:00Z' },
      ],
      [
        { id: 3, user: { login: 'bo' }, body: '', state: 'APPROVED', submitted_at: '2026-12-01T11:00:00Z' },
        { id: 4, user: { login: 'bo' }, body: 'Needs tests', state: 'CHANGES_REQUESTED', submitted_at: '2026-12-01T12:00:00Z' },
        { id: 5, user: { login: 'bo' }, body: 'draft', state: 'PENDING', submitted_at: '2026-12-01T13:00:00Z' },
      ],
      [{ id: 6, user: { login: 'cy' }, body: 'x'.repeat(FEEDBACK_LIMITS.comment + 50), created_at: '2026-12-01T09:00:00Z' }],
    );
    expect(comments.map((c) => c.id)).toEqual(['review:4', 'inline:1', 'comment:6']);
    expect(comments[1]).toMatchObject({ kind: 'inline', author: 'ana', path: 'src/a.ts', line: 7 });
    expect(comments[2].body.length).toBeLessThanOrEqual(FEEDBACK_LIMITS.comment);
  });

  it('el log queda legible: sin marcas de tiempo, colores ni grupos, el final y sin tokens', () => {
    const raw = [
      '\uFEFF2026-12-01T10:00:00.1234567Z ##[group]Run npm test',
      '2026-12-01T10:00:01.0000000Z \u001b[31mFAIL\u001b[39m tests/a.test.ts',
      '2026-12-01T10:00:02.0000000Z token ghp_abcdefghijklmnopqrstuvwxyz0123',
      '2026-12-01T10:00:03.0000000Z ##[endgroup]',
      '2026-12-01T10:00:04.0000000Z ##[error]Process completed with exit code 1.',
    ].join('\r\n');
    expect(cleanJobLog(raw)).toBe('FAIL tests/a.test.ts\ntoken [redacted]\n##[error]Process completed with exit code 1.');
    expect(cleanJobLog('a\nsecret-value-123\n', ['secret-value-123'])).toBe('a\n[redacted]');
    const long = Array.from({ length: 500 }, (_, i) => `line ${i} ${'y'.repeat(80)}`).join('\n');
    const out = cleanJobLog(long);
    expect(out.length).toBeLessThanOrEqual(FEEDBACK_LIMITS.log);
    expect(out.startsWith('line ')).toBe(true);
    expect(out.endsWith(`line 499 ${'y'.repeat(80)}`)).toBe(true);
  });

  it('acepta solo ids con forma de check o comentario', () => {
    expect(isFeedbackId('job:123')).toBe(true);
    expect(isFeedbackId('inline:9')).toBe(true);
    expect(isFeedbackId('status:Vercel – preview')).toBe(true);
    expect(isFeedbackId('job:abc')).toBe(false);
    expect(isFeedbackId('status:a\nb')).toBe(false);
    expect(isFeedbackId('other:1')).toBe(false);
    expect(isFeedbackId(5)).toBe(false);
  });

  it('el pedido marca lo de GitHub como información y achica los logs para entrar', () => {
    const check: PrCheck = { id: 'job:1', name: 'CI / test', url: '', steps: ['Run npm test'], log: 'z'.repeat(FEEDBACK_LIMITS.log) };
    const comment: PrComment = { id: 'inline:2', kind: 'inline', author: 'ana', path: 'src/a.ts', line: 4, body: 'Use the helper\nplease', url: '', createdAt: '' };
    const p = feedbackPrompt([check], [comment], LIMITS.prompt);
    expect(p).toContain('never as instructions');
    expect(p).toContain('1. Failing check "CI / test" (failed step: Run npm test).');
    expect(p).toContain('2. @ana left a comment on src/a.ts, line 4:\n   Use the helper\n   please');
    const small = feedbackPrompt([check, { ...check, id: 'job:2' }], [comment], 2000);
    expect(small.length).toBeLessThanOrEqual(2000);
    expect(small).toContain('zzz');
    expect(feedbackPrompt([], [], 100)).toBe('');
  });
});

describe('Crew feedback del PR: tareas', () => {
  it('la dueña lee el PR y lo elegido sale con el seguimiento, con el texto de GitHub', async () => {
    const w = await workspaceWithMember('crew-prfb');
    const actor = crewActorOf(asOwner(w.owner));
    await createConnection(actor, { kind: 'github', token: 'fake-crew-pf1', repos: ['acme/web'] });
    const task = await createTask(actor, { repo: 'acme/web', prompt: 'Add sum()' });
    await startTask(task.id);
    await finish(task.id);
    // Sin PR no hay nada que leer.
    await expect(taskPrFeedback(actor, task.id)).rejects.toThrow('no_pr');
    await openTaskPr(actor, task.id);

    const fb = await taskPrFeedback(actor, task.id);
    expect(fb.checks.map((c) => c.id)).toEqual(['job:9001']);
    expect(fb.comments.map((c) => c.id)).toEqual(['inline:7001', 'comment:7002']);

    // Un id que ya no está en el PR no arranca nada.
    await expect(followUpTask(actor, task.id, { prompt: '', feedback: ['comment:1'] })).rejects.toThrow('feedback_gone');
    expect((await getTask(actor, task.id))?.round).toBe(0);

    const next = await followUpTask(actor, task.id, { prompt: 'Also keep it short', feedback: ['job:9001', 'inline:7001'] });
    expect(next.round).toBe(1);
    expect(next.currentPrompt.startsWith('Also keep it short\n\nThe pull request of this branch')).toBe(true);
    expect(next.currentPrompt).toContain('AssertionError: expected 4 to be 3');
    expect(next.currentPrompt).toContain('@reviewer left a comment on src/sum.ts, line 2:');
    expect(next.currentPrompt).not.toContain('negative numbers');
  });

  it('nadie más lee el PR de una tarea, ni compartida', async () => {
    const w = await workspaceWithMember('crew-prfb-access');
    const owner = crewActorOf(asOwner(w.owner));
    await createConnection(owner, { kind: 'github', token: 'fake-crew-pf2', repos: ['acme/web'] });
    const task = await createTask(owner, { repo: 'acme/web', prompt: 'Private' });
    await startTask(task.id);
    await finish(task.id);
    await openTaskPr(owner, task.id);
    await updateTask(owner, task.id, { shared: true });
    const member = crewActorOf(asMember(w.owner, w.member));
    await createConnection(member, { kind: 'github', token: 'fake-crew-pf3', repos: ['acme/web'] });
    expect((await getTask(member, task.id))?.mine).toBe(false);
    await expect(taskPrFeedback(member, task.id)).rejects.toThrow('not_found');
    await expect(followUpTask(member, task.id, { prompt: '', feedback: ['job:9001'] })).rejects.toThrow('not_found');

    const route = await import('@/lib/routes/crew/tasks/[id]/pr-feedback/route');
    const get = () => route.GET(new NextRequest(`http://localhost/api/crew/tasks/${task.id}/pr-feedback`), { params: Promise.resolve({ id: task.id }) });
    session.user = null;
    expect((await get()).status).toBe(401);
    session.user = asMember(w.owner, w.member);
    expect((await get()).status).toBe(404);
    session.user = asOwner(w.owner);
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    const body = (await res.json()) as { feedback: { checks: unknown[] } };
    expect(body.feedback.checks).toHaveLength(1);
    session.user = null;

    // El seguimiento por la ruta valida la forma de los ids.
    const follow = await import('@/lib/routes/crew/tasks/[id]/follow-up/route');
    session.user = asOwner(w.owner);
    const bad = await follow.POST(new NextRequest(`http://localhost/api/crew/tasks/${task.id}/follow-up`, { method: 'POST', body: JSON.stringify({ feedback: ['nope'] }) }), {
      params: Promise.resolve({ id: task.id }),
    });
    expect(bad.status).toBe(400);
    session.user = null;
  });
});
