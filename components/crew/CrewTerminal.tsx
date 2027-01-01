'use client';

import { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { QUIET_MS, bracketedPaste, type Activity } from '@/lib/crew/ide';
import { passesToApp } from '@/lib/crew/term-keys';

/**
 * Una terminal interactiva de un workspace (xterm.js): lo que se escribe va a la VM y lo que imprime vuelve con sus
 * colores. Ctrl+C, flechas, pegar y cambiar el tamaño funcionan como en una terminal de verdad.
 *
 * El transporte: con el corredor de prueba, GET seguido para la salida y POST para lo que se escribe (/api/crew/term);
 * con VMs de verdad, un WebSocket a la VM. Sigue siempre desde lo último que vio (sin repetir la salida).
 *
 * La actividad (trabajando, te espera, terminó) sale de la salida: imprime después de que escribiste → trabajando;
 * se queda quieta → te espera; salió → terminó. Nada de eso va a la base.
 */

export interface TermHandle {
  /** Pega un texto como bloque (pegado entre corchetes) y, con `submit`, aprieta Enter. `focus: false` deja el foco donde está. */
  paste: (text: string, submit?: boolean, focus?: boolean) => void;
  focus: () => void;
}

/** Las terminales abiertas en la página, por workspace y pestaña: "mandar al agente" pega en la del agente. */
export const terminals = new Map<string, TermHandle>();

export function termKey(wsId: string, tabId: string): string {
  return `${wsId}:${tabId}`;
}

interface Transport {
  send: (data: string) => void;
  resize: (cols: number, rows: number) => void;
  close: () => void;
}

interface Sink {
  data: (d: string) => void;
  reset: () => void;
  exit: () => void;
  status: (s: 'connecting' | 'open' | 'error') => void;
}

/**
 * Corredor de prueba: la salida se pide con GET desde la posición vista (seguido mientras algo pasa, nada si está
 * quieta) y lo que se escribe va con POST, en orden.
 */
function fakeTransport(wsId: string, tab: string, kind: 'agent' | 'terminal', resume: string, sink: Sink): Transport {
  let since = -1;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let fastUntil = Date.now() + 3000;
  let queue = '';
  let flushing: Promise<void> = Promise.resolve();
  let sendTimer: ReturnType<typeof setTimeout> | null = null;
  let exited = false;
  const post = (body: Record<string, unknown>) =>
    fetch('/api/crew/term', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ w: wsId, tab, kind, ...(resume ? { resume } : {}), ...body }) }).then(
      () => undefined,
      () => undefined,
    );
  let inflight = false;
  const poll = async () => {
    timer = null;
    if (closed || inflight) return;
    inflight = true;
    let got = false;
    try {
      const r = await fetch(`/api/crew/term?w=${encodeURIComponent(wsId)}&tab=${tab}&kind=${kind}&since=${since}${resume ? `&resume=${resume}` : ''}`, { cache: 'no-store' });
      if (r.ok) {
        const m = (await r.json()) as { out: string; seq: number; reset: boolean; exited: boolean };
        sink.status('open');
        if (m.reset) sink.reset();
        if (m.out) {
          sink.data(m.out);
          got = true;
        }
        since = m.seq;
        if (m.exited && !exited) {
          exited = true;
          sink.exit();
        }
      } else sink.status('error');
    } catch {
      sink.status('error');
    }
    inflight = false;
    if (closed) return;
    // La salida de prueba solo llega después de escribir algo: se pide seguido mientras hay movimiento (3 s desde lo
    // último) y después se deja de pedir hasta que se vuelva a escribir. Sin pedidos de fondo, la red queda quieta.
    if (got) fastUntil = Math.max(fastUntil, Date.now() + 3000);
    if (Date.now() < fastUntil) timer = setTimeout(() => void poll(), 120);
  };
  const soon = () => {
    fastUntil = Date.now() + 3000;
    // Con un pedido en curso, al volver se sigue pidiendo (fastUntil ya está al día).
    if (inflight) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void poll(), 60);
  };
  sink.status('connecting');
  void poll();
  return {
    send: (data) => {
      queue += data;
      if (sendTimer) return;
      // Las teclas seguidas van juntas (un pedido cada ~16 ms) y en orden.
      sendTimer = setTimeout(() => {
        sendTimer = null;
        const chunk = queue;
        queue = '';
        flushing = flushing.then(() => post({ data: chunk })).then(soon);
      }, 16);
    },
    resize: (cols, rows) => {
      flushing = flushing.then(() => post({ cols, rows }));
    },
    close: () => {
      closed = true;
      if (timer) clearTimeout(timer);
    },
  };
}

/** VMs de verdad: WebSocket a /api/crew/pty (el servidor hace de puente con la PTY de la VM; cada pestaña es una sesión de tmux). */
function wsTransport(wsId: string, tab: string, kind: 'agent' | 'terminal', resume: string, size: () => { cols: number; rows: number }, sink: Sink): Transport {
  let ws: WebSocket | null = null;
  let closed = false;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let tries = 0;
  const enc = new TextEncoder();
  const connect = () => {
    if (closed) return;
    sink.status('connecting');
    const { cols, rows } = size();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${window.location.host}/api/crew/pty?w=${encodeURIComponent(wsId)}&tab=${tab}&kind=${kind}&cols=${cols}&rows=${rows}${resume ? `&resume=${resume}` : ''}`);
    ws.binaryType = 'arraybuffer';
    const dec = new TextDecoder();
    ws.onopen = () => {
      tries = 0;
      // tmux vuelve a dibujar la pantalla entera al reengancharse: se arranca de cero.
      sink.reset();
      sink.status('open');
    };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return sink.data(dec.decode(e.data as ArrayBuffer, { stream: true }));
      try {
        const m = JSON.parse(e.data) as { type?: string; error?: string };
        if (m.type === 'exit') sink.exit();
        else if (m.type === 'error') sink.status('error');
      } catch {
        sink.data(e.data);
      }
    };
    ws.onclose = () => {
      ws = null;
      if (closed) return;
      sink.status('error');
      tries += 1;
      retry = setTimeout(connect, Math.min(15_000, 1000 * 2 ** Math.min(tries, 4)));
    };
  };
  connect();
  return {
    send: (data) => {
      if (ws?.readyState === WebSocket.OPEN) ws.send(enc.encode(data));
    },
    resize: (cols, rows) => {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'resize', cols, rows }));
    },
    close: () => {
      closed = true;
      if (retry) clearTimeout(retry);
      ws?.close();
    },
  };
}

/** Los colores de la terminal salen de los tokens del aspecto activo (claro u oscuro). */
function themeFrom(el: HTMLElement) {
  const cs = getComputedStyle(el);
  const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  const bg = v('--cw-term-bg', v('--bg', '#ffffff'));
  const fg = v('--cw-term-fg', v('--ink', '#111111'));
  const dark = isDark(bg);
  return {
    background: bg,
    foreground: fg,
    cursor: fg,
    cursorAccent: bg,
    selectionBackground: dark ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.18)',
    black: dark ? '#3a3a3a' : '#1f1f1f',
    red: dark ? '#ff7b72' : '#b42318',
    green: dark ? '#7ee787' : '#1a7f37',
    yellow: dark ? '#e3b341' : '#8a6100',
    blue: dark ? '#79c0ff' : '#0b5cad',
    magenta: dark ? '#d2a8ff' : '#8250df',
    cyan: dark ? '#76e3ea' : '#0e7490',
    white: dark ? '#d0d0d0' : '#6e6e6e',
    brightBlack: dark ? '#8b8b8b' : '#555555',
    brightRed: dark ? '#ffa198' : '#d1242f',
    brightGreen: dark ? '#56d364' : '#2da44e',
    brightYellow: dark ? '#f2cc60' : '#9a6700',
    brightBlue: dark ? '#a5d6ff' : '#218bff',
    brightMagenta: dark ? '#e2c5ff' : '#a475f9',
    brightCyan: dark ? '#b3f0ff' : '#1b7c83',
    brightWhite: dark ? '#ffffff' : '#8c8c8c',
  };
}

function isDark(color: string): boolean {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(color) ?? null;
  let r = 255;
  let g = 255;
  let b = 255;
  if (m) [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if (/^#([0-9a-f]{6})$/i.test(color)) [r, g, b] = [0, 2, 4].map((i) => parseInt(color.slice(1 + i, 3 + i), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
}

export default function CrewTerminal({
  wsId,
  tabId,
  kind,
  resume = '',
  fake,
  visible,
  onActivity,
  onShortcut,
}: {
  wsId: string;
  tabId: string;
  kind: 'agent' | 'terminal';
  /** Pestaña de agente que retoma una sesión guardada (su UUID). */
  resume?: string;
  /** Corredor de prueba (GET + POST) o VM de verdad (WebSocket). */
  fake: boolean;
  /** Se ve en pantalla (su workspace está abierto y su pestaña activa): solo entonces se ajusta el tamaño. */
  visible: boolean;
  onActivity: (tabId: string, a: Activity) => void;
  /** Atajos del IDE con el foco en la terminal: si los toma, la terminal no los recibe. */
  onShortcut?: (e: KeyboardEvent) => boolean;
}) {
  const t = useTranslations('crew.ide');
  const box = useRef<HTMLDivElement>(null);
  const fitRef = useRef<(() => void) | null>(null);
  const activity = useRef(onActivity);
  const shortcut = useRef(onShortcut);
  activity.current = onActivity;
  shortcut.current = onShortcut;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let disposed = false;
    let cleanup = () => {};
    void (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')]);
      if (disposed) return;
      const cs = getComputedStyle(el);
      const term = new Terminal({
        cursorBlink: true,
        fontFamily: cs.getPropertyValue('--font-data').trim() || 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 13,
        lineHeight: 1.2,
        scrollback: 5000,
        theme: themeFrom(el),
        allowProposedApi: false,
        macOptionIsMeta: true,
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(el);
      // false: xterm no la procesa ni la cancela y sigue hasta window (la búsqueda con Cmd/Ctrl+K).
      term.attachCustomKeyEventHandler((e) => !passesToApp(e) && !(e.type === 'keydown' && shortcut.current?.(e)));

      // Actividad: trabaja si imprime después de que escribiste; te espera si se queda quieta.
      let typed = false;
      let state: Activity = 'idle';
      let quiet: ReturnType<typeof setTimeout> | null = null;
      const set = (a: Activity) => {
        if (state === a) return;
        state = a;
        activity.current(tabId, a);
      };
      const sink: Sink = {
        data: (d) => {
          term.write(d);
          if (!typed || state === 'done') return;
          set('working');
          if (quiet) clearTimeout(quiet);
          quiet = setTimeout(() => set('waiting'), QUIET_MS);
        },
        reset: () => term.reset(),
        exit: () => {
          if (quiet) clearTimeout(quiet);
          set('done');
        },
        status: (s) => el.setAttribute('data-conn', s),
      };
      const transport = fake ? fakeTransport(wsId, tabId, kind, resume, sink) : wsTransport(wsId, tabId, kind, resume, () => ({ cols: term.cols, rows: term.rows }), sink);
      const input = term.onData((d) => {
        typed = true;
        transport.send(d);
      });
      const resized = term.onResize(({ cols, rows }) => transport.resize(cols, rows));
      const doFit = () => {
        if (!el.offsetParent || el.clientWidth < 20 || el.clientHeight < 20) return;
        try {
          fit.fit();
        } catch {
          // sin tamaño todavía
        }
      };
      fitRef.current = doFit;
      doFit();
      transport.resize(term.cols, term.rows);
      const ro = new ResizeObserver(() => doFit());
      ro.observe(el);
      // Cambiar de claro a oscuro o de aspecto cambia los colores de la terminal.
      const mo = new MutationObserver(() => {
        term.options.theme = themeFrom(el);
      });
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-look', 'class', 'style'] });
      const handle: TermHandle = {
        paste: (text, submit, focus = true) => {
          typed = true;
          // Como bloque: los agentes (Claude Code, Codex) activan el pegado entre corchetes y no mandan cada línea.
          transport.send(bracketedPaste(text));
          if (submit) setTimeout(() => transport.send('\r'), 30);
          if (focus) term.focus();
        },
        focus: () => term.focus(),
      };
      terminals.set(termKey(wsId, tabId), handle);
      el.setAttribute('data-ready', 'true');
      cleanup = () => {
        terminals.delete(termKey(wsId, tabId));
        if (quiet) clearTimeout(quiet);
        ro.disconnect();
        mo.disconnect();
        input.dispose();
        resized.dispose();
        transport.close();
        term.dispose();
      };
    })();
    return () => {
      disposed = true;
      fitRef.current = null;
      cleanup();
    };
  }, [wsId, tabId, kind, resume, fake]);

  useEffect(() => {
    if (visible) requestAnimationFrame(() => fitRef.current?.());
  }, [visible]);

  return (
    <div
      ref={box}
      className="cw-term"
      role="group"
      aria-label={kind === 'agent' ? t('tab.agent') : t('tab.terminal')}
      data-testid="crew-term"
      data-kind={kind}
      data-tab={tabId}
      data-resume={resume || undefined}
    />
  );
}
