/**
 * Crew: tipos y reglas puras (sin base ni red). Las usan el servidor, los componentes y los tests.
 */

export class CrewError extends Error {
  constructor(
    public code: string,
    public status = 400,
  ) {
    super(code);
  }
}

export const CREW_AGENTS = ['claude-code', 'codex'] as const;
export type CrewAgent = (typeof CREW_AGENTS)[number];

/**
 * queued: creada, espera una VM. starting: alguien la tomó y está armando la VM. running: el agente trabaja.
 * done / failed / canceled: terminó (done con o sin cambios).
 */
export const CREW_STATUSES = ['queued', 'starting', 'running', 'done', 'failed', 'canceled'] as const;
export type CrewStatus = (typeof CREW_STATUSES)[number];

export const ACTIVE_STATUSES: readonly CrewStatus[] = ['queued', 'starting', 'running'];

export function isActive(status: string): boolean {
  return (ACTIVE_STATUSES as readonly string[]).includes(status);
}

export const LIMITS = {
  title: 140,
  prompt: 8000,
  branch: 120,
  /** Tareas en curso a la vez por persona. */
  activePerPerson: 6,
  /** Salida que se guarda al terminar (la cola), en caracteres. */
  logTail: 60_000,
  /** Diff que se guarda para mirar, en caracteres. */
  patch: 400_000,
  /** Archivos que puede tocar una tarea para abrir el PR. */
  files: 300,
  /** Tamaño total de los archivos del PR (base64), en caracteres. */
  filesBytes: 1_500_000,
  /** Minutos que puede correr un agente antes de que se corte. */
  runMinutes: 30,
  /** Pedidos de seguimiento por tarea. */
  followUps: 20,
  /** Salida que se guarda de cada ronda anterior (el final), en caracteres. */
  turnLog: 20_000,
  /** El comando de preparación del entorno de un repo, en caracteres. */
  setup: 4000,
  /** Minutos que puede tardar la preparación del entorno antes de que se corte. */
  setupMinutes: 10,
  /** Notas en líneas del diff que viajan con un seguimiento. */
  notes: 30,
  /** Texto de una nota, en caracteres. */
  note: 1000,
  /** La línea de código que se copia en la nota, en caracteres. */
  noteCode: 200,
} as const;

/** Una ronda anterior de una tarea: el pedido original o un seguimiento, ya terminada. */
export interface TurnDto {
  prompt: string;
  status: CrewStatus;
  error: string;
  /** El final de su salida (sin secretos: viene de la salida ya limpia). */
  log: string;
  startedAt: string | null;
  finishedAt: string | null;
  /** Lo que gastó esa ronda en dólares (rondas viejas o sin agente: sin dato). */
  costUsd?: number;
}

export interface TaskDto {
  id: string;
  repo: string;
  baseBranch: string;
  branch: string;
  title: string;
  prompt: string;
  agent: CrewAgent;
  status: CrewStatus;
  shared: boolean;
  /** Es de quien mira (puede abrir el PR, cancelar, borrar). */
  mine: boolean;
  ownerName: string;
  error: string;
  filesChanged: number;
  additions: number;
  deletions: number;
  prUrl: string;
  prNumber: number | null;
  /** Seguimientos que lleva (0 = solo el pedido original). */
  round: number;
  /** El pedido de la ronda actual: el seguimiento, o el pedido original en la ronda 0. */
  currentPrompt: string;
  /** El pull request tiene los cambios hasta esta ronda (si es menor que `round`, hay cambios para subir). */
  prRound: number;
  /** El issue de Track del que salió la tarea ('' si no salió de uno). */
  trackIssueId: string;
  /** Con qué clave del modelo arrancó la última ronda. */
  keySource: KeySource;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** El entorno de un repo: el comando que prepara la VM antes del agente (instalar dependencias, generar archivos). */
export interface RepoEnvDto {
  repo: string;
  setup: string;
  updatedAt: string | null;
  updatedBy: string;
}

export interface RepoOption {
  repo: string;
  connectionId: string;
  account: string;
}

/** Lo que falta para correr agentes de verdad en este servidor. */
/** Proveedores de la clave del modelo: Anthropic para Claude Code, OpenAI para Codex. */
export const MODEL_PROVIDERS = ['anthropic', 'openai'] as const;
export type ModelProvider = (typeof MODEL_PROVIDERS)[number];
export const PROVIDER_OF: Record<CrewAgent, ModelProvider> = { 'claude-code': 'anthropic', codex: 'openai' };

/** Las claves propias de un workspace, ya descifradas (server-only en la práctica). */
export type ModelKeys = Partial<Record<ModelProvider, string>>;

/** Con qué clave corrió una ronda: la del workspace o la del servidor ('' en tareas viejas). */
export type KeySource = 'workspace' | 'server' | '';

/** La clave del workspace para un proveedor, sin el valor: si hay una, sus últimos caracteres, quién y cuándo. */
export interface ModelKeyDto {
  provider: ModelProvider;
  set: boolean;
  hint: string;
  updatedAt: string | null;
  updatedBy: string;
}

/**
 * Normaliza y valida una clave pegada: sin espacios, con la forma de cada proveedor (sk-ant-… para Anthropic; sk-…
 * para OpenAI, que no sea de Anthropic) y largo razonable. null si no sirve.
 */
export function cleanModelKey(provider: ModelProvider, raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const key = raw.trim();
  if (key.length < 20 || key.length > 300 || /\s/.test(key) || !/^[A-Za-z0-9_\-]+$/.test(key)) return null;
  if (provider === 'anthropic') return key.startsWith('sk-ant-') ? key : null;
  return key.startsWith('sk-') && !key.startsWith('sk-ant-') ? key : null;
}

/** Los últimos 4 caracteres, para reconocer la clave sin mostrarla. */
export function keyHint(key: string): string {
  return key.slice(-4);
}

export type RunnerMissing = 'sandbox' | 'agent_key';

export interface RunnerState {
  /** Corre agentes (o el corredor de prueba). */
  ready: boolean;
  fake: boolean;
  missing: RunnerMissing[];
  agents: CrewAgent[];
  /** Proveedores que usan la clave propia del workspace (en lugar de la del servidor). */
  workspaceKeys?: ModelProvider[];
}

export function clip(text: unknown, max: number): string {
  if (typeof text !== 'string') return '';
  const t = text.replace(/\u0000/g, '');
  return t.length <= max ? t : t.slice(0, max);
}

export function isRepoName(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9-]{1,39}\/(?!\.\.?$)[A-Za-z0-9_.-]{1,100}$/.test(v);
}

/** Nombre de rama válido para git y seguro para pasar como argumento (sin espacios, sin '..', sin empezar con '-'). */
export function isBranchName(v: unknown): v is string {
  if (typeof v !== 'string' || !v || v.length > LIMITS.branch) return false;
  if (!/^[A-Za-z0-9._/-]+$/.test(v)) return false;
  if (v.startsWith('-') || v.startsWith('/') || v.endsWith('/') || v.endsWith('.') || v.endsWith('.lock')) return false;
  if (v.includes('..') || v.includes('//') || v.includes('/.') || v.startsWith('.')) return false;
  return true;
}

/** Rama propia de una tarea: crew/<palabras del título>-<id corto>. */
export function branchFor(title: string, id: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  const short = id.replace(/[^a-z0-9]/gi, '').slice(0, 6).toLowerCase();
  return `crew/${slug ? `${slug}-` : ''}${short}`;
}

/** Una tarea nueva desde un issue de Track: el diálogo viene lleno con esto. */
export interface CrewIssuePrefill {
  issueId: string;
  identifier: string;
  title: string;
  prompt: string;
}

/**
 * Tarea desde un issue de Track: el identificador va adelante en el título (y así en la rama y en el PR), que es lo
 * que la integración de GitHub de Track usa para vincular el PR al issue.
 */
export function issueTaskTitle(identifier: string, title: string): string {
  return clip(`${identifier} ${title.replace(/\s+/g, ' ').trim()}`.trim(), LIMITS.title);
}

/** El pedido inicial de una tarea desde un issue: identificador y título, la descripción y el link al issue. */
export function issueTaskPrompt(issue: { identifier: string; title: string; description: string; url: string }): string {
  const parts = [`${issue.identifier}: ${issue.title.trim()}`, issue.description.trim(), `Track: ${issue.url}`].filter(Boolean);
  return clip(parts.join('\n\n'), LIMITS.prompt);
}

/** Cuerpo del PR: el pedido, de dónde sale y, si la tarea salió de un issue de Track, "Fixes <id>" para que lo cierre. */
export function prBodyFor(r: { prompt: string; agent: string; branch: string; baseBranch: string; closes?: string }): string {
  const lines = [
    clip(r.prompt, 3000),
    '',
    `Made by a ${r.agent === 'codex' ? 'Codex' : 'Claude Code'} agent in Crew (zerosoft), branch \`${r.branch}\` from \`${r.baseBranch}\`.`,
  ];
  if (r.closes && /^[A-Za-z0-9][A-Za-z0-9-]{0,40}-\d{1,9}$/.test(r.closes)) lines.push('', `Fixes ${r.closes}`);
  return lines.join('\n');
}

/** Título por defecto: la primera línea del prompt, recortada. */
export function titleFromPrompt(prompt: string): string {
  const first = prompt.trim().split(/\r?\n/)[0] ?? '';
  return clip(first.replace(/\s+/g, ' ').trim(), 80) || 'Task';
}

/**
 * Saca de un texto cualquier secreto conocido (claves que el servidor le pasó a la VM). Se aplica a toda salida
 * antes de mostrarla o guardarla. Secretos de menos de 8 caracteres no se buscan (no son secretos reales).
 */
export function redact(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const s of secrets) {
    if (!s || s.length < 8) continue;
    out = out.split(s).join('[redacted]');
  }
  // Tokens con forma conocida aunque no los hayamos pasado nosotros.
  return out
    .replace(/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, '[redacted]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[redacted]')
    .replace(/\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}\b/g, '[redacted]')
    .replace(/\bx-access-token:[^@\s]+@/g, 'x-access-token:[redacted]@');
}

export interface ChangedFile {
  path: string;
  status: 'added' | 'modified' | 'deleted';
  /** Contenido nuevo en base64 (vacío si se borró). */
  content: string;
  /** "100644" o "100755". */
  mode: string;
}

/** Ruta de un archivo que se puede escribir en el PR: relativa, sin '..', fuera de .git. */
export function isSafePath(p: unknown): p is string {
  if (typeof p !== 'string' || !p || p.length > 400) return false;
  if (p.startsWith('/') || p.includes('\\') || p.includes('\u0000')) return false;
  const parts = p.split('/');
  if (parts.some((x) => !x || x === '.' || x === '..')) return false;
  if (parts[0] === '.git') return false;
  return true;
}

/** Valida y normaliza los archivos que devolvió la VM. Lo que no cumple, afuera (y se cuenta). */
export function cleanFiles(raw: unknown): { files: ChangedFile[]; dropped: number } {
  if (!Array.isArray(raw)) return { files: [], dropped: 0 };
  const files: ChangedFile[] = [];
  let dropped = 0;
  let total = 0;
  for (const r of raw) {
    const o = r && typeof r === 'object' ? (r as Record<string, unknown>) : {};
    const status = o.status === 'added' || o.status === 'modified' || o.status === 'deleted' ? o.status : null;
    const content = typeof o.content === 'string' ? o.content : '';
    if (!status || !isSafePath(o.path) || (status !== 'deleted' && !/^[A-Za-z0-9+/=]*$/.test(content))) {
      dropped += 1;
      continue;
    }
    if (files.length >= LIMITS.files || total + content.length > LIMITS.filesBytes) {
      dropped += 1;
      continue;
    }
    total += content.length;
    files.push({ path: o.path, status, content: status === 'deleted' ? '' : content, mode: o.mode === '100755' ? '100755' : '100644' });
  }
  return { files, dropped };
}

// ---------- Diff ----------

export interface DiffLine {
  kind: 'add' | 'del' | 'ctx' | 'hunk';
  text: string;
  oldNo: number | null;
  newNo: number | null;
}

export interface DiffFile {
  path: string;
  oldPath: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  binary: boolean;
  additions: number;
  deletions: number;
  lines: DiffLine[];
}

/** Parte un diff unificado de git en archivos y líneas con sus números. */
export function parsePatch(patch: string): DiffFile[] {
  const files: DiffFile[] = [];
  let cur: DiffFile | null = null;
  let oldNo = 0;
  let newNo = 0;
  const rows = patch.split('\n');
  for (let i = 0; i < rows.length; i += 1) {
    // Una línea de contexto vacía que algún editor dejó sin su espacio sigue siendo contexto (salvo el final del texto).
    const raw = rows[i] === '' && i < rows.length - 1 ? ' ' : rows[i];
    if (raw.startsWith('diff --git ')) {
      const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(raw);
      cur = { path: m?.[2] ?? raw.slice(11), oldPath: m?.[1] ?? '', status: 'modified', binary: false, additions: 0, deletions: 0, lines: [] };
      files.push(cur);
      continue;
    }
    if (!cur) continue;
    if (raw.startsWith('new file mode')) cur.status = 'added';
    else if (raw.startsWith('deleted file mode')) cur.status = 'deleted';
    else if (raw.startsWith('rename from ')) cur.status = 'renamed';
    else if (raw.startsWith('Binary files ') || raw.startsWith('GIT binary patch')) cur.binary = true;
    else if (raw.startsWith('@@')) {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
      oldNo = m ? Number(m[1]) : 0;
      newNo = m ? Number(m[2]) : 0;
      cur.lines.push({ kind: 'hunk', text: raw, oldNo: null, newNo: null });
    } else if (cur.lines.length && !cur.binary) {
      if (raw.startsWith('+') && !raw.startsWith('+++ ')) {
        cur.lines.push({ kind: 'add', text: raw.slice(1), oldNo: null, newNo: newNo++ });
        cur.additions += 1;
      } else if (raw.startsWith('-') && !raw.startsWith('--- ')) {
        cur.lines.push({ kind: 'del', text: raw.slice(1), oldNo: oldNo++, newNo: null });
        cur.deletions += 1;
      } else if (raw.startsWith(' ')) {
        cur.lines.push({ kind: 'ctx', text: raw.slice(1), oldNo: oldNo++, newNo: newNo++ });
      }
    }
  }
  return files;
}

// ---------- Notas en el diff ----------

/**
 * Una nota de quien revisa sobre una línea del diff. Vive en el navegador (borrador) hasta que sale con un seguimiento:
 * ahí se vuelve parte del pedido al agente. Las líneas agregadas y de contexto se cuentan con la numeración nueva; las
 * borradas, con la vieja.
 */
export interface DiffNote {
  path: string;
  kind: 'add' | 'del' | 'ctx';
  line: number;
  code: string;
  text: string;
}

/** La identidad de una línea del diff: archivo, lado y número. Una nota por línea. */
export function noteKey(n: Pick<DiffNote, 'path' | 'kind' | 'line'>): string {
  return `${n.path}\n${n.kind === 'del' ? 'o' : 'n'}${n.line}`;
}

/** Las notas que mandó el navegador, limpias: sin vacías, sin repetidas por línea, recortadas y en orden de archivo y línea. */
export function cleanNotes(raw: readonly DiffNote[] | undefined): DiffNote[] {
  const byKey = new Map<string, DiffNote>();
  for (const n of raw ?? []) {
    const text = clip(String(n.text ?? '').trim(), LIMITS.note);
    const path = String(n.path ?? '').trim();
    const line = Math.trunc(Number(n.line));
    if (!text || !path || !Number.isFinite(line) || line < 1) continue;
    const kind = n.kind === 'add' || n.kind === 'del' ? n.kind : 'ctx';
    const note: DiffNote = { path, kind, line, code: clip(String(n.code ?? '').replace(/\s+$/, ''), LIMITS.noteCode), text };
    byKey.set(noteKey(note), note);
  }
  return [...byKey.values()]
    .sort((a, b) => (a.path === b.path ? a.line - b.line : a.path < b.path ? -1 : 1))
    .slice(0, LIMITS.notes);
}

/**
 * El pedido de seguimiento con las notas del diff. El texto para el agente va en inglés, como el resto de sus
 * instrucciones; cada nota dice archivo, línea, la línea de código y lo que pidió la persona.
 */
export function followUpPrompt(prompt: string, notes: readonly DiffNote[]): string {
  const text = prompt.trim();
  if (!notes.length) return text;
  const lead = text
    ? 'Also address these review notes on the current diff. Each one points at a line of the changes:'
    : 'Address these review notes on the current diff. Each one points at a line of the changes:';
  const items = notes.map((n, i) => {
    const where = n.kind === 'del' ? `removed line ${n.line} (old numbering)` : n.kind === 'add' ? `added line ${n.line}` : `line ${n.line}`;
    const code = n.code.trim() ? [`   > ${n.code}`] : [];
    return [`${i + 1}. ${n.path}, ${where}:`, ...code, `   ${n.text.replace(/\n/g, '\n   ')}`].join('\n');
  });
  return [...(text ? [text, ''] : []), lead, ...items].join('\n');
}

// ---------- Seguimientos ----------

/** El final de un texto (la salida importa por cómo terminó). */
export function tail(text: unknown, max: number): string {
  if (typeof text !== 'string') return '';
  return text.length <= max ? text : text.slice(text.length - max);
}

/** Las rondas anteriores guardadas en crew_tasks.turns. Lo que no tiene forma de ronda, afuera. */
export function parseTurns(raw: unknown): TurnDto[] {
  let list: unknown;
  try {
    list = typeof raw === 'string' ? JSON.parse(raw || '[]') : raw;
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const out: TurnDto[] = [];
  for (const r of list) {
    const o = r && typeof r === 'object' ? (r as Record<string, unknown>) : null;
    if (!o || typeof o.prompt !== 'string') continue;
    const status = CREW_STATUSES.find((s) => s === o.status) ?? 'failed';
    out.push({
      prompt: clip(o.prompt, LIMITS.prompt),
      status: isActive(status) ? 'failed' : status,
      error: typeof o.error === 'string' ? clip(o.error, 80) : '',
      log: tail(o.log, LIMITS.turnLog),
      startedAt: typeof o.startedAt === 'string' ? o.startedAt : null,
      finishedAt: typeof o.finishedAt === 'string' ? o.finishedAt : null,
    });
  }
  return out.slice(-LIMITS.followUps);
}

/** Se le puede mandar un seguimiento: es tuya, terminó y no se pasó del tope. */
export function canFollowUp(task: Pick<TaskDto, 'mine' | 'status' | 'round'>): boolean {
  return task.mine && !isActive(task.status) && task.round < LIMITS.followUps;
}

/** El PR ya existe y un seguimiento dejó cambios que todavía no subieron. */
export function canPushPr(task: Pick<TaskDto, 'mine' | 'status' | 'round' | 'prRound' | 'prUrl' | 'filesChanged'>): boolean {
  return task.mine && task.status === 'done' && !!task.prUrl && task.round > task.prRound && task.filesChanged > 0;
}

/** ¿Pasa el issue a "en curso" cuando Crew lo toma? Solo desde backlog, por hacer o triage (nunca hecho ni cancelado). */
export function crewShouldStart(category: string, triage: boolean): boolean {
  if (category === 'done' || category === 'cancelled' || category === 'in_progress') return false;
  return triage || category === 'backlog' || category === 'todo' || !category;
}

// ---------- Gasto ----------

/**
 * Lo que gastó una ronda del agente. Claude Code informa el costo al terminar (total_cost_usd); Codex solo informa
 * los tokens, y el costo se estima con CODEX_USD_PER_MTOK (estimated: true).
 */
export interface RunUsage {
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  estimated: boolean;
}

/** Precio de referencia para estimar lo que gasta Codex: dólares por millón de tokens (entrada y salida juntas). */
export const CODEX_USD_PER_MTOK = 5;

/** Tope mensual más alto que se acepta, en dólares. */
export const SPEND_LIMIT_MAX_USD = 100_000;

/** El tope del mes y lo gastado, para los ajustes de Crew. */
export interface SpendDto {
  /** Tope del mes en dólares, null sin tope. */
  limitUsd: number | null;
  /** Lo gastado desde el primer día del mes (UTC), en dólares. */
  spentUsd: number;
  /** Parte de lo gastado es una estimación (rondas de Codex). */
  estimated: boolean;
  /** Llegó al tope: no arrancan tareas ni seguimientos nuevos hasta el mes que viene o hasta subirlo. */
  reached: boolean;
  /** Desde cuándo cuenta (ISO, primer día del mes en UTC). */
  since: string;
  updatedAt: string | null;
  updatedBy: string;
}

/** Lo que gastó una tarea en todas sus rondas. */
export interface TaskCost {
  usd: number;
  estimated: boolean;
  /** Lo que gastó la ronda actual (sin dato mientras corre o si el agente no lo informó). */
  currentUsd?: number;
}

const nonNeg = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);

/** El uso que dejó Claude Code (usage.json, escrito por fmt.cjs). null si no tiene la forma esperada. */
export function cleanUsage(raw: unknown): RunUsage | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.costUsd !== 'number' || !Number.isFinite(r.costUsd) || r.costUsd < 0) return null;
  return {
    costUsd: Math.min(r.costUsd, SPEND_LIMIT_MAX_USD),
    inputTokens: Math.floor(nonNeg(r.inputTokens)),
    outputTokens: Math.floor(nonNeg(r.outputTokens)),
    estimated: false,
  };
}

/**
 * Los tokens que informa Codex al terminar ("tokens used: 12,345", o "tokens used" y el número en la línea de abajo),
 * con el costo estimado. Toma la última vez que aparece. null si no lo dijo.
 */
export function codexUsage(log: string): RunUsage | null {
  const re = /tokens used[:\s]*\n?\s*(\d[\d,.]*)/gi;
  let last: string | null = null;
  for (let m = re.exec(log); m; m = re.exec(log)) last = m[1];
  if (!last) return null;
  const tokens = Number(last.replace(/[,.]/g, ''));
  if (!Number.isFinite(tokens) || tokens <= 0) return null;
  return { costUsd: (tokens * CODEX_USD_PER_MTOK) / 1_000_000, inputTokens: tokens, outputTokens: 0, estimated: true };
}

/** Dólares a micro-dólares (como se guarda el costo de cada ronda). */
export function toMicros(usd: number): number {
  return Math.max(0, Math.round(usd * 1_000_000));
}

/** El primer instante del mes en UTC (ISO), desde donde cuenta el gasto. */
export function monthStart(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

/**
 * Un tope escrito por una persona ("25", "12.50", "12,50", "$40") a centavos. null = sin tope ('' o null); undefined =
 * no sirve (cero, negativo, más de SPEND_LIMIT_MAX_USD, más de dos decimales o texto).
 */
export function parseLimitCents(raw: unknown): number | null | undefined {
  if (raw === null || raw === '') return null;
  let n: number;
  if (typeof raw === 'number') n = raw;
  else if (typeof raw === 'string') {
    const s = raw.trim().replace(/^\$\s*/, '').replace(',', '.');
    if (!s) return null;
    if (!/^\d+(\.\d{1,2})?$/.test(s)) return undefined;
    n = Number(s);
  } else return undefined;
  if (!Number.isFinite(n) || n <= 0 || n > SPEND_LIMIT_MAX_USD) return undefined;
  const cents = Math.round(n * 100);
  if (Math.abs(cents - n * 100) > 1e-6) return undefined;
  return cents;
}

/** Lo que queda del tope en dólares, redondeado hacia abajo al centavo (null sin tope; 0 si ya se pasó). */
export function budgetLeft(limitUsd: number | null, spentUsd: number): number | null {
  if (limitUsd === null) return null;
  return Math.max(0, Math.floor((limitUsd - spentUsd) * 100 + 1e-9) / 100);
}
