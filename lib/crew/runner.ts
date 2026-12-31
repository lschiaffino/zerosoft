/**
 * Crew: el corredor de tareas. Server-only.
 *
 * Cada tarea corre en su propia microVM de Vercel Sandbox (efímera, persistent: false), con el repo clonado por la
 * plataforma (fuente git) en la rama base y una rama propia creada adentro: el equivalente web de un worktree.
 *
 * Privacidad y secretos:
 * - El token de GitHub de la persona solo se usa para el clon (lo hace la plataforma) y para abrir el PR desde el
 *   servidor. Antes de que corra el agente se borra todo rastro de credenciales en la VM, y si el token sigue
 *   apareciendo en la config de git la tarea falla sin correr el agente (falla cerrado).
 * - La clave del modelo es la propia del workspace si guardó una (Ajustes de Crew, lib/crew/keys.ts), o una dedicada
 *   a Crew del servidor (CREW_ANTHROPIC_API_KEY, CREW_OPENAI_API_KEY o CREW_GEMINI_API_KEY), nunca la del resto de
 *   la app: el agente la puede leer dentro de su VM. Toda salida pasa por redact() (con esas claves) antes de mostrarse o guardarse.
 * - Red: la VM sale a internet (el modelo, npm) pero no a rangos privados; si el SDK no acepta la política, no corre.
 *
 * Base de datos: el corredor no escribe nada. La salida en vivo se lee de la VM (Command.logs) y el estado se
 * consulta a la VM; core.ts escribe solo cuando algo cambia.
 *
 * CREW_RUNNER_FAKE=1 (e2e y modo offline): un corredor de mentira, sin red, que "trabaja" unos segundos, imprime
 * unas líneas y deja un cambio en README.md. Un prompt con "[fail]" termina con error, uno con "[revert]" termina sin
 * cambios (deshizo los de las rondas anteriores); un entorno con "[fail]" en su
 * comando de preparación termina con setup_failed (código 92) sin correr el agente. Cada ronda que llega a correr el
 * agente gasta FAKE_COST_USD (con Codex, como estimación por tokens), para probar el gasto y el tope del mes.
 */
import { isSessionId } from './chat';
import { agentPrompt, COLLECT_SCRIPT, CREW_DIR, FMT_SCRIPT, GEMINI_FMT_SCRIPT, REPO_DIR, RESTORE_SCRIPT, runScript, SETUP_SCRIPT, TOOLS_DIR } from './runner-scripts';
import { CREW_AGENTS, CrewError, LIMITS, MODEL_PROVIDERS, PROVIDER_OF, WS_LIMITS, cleanFiles, cleanUsage, codexUsage, geminiUsage, isPreviewPort, modelFor, PREVIEW_GATE_PORT, redact, type ChangedFile, type CrewAgent, type KeySource, type ModelKeys, type RunUsage, type RunnerMissing, type RunnerState, WS_CLI, isWsCli, type WsAgent } from './types';

type SandboxModule = typeof import('@vercel/sandbox');
type SandboxInstance = Awaited<ReturnType<SandboxModule['Sandbox']['get']>>;
type CreateParams = Parameters<SandboxModule['Sandbox']['create']>[0];

const IMAGE = 'vercel/sandbox/node:24';
const PRIVATE_CIDRS = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '127.0.0.0/8', '169.254.0.0/16', '100.64.0.0/10', '0.0.0.0/8', '224.0.0.0/3', 'fc00::/7', 'fe80::/10', '::1/128'];

export function crewFake(): boolean {
  return process.env.CREW_RUNNER_FAKE === '1' || process.env.CREW_RUNNER_FAKE === 'true';
}

function sandboxCredentials(): Record<string, string> | null {
  if (process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL === '1') return {};
  const { VERCEL_TOKEN: token, VERCEL_TEAM_ID: teamId, VERCEL_PROJECT_ID: projectId } = process.env;
  return token && teamId && projectId ? { token, teamId, projectId } : null;
}

/**
 * La clave del modelo para un agente: la propia del workspace si guardó una (Ajustes de Crew), si no la del servidor
 * (CREW_*_API_KEY). Con la del workspace no se usa la URL base del servidor: la clave es del proveedor de verdad.
 */
function agentKey(agent: CrewAgent, keys: ModelKeys = {}): { key: string; source: Exclude<KeySource, ''> } | null {
  const own = keys[PROVIDER_OF[agent]];
  if (own) return { key: own, source: 'workspace' };
  const server = agent === 'codex' ? process.env.CREW_OPENAI_API_KEY : agent === 'gemini' ? process.env.CREW_GEMINI_API_KEY : process.env.CREW_ANTHROPIC_API_KEY;
  return server ? { key: server, source: 'server' } : null;
}

function agentEnv(agent: CrewAgent, keys: ModelKeys = {}): Record<string, string> | null {
  const k = agentKey(agent, keys);
  if (!k) return null;
  const server = k.source === 'server';
  if (agent === 'codex') {
    return { OPENAI_API_KEY: k.key, ...(server && process.env.CREW_OPENAI_BASE_URL ? { OPENAI_BASE_URL: process.env.CREW_OPENAI_BASE_URL } : {}) };
  }
  if (agent === 'gemini') {
    // Solo la clave de la Gemini API: sin proyecto de Google Cloud, Gemini CLI la usa en modo sin pantalla.
    return { GEMINI_API_KEY: k.key };
  }
  return {
    ANTHROPIC_API_KEY: k.key,
    ...(server && process.env.CREW_ANTHROPIC_BASE_URL ? { ANTHROPIC_BASE_URL: process.env.CREW_ANTHROPIC_BASE_URL } : {}),
    ...(process.env.CREW_CLAUDE_MODEL ? { ANTHROPIC_MODEL: process.env.CREW_CLAUDE_MODEL } : {}),
    DISABLE_AUTOUPDATER: '1',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  };
}

/** Con qué clave correría un agente ahora ('' si con ninguna). */
export function keySourceFor(agent: CrewAgent, keys: ModelKeys = {}): KeySource {
  return agentKey(agent, keys)?.source ?? '';
}

/** Secretos que nunca pueden salir en la salida de una tarea (también las claves propias del workspace). */
export function knownSecrets(extra: readonly string[] = [], keys: ModelKeys = {}): string[] {
  return [
    process.env.CREW_ANTHROPIC_API_KEY ?? '',
    process.env.CREW_OPENAI_API_KEY ?? '',
    process.env.CREW_GEMINI_API_KEY ?? '',
    process.env.VERCEL_TOKEN ?? '',
    process.env.VERCEL_OIDC_TOKEN ?? '',
    ...MODEL_PROVIDERS.map((p) => keys[p] ?? ''),
    ...extra,
  ].filter(Boolean);
}

/**
 * Qué agentes se pueden correr en un workspace y, si ninguno, qué falta (sin decir nunca el valor de una clave). Un
 * agente corre con la clave propia del workspace o, si no tiene, con la del servidor.
 */
export function runnerState(keys: ModelKeys = {}): RunnerState {
  const workspaceKeys = MODEL_PROVIDERS.filter((p) => Boolean(keys[p]));
  if (crewFake()) return { ready: true, fake: true, missing: [], agents: [...CREW_AGENTS], workspaceKeys };
  const missing: RunnerMissing[] = [];
  if (!sandboxCredentials()) missing.push('sandbox');
  const agents = CREW_AGENTS.filter((a) => agentEnv(a, keys));
  if (!agents.length) missing.push('agent_key');
  return { ready: missing.length === 0, fake: false, missing, agents: missing.length ? [] : agents, workspaceKeys };
}

export interface RunHandle {
  sandboxName: string;
  commandId: string;
  baseSha: string;
}

export interface RunTask {
  id: string;
  repo: string;
  baseBranch: string;
  /** Seguimiento: el commit base de la tarea (la VM clona ese commit, no la punta de la rama base). */
  baseSha?: string;
  branch: string;
  /** El pedido de esta ronda. */
  prompt: string;
  agent: CrewAgent;
  /** El modelo de Claude Code o el nivel de razonamiento de Codex de esta ronda ('' = el del agente). */
  model?: string;
  /** 0 = el pedido original; n = el seguimiento n. */
  round?: number;
  /** Los pedidos de las rondas anteriores, del más viejo al más nuevo. */
  history?: string[];
  /** Los archivos que dejaron las rondas anteriores (contra el commit base), para retomar desde ahí. */
  restore?: ChangedFile[];
  /** El comando de preparación del entorno del repo (Ajustes de Crew), '' si no tiene. */
  setup?: string;
  /** Lo que queda del tope mensual del workspace en dólares (null o sin dato: sin tope). */
  budgetUsd?: number | null;
}

async function sdk(): Promise<SandboxModule> {
  return import('@vercel/sandbox');
}

function sandboxName(taskId: string): string {
  return `crew-${taskId.replace(/[^a-z0-9-]/gi, '').slice(0, 40).toLowerCase()}`;
}

async function getSandbox(name: string): Promise<SandboxInstance> {
  const { Sandbox } = await sdk();
  return Sandbox.get({ name, ...(sandboxCredentials() ?? {}) } as Parameters<SandboxModule['Sandbox']['get']>[0]);
}

/** Crea la VM, clona, limpia credenciales, crea la rama y arranca el agente (sin esperarlo). */
export async function startRun(task: RunTask, githubToken: string, keys: ModelKeys = {}): Promise<RunHandle> {
  if (crewFake()) return { sandboxName: `fake-${task.id}`, commandId: `fake:${Date.now()}`, baseSha: 'f'.repeat(40) };
  const env = agentEnv(task.agent, keys);
  const creds = sandboxCredentials();
  if (!env || !creds) throw new CrewError('runner_not_configured', 503);
  const { Sandbox } = await sdk();
  let sbx: Awaited<ReturnType<SandboxModule['Sandbox']['create']>>;
  try {
    sbx = await Sandbox.create({
      ...creds,
      name: sandboxName(task.id),
      source: { type: 'git', url: `https://github.com/${task.repo}.git`, username: 'x-access-token', password: githubToken, depth: 1, revision: task.baseSha || task.baseBranch },
      resources: { vcpus: 2 },
      timeout: (LIMITS.runMinutes + 5) * 60_000,
      persistent: false,
      networkPolicy: { subnets: { allow: ['0.0.0.0/0', '::/0'], deny: PRIVATE_CIDRS } },
    } as unknown as CreateParams);
  } catch (err) {
    const msg = redact(String(err instanceof Error ? err.message : err), [githubToken]);
    if (/network|policy|subnet/i.test(msg)) throw new CrewError('network_policy_unavailable', 502);
    if (/revision|not found|clone|git/i.test(msg)) throw new CrewError('clone_failed', 400);
    throw new CrewError('sandbox_error', 502);
  }
  try {
    const setup = await sbx.runCommand({ cmd: 'bash', args: ['-c', SETUP_SCRIPT, 'crew-setup', `https://github.com/${task.repo}.git`, task.branch], cwd: REPO_DIR });
    const out = `${await setup.stdout().catch(() => '')}\n${await setup.stderr().catch(() => '')}`;
    // Falla cerrado: si el token quedó en algún lado, el agente no corre.
    if (out.includes(githubToken)) throw new CrewError('credential_scrub_failed', 500);
    if (setup.exitCode !== 0) throw new CrewError('branch_failed', 400);
    const baseSha = /BASE=([0-9a-f]{40})/.exec(out)?.[1];
    if (!baseSha) throw new CrewError('branch_failed', 400);
    // Un seguimiento tiene que retomar sobre el mismo commit: si no, los archivos guardados pisarían otro código.
    if (task.baseSha && baseSha !== task.baseSha) throw new CrewError('branch_failed', 400);
    const restore = task.restore ?? [];
    await sbx.writeFiles([
      { path: `${CREW_DIR}/run.sh`, content: Buffer.from(runScript(task.agent, task.budgetUsd ?? null, task.model ?? '')) },
      { path: `${CREW_DIR}/fmt.cjs`, content: Buffer.from(FMT_SCRIPT) },
      { path: `${CREW_DIR}/gemini-fmt.cjs`, content: Buffer.from(GEMINI_FMT_SCRIPT) },
      { path: `${CREW_DIR}/collect.cjs`, content: Buffer.from(COLLECT_SCRIPT) },
      { path: `${CREW_DIR}/prompt.txt`, content: Buffer.from(agentPrompt(task.prompt, task.branch, task.history ?? [])) },
      ...(restore.length
        ? [
            { path: `${CREW_DIR}/restore.cjs`, content: Buffer.from(RESTORE_SCRIPT) },
            { path: `${CREW_DIR}/restore.json`, content: Buffer.from(JSON.stringify(restore)) },
          ]
        : []),
      ...(task.setup?.trim() ? [{ path: `${CREW_DIR}/setup.sh`, content: Buffer.from(`${task.setup.trim()}\n`) }] : []),
    ]);
    const cmd = await sbx.runCommand({
      cmd: 'bash',
      args: [`${CREW_DIR}/run.sh`, baseSha],
      cwd: REPO_DIR,
      env,
      detached: true,
      timeoutMs: LIMITS.runMinutes * 60_000,
    });
    return { sandboxName: sbx.name, commandId: cmd.cmdId, baseSha };
  } catch (err) {
    await sbx.stop().catch(() => {});
    if (err instanceof CrewError) throw err;
    throw new CrewError('sandbox_error', 502);
  }
}

// ---------- Corredor de mentira ----------

const FAKE_LINES = [
  '▸ Installing {agent}',
  '▸ Working on {branch}',
  "I'll start by reading the README to see how the project is described.",
  '$ Read README.md',
  '$ Edit README.md',
  'Added a short "Getting started" section to the README.',
  '▸ Agent finished after 3 turns',
  '▸ Collecting changes',
];
const FAKE_MS = 2500;
/** Lo que "gasta" cada ronda del corredor de prueba que llega a correr el agente. */
export const FAKE_COST_USD = 0.42;
const FAKE_TOKENS = 84_000;

function fakeStarted(commandId: string): number {
  return Number(commandId.split(':')[1]) || 0;
}

function fakeFailed(prompt: string): boolean {
  return prompt.includes('[fail]');
}

/** Un pedido con "[revert]" termina bien pero sin cambios: el agente deshizo todo lo de las rondas anteriores. */
function fakeReverted(prompt: string): boolean {
  return prompt.includes('[revert]');
}

function fakeSetupFailed(setup = ''): boolean {
  return setup.includes('[fail]');
}

/** El código con el que termina el corredor de prueba: 92 si falló el entorno, 1 si falló el agente. */
function fakeExit(task: Pick<RunTask, 'prompt' | 'setup'>): number {
  return fakeSetupFailed(task.setup) ? 92 : fakeFailed(task.prompt) ? 1 : 0;
}

/** keySource: con qué clave arrancó la ronda (el corredor de prueba lo dice); keys: las del workspace, para sacarlas de la salida. */
type FakeTask = Pick<RunTask, 'branch' | 'prompt' | 'round' | 'setup' | 'model'> & { keySource?: KeySource; keys?: ModelKeys; agent?: CrewAgent };

/** El gasto del corredor de prueba: nada si el entorno falló (el agente no corrió); con Codex y Gemini, estimado por tokens. */
function fakeUsage(task: FakeTask): RunUsage | null {
  if (fakeSetupFailed(task.setup)) return null;
  if (task.agent === 'codex') return codexUsage(`tokens used: ${FAKE_TOKENS}`);
  if (task.agent === 'gemini') return geminiUsage({ inputTokens: FAKE_TOKENS - 2_000, outputTokens: 2_000 });
  return { costUsd: FAKE_COST_USD, inputTokens: 12_000, outputTokens: 800, estimated: false };
}

function fakeLines(task: FakeTask): string[] {
  const lines = FAKE_LINES.map((l) => l.replace('{branch}', task.branch).replace('{agent}', task.agent ?? 'claude-code'));
  // Como run.sh: el modelo (o nivel) elegido se dice justo después de "Working on".
  const choice = modelFor(task.agent ?? 'claude-code', task.model);
  if (choice) lines.splice(lines.findIndex((l) => l.startsWith('▸ Working on')) + 1, 0, task.agent === 'codex' ? `▸ Reasoning effort: ${choice}` : `▸ Model: ${choice}`);
  if (task.keySource === 'workspace') lines.splice(1, 0, "▸ Using the workspace's model key");
  if (task.round) lines.splice(1, 0, '▸ Restored 1 changed file from earlier rounds');
  const setup = task.setup?.trim() ?? '';
  if (setup) {
    const first = setup.split('\n')[0].slice(0, 160);
    const at = lines.findIndex((l) => l.startsWith('▸ Working on'));
    if (fakeSetupFailed(setup)) return [...lines.slice(0, at), '▸ Setting up the environment', `$ ${first}`, 'Error: the setup command exited with code 1.', '▸ The environment setup failed'];
    lines.splice(at, 0, '▸ Setting up the environment', `$ ${first}`, '▸ Environment ready');
  }
  return fakeFailed(task.prompt) ? [...lines.slice(0, lines.findIndex((l) => l.startsWith('▸ Working on')) + 2), 'Error: the agent stopped before finishing.', '▸ Agent exited with code 1'] : [...lines, '▸ Agent exited with code 0'];
}

/** El README que deja el corredor de prueba: la sección del pedido original y una línea por seguimiento. */
function fakeReadme(round: number): string[] {
  const extra: string[] = [];
  for (let r = 1; r <= round; r += 1) extra.push('', `Follow-up ${r}.`);
  return ['## Getting started', '', 'Run `npm install` and then `npm run dev`.', ...extra];
}

export function fakePatch(round = 0): string {
  const added = ['', ...fakeReadme(round)];
  return [
    'diff --git a/README.md b/README.md',
    'index 3b18e51..a1c2e3f 100644',
    '--- a/README.md',
    '+++ b/README.md',
    `@@ -1,3 +1,${3 + added.length} @@`,
    ' # Project',
    ' ',
    ' A small example project.',
    ...added.map((l) => `+${l}`),
    '',
  ].join('\n');
}

export const FAKE_PATCH = fakePatch(0);

/**
 * Un pedido con "[docs]" deja además docs/setup.md, siempre igual: un seguimiento que también lo lleva no lo cambia, y
 * uno sin "[docs]" lo saca (queda como en la rama base). Para probar "Última ronda" (lib/crew/last-round).
 */
function fakeDocs(prompt: string): boolean {
  return prompt.includes('[docs]');
}
const FAKE_DOCS = ['# Setup', '', 'Node 22 or newer.'];
export const FAKE_DOCS_PATCH = ['diff --git a/docs/setup.md b/docs/setup.md', 'new file mode 100644', 'index 0000000..b7d6715', '--- /dev/null', '+++ b/docs/setup.md', `@@ -0,0 +1,${FAKE_DOCS.length} @@`, ...FAKE_DOCS.map((l) => `+${l}`), ''].join('\n');

// ---------- Estado y salida ----------

export interface RunStatus {
  finished: boolean;
  exitCode: number | null;
  /** La VM ya no existe (venció o se detuvo). */
  gone: boolean;
}

export async function runStatus(handle: Pick<RunHandle, 'sandboxName' | 'commandId'>, prompt = '', setup = ''): Promise<RunStatus> {
  if (crewFake() || handle.sandboxName.startsWith('fake-')) {
    const finished = Date.now() - fakeStarted(handle.commandId) >= FAKE_MS;
    return { finished, exitCode: finished ? fakeExit({ prompt, setup }) : null, gone: false };
  }
  try {
    const sbx = await getSandbox(handle.sandboxName);
    const cmd = await sbx.getCommand(handle.commandId);
    return { finished: cmd.exitCode !== null, exitCode: cmd.exitCode, gone: false };
  } catch (err) {
    if (/not.?found|404|stopped|gone/i.test(String(err))) return { finished: true, exitCode: null, gone: true };
    throw err;
  }
}

/**
 * La salida del agente en vivo, desde el principio, línea por línea y sin secretos. Termina cuando el comando
 * termina o cuando se aborta la señal.
 */
export async function* runLogs(
  task: FakeTask & { sandboxName: string; commandId: string },
  signal: AbortSignal,
): AsyncGenerator<{ stream: 'stdout' | 'stderr'; data: string }> {
  if (crewFake() || task.sandboxName.startsWith('fake-')) {
    const lines = fakeLines(task);
    const started = fakeStarted(task.commandId);
    for (let i = 0; i < lines.length; i += 1) {
      const at = started + Math.round(((i + 1) * FAKE_MS) / (lines.length + 1));
      const wait = at - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      if (signal.aborted) return;
      yield { stream: 'stdout', data: `${lines[i]}\n` };
    }
    return;
  }
  const secrets = knownSecrets([], task.keys);
  const sbx = await getSandbox(task.sandboxName);
  const cmd = await sbx.getCommand(task.commandId);
  const it = cmd.logs({ signal });
  try {
    for await (const log of it) {
      if (signal.aborted) return;
      yield { stream: log.stream === 'stderr' ? 'stderr' : 'stdout', data: redact(String(log.data), secrets) };
    }
  } finally {
    it.close();
  }
}

export interface RunResult {
  patch: string;
  truncated: boolean;
  files: unknown;
  skipped: string[];
  additions: number;
  deletions: number;
  filesChanged: number;
  logTail: string;
  /** Lo que gastó la ronda (null si el agente no llegó a informarlo). */
  usage: RunUsage | null;
  /**
   * collect.cjs corrió y dejó result.json. Con true y sin archivos, la ronda terminó sin cambios (deshizo todo); con
   * false no se sabe qué quedó en el árbol y los cambios guardados de las rondas anteriores no se tocan.
   */
  collected: boolean;
}

/** Lo que dejó el agente (result.json) y la cola de su salida. Null si no dejó nada. */
export async function collectRun(task: FakeTask & { sandboxName: string; commandId: string }): Promise<RunResult | null> {
  if (crewFake() || task.sandboxName.startsWith('fake-')) {
    const logTail = fakeLines(task).join('\n');
    const usage = fakeUsage(task);
    if (fakeExit(task) !== 0) return { patch: '', truncated: false, files: [], skipped: [], additions: 0, deletions: 0, filesChanged: 0, logTail, usage, collected: false };
    if (fakeReverted(task.prompt)) return { patch: '', truncated: false, files: [], skipped: [], additions: 0, deletions: 0, filesChanged: 0, logTail, usage, collected: true };
    const round = task.round ?? 0;
    const readme = fakeReadme(round);
    const content = Buffer.from(['# Project', '', 'A small example project.', '', ...readme, ''].join('\n')).toString('base64');
    const result: RunResult = { patch: fakePatch(round), truncated: false, files: [{ path: 'README.md', status: 'modified', content, mode: '100644' }], skipped: [], additions: readme.length + 1, deletions: 0, filesChanged: 1, logTail, usage, collected: true };
    if (!fakeDocs(task.prompt)) return result;
    const docs = { path: 'docs/setup.md', status: 'added', content: Buffer.from(`${FAKE_DOCS.join('\n')}\n`).toString('base64'), mode: '100644' };
    return { ...result, patch: `${result.patch}${FAKE_DOCS_PATCH}`, files: [...(result.files as unknown[]), docs], additions: result.additions + FAKE_DOCS.length, filesChanged: 2 };
  }
  const secrets = knownSecrets([], task.keys);
  const sbx = await getSandbox(task.sandboxName);
  let logTail = '';
  try {
    const cmd = await sbx.getCommand(task.commandId);
    logTail = redact((await cmd.output('both').catch(() => '')).slice(-LIMITS.logTail), secrets);
  } catch {
    logTail = '';
  }
  // Claude Code (fmt.cjs) y Gemini CLI (gemini-fmt.cjs) dejan usage.json; Codex dice los tokens al final de su salida.
  const usageBuf = task.agent === 'codex' ? null : await sbx.readFileToBuffer({ path: `${CREW_DIR}/usage.json` }).catch(() => null);
  let usage: RunUsage | null = null;
  try {
    const raw = usageBuf ? (JSON.parse(usageBuf.toString('utf8')) as unknown) : null;
    usage = task.agent === 'codex' ? codexUsage(logTail) : task.agent === 'gemini' ? geminiUsage(raw) : cleanUsage(raw);
  } catch {
    usage = null;
  }
  const buf = await sbx.readFileToBuffer({ path: `${CREW_DIR}/result.json` }).catch(() => null);
  if (!buf) return { patch: '', truncated: false, files: [], skipped: [], additions: 0, deletions: 0, filesChanged: 0, logTail, usage, collected: false };
  try {
    const r = JSON.parse(buf.toString('utf8')) as Record<string, unknown>;
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);
    return {
      patch: redact(typeof r.patch === 'string' ? r.patch.slice(0, LIMITS.patch) : '', secrets),
      truncated: r.truncated === true,
      files: r.files,
      skipped: Array.isArray(r.skipped) ? r.skipped.filter((x): x is string => typeof x === 'string').slice(0, 100) : [],
      additions: n(r.additions),
      deletions: n(r.deletions),
      filesChanged: n(r.filesChanged),
      logTail,
      usage,
      collected: true,
    };
  } catch {
    return { patch: '', truncated: false, files: [], skipped: [], additions: 0, deletions: 0, filesChanged: 0, logTail, usage, collected: false };
  }
}

/** Detiene la VM (cancelar, terminar, borrar). Nunca falla. */
export async function stopRun(handle: Pick<RunHandle, 'sandboxName'>): Promise<void> {
  if (!handle.sandboxName || handle.sandboxName.startsWith('fake-') || crewFake()) return;
  try {
    const sbx = await getSandbox(handle.sandboxName);
    await sbx.stop();
  } catch {
    // Ya no existe.
  }
}

// ---------- Workspaces: una VM persistente por workspace ----------

/**
 * Las variables del agente dentro de un workspace: solo la clave propia del workspace, nunca la del servidor. En un
 * workspace la persona tiene una terminal interactiva y puede leer cualquier cosa de la VM (redact() no sirve contra
 * eso), así que la clave del servidor no entra. Sin clave propia, el agente pide iniciar sesión con la cuenta de la
 * persona (su suscripción, como en Orca).
 */
export function workspaceAgentEnv(agent: WsAgent, keys: ModelKeys = {}): Record<string, string> {
  if (!isWsCli(agent)) return {};
  const cli = WS_CLI[agent];
  const own = cli.provider ? keys[cli.provider] : undefined;
  const base: Record<string, string> =
    agent === 'claude-code' ? { DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' } : agent === 'opencode' ? { OPENCODE_DISABLE_AUTOUPDATE: '1' } : {};
  if (!own) return base;
  return cli.provider === 'openai' ? { ...base, OPENAI_API_KEY: own } : { ...base, ANTHROPIC_API_KEY: own };
}

/** La terminal interactiva con VMs de verdad: WebSocket del navegador → /api/crew/pty → PTY de la VM (openWorkspacePty). */
export const WORKSPACE_TERMINAL_LIVE = true;

/** Con el corredor de prueba o con VMs de verdad, ¿se pueden crear workspaces? Solo hace falta el Sandbox. */
export function workspacesReady(): boolean {
  return crewFake() || (WORKSPACE_TERMINAL_LIVE && sandboxCredentials() !== null);
}

export interface WorkspaceVm {
  sandboxName: string;
  baseSha: string;
}

export function workspaceSandboxName(id: string): string {
  return `crew-ws-${id.replace(/[^a-z0-9-]/gi, '').slice(0, 40).toLowerCase()}`;
}

function shellQuote(v: string): string {
  return `'${v.replace(/'/g, `'\\''`)}'`;
}

/** El archivo que cargan las terminales del workspace: las variables del agente, nada del servidor. */
export function workspaceEnvFile(env: Record<string, string>): string {
  return `${Object.entries(env)
    .filter(([k]) => /^[A-Z_][A-Z0-9_]*$/.test(k))
    .map(([k, v]) => `export ${k}=${shellQuote(v)}`)
    .join('\n')}\n`;
}

/**
 * Crea la VM persistente de un workspace: clon en la rama base, credenciales borradas (falla cerrado si el token
 * sigue en algún lado), rama propia, el agente instalado y el entorno del repo preparado. Vuelve con la VM lista.
 */
export async function startWorkspaceVm(
  ws: { id: string; repo: string; baseBranch: string; branch: string; agent: WsAgent; setup?: string; seed?: string },
  githubToken: string,
  keys: ModelKeys = {},
): Promise<WorkspaceVm> {
  // Solo los agentes que reciben el pedido como argumento: a los demás no se les deja un seed.txt que nadie lee.
  const seed = isWsCli(ws.agent) && WS_CLI[ws.agent].seed === 'arg' ? (ws.seed ?? '').trim() : '';
  if (crewFake()) {
    if (seed) (await import('./term-fake')).fakeSeed(ws.id, seed);
    // Un momento "creando" para que se vea la fila de progreso, como con una VM de verdad.
    await new Promise((r) => setTimeout(r, 1200));
    return { sandboxName: `fake-ws-${ws.id}`, baseSha: 'f'.repeat(40) };
  }
  const creds = sandboxCredentials();
  if (!creds) throw new CrewError('runner_not_configured', 503);
  const { Sandbox } = await sdk();
  let sbx: Awaited<ReturnType<SandboxModule['Sandbox']['create']>>;
  try {
    sbx = await Sandbox.create({
      ...creds,
      name: workspaceSandboxName(ws.id),
      source: { type: 'git', url: `https://github.com/${ws.repo}.git`, username: 'x-access-token', password: githubToken, depth: 1, revision: ws.baseBranch },
      resources: { vcpus: 2 },
      timeout: WS_LIMITS.idleMinutes * 60_000,
      persistent: true,
      networkPolicy: { subnets: { allow: ['0.0.0.0/0', '::/0'], deny: PRIVATE_CIDRS } },
    } as unknown as CreateParams);
  } catch (err) {
    const msg = redact(String(err instanceof Error ? err.message : err), [githubToken]);
    if (/network|policy|subnet/i.test(msg)) throw new CrewError('network_policy_unavailable', 502);
    if (/revision|not found|clone|git/i.test(msg)) throw new CrewError('clone_failed', 400);
    throw new CrewError('sandbox_error', 502);
  }
  try {
    const setup = await sbx.runCommand({ cmd: 'bash', args: ['-c', SETUP_SCRIPT, 'crew-setup', `https://github.com/${ws.repo}.git`, ws.branch], cwd: REPO_DIR });
    const out = `${await setup.stdout().catch(() => '')}\n${await setup.stderr().catch(() => '')}`;
    if (out.includes(githubToken)) throw new CrewError('credential_scrub_failed', 500);
    if (setup.exitCode !== 0) throw new CrewError('branch_failed', 400);
    const baseSha = /BASE=([0-9a-f]{40})/.exec(out)?.[1];
    if (!baseSha) throw new CrewError('branch_failed', 400);
    await sbx.writeFiles([
      { path: `${CREW_DIR}/agent.env`, content: Buffer.from(workspaceEnvFile(workspaceAgentEnv(ws.agent, keys))) },
      { path: `${CREW_DIR}/collect.cjs`, content: Buffer.from(COLLECT_SCRIPT) },
      ...(ws.setup?.trim() ? [{ path: `${CREW_DIR}/setup.sh`, content: Buffer.from(`${ws.setup.trim()}\n`) }] : []),
      ...(seed ? [{ path: `${CREW_DIR}/seed.txt`, content: Buffer.from(seed) }] : []),
    ]);
    // tmux: cada pestaña es una sesión que sobrevive a que se corte la conexión (reconectar la retoma).
    const tmux = await sbx.runCommand({ cmd: 'dnf', args: ['install', '-y', '-q', 'tmux'], sudo: true });
    if (tmux.exitCode !== 0) throw new CrewError('sandbox_error', 502);
    await sbx.runCommand({ cmd: 'bash', args: ['-c', WORKSPACE_PREP_SCRIPT(ws.agent)], cwd: REPO_DIR });
    return { sandboxName: sbx.name, baseSha };
  } catch (err) {
    await sbx.delete().catch(() => sbx.stop().catch(() => {}));
    if (err instanceof CrewError) throw err;
    throw new CrewError('sandbox_error', 502);
  }
}

/** Instala el agente (fuera del repo) y corre el entorno del repo, sin la clave del modelo y con tope de tiempo. */
function WORKSPACE_PREP_SCRIPT(agent: WsAgent): string {
  const pkg = isWsCli(agent) ? WS_CLI[agent].pkg : '';
  return `set -u
mkdir -p ${TOOLS_DIR}
${pkg ? `npm install --prefix ${TOOLS_DIR} --no-audit --no-fund --loglevel=error ${pkg} >/dev/null 2>&1 || echo "agent install failed"` : ''}
if [ -f ${CREW_DIR}/setup.sh ]; then timeout ${LIMITS.setupMinutes * 60} bash ${CREW_DIR}/setup.sh < /dev/null > ${CREW_DIR}/setup.log 2>&1 || echo "setup failed"; fi
exit 0
`;
}

/** Los cambios del workspace contra su commit base, juntados en la VM en el momento (no se guardan en la base). */
export async function collectWorkspace(
  ws: { id: string; sandboxName: string; baseSha: string },
  keys: ModelKeys = {},
): Promise<{ patch: string; truncated: boolean; files: ChangedFile[]; skipped: string[] }> {
  if (crewFake() || ws.sandboxName.startsWith('fake-')) {
    const { fakeWorkspacePatch } = await import('./term-fake');
    const { patch, rounds } = fakeWorkspacePatch(ws.id);
    if (!rounds) return { patch: '', truncated: false, files: [], skipped: [] };
    const readme = ['# Project', '', 'A small example project.', '', '## Getting started', '', 'Run `npm install` and then `npm run dev`.'];
    for (let r = 1; r < rounds; r += 1) readme.push('', `Follow-up ${r}.`);
    const content = Buffer.from(`${readme.join('\n')}\n`).toString('base64');
    return { patch, truncated: false, files: [{ path: 'README.md', status: 'modified', content, mode: '100644' }], skipped: [] };
  }
  const secrets = knownSecrets([], keys);
  const sbx = await getSandbox(ws.sandboxName);
  const run = await sbx.runCommand({ cmd: 'node', args: [`${CREW_DIR}/collect.cjs`, ws.baseSha, `${CREW_DIR}/result.json`], cwd: REPO_DIR });
  if (run.exitCode !== 0) throw new CrewError('sandbox_error', 502);
  const buf = await sbx.readFileToBuffer({ path: `${CREW_DIR}/result.json` }).catch(() => null);
  if (!buf) return { patch: '', truncated: false, files: [], skipped: [] };
  const r = JSON.parse(buf.toString('utf8')) as Record<string, unknown>;
  const { files } = cleanFiles(r.files);
  return {
    patch: redact(typeof r.patch === 'string' ? r.patch.slice(0, LIMITS.patch) : '', secrets),
    truncated: r.truncated === true,
    files,
    skipped: Array.isArray(r.skipped) ? r.skipped.filter((x): x is string => typeof x === 'string').slice(0, 100) : [],
  };
}

/**
 * Las sesiones del agente en la VM (en su carpeta de sesiones, fuera del repo). Corre con `node -e`, así sirve también
 * en VMs armadas antes de que existiera. Sin variables: imprime los últimos 512 KB de la más nueva. Con
 * CREW_CHAT_SESSION=<uuid>: los de esa. Con CREW_CHAT_LIST=1: una línea JSON por sesión (las 20 más nuevas) con su
 * id, cuándo cambió y el primer pedido (leído de sus primeros 64 KB).
 */
const SESSION_SCRIPT = `'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const codex = process.env.CREW_CHAT_AGENT === 'codex';
const want = process.env.CREW_CHAT_SESSION || '';
const root = codex ? path.join(os.homedir(), '.codex', 'sessions') : path.join(os.homedir(), '.claude', 'projects');
const UUID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\\.jsonl$/;
const all = [];
const walk = (d, depth) => {
  if (depth > 5) return;
  let es;
  try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
  for (const e of es) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, depth + 1);
    else { const m = UUID.exec(e.name); if (m) all.push({ p, id: m[1], m: fs.statSync(p).mtimeMs }); }
  }
};
walk(root, 0);
all.sort((a, b) => b.m - a.m);
const read = (p, from, max) => {
  const size = fs.statSync(p).size, start = from === 'end' ? Math.max(0, size - max) : 0, len = Math.min(max, size - start);
  const buf = Buffer.alloc(len), fd = fs.openSync(p, 'r');
  fs.readSync(fd, buf, 0, len, start);
  fs.closeSync(fd);
  return { s: buf.toString('utf8'), cut: start > 0 };
};
const firstAsk = (p) => {
  for (const line of read(p, 'start', 64 * 1024).s.split('\\n')) {
    let o; try { o = JSON.parse(line); } catch { continue; }
    let t = '';
    if (o && o.type === 'user' && o.message && !o.isMeta) { const c = o.message.content; t = typeof c === 'string' ? c : Array.isArray(c) ? (c.find((x) => x && x.type === 'text') || {}).text || '' : ''; }
    const it = o && o.type === 'response_item' ? o.payload : o;
    if (!t && it && it.type === 'message' && it.role === 'user' && Array.isArray(it.content)) t = (it.content.find((x) => x && x.type === 'input_text') || {}).text || '';
    t = String(t || '').trim();
    if (t && !t.startsWith('<')) return t.slice(0, 200);
  }
  return '';
};
if (process.env.CREW_CHAT_LIST === '1') {
  for (const f of all.slice(0, 20)) process.stdout.write(JSON.stringify({ id: f.id, m: f.m, title: firstAsk(f.p) }) + '\\n');
} else {
  const best = want ? all.find((f) => f.id === want) : all[0];
  if (best) {
    const r = read(best.p, 'end', 512 * 1024);
    process.stdout.write(r.cut ? r.s.slice(r.s.indexOf('\\n') + 1) : r.s);
  }
}
`;

async function runSessionScript(ws: { sandboxName: string; agent: string }, env: Record<string, string>): Promise<string> {
  try {
    const sbx = await getSandbox(ws.sandboxName);
    const run = await sbx.runCommand({ cmd: 'node', args: ['-e', SESSION_SCRIPT], env: { CREW_CHAT_AGENT: ws.agent, ...env }, cwd: REPO_DIR });
    if (run.exitCode !== 0) return '';
    return (await run.stdout().catch(() => '')).slice(0, 600 * 1024);
  } catch {
    throw new CrewError('sandbox_gone', 409);
  }
}

// ---------- Archivos del repo del workspace (pestaña Archivos) ----------

type FileWs = { id: string; sandboxName: string };

async function filesScript(ws: FileWs, env: Record<string, string>): Promise<{ code: number; out: string }> {
  const { FILES_SCRIPT } = await import('./files');
  try {
    const sbx = await getSandbox(ws.sandboxName);
    const run = await sbx.runCommand({ cmd: 'node', args: ['-e', FILES_SCRIPT], env, cwd: REPO_DIR });
    return { code: run.exitCode ?? 1, out: await run.stdout().catch(() => '') };
  } catch {
    throw new CrewError('sandbox_gone', 409);
  }
}

/** Los archivos del repo (versionados y nuevos, sin los ignorados), en orden. */
export async function workspaceFileList(ws: FileWs): Promise<{ files: string[]; more: number }> {
  if (crewFake() || ws.sandboxName.startsWith('fake-')) return (await import('./files-fake')).fakeListFiles(ws.id);
  const { isRepoPath } = await import('./files');
  const r = await filesScript(ws, { CREW_FILES_OP: 'list' });
  if (r.code !== 0) throw new CrewError('sandbox_error', 502);
  try {
    const o = JSON.parse(r.out) as { files?: unknown; more?: unknown };
    const files = Array.isArray(o.files) ? o.files.filter(isRepoPath) : [];
    return { files, more: Number(o.more) || 0 };
  } catch {
    throw new CrewError('sandbox_error', 502);
  }
}

/** Un archivo del repo: texto, imagen o PDF (data: URL), binario o demasiado grande. */
export async function workspaceFileRead(ws: FileWs, path: string): Promise<import('./files').RepoFile> {
  const { mediaOf, isRepoPath } = await import('./files');
  if (!isRepoPath(path)) throw new CrewError('invalid_input', 400);
  if (crewFake() || ws.sandboxName.startsWith('fake-')) return (await import('./files-fake')).fakeReadFile(ws.id, path);
  const media = mediaOf(path);
  const r = await filesScript(ws, { CREW_FILES_OP: 'read', CREW_FILE: path, CREW_MEDIA: media?.kind ?? '' });
  if (r.code === 5) throw new CrewError('file_not_found', 404);
  if (r.code !== 0) throw new CrewError('invalid_input', 400);
  try {
    const o = JSON.parse(r.out) as { kind?: string; size?: number; sha?: string; text?: string; b64?: string };
    const base = { path, size: Number(o.size) || 0, sha: typeof o.sha === 'string' ? o.sha : '' };
    if (media && o.kind === media.kind && typeof o.b64 === 'string') return { ...base, kind: media.kind, dataUrl: `data:${media.mime};base64,${o.b64}` };
    if (o.kind === 'text' && typeof o.text === 'string') return { ...base, kind: 'text', text: o.text };
    return { ...base, kind: o.kind === 'too_large' ? 'too_large' : 'binary' };
  } catch {
    throw new CrewError('sandbox_error', 502);
  }
}

/** Guarda un archivo de texto que ya existe, solo si nadie lo cambió desde que se abrió (`base`, su sha256). */
export async function workspaceFileWrite(ws: FileWs, path: string, content: string, base: string): Promise<{ sha: string }> {
  const { isRepoPath } = await import('./files');
  if (!isRepoPath(path) || !/^[0-9a-f]{64}$/.test(base)) throw new CrewError('invalid_input', 400);
  if (crewFake() || ws.sandboxName.startsWith('fake-')) return (await import('./files-fake')).fakeWriteFile(ws.id, path, content, base);
  const src = `${CREW_DIR}/edit-${Date.now().toString(36)}.tmp`;
  try {
    await (await getSandbox(ws.sandboxName)).writeFiles([{ path: src, content: Buffer.from(content) }]);
  } catch {
    throw new CrewError('sandbox_gone', 409);
  }
  const r = await filesScript(ws, { CREW_FILES_OP: 'write', CREW_FILE: path, CREW_BASE: base, CREW_SRC: src });
  if (r.code === 3) throw new CrewError('file_changed', 409);
  if (r.code === 5) throw new CrewError('file_not_found', 404);
  if (r.code !== 0) throw new CrewError('invalid_input', 400);
  try {
    const o = JSON.parse(r.out) as { sha?: unknown };
    return { sha: typeof o.sha === 'string' ? o.sha : '' };
  } catch {
    return { sha: '' };
  }
}

/**
 * El JSONL de una sesión del agente del workspace: la más nueva, o la de `session` (vacío si no hay). Se lee al
 * mirarlo; nada se guarda.
 */
export async function workspaceSessionLog(ws: { id: string; sandboxName: string; agent: string }, session = ''): Promise<string> {
  if (session && !isSessionId(session)) throw new CrewError('invalid_input', 400);
  if (crewFake() || ws.sandboxName.startsWith('fake-')) return (await import('./term-fake')).fakeSessionLog(ws.id, session);
  if (ws.agent !== 'claude-code' && ws.agent !== 'codex') return '';
  return runSessionScript(ws, session ? { CREW_CHAT_SESSION: session } : {});
}

/** Las sesiones guardadas del agente del workspace, de la más nueva a la más vieja (sin los textos: el título va crudo). */
export async function workspaceSessionList(ws: { id: string; sandboxName: string; agent: string }): Promise<Array<{ id: string; updatedAt: string; title: string }>> {
  if (crewFake() || ws.sandboxName.startsWith('fake-')) return (await import('./term-fake')).fakeSessionList(ws.id);
  if (ws.agent !== 'claude-code' && ws.agent !== 'codex') return [];
  const out: Array<{ id: string; updatedAt: string; title: string }> = [];
  for (const line of (await runSessionScript(ws, { CREW_CHAT_LIST: '1' })).split('\n')) {
    try {
      const o = JSON.parse(line) as { id?: unknown; m?: unknown; title?: unknown };
      if (!isSessionId(o.id) || typeof o.m !== 'number') continue;
      out.push({ id: o.id, updatedAt: new Date(o.m).toISOString(), title: typeof o.title === 'string' ? o.title : '' });
    } catch {
      // línea rota
    }
  }
  return out.slice(0, 20);
}

/** Detiene la VM de un workspace (archivar): la próxima vez que se use vuelve con sus archivos. Nunca falla. */
export async function stopWorkspaceVm(sandboxName: string): Promise<void> {
  if (!sandboxName || sandboxName.startsWith('fake-') || crewFake()) return;
  try {
    await (await getSandbox(sandboxName)).stop();
  } catch {
    // Ya detenida.
  }
}

/** El puerto que muestra la vista previa de cada VM de prueba (en memoria, como el portero de una VM de verdad). */
const fakePreviews = ((globalThis as unknown as { __crewFakePreviews?: Map<string, number> }).__crewFakePreviews ??= new Map());

/** El puerto de la vista previa de una VM de prueba (para el proxy en modo de prueba). */
export function fakePreviewPort(sandboxName: string): number | null {
  return fakePreviews.get(sandboxName) ?? null;
}

/** Dirección del portero de cada VM (la de la plataforma, *.vercel.run), por instancia: pedirla a la API cuesta. */
const gateDomains = new Map<string, { domain: string; until: number }>();
const GATE_DOMAIN_TTL_MS = 5 * 60_000;

async function gateStatus(domain: string, key: string): Promise<number | null> {
  try {
    const r = await fetch(`${domain}/__zs_gate/status`, { headers: { 'x-zs-gate': key }, signal: AbortSignal.timeout(4000), cache: 'no-store' });
    if (!r.ok || r.headers.get('x-zs-gate') !== '1') return null;
    const target = Number(((await r.json()) as { target?: unknown }).target);
    return isPreviewPort(target) ? target : null;
  } catch {
    return null;
  }
}

/** Arranca (o reinicia) el portero apuntando a `port`, y lo guarda en la VM para volver a levantarlo si se detiene. */
async function startGate(sbx: SandboxInstance, port: number): Promise<void> {
  const { gateKey } = await import('./preview-auth');
  const { GATE_PORT_FILE, GATE_SCRIPT, GATE_SCRIPT_PATH, gateStopScript } = await import('./preview-gate');
  await sbx.writeFiles([
    { path: GATE_SCRIPT_PATH, content: Buffer.from(GATE_SCRIPT) },
    { path: GATE_PORT_FILE, content: Buffer.from(String(port)) },
  ]);
  await sbx.runCommand({ cmd: 'bash', args: ['-c', gateStopScript()] });
  await sbx.runCommand({
    cmd: 'node',
    args: [GATE_SCRIPT_PATH],
    env: { CREW_GATE_KEY: gateKey(sbx.name), CREW_GATE_PORT: String(PREVIEW_GATE_PORT), CREW_GATE_TARGET: String(port) },
    detached: true,
  });
}

/**
 * La vista previa de un workspace: el puerto del dev server que muestra ahora, o null. Sin escrituras en la base:
 * el puerto vive en la VM (el portero y un archivo). Si la VM publica otro puerto (vistas previas de antes del
 * portero, con link público), lo cierra.
 */
export async function workspacePreview(sandboxName: string): Promise<{ port: number } | null> {
  if (crewFake() || sandboxName.startsWith('fake-')) {
    const port = fakePreviews.get(sandboxName);
    return port ? { port } : null;
  }
  try {
    const sbx = await getSandbox(sandboxName);
    const routes = sbx.routes;
    if (routes.some((r) => r.port !== PREVIEW_GATE_PORT)) {
      await sbx.update({ ports: routes.some((r) => r.port === PREVIEW_GATE_PORT) ? [PREVIEW_GATE_PORT] : [] });
    }
    if (!routes.some((r) => r.port === PREVIEW_GATE_PORT)) return null;
    const domain = sbx.domain(PREVIEW_GATE_PORT);
    gateDomains.set(sandboxName, { domain, until: Date.now() + GATE_DOMAIN_TTL_MS });
    const { gateKey } = await import('./preview-auth');
    const live = await gateStatus(domain, gateKey(sandboxName));
    if (live) return { port: live };
    const port = await reviveGate(sbx);
    return port ? { port } : null;
  } catch (err) {
    if (err instanceof CrewError) throw err;
    throw new CrewError('sandbox_gone', 409);
  }
}

/** El portero no contesta (la VM se detuvo y volvió): lo vuelve a levantar con el puerto guardado. */
async function reviveGate(sbx: SandboxInstance): Promise<number | null> {
  const { GATE_PORT_FILE } = await import('./preview-gate');
  const read = await sbx.runCommand({ cmd: 'cat', args: [GATE_PORT_FILE] });
  const port = Number((await read.stdout().catch(() => '')).trim());
  if (read.exitCode !== 0 || !isPreviewPort(port)) return null;
  await startGate(sbx, port);
  return port;
}

const revived = new Map<string, number>();

/**
 * Para el proxy: la dirección del portero de la VM (con caché). `revive`: el portero no contestó, levantarlo de
 * nuevo (a lo sumo una vez cada 20 segundos por VM e instancia). null si la VM ya no publica la vista previa.
 */
export async function previewUpstream(sandboxName: string, opts: { revive?: boolean } = {}): Promise<{ domain: string; key: string } | null> {
  const { gateKey } = await import('./preview-auth');
  const key = gateKey(sandboxName);
  const now = Date.now();
  const hit = gateDomains.get(sandboxName);
  if (hit && hit.until > now && !opts.revive) return { domain: hit.domain, key };
  try {
    const sbx = await getSandbox(sandboxName);
    if (!sbx.routes.some((r) => r.port === PREVIEW_GATE_PORT)) {
      gateDomains.delete(sandboxName);
      return null;
    }
    const domain = sbx.domain(PREVIEW_GATE_PORT);
    gateDomains.set(sandboxName, { domain, until: now + GATE_DOMAIN_TTL_MS });
    if (opts.revive && (revived.get(sandboxName) ?? 0) + 20_000 < now) {
      revived.set(sandboxName, now);
      await reviveGate(sbx);
    }
    return { domain, key };
  } catch {
    return null;
  }
}

/** La VM sigue prendida mientras alguien mira la vista previa: a lo sumo un pedido cada 4 minutos por VM e instancia. */
const kept = new Map<string, number>();
export function keepPreviewVm(sandboxName: string): void {
  const now = Date.now();
  if ((kept.get(sandboxName) ?? 0) + 4 * 60_000 > now) return;
  kept.set(sandboxName, now);
  void getSandbox(sandboxName)
    .then((sbx) => sbx.extendTimeout(5 * 60_000))
    .catch(() => {});
}

/**
 * Muestra un puerto de la VM en la vista previa (reemplaza al que hubiera) o la apaga con null. Lo único que se
 * publica es el portero (PREVIEW_GATE_PORT), que sin la clave del servidor no deja pasar nada.
 */
export async function setWorkspacePreview(sandboxName: string, port: number | null): Promise<{ port: number } | null> {
  if (port !== null && !isPreviewPort(port)) throw new CrewError('invalid_input', 400);
  if (crewFake() || sandboxName.startsWith('fake-')) {
    if (port === null) fakePreviews.delete(sandboxName);
    else fakePreviews.set(sandboxName, port);
    return workspacePreview(sandboxName);
  }
  gateDomains.delete(sandboxName);
  try {
    const sbx = await getSandbox(sandboxName);
    if (port === null) {
      const { GATE_PORT_FILE, gateStopScript } = await import('./preview-gate');
      await sbx.update({ ports: [] });
      await sbx.runCommand({ cmd: 'bash', args: ['-c', `${gateStopScript().replace(/exit 0\n$/, '')}rm -f ${GATE_PORT_FILE}\nexit 0\n`] });
      return null;
    }
    await startGate(sbx, port);
    await sbx.update({ ports: [PREVIEW_GATE_PORT] });
  } catch (err) {
    if (err instanceof CrewError) throw err;
    throw new CrewError('sandbox_gone', 409);
  }
  return { port };
}

/** Borra la VM de un workspace y sus instantáneas. Nunca falla. */
export async function deleteWorkspaceVm(sandboxName: string): Promise<void> {
  if (!sandboxName || sandboxName.startsWith('fake-') || crewFake()) return;
  try {
    await (await getSandbox(sandboxName)).delete();
  } catch {
    // Ya no existe.
  }
}

// ---------- Terminal interactiva de un workspace (PTY de la VM) ----------

/** El comando de una pestaña: una sesión de tmux con su id (reconectar la retoma) que corre el agente o un shell. */
export function ptyCommand(tab: string, kind: 'agent' | 'terminal', agent: string, resume = ''): string[] {
  if (!/^[a-z][a-z0-9]{1,39}$/.test(tab)) throw new CrewError('invalid_input', 400);
  if (resume && !isSessionId(resume)) throw new CrewError('invalid_input', 400);
  const cli = isWsCli(agent) ? WS_CLI[agent] : null;
  const bin = `${TOOLS_DIR}/node_modules/.bin/${cli?.bin ?? 'claude'}`;
  // El pedido del issue (si el workspace salió de uno) entra como primer mensaje de la primera sesión del agente que
  // arranca, y el archivo se borra: una sola vez, sin pasar por el navegador. Los agentes sin `seed: 'arg'` arrancan
  // vacíos.
  const seed = `${CREW_DIR}/seed.txt`;
  // Retomar una sesión guardada (desde el chat): `claude --resume <id>` o `codex resume <id>`; el id es un UUID.
  const again = resume && (agent === 'claude-code' || agent === 'codex') ? (agent === 'codex' ? `${bin} resume ${resume}` : `${bin} --resume ${resume}`) : '';
  const inner =
    kind !== 'agent' || !cli
      ? 'bash -l'
      : again
        ? `${again}; exec bash -l`
        : cli.seed === 'arg'
          ? `p=$(cat ${seed} 2>/dev/null); rm -f ${seed}; if [ -n "$p" ]; then ${bin} "$p"; else ${bin}; fi; exec bash -l`
          : `${bin}; exec bash -l`;
  // Las variables del agente (solo la clave propia del workspace) se cargan en la sesión; nada viaja en el pedido.
  const script = `set -a; [ -f ${CREW_DIR}/agent.env ] && . ${CREW_DIR}/agent.env; set +a; cd ${REPO_DIR}; exec tmux new-session -A -s ${tab} ${shellQuote(inner)}`;
  return ['bash', '-lc', script];
}

/** Mensaje de control del navegador: solo el tamaño, acotado. */
export function parseResize(text: string): { cols: number; rows: number } | null {
  try {
    const m = JSON.parse(text) as { type?: unknown; cols?: unknown; rows?: unknown };
    if (m.type !== 'resize') return null;
    const cols = Math.trunc(Number(m.cols));
    const rows = Math.trunc(Number(m.rows));
    if (!(cols >= 2 && cols <= 500 && rows >= 1 && rows <= 300)) return null;
    return { cols, rows };
  } catch {
    return null;
  }
}

type WsLike = {
  readyState: number;
  send: (data: string | Buffer | Uint8Array, opts?: { binary?: boolean }) => void;
  close: (code?: number, reason?: string) => void;
  on: (ev: string, fn: (...args: never[]) => void) => unknown;
  once: (ev: string, fn: (...args: never[]) => void) => unknown;
};

/**
 * Puente entre el WebSocket del navegador y la PTY de la VM (el protocolo de `sandbox exec --interactive`: un
 * mensaje `start` con el comando, binario en los dos sentidos y `resize`/`exit` como texto JSON). Mientras está
 * abierto, estira el tiempo de la VM de a 5 minutos. Termina cuando se cierra cualquiera de los dos lados.
 */
export async function openWorkspacePty(
  opts: { sandboxName: string; tab: string; kind: 'agent' | 'terminal'; agent: string; cols: number; rows: number; resume?: string },
  client: WsLike,
): Promise<void> {
  const OPEN = 1;
  const fail = (code: string) => {
    if (client.readyState === OPEN) client.send(JSON.stringify({ type: 'error', error: code }));
    client.close(1011, code);
  };
  let sbx: SandboxInstance;
  let pty: { url: string; token: string };
  const [cmd, ...args] = ptyCommand(opts.tab, opts.kind, opts.agent, opts.resume ?? '');
  try {
    sbx = await getSandbox(opts.sandboxName);
    pty = await sbx.openInteractive();
  } catch {
    return fail('sandbox_gone');
  }
  const { WebSocket } = await import('ws');
  let upstream: InstanceType<typeof WebSocket>;
  try {
    upstream = new WebSocket(`${pty.url}?token=${encodeURIComponent(pty.token)}`);
    await new Promise<void>((resolve, reject) => {
      upstream.once('open', () => resolve());
      upstream.once('error', (e) => reject(e));
    });
  } catch {
    return fail('terminal_unavailable');
  }
  upstream.send(
    JSON.stringify({ type: 'start', command: cmd, args, env: ['TERM=xterm-256color', 'COLORTERM=truecolor', 'LANG=C.UTF-8'], cwd: REPO_DIR, cols: opts.cols, rows: opts.rows }),
  );
  // La VM sigue prendida mientras alguien mira (como `sandbox exec --interactive`).
  const keep = setInterval(() => void sbx.extendTimeout(5 * 60_000).catch(() => {}), 4 * 60_000);
  upstream.on('message', (data: Buffer, isBinary: boolean) => {
    if (client.readyState !== OPEN) return;
    if (isBinary) return client.send(data, { binary: true });
    try {
      const m = JSON.parse(data.toString()) as { type?: string; code?: unknown };
      if (m.type === 'exit') client.send(JSON.stringify({ type: 'exit', code: typeof m.code === 'number' ? m.code : 0 }));
    } catch {
      client.send(data, { binary: true });
    }
  });
  client.on('message', ((data: Buffer, isBinary: boolean) => {
    if (upstream.readyState !== OPEN) return;
    if (isBinary) {
      if (data.length <= WS_LIMITS.input) upstream.send(data, { binary: true });
      return;
    }
    const r = parseResize(data.toString());
    if (r) upstream.send(JSON.stringify({ type: 'resize', ...r }));
  }) as never);
  await new Promise<void>((resolve) => {
    const done = () => {
      clearInterval(keep);
      try {
        upstream.close();
      } catch {
        // ya cerrado
      }
      try {
        client.close();
      } catch {
        // ya cerrado
      }
      resolve();
    };
    upstream.once('close', done);
    upstream.once('error', done);
    client.once('close', done);
    client.once('error', done);
  });
}
