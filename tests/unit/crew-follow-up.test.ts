import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import { getDb } from '@/lib/db';
import { createConnection } from '@/lib/fleet/core';
import { canFollowUp, canPushPr, LIMITS, parsePatch, parseTurns } from '@/lib/crew/types';
import { RESTORE_SCRIPT, agentPrompt, runScript } from '@/lib/crew/runner-scripts';
import { FAKE_PATCH, fakePatch } from '@/lib/crew/runner';
import { cancelTask, createTask, followUpTask, getDiff, getTask, openTaskPr, settleTask, startTask, updateTask } from '@/lib/crew/core';
import { crewActorOf } from '@/lib/crew/http';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

/** Corredor de prueba (sin VM ni modelo) y GitHub falso de Fleet: nada sale a internet. */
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

function restoreIn(dir: string, files: unknown[]): string {
  const script = join(mkdtempSync(join(tmpdir(), 'crew-r-')), 'restore.cjs');
  writeFileSync(script, RESTORE_SCRIPT);
  const json = join(mkdtempSync(join(tmpdir(), 'crew-j-')), 'restore.json');
  writeFileSync(json, JSON.stringify(files));
  return execFileSync(process.execPath, [script, json], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

const b64 = (s: string) => Buffer.from(s).toString('base64');

describe('Crew seguimientos: reglas puras', () => {
  it('lee las rondas guardadas y descarta lo que no tiene forma', () => {
    expect(parseTurns('not json')).toEqual([]);
    expect(parseTurns('{"a":1}')).toEqual([]);
    const turns = parseTurns(JSON.stringify([{ prompt: 'one', status: 'done', log: 'x'.repeat(LIMITS.turnLog + 50), startedAt: 's', finishedAt: 'f' }, { nope: true }, { prompt: 'two', status: 'running' }]));
    expect(turns).toHaveLength(2);
    expect(turns[0]).toMatchObject({ prompt: 'one', status: 'done', error: '', startedAt: 's', finishedAt: 'f' });
    expect(turns[0].log).toHaveLength(LIMITS.turnLog);
    // Una ronda guardada nunca está en curso.
    expect(turns[1]).toMatchObject({ prompt: 'two', status: 'failed', log: '' });
  });

  it('solo la dueña sigue una tarea terminada, y sube al PR solo lo que falta', () => {
    expect(canFollowUp({ mine: true, status: 'done', round: 0 })).toBe(true);
    expect(canFollowUp({ mine: true, status: 'failed', round: 3 })).toBe(true);
    expect(canFollowUp({ mine: true, status: 'running', round: 0 })).toBe(false);
    expect(canFollowUp({ mine: false, status: 'done', round: 0 })).toBe(false);
    expect(canFollowUp({ mine: true, status: 'done', round: LIMITS.followUps })).toBe(false);
    const base = { mine: true, status: 'done' as const, prUrl: 'https://github.com/a/b/pull/1', filesChanged: 1 };
    expect(canPushPr({ ...base, round: 1, prRound: 0 })).toBe(true);
    expect(canPushPr({ ...base, round: 1, prRound: 1 })).toBe(false);
    expect(canPushPr({ ...base, prUrl: '', round: 1, prRound: 0 })).toBe(false);
    expect(canPushPr({ ...base, status: 'failed', round: 1, prRound: 0 })).toBe(false);
    expect(canPushPr({ ...base, mine: false, round: 1, prRound: 0 })).toBe(false);
  });

  it('el pedido de un seguimiento lleva los anteriores y avisa que el árbol ya tiene los cambios', () => {
    expect(agentPrompt('Do it', 'crew/x')).not.toContain('follow-up');
    const p = agentPrompt('Add tests', 'crew/x', ['First line\nsecond line', 'y'.repeat(3000)]);
    expect(p).toContain('Earlier requests, oldest first:\n1. First line\n   second line\n2. ');
    expect(p).toContain('git diff');
    expect(p.endsWith('Follow-up request:\nAdd tests')).toBe(true);
    // Cada pedido anterior va recortado.
    expect(p).not.toContain('y'.repeat(2001));
    // run.sh restaura antes del agente y sale con 91 si no puede.
    const run = runScript('claude-code');
    expect(run.indexOf('restore.cjs')).toBeGreaterThan(-1);
    expect(run.indexOf('restore.cjs')).toBeLessThan(run.indexOf('claude -p'));
    expect(run).toContain('exit 91');
  });

  it('restore.cjs pone los archivos, borra los borrados y no sale del repo', () => {
    const dir = mkdtempSync(join(tmpdir(), 'crew-restore-'));
    writeFileSync(join(dir, 'gone.txt'), 'bye\n');
    const out = restoreIn(dir, [
      { path: 'src/new/a.txt', status: 'added', content: b64('hello\n'), mode: '100644' },
      { path: 'run.sh', status: 'modified', content: b64('#!/bin/sh\n'), mode: '100755' },
      { path: 'gone.txt', status: 'deleted', content: '', mode: '100644' },
    ]);
    expect(out).toContain('Restored 3 changed files');
    expect(readFileSync(join(dir, 'src/new/a.txt'), 'utf8')).toBe('hello\n');
    expect(statSync(join(dir, 'run.sh')).mode & 0o111).not.toBe(0);
    expect(existsSync(join(dir, 'gone.txt'))).toBe(false);

    for (const path of ['../escape.txt', '/etc/x', '.git/config', 'a//b']) {
      expect(() => restoreIn(dir, [{ path, status: 'added', content: b64('x'), mode: '100644' }])).toThrow();
    }
    // Un directorio que es un link simbólico afuera del repo tampoco.
    const outside = mkdtempSync(join(tmpdir(), 'crew-out-'));
    symlinkSync(outside, join(dir, 'link'));
    expect(() => restoreIn(dir, [{ path: 'link/x.txt', status: 'added', content: b64('x'), mode: '100644' }])).toThrow();
    expect(existsSync(join(outside, 'x.txt'))).toBe(false);
    mkdirSync(join(dir, 'ok'));
    expect(restoreIn(dir, [{ path: 'ok/x.txt', status: 'added', content: b64('x'), mode: '100644' }])).toContain('Restored 1 changed file ');
  });

  it('el corredor de prueba suma una línea por seguimiento', () => {
    expect(fakePatch(0)).toBe(FAKE_PATCH);
    const [f] = parsePatch(fakePatch(2));
    expect(f.additions).toBe(8);
    expect(f.lines.filter((l) => l.kind === 'add').map((l) => l.text)).toContain('Follow-up 2.');
  });
});

describe('Crew seguimientos: tareas', () => {
  it('sigue en la misma rama con los cambios previos, guarda las rondas y sube al mismo PR', async () => {
    const w = await workspaceWithMember('crew-follow');
    const actor = crewActorOf(asOwner(w.owner));
    await createConnection(actor, { kind: 'github', token: 'fake-crew-f1', repos: ['acme/web'] });
    const task = await createTask(actor, { repo: 'acme/web', prompt: 'Add a getting started section', title: 'Docs' });
    await startTask(task.id);
    // Mientras corre no se le puede mandar un seguimiento.
    await expect(followUpTask(actor, task.id, { prompt: 'more' })).rejects.toThrow('still_running');
    await finish(task.id);
    const pr = await openTaskPr(actor, task.id);
    expect(pr).toMatchObject({ prNumber: 101, round: 0, prRound: 0 });

    await expect(followUpTask(actor, task.id, { prompt: '   ' })).rejects.toThrow('prompt_required');
    const next = await followUpTask(actor, task.id, { prompt: 'Also mention the tests' });
    expect(next).toMatchObject({ status: 'queued', round: 1, currentPrompt: 'Also mention the tests', prompt: 'Add a getting started section', branch: task.branch, log: '', error: '' });
    expect(next.turns).toHaveLength(1);
    expect(next.turns[0]).toMatchObject({ prompt: 'Add a getting started section', status: 'done', error: '' });
    expect(next.turns[0].log).toContain('Agent exited with code 0');
    // Dos clics no arrancan dos rondas.
    await expect(followUpTask(actor, task.id, { prompt: 'again' })).rejects.toThrow('still_running');

    await startTask(task.id);
    await finish(task.id);
    const done = await getTask(actor, task.id);
    expect(done).toMatchObject({ status: 'done', round: 1, additions: 6, filesChanged: 1, branch: task.branch });
    expect(done?.log).toContain('Restored 1 changed file');
    expect((await getDiff(actor, task.id)).patch).toContain('Follow-up 1.');
    expect(canPushPr(done!)).toBe(true);

    // El PR ya existe: los cambios nuevos suben como otro commit a la misma rama.
    const pushed = await openTaskPr(actor, task.id);
    expect(pushed).toMatchObject({ prNumber: 101, round: 1, prRound: 1 });
    const row = (await getDb().prepare('SELECT pr_sha FROM crew_tasks WHERE id = ?').get(task.id)) as { pr_sha: string };
    expect(row.pr_sha).toBe('b'.repeat(40));
    await expect(openTaskPr(actor, task.id)).rejects.toThrow('pr_exists');
  });

  it('una ronda que falla o se cancela se puede seguir; el tope de seguimientos corta', async () => {
    const w = await workspaceWithMember('crew-follow-fail');
    const actor = crewActorOf(asOwner(w.owner));
    await createConnection(actor, { kind: 'github', token: 'fake-crew-f2', repos: ['acme/web'] });
    const task = await createTask(actor, { repo: 'acme/web', prompt: 'Start' });
    await startTask(task.id);
    await finish(task.id);
    await followUpTask(actor, task.id, { prompt: 'Break it [fail]' });
    await startTask(task.id);
    await finish(task.id);
    const failed = await getTask(actor, task.id);
    expect(failed).toMatchObject({ status: 'failed', error: 'agent_failed', round: 1 });
    await expect(openTaskPr(actor, task.id)).rejects.toThrow('not_done');

    const again = await followUpTask(actor, task.id, { prompt: 'Try again' });
    expect(again.turns.map((x) => [x.prompt, x.status, x.error])).toEqual([
      ['Start', 'done', ''],
      ['Break it [fail]', 'failed', 'agent_failed'],
    ]);
    await startTask(task.id);
    expect((await cancelTask(actor, task.id)).status).toBe('canceled');
    expect((await followUpTask(actor, task.id, { prompt: 'Once more' })).round).toBe(3);
    await cancelTask(actor, task.id);

    await getDb().prepare('UPDATE crew_tasks SET round = ? WHERE id = ?').run(LIMITS.followUps, task.id);
    await expect(followUpTask(actor, task.id, { prompt: 'Too many' })).rejects.toThrow('too_many_follow_ups');
  });

  it('nadie más le manda seguimientos, ni compartida', async () => {
    const w = await workspaceWithMember('crew-follow-access');
    const owner = crewActorOf(asOwner(w.owner));
    await createConnection(owner, { kind: 'github', token: 'fake-crew-f3', repos: ['acme/web'] });
    const task = await createTask(owner, { repo: 'acme/web', prompt: 'Private' });
    await startTask(task.id);
    await finish(task.id);
    await updateTask(owner, task.id, { shared: true });
    const member = crewActorOf(asMember(w.owner, w.member));
    await createConnection(member, { kind: 'github', token: 'fake-crew-f4', repos: ['acme/web'] });
    // La ve (compartida y con el repo), pero no la sigue.
    expect((await getTask(member, task.id))?.mine).toBe(false);
    await expect(followUpTask(member, task.id, { prompt: 'hijack' })).rejects.toThrow('not_found');
    await expect(followUpTask(crewActorOf(asOwner(w.stranger)), task.id, { prompt: 'hijack' })).rejects.toThrow('not_found');

    const route = await import('@/lib/routes/crew/tasks/[id]/follow-up/route');
    const post = () =>
      route.POST(new NextRequest(`http://localhost/api/crew/tasks/${task.id}/follow-up`, { method: 'POST', body: JSON.stringify({ prompt: 'x' }) }), {
        params: Promise.resolve({ id: task.id }),
      });
    session.user = null;
    expect((await post()).status).toBe(401);
    session.user = asOwner(w.stranger);
    expect((await post()).status).toBe(404);
    session.user = asMember(w.owner, w.member);
    expect((await post()).status).toBe(404);
    session.user = null;
    expect((await getTask(owner, task.id))?.round).toBe(0);
  });
});
