/**
 * Crew: la conversación del agente de un workspace, leída de la sesión que el agente mismo guarda en la VM (Claude
 * Code: ~/.claude/projects/<repo>/<sesión>.jsonl; Codex: ~/.codex/sessions/…/rollout-*.jsonl). Para la pestaña Chat:
 * se lee cuando la mirás, nada va a la base. Este archivo solo arma los mensajes desde el JSONL (sin red ni VM).
 */
import { redact } from './types';

export type ChatRole = 'user' | 'agent' | 'tool';

export interface ChatMessage {
  role: ChatRole;
  text: string;
}

export const CHAT_LIMITS = { messages: 200, text: 4000, tool: 160 } as const;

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
  const push = (role: ChatRole, raw: string) => {
    const text = clipText(redact(raw, [...secrets]), role === 'tool' ? CHAT_LIMITS.tool : CHAT_LIMITS.text);
    if (!text || (role !== 'tool' && SYSTEM_TEXT.test(text))) return;
    out.push({ role, text });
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
          else if (p.type === 'tool_use' && typeof p.name === 'string') push('tool', toolLine(p.name, p.input));
        }
      } else if (typeof content === 'string') push('agent', content);
      continue;
    }
    // Codex: { type: 'response_item', payload: {...} } (o el item suelto en versiones viejas).
    const item = (o.type === 'response_item' && o.payload && typeof o.payload === 'object' ? o.payload : o) as Record<string, unknown>;
    if (item.type === 'message' && (item.role === 'user' || item.role === 'assistant')) {
      for (const t of textsOf(item.content, ['input_text', 'output_text', 'text'])) push(item.role === 'user' ? 'user' : 'agent', t);
    } else if ((item.type === 'function_call' || item.type === 'local_shell_call') && typeof (item.name ?? 'shell') === 'string') {
      let args: unknown = item.arguments ?? item.action;
      if (typeof args === 'string') {
        try {
          args = JSON.parse(args);
        } catch {
          args = {};
        }
      }
      push('tool', toolLine(String(item.name ?? 'shell'), args));
    }
  }
  return out.slice(-CHAT_LIMITS.messages);
}
