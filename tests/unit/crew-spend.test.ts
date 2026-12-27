import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createConnection } from '@/lib/fleet/core';
import { budgetLeft, cleanUsage, codexUsage, monthStart, parseLimitCents } from '@/lib/crew/types';
import { FMT_SCRIPT, runScript } from '@/lib/crew/runner-scripts';
import { FAKE_COST_USD } from '@/lib/crew/runner';
import { saveSpendLimit, spendState } from '@/lib/crew/spend';
import { createTask, deleteTask, followUpTask, getTask, settleTask, startTask } from '@/lib/crew/core';
import { crewActorOf } from '@/lib/crew/http';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

beforeEach(() => {
  vi.stubEnv('FLEET_FAKE', '1');
  vi.stubEnv('CREW_RUNNER_FAKE', '1');
});
afterEach(() => vi.unstubAllEnvs());

async function runToEnd(id: string) {
  await startTask(id);
  for (let i = 0; i < 40 && !(await settleTask(id)); i += 1) await new Promise((r) => setTimeout(r, 150));
}

describe('Crew: reglas del gasto', () => {
  it('el tope escrito por una persona pasa a centavos o no sirve', () => {
    expect(parseLimitCents('25')).toBe(2500);
    expect(parseLimitCents('12.5')).toBe(1250);
    expect(parseLimitCents('12,50')).toBe(1250);
    expect(parseLimitCents('$ 40')).toBe(4000);
    expect(parseLimitCents(0.01)).toBe(1);
    expect(parseLimitCents('')).toBeNull();
    expect(parseLimitCents(null)).toBeNull();
    for (const bad of ['0', '-5', '1.234', 'ten', '100000.01', 0, -1, 1.005, Number.NaN, {}]) expect(parseLimitCents(bad)).toBeUndefined();
  });

  it('lo que queda del tope, redondeado hacia abajo al centavo', () => {
    expect(budgetLeft(null, 10)).toBeNull();
    expect(budgetLeft(10, 2.505)).toBe(7.49);
    expect(budgetLeft(10, 10)).toBe(0);
    expect(budgetLeft(10, 12)).toBe(0);
    expect(budgetLeft(0.3, 0.1)).toBe(0.2);
  });

  it('lee el costo de Claude Code y estima el de Codex por tokens', () => {
    expect(cleanUsage({ costUsd: 0.1234, inputTokens: 900, outputTokens: 40 })).toEqual({ costUsd: 0.1234, inputTokens: 900, outputTokens: 40, estimated: false });
    expect(cleanUsage({ costUsd: -1 })).toBeNull();
    expect(cleanUsage({ costUsd: 'x' })).toBeNull();
    expect(cleanUsage(null)).toBeNull();
    expect(codexUsage('work…\ntokens used: 1,200\nmore\ntokens used\n200,000\n')).toEqual({ costUsd: 1, inputTokens: 200_000, outputTokens: 0, estimated: true });
    expect(codexUsage('nothing here')).toBeNull();
    expect(monthStart(new Date('2026-12-31T23:59:59Z'))).toBe('2026-12-01T00:00:00.000Z');
  });

  it('Claude Code arranca con lo que queda del tope; Codex no tiene ese corte; sin tope, sin bandera', () => {
    const dir = mkdtempSync(join(tmpdir(), 'crew-spend-'));
    expect(runScript('claude-code', 3.5)).toContain('--max-budget-usd 3.50');
    expect(runScript('claude-code', 0)).toContain('--max-budget-usd 0.01');
    expect(runScript('claude-code')).not.toContain('--max-budget-usd');
    expect(runScript('codex', 3.5)).not.toContain('--max-budget-usd');
    writeFileSync(join(dir, 'run.sh'), runScript('claude-code', 12.34));
    execFileSync('bash', ['-n', join(dir, 'run.sh')]);
  });

  it('fmt.cjs deja el costo y los tokens del resultado en usage.json', () => {
    const dir = mkdtempSync(join(tmpdir(), 'crew-fmt-'));
    const out = join(dir, 'usage.json');
    const script = join(dir, 'fmt.cjs');
    writeFileSync(script, FMT_SCRIPT.replace('/tmp/crew/usage.json', out));
    const result = {
      type: 'result',
      num_turns: 4,
      total_cost_usd: 0.5321,
      usage: { input_tokens: 100, cache_creation_input_tokens: 20, cache_read_input_tokens: 3, output_tokens: 7 },
    };
    const printed = execFileSync(process.execPath, [script], { input: `${JSON.stringify(result)}\n`, encoding: 'utf8' });
    expect(printed).toContain('Agent finished after 4 turns ($0.53)');
    expect(JSON.parse(readFileSync(out, 'utf8'))).toEqual({ costUsd: 0.5321, inputTokens: 123, outputTokens: 7 });
  });
});

describe('Crew: gasto y tope del workspace', () => {
  it('solo dueñas y admins ponen el tope; un monto que no sirve se rechaza', async () => {
    const w = await workspaceWithMember('crew-spend-perm');
    const owner = crewActorOf(asOwner(w.owner));
    const member = crewActorOf(asMember(w.owner, w.member));
    await expect(saveSpendLimit(member, '10')).rejects.toThrow('forbidden');
    await expect(saveSpendLimit(owner, 'ten')).rejects.toThrow('invalid_limit');
    const set = await saveSpendLimit(owner, '10');
    expect(set).toMatchObject({ limitUsd: 10, spentUsd: 0, reached: false });
    expect((await spendState(w.owner.id)).limitUsd).toBe(10);
    expect((await saveSpendLimit(owner, null)).limitUsd).toBeNull();
  });

  it('cada ronda suma una vez, el tope frena tareas, seguimientos y la cola, y borrar la tarea no baja el gasto', async () => {
    const w = await workspaceWithMember('crew-spend-run');
    const owner = crewActorOf(asOwner(w.owner));
    await createConnection(owner, { kind: 'github', token: 'fake-crew-spend1', repos: ['acme/web'] });

    const first = await createTask(owner, { repo: 'acme/web', prompt: 'Add docs' });
    const queued = await createTask(owner, { repo: 'acme/web', prompt: 'Queued before the limit' });
    await runToEnd(first.id);
    expect(await settleTask(first.id)).toBe(false);
    const done = await getTask(owner, first.id);
    expect(done?.status).toBe('done');
    expect(done?.cost).toMatchObject({ usd: FAKE_COST_USD, estimated: false, currentUsd: FAKE_COST_USD });
    expect((await spendState(w.owner.id)).spentUsd).toBeCloseTo(FAKE_COST_USD, 6);

    // Tope por debajo de lo gastado: nada nuevo arranca.
    const reached = await saveSpendLimit(owner, '0.40');
    expect(reached.reached).toBe(true);
    await expect(createTask(owner, { repo: 'acme/web', prompt: 'One more' })).rejects.toThrow('spend_limit_reached');
    await expect(followUpTask(owner, first.id, { prompt: 'And this' })).rejects.toThrow('spend_limit_reached');
    await startTask(queued.id);
    expect(await getTask(owner, queued.id)).toMatchObject({ status: 'failed', error: 'spend_limit_reached' });

    // Otro workspace no se entera.
    const other = await workspaceWithMember('crew-spend-other');
    expect((await spendState(other.owner.id)).spentUsd).toBe(0);

    // Subirlo deja seguir; el seguimiento suma su ronda y queda en la ronda anterior de la tarea.
    await saveSpendLimit(owner, '5');
    await followUpTask(owner, first.id, { prompt: 'And this' });
    await runToEnd(first.id);
    const after = await getTask(owner, first.id);
    expect(after?.cost.usd).toBeCloseTo(FAKE_COST_USD * 2, 6);
    expect(after?.turns[0].costUsd).toBeCloseTo(FAKE_COST_USD, 6);

    // Borrar la tarea no devuelve lo gastado.
    await deleteTask(owner, first.id);
    expect((await spendState(w.owner.id)).spentUsd).toBeCloseTo(FAKE_COST_USD * 2, 6);
  });

  it('Codex cuenta como estimación', async () => {
    const w = await workspaceWithMember('crew-spend-codex');
    const owner = crewActorOf(asOwner(w.owner));
    await createConnection(owner, { kind: 'github', token: 'fake-crew-spend2', repos: ['acme/web'] });
    const task = await createTask(owner, { repo: 'acme/web', prompt: 'Add docs', agent: 'codex' });
    await runToEnd(task.id);
    const done = await getTask(owner, task.id);
    expect(done?.cost.estimated).toBe(true);
    expect(done?.cost.usd).toBeGreaterThan(0);
    expect((await spendState(w.owner.id)).estimated).toBe(true);
  });
});
