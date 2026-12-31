/**
 * Crew: la terminal de mentira de un workspace (CREW_RUNNER_FAKE=1, e2e y modo offline). Server-only.
 *
 * Imita lo que hace una terminal de verdad en la VM, sin red ni VM: hace eco de lo que se escribe, borra con
 * Backspace, corta con Ctrl+C, guarda el tamaño (cols × rows) e imprime con colores ANSI. Dos clases:
 * - agent: un "agente" que con cada pedido (Enter) trabaja ~1,5 s imprimiendo líneas, deja un cambio en README.md
 *   (los cambios del workspace los arma fakeWorkspacePatch) y vuelve a esperar. Un pedido con "[slow]" trabaja 8 s.
 * - terminal: un shell con unos pocos comandos (ls, pwd, echo, size, git status, exit).
 *
 * Las sesiones viven en memoria del proceso (globalThis, para que las rutas compartan el mismo mapa en next dev) con
 * su salida de los últimos 64 KB, así reconectar repite lo que se perdió, como reengancharse a tmux. Nada va a la base.
 */
import { fakePatch } from './runner';

export type FakeKind = 'agent' | 'terminal';
export type FakeEvent = { type: 'out'; data: string; seq: number } | { type: 'exit'; code: number };

interface Session {
  kind: FakeKind;
  wsId: string;
  label: string;
  buf: string;
  /** Caracteres emitidos desde el principio; buf empieza en seq - buf.length. */
  seq: number;
  line: string;
  inPaste: boolean;
  /** Lo que se escribió mientras el agente trabajaba: entra cuando termina (como el type-ahead de un agente). */
  pending: string;
  timers: Array<ReturnType<typeof setTimeout>>;
  cols: number;
  rows: number;
  exited: boolean;
  listeners: Set<(e: FakeEvent) => void>;
  touched: number;
}

interface Store {
  sessions: Map<string, Session>;
  /** Pedidos que terminó el agente de mentira por workspace (cada uno suma una línea al README). */
  rounds: Map<string, number>;
  /** El pedido del issue que espera a la primera sesión del agente (como seed.txt en la VM). */
  seeds: Map<string, string>;
  /** La sesión del agente de mentira en el formato de Claude Code (JSONL), para la pestaña Chat. */
  logs: Map<string, string[]>;
}

const SCROLLBACK = 64 * 1024;
const MAX_SESSIONS = 300;
const g = globalThis as unknown as { __crewFakeTerm?: Store };
const store = (): Store => (g.__crewFakeTerm ??= { sessions: new Map(), rounds: new Map(), seeds: new Map(), logs: new Map() });

const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  orange: '\x1b[38;5;173m',
};

function emit(s: Session, data: string) {
  if (!data) return;
  s.buf += data;
  s.seq += data.length;
  if (s.buf.length > SCROLLBACK) s.buf = s.buf.slice(s.buf.length - SCROLLBACK);
  for (const fn of s.listeners) fn({ type: 'out', data, seq: s.seq });
}

function prompt(s: Session): string {
  return s.kind === 'agent' ? `${C.orange}>${C.reset} ` : `${C.green}crew${C.reset}:${C.blue}~/${s.label}${C.reset}$ `;
}

function banner(s: Session, agent: string, branch: string): string {
  if (s.kind === 'terminal') return prompt(s);
  const name = { codex: 'Codex', opencode: 'OpenCode', amp: 'Amp' }[agent] ?? 'Claude Code';
  return [
    `${C.orange}✻${C.reset} ${C.bold}${name}${C.reset} ${C.dim}(test runner)${C.reset}`,
    `${C.dim}  cwd /vercel/sandbox · branch ${branch}${C.reset}`,
    '',
    prompt(s),
  ].join('\r\n');
}

function key(wsId: string, tab: string): string {
  return `${wsId}:${tab}`;
}

function evict() {
  const { sessions } = store();
  if (sessions.size <= MAX_SESSIONS) return;
  const idle = [...sessions.entries()].filter(([, s]) => !s.listeners.size).sort((a, b) => a[1].touched - b[1].touched);
  for (const [k, s] of idle.slice(0, sessions.size - MAX_SESSIONS)) {
    s.timers.forEach(clearTimeout);
    sessions.delete(k);
  }
}

function session(wsId: string, tab: string, opts: { kind: FakeKind; agent: string; branch: string; repo: string; resume?: string }): Session {
  const { sessions } = store();
  const k = key(wsId, tab);
  let s = sessions.get(k);
  if (!s) {
    s = {
      kind: opts.kind,
      wsId,
      label: opts.repo.split('/')[1] ?? 'repo',
      buf: '',
      seq: 0,
      line: '',
      inPaste: false,
      pending: '',
      timers: [],
      cols: 80,
      rows: 24,
      exited: false,
      listeners: new Set(),
      touched: Date.now(),
    };
    sessions.set(k, s);
    emit(s, banner(s, opts.agent, opts.branch));
    evict();
    // Retomar una sesión guardada (como `claude --resume <id>`): la pestaña lo dice y no lleva el pedido del issue.
    if (s.kind === 'agent' && opts.resume) {
      emit(s, `Resumed session ${opts.resume.slice(0, 8)}\r\n${prompt(s)}`);
      s.touched = Date.now();
      return s;
    }
    // La primera sesión del agente arranca con el pedido del issue, como `claude "<pedido>"` en la VM.
    const seed = s.kind === 'agent' ? (store().seeds ??= new Map()).get(wsId) : undefined;
    if (seed) {
      store().seeds.delete(wsId);
      feed(s, `\x1b[200~${seed}\x1b[201~\r`);
    }
  }
  s.touched = Date.now();
  return s;
}

/** Deja el pedido del issue para la primera sesión del agente del workspace. */
export function fakeSeed(wsId: string, seed: string): void {
  (store().seeds ??= new Map()).set(wsId, seed);
}

/**
 * Se engancha a la sesión (la crea si no existe). `since`: hasta dónde vio el navegador; si eso sigue en la salida
 * guardada, se repite desde ahí; si no, `reset` y la salida guardada entera.
 */
export function fakeAttach(
  wsId: string,
  tab: string,
  opts: { kind: FakeKind; agent: string; branch: string; repo: string; resume?: string },
  since: number,
  listener: (e: FakeEvent) => void,
): { replay: string; reset: boolean; seq: number; exited: boolean; detach: () => void } {
  const s = session(wsId, tab, opts);
  const start = s.seq - s.buf.length;
  const ok = Number.isFinite(since) && since >= start && since <= s.seq;
  s.listeners.add(listener);
  return {
    replay: ok ? s.buf.slice(since - start) : s.buf,
    reset: !ok,
    seq: s.seq,
    exited: s.exited,
    detach: () => {
      s.listeners.delete(listener);
      s.touched = Date.now();
    },
  };
}

function logLine(wsId: string, entry: unknown): void {
  const logs = (store().logs ??= new Map());
  const list = logs.get(wsId) ?? [];
  list.push(JSON.stringify(entry));
  logs.set(wsId, list.slice(-400));
}

/** El id (UUID) de la sesión de mentira de un workspace: `live` la de ahora, `old` una anterior que ya terminó. */
export function fakeSessionId(wsId: string, which: 'live' | 'old'): string {
  const hex = Array.from(wsId.replace(/[^0-9a-f]/gi, '').toLowerCase().padEnd(12, '0')).slice(0, 12).join('');
  return `${which === 'live' ? '00000000' : '11111111'}-0000-4000-8000-${hex}`;
}

/** Una sesión anterior de mentira: un pedido y una edición con su diff. */
function fakeOldSession(): string {
  return [
    { type: 'user', message: { role: 'user', content: 'Fix the typo in the README title' } },
    {
      type: 'assistant',
      message: {
        role: 'assistant',
        content: [
          { type: 'tool_use', name: 'Edit', input: { file_path: 'README.md', old_string: '# Projct', new_string: '# Project' } },
          { type: 'text', text: 'Fixed the title.' },
        ],
      },
    },
  ]
    .map((x) => JSON.stringify(x))
    .join('\n');
}

/** Una sesión del agente de mentira de un workspace, como el JSONL que deja Claude Code en la VM (la de ahora sin id). */
export function fakeSessionLog(wsId: string, session = ''): string {
  if (session && session === fakeSessionId(wsId, 'old')) return fakeOldSession();
  if (session && session !== fakeSessionId(wsId, 'live')) return '';
  return (store().logs?.get(wsId) ?? []).join('\n');
}

/** Las sesiones de mentira: la de ahora (si ya habló) y una anterior. */
export function fakeSessionList(wsId: string): Array<{ id: string; updatedAt: string; title: string }> {
  const live = store().logs?.get(wsId) ?? [];
  const first = live.map((l) => JSON.parse(l) as { type?: string; message?: { content?: unknown } }).find((o) => o.type === 'user');
  const out = [{ id: fakeSessionId(wsId, 'old'), updatedAt: '2026-01-01T00:00:00.000Z', title: 'Fix the typo in the README title' }];
  if (first) out.unshift({ id: fakeSessionId(wsId, 'live'), updatedAt: new Date().toISOString(), title: String(first.message?.content ?? '') });
  return out;
}

function finishLine(s: Session, line: string) {
  const cmd = line.trim();
  if (s.kind === 'agent') {
    if (!cmd) return emit(s, `\r\n${prompt(s)}`);
    if (cmd === 'exit' || cmd === '/exit') return exit(s);
    emit(s, '\r\n');
    logLine(s.wsId, { type: 'user', message: { role: 'user', content: cmd } });
    const steps = [
      `${C.orange}●${C.reset} Reading ${C.bold}README.md${C.reset}`,
      `${C.orange}●${C.reset} Editing ${C.bold}README.md${C.reset}`,
      `${C.green}  + Added a line for: ${clipLine(cmd)}${C.reset}`,
    ];
    const total = cmd.includes('[slow]') ? 8000 : 1500;
    steps.forEach((text, i) => {
      s.timers.push(setTimeout(() => emit(s, `${text}\r\n`), Math.round(((i + 1) * total) / (steps.length + 1))));
    });
    s.timers.push(
      setTimeout(() => {
        s.timers = [];
        const { rounds } = store();
        rounds.set(s.wsId, (rounds.get(s.wsId) ?? 0) + 1);
        logLine(s.wsId, {
          type: 'assistant',
          message: {
            role: 'assistant',
            content: [
              { type: 'tool_use', name: 'Edit', input: { file_path: 'README.md', old_string: '', new_string: `- ${clipLine(cmd)}` } },
              { type: 'text', text: 'Done. Changed README.md.' },
            ],
          },
        });
        emit(s, `${C.bold}${C.green}✓ Done.${C.reset} Changed README.md\r\n\r\n${prompt(s)}`);
        const queued = s.pending;
        s.pending = '';
        if (queued) feed(s, queued);
      }, total),
    );
    return;
  }
  const [name, ...args] = cmd.split(/\s+/);
  let out = '';
  switch (name) {
    case '':
      break;
    case 'ls':
      out = `${C.blue}src${C.reset}  README.md  package.json`;
      break;
    case 'pwd':
      out = '/vercel/sandbox';
      break;
    case 'echo':
      out = args.join(' ');
      break;
    case 'size':
      out = `${s.cols}x${s.rows}`;
      break;
    case 'git':
      out = args[0] === 'status' ? `On branch ${C.green}crew${C.reset}\r\nnothing to commit, working tree clean` : `${C.yellow}git ${args.join(' ')}${C.reset}`;
      break;
    case 'exit':
      return exit(s);
    default:
      out = `${C.red}${name}: command not found${C.reset}`;
  }
  emit(s, `\r\n${out ? `${out}\r\n` : ''}${prompt(s)}`);
}

function clipLine(t: string): string {
  const one = t.replace(/\s+/g, ' ');
  return one.length > 60 ? `${one.slice(0, 60)}…` : one;
}

function exit(s: Session) {
  s.timers.forEach(clearTimeout);
  s.timers = [];
  emit(s, `\r\n${C.dim}Bye.${C.reset}\r\n`);
  s.exited = true;
  for (const fn of s.listeners) fn({ type: 'exit', code: 0 });
}

/** Lo que escribió la persona (teclas, pegados, Ctrl+C), tal cual lo manda la terminal del navegador. */
export function fakeInput(wsId: string, tab: string, opts: { kind: FakeKind; agent: string; branch: string; repo: string; resume?: string }, data: string): void {
  const s = session(wsId, tab, opts);
  if (s.exited) return;
  feed(s, data);
}

function feed(s: Session, data: string): void {
  let i = 0;
  while (i < data.length) {
    // Trabajando: todo menos Ctrl+C queda en espera y entra cuando termina.
    if (s.timers.length && data[i] !== '\x03') {
      const stop = data.indexOf('\x03', i);
      s.pending += stop < 0 ? data.slice(i) : data.slice(i, stop);
      if (stop < 0) return;
      i = stop;
      continue;
    }
    if (data.startsWith('\x1b[200~', i)) {
      s.inPaste = true;
      i += 6;
      continue;
    }
    if (data.startsWith('\x1b[201~', i)) {
      s.inPaste = false;
      i += 6;
      continue;
    }
    const ch = data[i];
    if (ch === '\x1b') {
      // Flechas y otras secuencias: no hacen nada acá.
      const m = /^\x1b(\[[0-9;?]*[ -/]*[@-~]|O.|.)/.exec(data.slice(i));
      i += m ? m[0].length : 1;
      continue;
    }
    i += 1;
    if (ch === '\x03') {
      const working = s.timers.length > 0;
      s.timers.forEach(clearTimeout);
      s.timers = [];
      s.line = '';
      s.pending = '';
      emit(s, working ? `\r\n${C.red}^C Interrupted${C.reset}\r\n${prompt(s)}` : `^C\r\n${prompt(s)}`);
      continue;
    }
    if (ch === '\r' || (ch === '\n' && !s.inPaste)) {
      const line = s.line;
      s.line = '';
      finishLine(s, line);
      continue;
    }
    if (ch === '\x7f' || ch === '\b') {
      if (s.line) {
        s.line = s.line.slice(0, -1);
        emit(s, '\b \b');
      }
      continue;
    }
    if (ch === '\n') {
      // Una línea nueva dentro de un pegado: queda en el pedido.
      s.line += '\n';
      emit(s, '\r\n  ');
      continue;
    }
    if (ch < ' ') continue;
    s.line += ch;
    emit(s, ch);
  }
}

export function fakeResize(wsId: string, tab: string, opts: { kind: FakeKind; agent: string; branch: string; repo: string; resume?: string }, cols: number, rows: number): void {
  const s = session(wsId, tab, opts);
  s.cols = Math.max(2, Math.min(500, Math.trunc(cols)));
  s.rows = Math.max(1, Math.min(300, Math.trunc(rows)));
}

/** Los cambios del workspace de mentira: un README con una línea por pedido que terminó el agente. */
export function fakeWorkspacePatch(wsId: string): { patch: string; rounds: number } {
  const rounds = store().rounds.get(wsId) ?? 0;
  return { patch: rounds ? fakePatch(rounds - 1) : '', rounds };
}

/** Borra todo lo del workspace (al borrarlo o archivarlo). */
export function fakeDrop(wsId: string): void {
  const { sessions, rounds } = store();
  for (const [k, s] of sessions) {
    if (s.wsId !== wsId) continue;
    s.timers.forEach(clearTimeout);
    for (const fn of s.listeners) fn({ type: 'exit', code: 0 });
    sessions.delete(k);
  }
  rounds.delete(wsId);
  store().seeds?.delete(wsId);
  store().logs?.delete(wsId);
}
