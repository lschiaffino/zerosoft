/**
 * Track: automatizaciones de GitHub como Linear. "PR aprobado" (listo para
 * mergear) mueve los issues que el PR cierra cuando alguien con acceso aprueba,
 * y las reglas por rama destino (staging, release/*) reemplazan a las del team
 * para los PRs a esa rama. Datos inventados.
 */
import { describe, expect, it, vi } from 'vitest';
import { createTeam } from '@/lib/teams';
import { createIssue, createProject, createStatus, getIssue, listStatuses } from '@/lib/track-data';
import {
  branchMatches,
  handleGithubAppWebhook,
  listGithubRules,
  MAX_BRANCH_RULES,
  plannedStatus,
  saveGithubConfig,
  saveGithubInstallation,
  saveGithubRules,
  signGithubPayload,
  targetsForBranch,
  type GithubProjectRules,
} from '@/lib/track-github';
import { makeUser } from './helpers';

vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => null,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: () => true,
}));

describe('branchMatches', () => {
  it('exacto, con * y sin regex', () => {
    expect(branchMatches('staging', 'staging')).toBe(true);
    expect(branchMatches('staging', 'staging-2')).toBe(false);
    expect(branchMatches('refs/heads/main', 'main')).toBe(true);
    expect(branchMatches('release/*', 'release/1.2')).toBe(true);
    expect(branchMatches('release/*', 'release/')).toBe(true);
    expect(branchMatches('release/*', 'hotfix/1.2')).toBe(false);
    expect(branchMatches('*-qa', 'web-qa')).toBe(true);
    expect(branchMatches('*-qa', 'web-qa-2')).toBe(false);
    expect(branchMatches('rel*/*-rc', 'release/2-rc')).toBe(true);
    expect(branchMatches('rel*/*-rc', 'release-rc')).toBe(false);
    expect(branchMatches('a*a', 'a')).toBe(false);
    expect(branchMatches('*', 'anything/at-all')).toBe(true);
    // Caracteres de regex son literales.
    expect(branchMatches('v1.0', 'v1x0')).toBe(false);
    expect(branchMatches('(a+)+$', '(a+)+$')).toBe(true);
  });
});

describe('targetsForBranch y plannedStatus', () => {
  const base: GithubProjectRules = {
    projectId: 'p',
    onDraft: null,
    onOpen: 'prog',
    onReview: 'rev',
    onApproved: 'ready',
    onMerge: 'done',
    syncRepo: null,
    branchRules: [
      { pattern: 'staging', onDraft: null, onOpen: null, onReview: null, onApproved: null, onMerge: 'qa' },
      { pattern: 'release/*', onDraft: null, onOpen: 'prog', onReview: null, onApproved: null, onMerge: 'released' },
    ],
  };
  const statuses = [
    { id: 'todo', category: 'todo' as const },
    { id: 'prog', category: 'in_progress' as const },
    { id: 'rev', category: 'in_progress' as const },
    { id: 'ready', category: 'in_progress' as const },
    { id: 'qa', category: 'in_progress' as const },
    { id: 'released', category: 'done' as const },
    { id: 'done', category: 'done' as const },
  ];

  it('la primera regla de rama que coincide reemplaza a las del team', () => {
    expect(targetsForBranch(base, 'staging').onMerge).toBe('qa');
    expect(targetsForBranch(base, 'staging').onOpen).toBeNull();
    expect(targetsForBranch(base, 'release/3').onMerge).toBe('released');
    expect(targetsForBranch(base, 'main')).toBe(base);
    expect(targetsForBranch(base, null)).toBe(base);
  });

  it('aprobado mueve a listo para mergear y nunca retrocede', () => {
    expect(plannedStatus({ statusId: 'rev', category: 'in_progress' }, 'pr_approved', base, statuses)).toBe('ready');
    expect(plannedStatus({ statusId: 'done', category: 'done' }, 'pr_approved', base, statuses)).toBeNull();
    expect(plannedStatus({ statusId: 'todo', category: 'todo' }, 'pr_merged', targetsForBranch(base, 'staging'), statuses)).toBe('qa');
    // Un PR a staging que se abre no mueve (la regla de la rama no tiene status para abrir).
    expect(plannedStatus({ statusId: 'todo', category: 'todo' }, 'pr_opened', targetsForBranch(base, 'staging'), statuses)).toBeNull();
  });
});

async function workspace() {
  const owner = await makeUser('gbr-own');
  const team = await createTeam(owner.id, 'Acme');
  const project = await createProject(owner.id, team.id, { name: 'Web', slug: `b${crypto.randomUUID().slice(0, 5)}` });
  return { owner, team, project };
}

describe('saveGithubRules: reglas de rama', () => {
  it('valida patrón, repetidos, tope y que los status sean del team', async () => {
    const w = await workspace();
    const other = await workspace();
    const statuses = await listStatuses(w.project.id);
    const done = statuses.find((s) => s.category === 'done')!;
    const foreign = (await listStatuses(other.project.id)).find((s) => s.category === 'done')!;
    const none = { onDraft: null, onOpen: null, onReview: null, onMerge: null, syncRepo: null };
    expect(await saveGithubRules(w.project.id, { ...none, branchRules: [{ pattern: '  ' }] })).toBe('invalid_branch');
    expect(await saveGithubRules(w.project.id, { ...none, branchRules: [{ pattern: 'a b' }] })).toBe('invalid_branch');
    expect(await saveGithubRules(w.project.id, { ...none, branchRules: [{ pattern: 'x' }, { pattern: 'refs/heads/x' }] })).toBe('invalid_branch');
    const many = Array.from({ length: MAX_BRANCH_RULES + 1 }, (_, i) => ({ pattern: `b${i}` }));
    expect(await saveGithubRules(w.project.id, { ...none, branchRules: many })).toBe('invalid_branch');
    expect(await saveGithubRules(w.project.id, { ...none, branchRules: [{ pattern: 'staging', onMerge: foreign.id }] })).toBe('invalid_status');
    expect(await saveGithubRules(w.project.id, { ...none, onApproved: foreign.id })).toBe('invalid_status');
    expect(
      await saveGithubRules(w.project.id, { ...none, onApproved: done.id, branchRules: [{ pattern: ' refs/heads/staging ', onMerge: done.id }] }),
    ).toBe('ok');
    const saved = (await listGithubRules(w.team.id)).find((r) => r.projectId === w.project.id)!;
    expect(saved.onApproved).toBe(done.id);
    expect(saved.branchRules).toEqual([{ pattern: 'staging', onDraft: null, onOpen: null, onReview: null, onApproved: null, onMerge: done.id }]);
    // Guardar sin reglas de rama las borra.
    expect(await saveGithubRules(w.project.id, none)).toBe('ok');
    expect((await listGithubRules(w.team.id)).find((r) => r.projectId === w.project.id)!.branchRules).toEqual([]);
  });
});

describe('Webhook: aprobado y rama destino', () => {
  it('aprobar mueve lo que el PR cierra; mergear a staging va a QA y a main a Done', async () => {
    const w = await workspace();
    const secret = 'gbr-secret';
    const installation = 900000 + Math.floor(Math.random() * 99999);
    await saveGithubConfig(w.team.id, w.owner.id, { repos: ['acme/web'], onPrOpen: 'in_progress', onPrMerge: 'done' });
    await saveGithubInstallation(w.team.id, w.owner.id, installation, 'acme');
    const statuses = await listStatuses(w.project.id);
    const progress = statuses.find((s) => s.category === 'in_progress')!;
    const done = statuses.find((s) => s.category === 'done')!;
    const ready = await createStatus(w.project.id, { name: 'Ready to merge', color: '#888888', category: 'in_progress' });
    const qa = await createStatus(w.project.id, { name: 'In QA', color: '#888888', category: 'in_progress' });
    expect(
      await saveGithubRules(w.project.id, {
        onDraft: null,
        onOpen: progress.id,
        onReview: null,
        onApproved: ready.id,
        onMerge: done.id,
        syncRepo: null,
        branchRules: [{ pattern: 'staging', onMerge: qa.id }],
      }),
    ).toBe('ok');

    const a = await createIssue(w.project.id, w.owner.id, { title: 'A' }, { source: 'app' });
    const b = await createIssue(w.project.id, w.owner.id, { title: 'B' }, { source: 'app' });
    const c = await createIssue(w.project.id, w.owner.id, { title: 'C' }, { source: 'app' });
    const send = (event: string, payload: Record<string, unknown>) => {
      const raw = JSON.stringify({ installation: { id: installation }, repository: { full_name: 'acme/web' }, ...payload });
      return handleGithubAppWebhook(secret, event, raw, signGithubPayload(secret, raw));
    };
    const pr = (number: number, title: string, body: string, baseRef: string, action: string, extra: Record<string, unknown> = {}) => ({
      action,
      pull_request: {
        number,
        html_url: `https://github.com/acme/web/pull/${number}`,
        title,
        body,
        head: { ref: `feat-${number}`, sha: `sha${number}` },
        base: { ref: baseRef },
        user: { login: 'ana' },
        author_association: 'MEMBER',
        state: 'open',
        ...extra,
      },
    });
    const review = (number: number, association: string, state = 'approved') => ({
      action: 'submitted',
      review: { state, user: { login: 'bob' }, author_association: association },
      pull_request: { number, base: { ref: 'main' } },
    });

    // PR #1 a main: cierra A y menciona B con "ref".
    await send('pull_request', pr(1, `${a.identifier} checkout`, `ref ${b.identifier}`, 'main', 'opened'));
    expect((await getIssue(a.id))?.status_id).toBe(progress.id);
    // Una aprobación de alguien sin acceso no mueve; un comentario tampoco.
    await send('pull_request_review', review(1, 'NONE'));
    await send('pull_request_review', review(1, 'MEMBER', 'commented'));
    expect((await getIssue(a.id))?.status_id).toBe(progress.id);
    // Aprobada por alguien con acceso: A pasa a listo para mergear; B ("ref") no se mueve.
    const approved = await send('pull_request_review', review(1, 'MEMBER'));
    expect(approved.body.moved).toBe(1);
    expect((await getIssue(a.id))?.status_id).toBe(ready.id);
    expect((await getIssue(b.id))?.status_id).not.toBe(ready.id);
    // Merge a main: Done (regla del team).
    await send('pull_request', pr(1, `${a.identifier} checkout`, `ref ${b.identifier}`, 'main', 'closed', { merged: true, state: 'closed' }));
    expect((await getIssue(a.id))?.status_id).toBe(done.id);
    // Una aprobación tardía de un PR ya mergeado no lo saca de Done.
    await send('pull_request_review', review(1, 'MEMBER'));
    expect((await getIssue(a.id))?.status_id).toBe(done.id);

    // PR #2 a staging: abrir no mueve (la regla de staging no tiene status para abrir); mergear va a QA.
    await send('pull_request', pr(2, `${c.identifier} search`, '', 'staging', 'opened'));
    expect((await getIssue(c.id))?.status_category).not.toBe('in_progress');
    await send('pull_request', pr(2, `${c.identifier} search`, '', 'staging', 'closed', { merged: true, state: 'closed' }));
    expect((await getIssue(c.id))?.status_id).toBe(qa.id);
    // Después, el PR de staging a main lo cierra.
    await send('pull_request', pr(3, `${c.identifier} to main`, '', 'main', 'closed', { merged: true, state: 'closed' }));
    expect((await getIssue(c.id))?.status_id).toBe(done.id);
  });
});
