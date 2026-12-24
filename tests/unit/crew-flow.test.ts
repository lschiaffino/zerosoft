import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { createConnection } from '@/lib/fleet/core';
import { getTask, settleTask } from '@/lib/crew/core';
import { crewActorOf } from '@/lib/crew/http';
import { crewFlowInput, crewTaskFlowNode } from '@/lib/crew/flow';
import { CREW_FLOW_ERRORS } from '@/lib/crew/types';
import { StepError } from '@/lib/flow-errors';
import { NODE_DEFS, runsInDryRun } from '@/lib/flow-schema';
import { nodeApp, stepErrorInfo } from '@/components/flow/flow-ui';
import en from '@/messages/en/flow.json';
import es from '@/messages/es/flow.json';
import pt from '@/messages/pt/flow.json';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

/** Corredor de prueba y GitHub falso de Fleet: nada sale a internet. Crew está en Próximamente: se abre como en los e2e. */
beforeEach(() => {
  vi.stubEnv('FLEET_FAKE', '1');
  vi.stubEnv('CREW_RUNNER_FAKE', '1');
  vi.stubEnv('E2E_COMING_SOON_OPEN', '1');
});
afterEach(() => vi.unstubAllEnvs());

async function stepCode(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (err) {
    if (err instanceof StepError) return err.code;
    throw err;
  }
  return 'ok';
}

/** Espera a que el arranque en segundo plano tome la tarea y la deja terminar (no queda nada corriendo después del test). */
async function settle(id: string) {
  for (let i = 0; i < 60; i += 1) {
    const row = (await getDb().prepare('SELECT status FROM crew_tasks WHERE id = ?').get(id)) as { status: string } | undefined;
    if (row && ['done', 'failed', 'canceled'].includes(row.status)) return row.status;
    if (row?.status === 'running') await settleTask(id);
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('no terminó');
}

describe('Crew desde Flow: la config del nodo', () => {
  it('resuelve las variables y elige el modelo del agente', () => {
    const tctx = { trigger: { repo: 'acme/web', issue: '#12' } };
    expect(
      crewFlowInput({ repo: '{{trigger.repo}}', prompt: ' Update deps ', title: '', agent: 'codex', codexEffort: 'high', claudeModel: 'opus', githubIssue: '{{trigger.issue}}' }, tctx),
    ).toEqual({ repo: 'acme/web', baseBranch: '', title: '', prompt: 'Update deps', agent: 'codex', model: 'high', githubIssue: 12 });
    // "El del agente" y un agente desconocido (cae en Claude Code).
    expect(crewFlowInput({ repo: 'acme/web', prompt: 'x', agent: 'claude-code', claudeModel: 'agent_default' }, {}).model).toBe('');
    expect(crewFlowInput({ repo: 'acme/web', prompt: 'x', agent: 'nope', claudeModel: 'haiku' }, {})).toMatchObject({ agent: 'claude-code', model: 'haiku' });
    expect(crewFlowInput({ repo: 'acme/web', prompt: 'x', agent: 'gemini', geminiModel: 'flash-lite' }, {}).model).toBe('flash-lite');
  });

  it('rechaza lo que no sirve antes de tocar nada', () => {
    const code = (cfg: Record<string, unknown>) => {
      try {
        crewFlowInput(cfg, {});
        return 'ok';
      } catch (err) {
        return (err as StepError).code;
      }
    };
    expect(code({ prompt: 'x' })).toBe('missing_repo');
    expect(code({ repo: 'acme/web' })).toBe('missing_prompt');
    // Sin pedido pero con issue: el pedido es el issue.
    expect(code({ repo: 'acme/web', githubIssue: '7' })).toBe('ok');
    expect(code({ repo: 'acme/web', githubIssue: 'abc' })).toBe('crew_gh_issue_not_found');
    expect(code({ repo: 'acme/web', githubIssue: '0' })).toBe('crew_gh_issue_not_found');
    // Un modelo de otro agente nunca llega a la VM.
    expect(code({ repo: 'acme/web', prompt: 'x', agent: 'claude-code', claudeModel: 'high' })).toBe('crew_model_not_available');
    expect(code({ repo: 'acme/web', prompt: 'x', agent: 'codex', codexEffort: '--yolo' })).toBe('crew_model_not_available');
  });

  it('es un nodo de Crew que no corre en una corrida en seco y tiene textos en los tres idiomas', () => {
    expect(NODE_DEFS['app.crew_task'].category).toBe('app');
    expect(nodeApp('app.crew_task')).toBe('crew');
    expect(runsInDryRun({ type: 'app.crew_task', config: {} })).toBe(false);
    for (const m of [en, es, pt]) {
      const node = (m.nodes as unknown as Record<string, { title: string; fields: Record<string, string> }>).app_crew_task;
      expect(node.title).toBeTruthy();
      for (const f of NODE_DEFS['app.crew_task'].fields) expect(node.fields[f.key], f.key).toBeTruthy();
      for (const f of NODE_DEFS['app.crew_task'].fields)
        for (const o of 'options' in f ? (f.options ?? []) : []) expect((m.options as Record<string, string>)[o], o).toBeTruthy();
      for (const c of [...CREW_FLOW_ERRORS, 'crew_failed']) expect((m.stepErrors as Record<string, string>)[c], c).toBeTruthy();
    }
    expect(stepErrorInfo('crew_repo_not_connected')).toMatchObject({ key: 'crew_repo_not_connected', inEditor: true });
    expect(stepErrorInfo('crew_too_many_active')).toMatchObject({ key: 'crew_too_many_active', inEditor: false });
    expect(stepErrorInfo('crew_clone_failed')).toMatchObject({ key: 'crew_failed', values: { code: 'clone_failed' } });
  });
});

describe('Crew desde Flow: el paso', () => {
  it('crea una tarea privada de quien editó el flow, con su repo, y la arranca', async () => {
    const w = await workspaceWithMember('crew-flow');
    const member = crewActorOf(asMember(w.owner, w.member));
    await createConnection(member, { kind: 'github', token: 'fake-gh-flow-1', repos: ['acme/web'] });
    const out = await crewTaskFlowNode(w.owner.id, w.member.id, { repo: 'acme/web', title: 'Nightly deps', prompt: 'Bump the {{trigger.dep}} version', agent: 'claude-code', claudeModel: 'sonnet' }, { trigger: { dep: 'react' } });
    expect(out.task).toMatchObject({ title: 'Nightly deps', repo: 'acme/web', agent: 'claude-code', model: 'sonnet', baseBranch: 'main', url: `/app/crew/t/${out.task.id}` });
    expect(out.task.branch).toMatch(/^crew\//);
    // La salida no lleva el pedido (puede tener datos del disparador) ni tokens.
    expect(JSON.stringify(out)).not.toContain('Bump');
    expect(JSON.stringify(out)).not.toContain('fake-gh');
    expect(await settle(out.task.id)).toBe('done');
    const task = await getTask(member, out.task.id);
    expect(task).toMatchObject({ prompt: 'Bump the react version', mine: true, shared: false });
    // Privada: la dueña del workspace no la ve.
    expect(await getTask(crewActorOf(asOwner(w.owner)), out.task.id)).toBeNull();
  });

  it('nunca usa repos de otra persona ni corre sin acceso a Crew', async () => {
    const w = await workspaceWithMember('crew-flow-deny');
    await createConnection(crewActorOf(asOwner(w.owner)), { kind: 'github', token: 'fake-gh-flow-2', repos: ['acme/secret'] });
    const cfg = { repo: 'acme/secret', prompt: 'x' };
    // El repo es de la dueña, no de quien editó el flow.
    expect(await stepCode(crewTaskFlowNode(w.owner.id, w.member.id, cfg, {}))).toBe('crew_repo_not_connected');
    // Alguien de otro workspace (o que ya no está).
    expect(await stepCode(crewTaskFlowNode(w.owner.id, w.stranger.id, cfg, {}))).toBe('crew_no_access');
    expect(await stepCode(crewTaskFlowNode(w.owner.id, 'no-such-person', cfg, {}))).toBe('crew_no_access');
    // Sin Crew entre sus apps habilitadas.
    await getDb().prepare('UPDATE team_members SET apps = ? WHERE team_id = ? AND user_id = ?').run(JSON.stringify(['docs']), w.team.id, w.friend.id);
    expect(await stepCode(crewTaskFlowNode(w.owner.id, w.friend.id, cfg, {}))).toBe('crew_no_access');
    // Suspendida.
    await getDb().prepare('UPDATE users SET suspended_at = ? WHERE id = ?').run(new Date().toISOString(), w.member.id);
    expect(await stepCode(crewTaskFlowNode(w.owner.id, w.member.id, cfg, {}))).toBe('crew_no_access');
    // Crew sigue en Próximamente para quien no es del equipo.
    vi.stubEnv('E2E_COMING_SOON_OPEN', '');
    expect(await stepCode(crewTaskFlowNode(w.owner.id, w.owner.id, cfg, {}))).toBe('crew_no_access');
    const n = (await getDb().prepare('SELECT COUNT(*) AS n FROM crew_tasks WHERE workspace_id = ?').get(w.owner.id)) as { n: number };
    expect(Number(n.n)).toBe(0);
  });

  it('traduce los errores de Crew a pasos fallidos con código', async () => {
    const w = await workspaceWithMember('crew-flow-err');
    const owner = crewActorOf(asOwner(w.owner));
    await createConnection(owner, { kind: 'github', token: 'fake-gh-flow-3', repos: ['acme/web'] });
    expect(await stepCode(crewTaskFlowNode(w.owner.id, w.owner.id, { repo: 'acme/web', prompt: 'x', baseBranch: 'bad..name' }, {}))).toBe('crew_invalid_branch');
    expect(await stepCode(crewTaskFlowNode(w.owner.id, w.owner.id, { repo: 'acme/other', prompt: 'x' }, {}))).toBe('crew_repo_not_connected');
  });
});
