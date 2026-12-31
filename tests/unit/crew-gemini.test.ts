import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createConnection } from '@/lib/fleet/core';
import { AGENT_NAME, CREW_MODEL_CHOICES, GEMINI_USD_PER_MTOK, cleanModelKey, geminiUsage, modelFor, parseTurns, prBodyFor } from '@/lib/crew/types';
import { GEMINI_FMT_SCRIPT, runScript } from '@/lib/crew/runner-scripts';
import { keySourceFor, knownSecrets, runnerState } from '@/lib/crew/runner';
import { createTask, getTask, settleTask, startTask } from '@/lib/crew/core';
import { saveModelKey, workspaceModelKeys } from '@/lib/crew/keys';
import { crewActorOf } from '@/lib/crew/http';
import { asOwner, workspaceWithMember } from './access-helpers';

/** Gemini CLI como tercer agente de Crew: corredor de prueba y GitHub falso de Fleet, nada sale a internet. */
const GKEY = 'AIzaSyD-workspace-gemini-key-000000000';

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

describe('Crew Gemini CLI: reglas puras', () => {
  it('modelos de su lista y nada más', () => {
    expect(CREW_MODEL_CHOICES.gemini).toEqual(['pro', 'flash', 'flash-lite']);
    expect(modelFor('gemini', 'flash-lite')).toBe('flash-lite');
    expect(modelFor('gemini', 'opus')).toBe('');
    expect(modelFor('claude-code', 'flash')).toBe('');
    expect(modelFor('gemini', 'flash --approval-mode=default')).toBe('');
    // Una ronda guardada con un modelo de Gemini lo conserva.
    expect(parseTurns(JSON.stringify([{ prompt: 'a', status: 'done', model: 'flash' }]))[0].model).toBe('flash');
  });

  it('la clave de la Gemini API tiene su forma', () => {
    expect(cleanModelKey('google', ` ${GKEY}\n`)).toBe(GKEY);
    expect(cleanModelKey('google', 'sk-ant-api03-not-a-google-key-1234')).toBeNull();
    expect(cleanModelKey('google', 'AIza-short')).toBeNull();
    expect(cleanModelKey('google', `AIza${'a'.repeat(120)}`)).toBeNull();
    expect(cleanModelKey('openai', GKEY)).toBeNull();
    expect(cleanModelKey('anthropic', GKEY)).toBeNull();
  });

  it('estima el costo por tokens, con el precio de referencia', () => {
    const u = geminiUsage({ inputTokens: 1_000_000, outputTokens: 100_000 });
    expect(u).toEqual({ costUsd: GEMINI_USD_PER_MTOK.input + GEMINI_USD_PER_MTOK.output / 10, inputTokens: 1_000_000, outputTokens: 100_000, estimated: true });
    expect(geminiUsage({ inputTokens: 0, outputTokens: 0 })).toBeNull();
    expect(geminiUsage({ inputTokens: -5, outputTokens: 'x' })).toBeNull();
    expect(geminiUsage(null)).toBeNull();
  });

  it('el PR dice qué agente lo hizo', () => {
    expect(prBodyFor({ prompt: 'Do it', agent: 'gemini', branch: 'crew/x', baseBranch: 'main' })).toContain(`Made by a ${AGENT_NAME.gemini} agent in Crew`);
  });

  it('run.sh instala Gemini CLI, corre sin preguntar, con el modelo de la lista y sin la clave en la preparación', () => {
    const run = runScript('gemini', 2.5, 'flash');
    expect(run).toContain('@google/gemini-cli@latest');
    expect(run).toContain('gemini -p "$(cat /tmp/crew/prompt.txt)" --approval-mode=yolo --output-format stream-json --model flash < /dev/null 2>&1 | node /tmp/crew/gemini-fmt.cjs');
    expect(run).toContain('echo "▸ Model: flash"');
    expect(run).toContain('-u GEMINI_API_KEY');
    expect(run).not.toContain('--max-budget-usd');
    expect(runScript('gemini', null, 'opus')).not.toContain('--model');
    expect(runScript('gemini', null, 'flash; id')).not.toContain('--model');
    const dir = mkdtempSync(join(tmpdir(), 'crew-gemini-'));
    for (const m of ['', ...CREW_MODEL_CHOICES.gemini]) {
      const file = join(dir, `run-${m || 'default'}.sh`);
      writeFileSync(file, runScript('gemini', null, m));
      execFileSync('bash', ['-n', file]);
    }
    // La clave del modelo no entra a la preparación de ningún agente.
    for (const agent of ['claude-code', 'codex', 'gemini'] as const) expect(runScript(agent)).toContain('-u ANTHROPIC_API_KEY -u OPENAI_API_KEY -u GEMINI_API_KEY');
  });

  it('gemini-fmt.cjs junta el texto en pedazos, muestra las herramientas y deja los tokens en usage.json', () => {
    const dir = mkdtempSync(join(tmpdir(), 'crew-gfmt-'));
    const out = join(dir, 'usage.json');
    const script = join(dir, 'gemini-fmt.cjs');
    writeFileSync(script, GEMINI_FMT_SCRIPT.replace('/tmp/crew/usage.json', out));
    execFileSync(process.execPath, ['--check', script]);
    const events = [
      { type: 'init', session_id: 's', model: 'gemini-2.5-flash' },
      { type: 'message', role: 'user', content: 'the prompt is not printed' },
      { type: 'message', role: 'assistant', content: "I'll read the ", delta: true },
      { type: 'message', role: 'assistant', content: 'README first.\nThen edit', delta: true },
      { type: 'message', role: 'assistant', content: ' it.', delta: true },
      { type: 'tool_use', tool_name: 'read_file', tool_id: '1', parameters: { absolute_path: '/vercel/sandbox/README.md' } },
      { type: 'tool_result', tool_id: '1', status: 'error', error: { type: 'x', message: 'File not found' } },
      { type: 'tool_use', tool_name: 'run_shell_command', tool_id: '2', parameters: { command: 'npm   test' } },
      { type: 'error', severity: 'warning', message: 'Loop detected' },
      { type: 'result', status: 'success', stats: { total_tokens: 1500, input_tokens: 1200, output_tokens: 300, cached: 0, input: 1200, duration_ms: 10, tool_calls: 2, models: {} } },
    ];
    const printed = execFileSync(process.execPath, [script], { input: `${events.map((e) => JSON.stringify(e)).join('\n')}\nnot json\n`, encoding: 'utf8' });
    expect(printed.split('\n').filter(Boolean)).toEqual([
      '▸ Model in use: gemini-2.5-flash',
      "I'll read the README first.",
      'Then edit it.',
      '$ read_file /vercel/sandbox/README.md',
      '  File not found',
      '$ run_shell_command npm test',
      'Warning: Loop detected',
      '▸ Agent finished after 2 tool calls (1500 tokens)',
      'not json',
    ]);
    expect(JSON.parse(readFileSync(out, 'utf8'))).toEqual({ inputTokens: 1200, outputTokens: 300 });

    // Sin tokens no deja usage.json; un resultado con error lo dice.
    const out2 = join(dir, 'usage2.json');
    writeFileSync(script, GEMINI_FMT_SCRIPT.replace('/tmp/crew/usage.json', out2));
    const failed = execFileSync(process.execPath, [script], { input: `${JSON.stringify({ type: 'result', status: 'error', error: { type: 'x', message: 'API key not valid' } })}\n`, encoding: 'utf8' });
    expect(failed).toContain('Error: API key not valid');
    expect(failed).toContain('▸ Agent finished with an error');
    expect(existsSync(out2)).toBe(false);
  });
});

describe('Crew Gemini CLI: corredor y tareas', () => {
  it('corre con la clave del workspace o la del servidor, que nunca sale en el estado', () => {
    vi.stubEnv('CREW_RUNNER_FAKE', '');
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('CREW_ANTHROPIC_API_KEY', '');
    vi.stubEnv('CREW_OPENAI_API_KEY', '');
    vi.stubEnv('CREW_GEMINI_API_KEY', '');
    expect(runnerState().agents).toEqual([]);
    const own = runnerState({ google: GKEY });
    expect(own).toEqual({ ready: true, fake: false, missing: [], agents: ['gemini'], workspaceKeys: ['google'] });
    expect(JSON.stringify(own)).not.toContain(GKEY);
    expect(keySourceFor('gemini', { google: GKEY })).toBe('workspace');
    vi.stubEnv('CREW_GEMINI_API_KEY', 'AIzaSy-server-gemini-key-1111111111');
    expect(runnerState().agents).toEqual(['gemini']);
    expect(keySourceFor('gemini')).toBe('server');
    expect(knownSecrets([], { google: GKEY })).toEqual(expect.arrayContaining([GKEY, 'AIzaSy-server-gemini-key-1111111111']));
  });

  it('una tarea con Gemini guarda el modelo, corre y su costo cuenta como estimación', async () => {
    const w = await workspaceWithMember('crew-gemini');
    const actor = crewActorOf(asOwner(w.owner));
    await createConnection(actor, { kind: 'github', token: 'fake-crew-gem', repos: ['acme/web'] });
    await expect(createTask(actor, { repo: 'acme/web', prompt: 'x', agent: 'gemini', model: 'opus' })).rejects.toThrow('model_not_available');
    const task = await createTask(actor, { repo: 'acme/web', prompt: 'Add docs', agent: 'gemini', model: 'flash' });
    expect(task).toMatchObject({ agent: 'gemini', model: 'flash' });
    await startTask(task.id);
    await finish(task.id);
    const done = await getTask(actor, task.id);
    expect(done?.status).toBe('done');
    expect(done?.log).toContain('▸ Installing gemini');
    expect(done?.log).toContain('▸ Model: flash');
    expect(done?.cost.estimated).toBe(true);
    expect(done?.cost.usd).toBeGreaterThan(0);
  }, 30_000);

  it('la clave de Google se guarda cifrada como las otras', async () => {
    const w = await workspaceWithMember('crew-gemini-key');
    const owner = crewActorOf(asOwner(w.owner));
    const dto = await saveModelKey(owner, 'google', GKEY);
    expect(dto).toMatchObject({ provider: 'google', set: true, hint: GKEY.slice(-4) });
    expect(JSON.stringify(dto)).not.toContain(GKEY);
    expect((await workspaceModelKeys(owner.ws)).google).toBe(GKEY);
    await expect(saveModelKey(owner, 'google', 'sk-proj-not-google-key-000000000')).rejects.toThrow('invalid_key');
  });
});
