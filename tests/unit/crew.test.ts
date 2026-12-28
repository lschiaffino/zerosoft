import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import { getDb } from '@/lib/db';
import { createConnection } from '@/lib/fleet/core';
import { branchFor, cleanFiles, isBranchName, isSafePath, parsePatch, redact, titleFromPrompt } from '@/lib/crew/types';
import { COLLECT_SCRIPT, FMT_SCRIPT, SETUP_SCRIPT, agentPrompt, runScript } from '@/lib/crew/runner-scripts';
import { FAKE_PATCH, runnerState } from '@/lib/crew/runner';
import { cancelTask, createTask, deleteTask, getDiff, getTask, listRepos, listTasks, openTaskPr, removePersonTasks, searchTasks, settleTask, startTask, tickCrew, updateTask } from '@/lib/crew/core';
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

/** Espera a que el corredor de prueba termine (2,5 s desde que arrancó). */
async function finish(id: string) {
  for (let i = 0; i < 40; i += 1) {
    if (await settleTask(id)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('no terminó');
}

describe('Crew: reglas puras', () => {
  it('arma la rama propia de la tarea y valida nombres de rama', () => {
    expect(branchFor('Arreglá el login: redirección', 'ab12cd34-0000')).toBe('crew/arregla-el-login-redireccion-ab12cd');
    expect(branchFor('***', 'ffeedd')).toBe('crew/ffeedd');
    expect(isBranchName('main')).toBe(true);
    expect(isBranchName('release/2026.12')).toBe(true);
    for (const bad of ['', '-x', 'a..b', 'a b', 'a/', '/a', '.hidden', 'x.lock', 'a//b', 'a;rm', '$(x)', 'a\nb']) expect(isBranchName(bad), bad).toBe(false);
    expect(titleFromPrompt('  Fix the   login\nand more')).toBe('Fix the login');
  });

  it('saca los secretos de la salida', () => {
    const out = redact('key sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAA and ghp_BBBBBBBBBBBBBBBBBBBBBBBBBB and my-secret-value!', ['my-secret-value!']);
    expect(out).not.toMatch(/sk-ant|ghp_|my-secret-value/);
    expect(redact('https://x-access-token:abc123@github.com/a/b', [])).toBe('https://x-access-token:[redacted]@github.com/a/b');
    expect(redact('short', ['abc'])).toBe('short');
  });

  it('solo acepta archivos con rutas seguras y dentro de los topes', () => {
    expect(isSafePath('src/a.ts')).toBe(true);
    for (const bad of ['../x', '/etc/passwd', '.git/config', 'a/../b', 'a//b', 'a\\b', '']) expect(isSafePath(bad), bad).toBe(false);
    const { files, dropped } = cleanFiles([
      { path: 'ok.txt', status: 'added', content: 'aGk=', mode: '100755' },
      { path: '.git/hooks/pre-push', status: 'added', content: 'aGk=' },
      { path: 'gone.txt', status: 'deleted', content: 'ignored' },
      { path: 'bad.txt', status: 'modified', content: 'not base64 !' },
      { path: 'x.txt', status: 'weird', content: '' },
    ]);
    expect(files).toEqual([
      { path: 'ok.txt', status: 'added', content: 'aGk=', mode: '100755' },
      { path: 'gone.txt', status: 'deleted', content: '', mode: '100644' },
    ]);
    expect(dropped).toBe(3);
  });

  it('parte un diff unificado con números de línea', () => {
    const [f] = parsePatch(FAKE_PATCH);
    expect(f).toMatchObject({ path: 'README.md', status: 'modified', additions: 4, deletions: 0 });
    expect(f.lines[0].kind).toBe('hunk');
    expect(f.lines.find((l) => l.kind === 'add')).toMatchObject({ newNo: 4, oldNo: null });
    const multi = parsePatch('diff --git a/a b/a\nnew file mode 100644\n--- /dev/null\n+++ b/a\n@@ -0,0 +1 @@\n+x\ndiff --git a/b b/b\ndeleted file mode 100644\nBinary files a/b and /dev/null differ\n');
    expect(multi.map((x) => [x.path, x.status, x.binary])).toEqual([
      ['a', 'added', false],
      ['b', 'deleted', true],
    ]);
  });

  it('los scripts de la VM son válidos y el pedido no se interpola en el shell', () => {
    const dir = mkdtempSync(join(tmpdir(), 'crew-'));
    for (const [name, src] of [
      ['fmt.cjs', FMT_SCRIPT],
      ['collect.cjs', COLLECT_SCRIPT],
    ] as const) {
      writeFileSync(join(dir, name), src);
      execFileSync(process.execPath, ['--check', join(dir, name)]);
    }
    for (const [name, src] of [
      ['setup.sh', SETUP_SCRIPT],
      ['run-claude.sh', runScript('claude-code')],
      ['run-codex.sh', runScript('codex')],
      ['run-gemini.sh', runScript('gemini')],
    ] as const) {
      writeFileSync(join(dir, name), src);
      execFileSync('bash', ['-n', join(dir, name)]);
    }
    expect(runScript('claude-code')).toContain('"$(cat /tmp/crew/prompt.txt)"');
    expect(agentPrompt('do $(rm -rf /)', 'crew/x')).toContain('do $(rm -rf /)');
  });

  it('collect.cjs junta los archivos cambiados contra el commit base', () => {
    const dir = mkdtempSync(join(tmpdir(), 'crew-repo-'));
    const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
    git('init', '-q');
    git('config', 'user.email', 't@t');
    git('config', 'user.name', 't');
    writeFileSync(join(dir, 'a.txt'), 'one\n');
    writeFileSync(join(dir, 'b.txt'), 'bye\n');
    git('add', '-A');
    git('commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD').trim();
    writeFileSync(join(dir, 'a.txt'), 'one\ntwo\n');
    writeFileSync(join(dir, 'c.txt'), 'new\n');
    git('rm', '-q', 'b.txt');
    const script = join(mkdtempSync(join(tmpdir(), 'crew-s-')), 'collect.cjs');
    writeFileSync(script, COLLECT_SCRIPT);
    execFileSync(process.execPath, [script, base, join(dir, 'result.json')], { cwd: dir });
    const r = JSON.parse(execFileSync('cat', [join(dir, 'result.json')], { encoding: 'utf8' })) as { files: Array<{ path: string; status: string; content: string }>; additions: number; deletions: number; patch: string };
    // result.json mismo queda afuera: se escribe después del `git add -A`.
    expect(r.files.map((f) => [f.path, f.status]).sort()).toEqual([
      ['a.txt', 'modified'],
      ['b.txt', 'deleted'],
      ['c.txt', 'added'],
    ]);
    expect(Buffer.from(r.files.find((f) => f.path === 'a.txt')!.content, 'base64').toString()).toBe('one\ntwo\n');
    expect(r.additions).toBe(2);
    expect(r.deletions).toBe(1);
    expect(parsePatch(r.patch).map((f) => f.path).sort()).toEqual(['a.txt', 'b.txt', 'c.txt']);
  });
});

describe('Crew: corredor', () => {
  it('sin claves ni VM dice qué falta, sin valores', () => {
    vi.stubEnv('CREW_RUNNER_FAKE', '');
    vi.stubEnv('CREW_ANTHROPIC_API_KEY', '');
    vi.stubEnv('CREW_OPENAI_API_KEY', '');
    vi.stubEnv('CREW_GEMINI_API_KEY', '');
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('VERCEL_OIDC_TOKEN', '');
    vi.stubEnv('VERCEL_TOKEN', '');
    expect(runnerState()).toEqual({ ready: false, fake: false, missing: ['sandbox', 'agent_key'], agents: [], workspaceKeys: [] });
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('CREW_ANTHROPIC_API_KEY', 'sk-ant-secret-value-123456');
    const s = runnerState();
    expect(s).toEqual({ ready: true, fake: false, missing: [], agents: ['claude-code'], workspaceKeys: [] });
    expect(JSON.stringify(s)).not.toContain('secret');
  });
});

describe('Crew: tareas', () => {
  it('crea, corre, guarda el diff, abre el PR y no escribe mientras corre', async () => {
    const w = await workspaceWithMember('crew-flow');
    const actor = crewActorOf(asOwner(w.owner));
    await expect(createTask(actor, { repo: 'acme/web', prompt: 'x' })).rejects.toThrow('repo_not_connected');
    await createConnection(actor, { kind: 'github', token: 'fake-crew-1', repos: ['acme/web'] });
    expect((await listRepos(actor)).repos.map((r) => r.repo)).toEqual(['acme/web']);

    const task = await createTask(actor, { repo: 'acme/web', prompt: 'Add a getting started section', title: 'Getting started' });
    expect(task).toMatchObject({ status: 'queued', baseBranch: 'main', mine: true, shared: false });
    expect(task.branch).toMatch(/^crew\/getting-started-[0-9a-f]{6}$/);
    await startTask(task.id);
    // Una segunda toma no hace nada (compare-and-set).
    await startTask(task.id);
    const running = await getTask(actor, task.id);
    expect(running?.status).toBe('running');
    const before = (await getDb().prepare('SELECT updated_at FROM crew_tasks WHERE id = ?').get(task.id)) as { updated_at: string };
    // Mientras corre, mirar no escribe.
    expect(await settleTask(task.id)).toBe(false);
    expect(((await getDb().prepare('SELECT updated_at FROM crew_tasks WHERE id = ?').get(task.id)) as { updated_at: string }).updated_at).toBe(before.updated_at);

    await finish(task.id);
    const done = await getTask(actor, task.id);
    expect(done).toMatchObject({ status: 'done', filesChanged: 1, additions: 4, error: '' });
    expect(done?.log).toContain('Agent exited with code 0');
    const diff = await getDiff(actor, task.id);
    expect(diff.files).toEqual([{ path: 'README.md', status: 'modified' }]);
    expect(diff.patch).toContain('Getting started');

    const pr = await openTaskPr(actor, task.id);
    expect(pr).toMatchObject({ prNumber: 101, prUrl: 'https://github.com/acme/web/pull/101' });
    await expect(openTaskPr(actor, task.id)).rejects.toThrow('pr_exists');
    expect((await searchTasks(actor, 'getting')).map((x) => x.href)).toEqual([`/app/crew/t/${task.id}`]);
  });

  it('una tarea que falla queda con error y sin PR; cancelar detiene una en curso', async () => {
    const w = await workspaceWithMember('crew-fail');
    const actor = crewActorOf(asOwner(w.owner));
    await createConnection(actor, { kind: 'github', token: 'fake-crew-2', repos: ['acme/web'] });
    const bad = await createTask(actor, { repo: 'acme/web', prompt: 'Break [fail]' });
    await startTask(bad.id);
    await finish(bad.id);
    expect(await getTask(actor, bad.id)).toMatchObject({ status: 'failed', error: 'agent_failed' });
    await expect(openTaskPr(actor, bad.id)).rejects.toThrow('not_done');

    const other = await createTask(actor, { repo: 'acme/web', prompt: 'Long work' });
    await startTask(other.id);
    expect((await cancelTask(actor, other.id)).status).toBe('canceled');
    await expect(cancelTask(actor, other.id)).rejects.toThrow('not_running');
    // El cron no la revive.
    await tickCrew();
    expect((await getTask(actor, other.id))?.status).toBe('canceled');
  });

  it('el cron arranca lo que quedó en cola', async () => {
    const w = await workspaceWithMember('crew-cron');
    const actor = crewActorOf(asOwner(w.owner));
    await createConnection(actor, { kind: 'github', token: 'fake-crew-3', repos: ['acme/web'] });
    const t = await createTask(actor, { repo: 'acme/web', prompt: 'Queued' });
    await getDb().prepare('UPDATE crew_tasks SET created_at = ? WHERE id = ?').run(new Date(Date.now() - 60_000).toISOString(), t.id);
    await tickCrew();
    expect((await getTask(actor, t.id))?.status).toBe('running');
  });

  it('privada para todos menos su dueña; compartida solo con quien ve el repo, en solo lectura', async () => {
    const w = await workspaceWithMember('crew-acc');
    const owner = crewActorOf(asOwner(w.owner));
    const teammate = crewActorOf(asMember(w.owner, w.member));
    const stranger = crewActorOf(asOwner(w.stranger));
    await createConnection(owner, { kind: 'github', token: 'fake-crew-4', repos: ['acme/web'] });
    const t = await createTask(owner, { repo: 'acme/web', prompt: 'Private' });

    for (const a of [teammate, stranger]) {
      expect(await getTask(a, t.id)).toBeNull();
      expect((await listTasks(a)).map((x) => x.id)).not.toContain(t.id);
      await expect(getDiff(a, t.id)).rejects.toThrow('not_found');
    }
    await updateTask(owner, t.id, { shared: true });
    // Compartida, pero sin el repo en sus cuentas: no.
    expect(await getTask(teammate, t.id)).toBeNull();
    await createConnection(teammate, { kind: 'github', token: 'fake-crew-5', repos: ['acme/web'] });
    expect(await getTask(teammate, t.id)).toMatchObject({ id: t.id, mine: false });
    expect((await listTasks(teammate)).map((x) => x.id)).toContain(t.id);
    // Otro workspace nunca, aunque tenga el repo.
    await createConnection(stranger, { kind: 'github', token: 'fake-crew-6', repos: ['acme/web'] });
    expect(await getTask(stranger, t.id)).toBeNull();
    // Solo lectura.
    await expect(updateTask(teammate, t.id, { title: 'x' })).rejects.toThrow('not_found');
    await expect(cancelTask(teammate, t.id)).rejects.toThrow('not_found');
    await expect(openTaskPr(teammate, t.id)).rejects.toThrow('not_found');
    await expect(deleteTask(teammate, t.id)).rejects.toThrow('not_found');

    // Sale del workspace: sus tareas se van con ella.
    await removePersonTasks(owner.ws, owner.person);
    expect(await getTask(owner, t.id)).toBeNull();
  });

  it('las rutas: anónimo 401, ajeno 404, dueña 200', async () => {
    const w = await workspaceWithMember('crew-route');
    const owner = crewActorOf(asOwner(w.owner));
    await createConnection(owner, { kind: 'github', token: 'fake-crew-7', repos: ['acme/web'] });
    const t = await createTask(owner, { repo: 'acme/web', prompt: 'Route' });
    const route = await import('@/lib/routes/crew/tasks/[id]/route');
    const get = () => route.GET(new NextRequest(`http://localhost/api/crew/tasks/${t.id}`), { params: Promise.resolve({ id: t.id }) });
    session.user = null;
    expect((await get()).status).toBe(401);
    session.user = asOwner(w.stranger);
    expect((await get()).status).toBe(404);
    session.user = asMember(w.owner, w.member);
    expect((await get()).status).toBe(404);
    session.user = asOwner(w.owner);
    const res = await get();
    expect(res.status).toBe(200);
    const body = JSON.stringify(await res.json());
    expect(body).not.toContain('fake-crew-7');
    expect(body).not.toContain('sandbox_name');
    session.user = null;
  });
});
