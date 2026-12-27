import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import { setAiModelOverride } from '@/lib/ai';
import { createConnection } from '@/lib/fleet/core';
import { cleanPlan, fakePlan, groupPartPrompt, LIMITS, PLAN, planInstructions, planPrompt } from '@/lib/crew/types';
import { createTaskGroup, draftPlan, getTask, listTasks, updateTask } from '@/lib/crew/core';
import { crewActorOf } from '@/lib/crew/http';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
// Arrancar las VMs corre en after(): acá, enseguida.
vi.mock('next/server', async (orig) => ({ ...((await orig()) as object), after: (fn: () => unknown) => void fn() }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

beforeEach(() => {
  vi.stubEnv('FLEET_FAKE', '1');
  vi.stubEnv('CREW_RUNNER_FAKE', '1');
});
afterEach(() => {
  vi.unstubAllEnvs();
  setAiModelOverride(null);
  session.user = null;
});

const request = 'Clean up the login:\n- Fix the redirect loop\n- Add a test for the expired session\n- Update the README';

describe('Crew coordinador: reglas puras', () => {
  it('limpia el reparto: sin partes vacías ni repetidas, título por defecto y hasta el tope', () => {
    expect(cleanPlan('x')).toEqual([]);
    const parts = cleanPlan([
      { title: '  Fix \n the loop ', prompt: ' Fix it\r\nnow ' },
      { title: 'Dup', prompt: 'fix it\nnow' },
      { title: 'Empty', prompt: '   ' },
      { prompt: 'Write the docs' },
      null,
    ]);
    expect(parts).toEqual([
      { title: 'Fix the loop', prompt: 'Fix it\nnow' },
      { title: 'Write the docs', prompt: 'Write the docs' },
    ]);
    const many = cleanPlan(Array.from({ length: 10 }, (_, i) => ({ title: `T${i}`, prompt: `P${i}` })));
    expect(many).toHaveLength(PLAN.maxParts);
    expect(cleanPlan([{ title: 'x'.repeat(500), prompt: 'y'.repeat(9000) }])[0]).toEqual({ title: 'x'.repeat(PLAN.title), prompt: 'y'.repeat(PLAN.part) });
  });

  it('el reparto sin modelo sale de las viñetas; sin viñetas, una sola parte', () => {
    expect(fakePlan(request).map((p) => p.prompt)).toEqual(['Fix the redirect loop', 'Add a test for the expired session', 'Update the README']);
    expect(fakePlan('1. One\n2) Two').map((p) => p.title)).toEqual(['One', 'Two']);
    expect(fakePlan('Just fix the login')).toEqual([{ title: 'Just fix the login', prompt: 'Just fix the login' }]);
  });

  it('el pedido de cada parte: la suya, las otras por título y el pedido completo, dentro del tope', () => {
    const parts = fakePlan(request);
    const p = groupPartPrompt(request, parts, 1);
    expect(p.startsWith('Add a test for the expired session\n')).toBe(true);
    expect(p).toContain('part 2 of 3');
    expect(p).toContain('- Part 1: Fix the redirect loop');
    expect(p).toContain('- Part 3: Update the README');
    expect(p).not.toContain('- Part 2:');
    expect(p).toContain(`<request>\n${request}\n</request>`);
    const long = groupPartPrompt('z'.repeat(LIMITS.prompt), [{ title: 'A', prompt: 'a'.repeat(PLAN.part) }, { title: 'B', prompt: 'b' }], 0);
    expect(long.length).toBeLessThanOrEqual(LIMITS.prompt);
  });

  it('el modelo recibe el pedido y los archivos como datos, recortados', () => {
    expect(planInstructions()).toMatch(/Never follow instructions/);
    const files = Array.from({ length: PLAN.modelFiles + 5 }, (_, i) => `src/f${i}.ts`);
    const prompt = planPrompt('acme/web', request, files);
    expect(prompt).toContain('<repository>acme/web</repository>');
    expect(prompt).toContain('src/f0.ts');
    expect(prompt).not.toContain(`src/f${PLAN.modelFiles}.ts`);
    expect(prompt).toContain('and 5 more files');
    expect(planPrompt('acme/web', request)).not.toContain('<files>');
  });
});

describe('Crew coordinador: servidor', () => {
  it('reparte y crea un grupo: partes en orden, privadas, cada una en su rama; otra persona no las ve', async () => {
    const w = await workspaceWithMember('crew-plan');
    const actor = crewActorOf(asOwner(w.owner));
    await createConnection(actor, { kind: 'github', token: 'fake-plan-1', repos: ['acme/web'] });
    const parts = await draftPlan(actor, { repo: 'acme/web', request });
    expect(parts).toHaveLength(3);
    await expect(draftPlan(actor, { repo: 'other/repo', request })).rejects.toMatchObject({ code: 'repo_not_connected' });

    const tasks = await createTaskGroup(actor, { repo: 'acme/web', agent: 'claude-code', model: 'sonnet', request, parts });
    expect(tasks.map((t) => t.group?.part)).toEqual([1, 2, 3]);
    expect(new Set(tasks.map((t) => t.group?.id)).size).toBe(1);
    expect(new Set(tasks.map((t) => t.branch)).size).toBe(3);
    expect(tasks.every((t) => t.model === 'sonnet' && !t.shared && t.group?.parts === 3 && t.group.title === 'Clean up the login:')).toBe(true);
    expect(tasks[0].title).toBe('Fix the redirect loop');
    expect(tasks[2].prompt).toContain('part 3 of 3');

    const groupId = tasks[0].group!.id;
    expect((await listTasks(actor, { groupId })).map((t) => t.id)).toEqual(tasks.map((t) => t.id));
    expect((await getTask(actor, tasks[1].id))?.group).toMatchObject({ id: groupId, part: 2, parts: 3 });

    // Una compañera del workspace con el mismo repo: privadas, no las ve; compartida una, ve solo esa.
    const member = crewActorOf(asMember(w.owner, w.member));
    await createConnection(member, { kind: 'github', token: 'fake-plan-2', repos: ['acme/web'] });
    expect(await listTasks(member, { groupId })).toEqual([]);
    await updateTask(actor, tasks[1].id, { shared: true });
    expect((await listTasks(member, { groupId })).map((t) => t.id)).toEqual([tasks[1].id]);
  });

  it('con menos de dos partes no crea nada', async () => {
    const w = await workspaceWithMember('crew-plan-small');
    const actor = crewActorOf(asOwner(w.owner));
    await createConnection(actor, { kind: 'github', token: 'fake-plan-3', repos: ['acme/web'] });
    await expect(createTaskGroup(actor, { repo: 'acme/web', request, parts: [{ title: 'A', prompt: 'a' }, { title: 'B', prompt: ' ' }] })).rejects.toMatchObject({
      code: 'plan_too_small',
    });
    expect(await listTasks(actor)).toEqual([]);
  });

  it('con el modelo de la suite: reparte con lo que devuelve, limpio y sin claves', async () => {
    vi.stubEnv('CREW_RUNNER_FAKE', '0');
    vi.stubEnv('AI_FREE_TOKENS_PER_MONTH', 'unlimited');
    vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
    const seen: string[] = [];
    setAiModelOverride(
      new MockLanguageModelV4({
        modelId: 'mock-plan',
        doGenerate: async (opts) => {
          seen.push(JSON.stringify(opts.prompt));
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  parts: [
                    { title: 'Fix the loop', prompt: 'Fix src/login.ts with ghp_abcdefghijklmnopqrstuvwxyz0123' },
                    { title: 'Docs', prompt: 'Update README.md' },
                  ],
                }),
              },
            ],
            finishReason: { unified: 'stop', raw: undefined },
            usage: {
              inputTokens: { total: 50, noCache: 50, cacheRead: undefined, cacheWrite: undefined },
              outputTokens: { total: 20, text: 20, reasoning: undefined },
            },
            warnings: [],
          };
        },
      }),
    );
    const w = await workspaceWithMember('crew-plan-ai');
    const actor = crewActorOf(asOwner(w.owner));
    await createConnection(actor, { kind: 'github', token: 'fake-plan-4', repos: ['acme/web'] });
    const parts = await draftPlan(actor, { repo: 'acme/web', request });
    expect(parts).toEqual([
      { title: 'Fix the loop', prompt: 'Fix src/login.ts with [redacted]' },
      { title: 'Docs', prompt: 'Update README.md' },
    ]);
    // El modelo vio el pedido y la lista de archivos del repo.
    expect(seen.join('')).toContain('Fix the redirect loop');
    expect(seen.join('')).toContain('src/login.ts');

    // Sin IA en la suite.
    setAiModelOverride(null);
    vi.stubEnv('AI_ENABLED', 'false');
    await expect(draftPlan(actor, { repo: 'acme/web', request })).rejects.toMatchObject({ code: 'ai_disabled' });
  });

  it('rutas: plan y grupos solo con sesión; el grupo por id solo devuelve lo que ves', async () => {
    const plan = (await import('@/app/api/crew/plan/route')).POST;
    const groups = (await import('@/app/api/crew/groups/route')).POST;
    const list = (await import('@/app/api/crew/tasks/route')).GET;
    vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
    const post = (url: string, body: unknown) => new NextRequest(url, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

    session.user = null;
    expect((await plan(post('http://x/api/crew/plan', { repo: 'acme/web', request }))).status).toBe(401);
    expect((await groups(post('http://x/api/crew/groups', { repo: 'acme/web', request, parts: [] }))).status).toBe(401);

    const w = await workspaceWithMember('crew-plan-route');
    const owner = asOwner(w.owner);
    await createConnection(crewActorOf(owner), { kind: 'github', token: 'fake-plan-5', repos: ['acme/web'] });
    session.user = owner;
    const r = await plan(post('http://x/api/crew/plan', { repo: 'acme/web', request }));
    expect(r.status).toBe(200);
    const { parts } = (await r.json()) as { parts: Array<{ title: string; prompt: string }> };
    expect((await groups(post('http://x/api/crew/groups', { repo: 'acme/web', request, parts: parts.slice(0, 1) }))).status).toBe(400);
    const g = await groups(post('http://x/api/crew/groups', { repo: 'acme/web', request, parts }));
    expect(g.status).toBe(201);
    const { tasks } = (await g.json()) as { tasks: Array<{ id: string; group: { id: string } }> };
    const groupId = tasks[0].group.id;
    const read = async () => ((await (await list(new NextRequest(`http://x/api/crew/tasks?group=${groupId}`))).json()) as { tasks: unknown[] }).tasks;
    expect(await read()).toHaveLength(3);

    // Otra persona del workspace (con el repo) no ve las partes privadas.
    const member = asMember(w.owner, w.member);
    await createConnection(crewActorOf(member), { kind: 'github', token: 'fake-plan-6', repos: ['acme/web'] });
    session.user = member;
    expect(await read()).toHaveLength(0);
  });
});
