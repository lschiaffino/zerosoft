/**
 * Crew: la conversación del agente de un workspace, leída de la sesión que el agente mismo guarda en la VM (Claude
 * Code: ~/.claude/projects/<repo>/<sesión>.jsonl; Codex: ~/.codex/sessions/…/rollout-*.jsonl). Para la pestaña Chat:
 * se lee cuando la mirás, nada va a la base. Este archivo solo arma los mensajes desde el JSONL (sin red ni VM).
 */
import { redact } from './types';

export type ChatRole = 'user' | 'agent' | 'tool';

/** Una línea del diff de una edición: agregada, borrada o de contexto. */
export interface ChatDiffLine {
  k: 'add' | 'del' | 'ctx';
  t: string;
}

/** Lo que cambió una edición del agente en un archivo (Edit, MultiEdit, Write de Claude Code; apply_patch de Codex). */
export interface ChatDiff {
  file: string;
  lines: ChatDiffLine[];
  /** Líneas que no entraron. */
  more: number;
}

export interface ChatMessage {
  role: ChatRole;
  text: string;
  /** Solo en herramientas que editan: el cambio de cada archivo. */
  diffs?: ChatDiff[];
}

/** Una sesión guardada del agente en la VM, para elegirla y retomarla. */
export interface ChatSession {
  /** El id que usa el agente para retomarla (un UUID). */
  id: string;
  /** Última vez que cambió (ISO). */
  updatedAt: string;
  /** El primer pedido, recortado. */
  title: string;
}

export const CHAT_LIMITS = { messages: 200, text: 4000, tool: 160, diffLines: 120, diffLine: 300, sessions: 20, title: 120 } as const;

/** El id de una sesión de Claude Code o Codex: un UUID (así nunca es un camino ni un comando). */
export function isSessionId(v: unknown): v is string {
  return typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
}

function splitLines(s: string): string[] {
  if (!s) return [];
  const out = s.replace(/\r\n/g, '\n').split('\n');
  if (out.length > 1 && out[out.length - 1] === '') out.pop();
  return out;
}

/** Arma los diffs con tope de líneas por mensaje y de largo por línea; los secretos se tapan. */
function capDiffs(raw: Array<{ file: string; lines: ChatDiffLine[] }>, secrets: readonly string[]): ChatDiff[] {
  let budget: number = CHAT_LIMITS.diffLines;
  const out: ChatDiff[] = [];
  for (const d of raw.slice(0, 10)) {
    const file = clipText(redact(d.file, [...secrets]), CHAT_LIMITS.tool);
    if (!file) continue;
    const take = d.lines.slice(0, Math.max(0, budget));
    budget -= take.length;
    out.push({
      file,
      lines: take.map((l) => ({ k: l.k, t: redact(l.t.length > CHAT_LIMITS.diffLine ? `${l.t.slice(0, CHAT_LIMITS.diffLine)}…` : l.t, [...secrets]) })),
      more: d.lines.length - take.length,
    });
  }
  return out;
}

/** Los cambios de una herramienta de Claude Code que edita (Edit, MultiEdit, Write, NotebookEdit no). */
export function claudeEditDiffs(name: string, input: unknown): Array<{ file: string; lines: ChatDiffLine[] }> {
  const o = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const file = typeof o.file_path === 'string' ? o.file_path : '';
  if (!file) return [];
  const pair = (a: unknown, b: unknown): ChatDiffLine[] => [
    ...splitLines(typeof a === 'string' ? a : '').map((t) => ({ k: 'del' as const, t })),
    ...splitLines(typeof b === 'string' ? b : '').map((t) => ({ k: 'add' as const, t })),
  ];
  if (name === 'Edit') return [{ file, lines: pair(o.old_string, o.new_string) }];
  if (name === 'MultiEdit' && Array.isArray(o.edits)) {
    const lines = (o.edits as Array<Record<string, unknown>>).flatMap((e) => (e && typeof e === 'object' ? pair(e.old_string, e.new_string) : []));
    return [{ file, lines }];
  }
  if (name === 'Write') return [{ file, lines: pair('', o.content) }];
  return [];
}

/** Los cambios de un parche de Codex (*** Begin Patch … *** Update File: x … *** End Patch). */
export function codexPatchDiffs(patch: string): Array<{ file: string; lines: ChatDiffLine[] }> {
  const out: Array<{ file: string; lines: ChatDiffLine[] }> = [];
  let cur: { file: string; lines: ChatDiffLine[] } | null = null;
  for (const line of splitLines(patch)) {
    const head = /^\*\*\* (Update|Add|Delete) File: (.+)$/.exec(line);
    if (head) {
      cur = { file: head[2].trim(), lines: [] };
      out.push(cur);
      continue;
    }
    if (!cur || line.startsWith('*** ') || line.startsWith('@@')) continue;
    if (line.startsWith('+')) cur.lines.push({ k: 'add', t: line.slice(1) });
    else if (line.startsWith('-')) cur.lines.push({ k: 'del', t: line.slice(1) });
    else if (line.startsWith(' ')) cur.lines.push({ k: 'ctx', t: line.slice(1) });
  }
  return out;
}

/** El parche de una llamada de Codex, si es apply_patch (como herramienta propia o por el shell). */
function codexPatchOf(name: string, args: unknown): string {
  if (typeof args === 'string') return name === 'apply_patch' && args.includes('*** Begin Patch') ? args : '';
  const o = args && typeof args === 'object' ? (args as Record<string, unknown>) : {};
  if (name === 'apply_patch' && typeof o.input === 'string') return o.input;
  const cmd = o.command;
  if (Array.isArray(cmd)) {
    const patch = cmd.find((x) => typeof x === 'string' && x.includes('*** Begin Patch'));
    if (typeof patch === 'string') {
      const at = patch.indexOf('*** Begin Patch');
      return patch.slice(at);
    }
  }
  return '';
}

function clipText(t: string, n: number): string {
  const s = t.trim();
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

/** Lo que el agente hizo con una herramienta, en una línea: el nombre y el archivo, comando o patrón. */
export function toolLine(name: string, input: unknown): string {
  const o = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  let arg = '';
  for (const k of ['file_path', 'path', 'command', 'cmd', 'pattern', 'url', 'description']) {
    const v = o[k];
    if (typeof v === 'string' && v.trim()) {
      arg = v;
      break;
    }
    if (Array.isArray(v) && v.every((x) => typeof x === 'string') && v.length) {
      arg = v.join(' ');
      break;
    }
  }
  return clipText(arg ? `${name} ${arg.replace(/\s+/g, ' ')}` : name, CHAT_LIMITS.tool);
}

function textsOf(content: unknown, kinds: readonly string[]): string[] {
  if (typeof content === 'string') return [content];
  if (!Array.isArray(content)) return [];
  const out: string[] = [];
  for (const part of content) {
    const p = part as Record<string, unknown> | null;
    if (p && kinds.includes(String(p.type)) && typeof p.text === 'string') out.push(p.text);
  }
  return out;
}

// Lo que los agentes meten como mensaje del usuario sin que lo haya escrito (contexto, comandos internos).
const SYSTEM_TEXT = /^\s*<(environment_context|user_instructions|command-name|command-message|local-command-stdout|system-reminder)\b/;

/** Arma los mensajes desde el JSONL de la sesión. Líneas rotas o desconocidas se saltean; los secretos se tapan. */
export function parseAgentSession(jsonl: string, secrets: readonly string[] = []): ChatMessage[] {
  const out: ChatMessage[] = [];
  const push = (role: ChatRole, raw: string, diffs: Array<{ file: string; lines: ChatDiffLine[] }> = []) => {
    const text = clipText(redact(raw, [...secrets]), role === 'tool' ? CHAT_LIMITS.tool : CHAT_LIMITS.text);
    if (!text || (role !== 'tool' && SYSTEM_TEXT.test(text))) return;
    const d = diffs.length ? capDiffs(diffs, secrets) : [];
    out.push(d.length ? { role, text, diffs: d } : { role, text });
  };
  for (const line of jsonl.split('\n')) {
    if (!line.trim()) continue;
    let o: Record<string, unknown>;
    try {
      o = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (!o || typeof o !== 'object') continue;
    // Claude Code: { type: 'user' | 'assistant', message: { content } }.
    if ((o.type === 'user' || o.type === 'assistant') && o.message && typeof o.message === 'object') {
      if (o.isMeta === true) continue;
      const content = (o.message as Record<string, unknown>).content;
      if (o.type === 'user') {
        for (const t of textsOf(content, ['text'])) push('user', t);
        continue;
      }
      if (Array.isArray(content)) {
        for (const part of content) {
          const p = part as Record<string, unknown> | null;
          if (!p) continue;
          if (p.type === 'text' && typeof p.text === 'string') push('agent', p.text);
          else if (p.type === 'tool_use' && typeof p.name === 'string') push('tool', toolLine(p.name, p.input), claudeEditDiffs(p.name, p.input));
        }
      } else if (typeof content === 'string') push('agent', content);
      continue;
    }
    // Codex: { type: 'response_item', payload: {...} } (o el item suelto en versiones viejas).
    const item = (o.type === 'response_item' && o.payload && typeof o.payload === 'object' ? o.payload : o) as Record<string, unknown>;
    if (item.type === 'message' && (item.role === 'user' || item.role === 'assistant')) {
      for (const t of textsOf(item.content, ['input_text', 'output_text', 'text'])) push(item.role === 'user' ? 'user' : 'agent', t);
    } else if (item.type === 'function_call' || item.type === 'local_shell_call' || item.type === 'custom_tool_call') {
      const name = String(item.name ?? 'shell');
      let args: unknown = item.arguments ?? item.action ?? item.input;
      if (typeof args === 'string' && item.type !== 'custom_tool_call') {
        try {
          args = JSON.parse(args);
        } catch {
          args = {};
        }
      }
      const patch = codexPatchOf(name, args);
      const diffs = patch ? codexPatchDiffs(patch) : [];
      push('tool', diffs.length ? `apply_patch ${diffs.map((d) => d.file).join(' ')}` : toolLine(name, typeof args === 'string' ? {} : args), diffs);
    }
  }
  return out.slice(-CHAT_LIMITS.messages);
}
