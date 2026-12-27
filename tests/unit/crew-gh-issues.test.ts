import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import { createConnection } from '@/lib/fleet/core';
import { ghIssueQuery, ghIssueTaskPrompt, ghIssueTaskTitle, parseGhIssue, parseGhIssues, prBodyFor, LIMITS } from '@/lib/crew/types';
import { createTask, getTask, openTaskPr, repoIssuePrefill, repoIssues, settleTask } from '@/lib/crew/core';
import { crewActorOf } from '@/lib/crew/http';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

/** Corredor de prueba y GitHub falso de Fleet: nada sale a internet. */
beforeEach(() => {
  vi.stubEnv('FLEET_FAKE', '1');
  vi.stubEnv('CREW_RUNNER_FAKE', '1');
});
afterEach(() => {
  vi.unstubAllEnvs();
  session.user = null;
});

async function finish(id: string) {
  for (let i = 0; i < 40; i += 1) {
    if (await settleTask(id)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('no terminó');
}

const issue = (n: number, extra: Record<string, unknown> = {}) => ({
  number: n,
  title: `  Fix   the login ${n} `,
  body: 'Steps:\r\n1. open',
  html_url: `https://github.com/acme/web/issues/${n}`,
  user: { login: 'octo' },
  labels: [{ name: 'bug' }, 'ui'],
  comments: 3,
  updated_at: '2026-12-01T00:00:00Z',
  ...extra,
});

describe('Crew desde un issue de GitHub: reglas puras', () => {
  it('lee issues de la API, saltea PRs y lo que no es de ese repo', () => {
    expect(parseGhIssue(issue(4), 'acme/web')).toEqual({
      number: 4,
      title: 'Fix the login 4',
      url: 'https://github.com/acme/web/issues/4',
      author: 'octo',
      labels: ['bug', 'ui'],
      comments: 3,
      updatedAt: '2026-12-01T00:00:00Z',
      body: 'Steps:\n1. open',
    });
    // Mayúsculas distintas en el nombre del repo: es el mismo.
    expect(parseGhIssue(issue(4), 'Acme/Web')?.number).toBe(4);
    expect(parseGhIssue(issue(5, { pull_request: { url: 'x' } }), 'acme/web')).toBeNull();
    expect(parseGhIssue(issue(6, { html_url: 'https://github.com/other/repo/issues/6' }), 'acme/web')).toBeNull();
    expect(parseGhIssue(issue(7, { html_url: 'https://evil.example/acme/web/issues/7' }), 'acme/web')).toBeNull();
    expect(parseGhIssue({ ...issue(8), number: '8' }, 'acme/web')).toBeNull();
    expect(parseGhIssue(null, 'acme/web')).toBeNull();
    // La lista de /issues y la de /search/issues, sin descripciones.
    const list = parseGhIssues([issue(1), issue(2, { pull_request: {} }), issue(3)], 'acme/web');
    expect(list.map((i) => i.number)).toEqual([1, 3]);
    expect(list[0]).not.toHaveProperty('body');
    expect(parseGhIssues({ items: [issue(9)] }, 'acme/web').map((i) => i.number)).toEqual([9]);
    expect(parseGhIssues(Array.from({ length: 50 }, (_, i) => issue(i + 1)), 'acme/web')).toHaveLength(30);
  });

  it('la búsqueda acepta un número o palabras, nunca calificadores', () => {
    expect(ghIssueQuery('')).toBeNull();
    expect(ghIssueQuery('   ')).toBeNull();
    expect(ghIssueQuery('#12')).toEqual({ number: 12 });
    expect(ghIssueQuery(' 7 ')).toEqual({ number: 7 });
    expect(ghIssueQuery('login  safari')).toEqual({ words: 'login safari' });
    expect(ghIssueQuery('repo:other/secret login is:closed')).toEqual({ words: 'login' });
    expect(ghIssueQuery('"quoted" back\\slash')).toEqual({ words: 'quoted backslash' });
    expect(ghIssueQuery('repo:x')).toBeNull();
  });

  it('título, pedido y "Fixes #n" en el PR', () => {
    const parsed = parseGhIssue(issue(12), 'acme/web')!;
    expect(ghIssueTaskTitle(parsed)).toBe('#12 Fix the login 12');
    expect(ghIssueTaskTitle({ number: 1, title: 'x'.repeat(400) })).toHaveLength(LIMITS.title);
    expect(ghIssueTaskPrompt(parsed)).toBe('GitHub issue #12: Fix the login 12\n\nSteps:\n1. open\n\nhttps://github.com/acme/web/issues/12');
    expect(ghIssueTaskPrompt({ ...parsed, body: '' })).toBe('GitHub issue #12: Fix the login 12\n\nhttps://github.com/acme/web/issues/12');
    const body = prBodyFor({ prompt: 'p', agent: 'claude-code', branch: 'crew/x', baseBranch: 'main', ghIssue: 12 });
    expect(body.endsWith('Fixes #12')).toBe(true);
    expect(prBodyFor({ prompt: 'p', agent: 'claude-code', branch: 'crew/x', baseBranch: 'main', ghIssue: null })).not.toMatch(/Fixes/);
    expect(prBodyFor({ prompt: 'p', agent: 'claude-code', branch: 'crew/x', baseBranch: 'main', closes: 'ENG-4', ghIssue: 3 })).toMatch(/Fixes ENG-4\n\nFixes #3$/);
  });
});

describe('Crew desde un issue de GitHub: servidor', () => {
  it('lista y busca issues solo de repos propios; la tarea guarda el número y el PR lo cierra', async () => {
    const w = await workspaceWithMember('crew-gh');
    const actor = crewActorOf(asOwner(w.owner));
    await createConnection(actor, { kind: 'github', token: 'fake-gh-1', repos: ['acme/web'] });

    // Los abiertos, sin el PR que también devuelve la API.
    expect((await repoIssues(actor, 'acme/web')).map((i) => i.number)).toEqual([12, 7]);
    expect((await repoIssues(actor, 'acme/web', '#7')).map((i) => i.number)).toEqual([7]);
    expect((await repoIssues(actor, 'acme/web', 'dark mode')).map((i) => i.number)).toEqual([7]);
    expect(await repoIssues(actor, 'acme/web', 'nothing-like-this')).toEqual([]);
    // Un repo que no está en tus cuentas de Fleet: ni la lista.
    await expect(repoIssues(actor, 'acme/other')).rejects.toMatchObject({ code: 'repo_not_connected' });
    // Otra persona del workspace, sin cuenta de GitHub con ese repo, tampoco.
    const member = crewActorOf(asMember(w.owner, w.member));
    await expect(repoIssues(member, 'acme/web')).rejects.toMatchObject({ code: 'repo_not_connected' });

    const prefill = await repoIssuePrefill(actor, 'acme/web', 12);
    expect(prefill).toMatchObject({ number: 12, title: '#12 Login button does nothing on Safari', url: 'https://github.com/acme/web/issues/12' });
    expect(prefill.prompt).toMatch(/^GitHub issue #12: Login button/);
    await expect(repoIssuePrefill(actor, 'acme/web', 11)).rejects.toMatchObject({ code: 'gh_issue_not_found' });
    await expect(repoIssuePrefill(actor, 'acme/web', 404)).rejects.toMatchObject({ code: 'gh_issue_not_found' });

    // Sin pedido: el del issue, con el número en el título. El número que no existe no crea nada.
    await expect(createTask(actor, { repo: 'acme/web', prompt: '', ghIssue: 99 })).rejects.toMatchObject({ code: 'gh_issue_not_found' });
    await expect(createTask(actor, { repo: 'acme/web', prompt: '' })).rejects.toMatchObject({ code: 'prompt_required' });
    const task = await createTask(actor, { repo: 'acme/web', prompt: '', ghIssue: 12 });
    expect(task).toMatchObject({ ghIssue: 12, title: '#12 Login button does nothing on Safari' });
    expect(task.prompt).toMatch(/Safari 17/);
    expect(task.branch).toMatch(/^crew\/12-login-button/);
    // Con pedido propio, el pedido manda y el issue queda vinculado.
    const own = await createTask(actor, { repo: 'acme/web', prompt: 'Only fix the Safari handler', ghIssue: 7 });
    expect(own).toMatchObject({ ghIssue: 7, prompt: 'Only fix the Safari handler' });
    const plain = await createTask(actor, { repo: 'acme/web', prompt: 'No issue here' });
    expect(plain.ghIssue).toBeNull();

    const { startTask } = await import('@/lib/crew/core');
    await startTask(task.id);
    await finish(task.id);
    const pr = await openTaskPr(actor, task.id);
    expect(pr.prNumber).toBe(101);
    expect((await getTask(actor, task.id))?.ghIssue).toBe(12);
  });

  it('la ruta pide sesión con Crew y no escribe nada en la base', async () => {
    const { GET } = await import('@/app/api/crew/issues/route');
    session.user = null;
    expect((await GET(new NextRequest('http://x/api/crew/issues?repo=acme/web'))).status).toBe(401);

    const w = await workspaceWithMember('crew-gh-route');
    const owner = asOwner(w.owner);
    await createConnection(crewActorOf(owner), { kind: 'github', token: 'fake-gh-2', repos: ['acme/web'] });
    session.user = owner;
    const list = await GET(new NextRequest('http://x/api/crew/issues?repo=acme/web&q=safari'));
    expect(list.status).toBe(200);
    expect(((await list.json()) as { issues: Array<{ number: number }> }).issues.map((i) => i.number)).toEqual([12]);
    const one = await GET(new NextRequest('http://x/api/crew/issues?repo=acme/web&number=7'));
    expect(((await one.json()) as { issue: { title: string } }).issue.title).toBe('#7 Add a dark mode toggle to settings');
    expect((await GET(new NextRequest('http://x/api/crew/issues?repo=acme/web&number=abc'))).status).toBe(404);
    const other = await GET(new NextRequest('http://x/api/crew/issues?repo=acme/other'));
    expect(other.status).toBe(400);
    expect(((await other.json()) as { error: string }).error).toBe('repo_not_connected');
  });
});
