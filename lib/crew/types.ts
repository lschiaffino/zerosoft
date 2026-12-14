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
} as const;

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
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RepoOption {
  repo: string;
  connectionId: string;
  account: string;
}

/** Lo que falta para correr agentes de verdad en este servidor. */
export type RunnerMissing = 'sandbox' | 'agent_key';

export interface RunnerState {
  /** Corre agentes (o el corredor de prueba). */
  ready: boolean;
  fake: boolean;
  missing: RunnerMissing[];
  agents: CrewAgent[];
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
