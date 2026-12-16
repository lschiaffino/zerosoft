/**
 * Velocidad en el navegador: lo que ve la persona (Performance API) en una muestra de las sesiones, para la
 * sección "Velocidad" de status.zerosoft.ai. Manda solo [métrica, ms] y si es celular o computadora: ni la URL,
 * ni ids, ni textos. Con "Do Not Track" o Global Privacy Control prendidos no mide nada.
 *
 * Uso: speedStart('lines.rum.open') al tocar un chat y speedEnd('lines.rum.open') cuando el chat se pintó.
 * Los avisos se juntan y salen de a varios (al ocultar la pestaña, o cada minuto).
 */
const ENDPOINT = '/api/status/speed';
/** Una de cada diez sesiones del navegador. */
export const SAMPLE_RATE = 0.1;
const SAMPLE_KEY = 'zs.speed.sample';
const MAX_QUEUE = 30;
const FLUSH_EVERY_MS = 60_000;

type Sample = [string, number];

let sampled: boolean | null = null;
let queue: Sample[] = [];
const started = new Map<string, number>();
const loadedOnce = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;

function privacyOff(): boolean {
  if (typeof navigator === 'undefined') return true;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean; msDoNotTrack?: string };
  const w = typeof window !== 'undefined' ? (window as Window & { doNotTrack?: string }) : undefined;
  return nav.doNotTrack === '1' || nav.doNotTrack === 'yes' || w?.doNotTrack === '1' || nav.msDoNotTrack === '1' || nav.globalPrivacyControl === true;
}

/** ¿Esta sesión del navegador mide? Se decide una vez por pestaña (sessionStorage); "1"/"0" en localStorage lo fuerza. */
export function speedSampled(): boolean {
  if (sampled !== null) return sampled;
  if (typeof window === 'undefined' || privacyOff()) return (sampled = false);
  try {
    const forced = window.localStorage.getItem(SAMPLE_KEY);
    if (forced === '1' || forced === '0') return (sampled = forced === '1');
    const kept = window.sessionStorage.getItem(SAMPLE_KEY);
    if (kept === '1' || kept === '0') return (sampled = kept === '1');
    sampled = Math.random() < SAMPLE_RATE;
    window.sessionStorage.setItem(SAMPLE_KEY, sampled ? '1' : '0');
    return sampled;
  } catch {
    return (sampled = Math.random() < SAMPLE_RATE);
  }
}

export function speedDevice(): 'm' | 'd' {
  if (typeof window === 'undefined') return 'd';
  try {
    return window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768 ? 'm' : 'd';
  } catch {
    return 'd';
  }
}

function listen() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  const out = () => {
    if (document.visibilityState === 'hidden') speedFlush();
  };
  document.addEventListener('visibilitychange', out);
  window.addEventListener('pagehide', () => speedFlush());
}

/** Anota una medición (ms) si esta sesión mide. */
export function speedRecord(id: string, ms: number): void {
  if (!speedSampled() || !Number.isFinite(ms) || ms < 0 || ms > 120_000) return;
  listen();
  queue.push([id, Math.round(ms)]);
  if (queue.length >= MAX_QUEUE) speedFlush();
  else if (!timer) timer = setTimeout(speedFlush, FLUSH_EVERY_MS);
}

/** Empieza a medir `id` (lo toca la persona: abrir un chat, mandar). */
export function speedStart(id: string, at = typeof performance !== 'undefined' ? performance.now() : 0): void {
  if (!speedSampled()) return;
  started.set(id, at);
}

/**
 * Termina `id` en el próximo cuadro pintado (lo que la persona ve, no solo el render). Sin un speedStart antes (o
 * si pasó más de un minuto), no anota nada.
 */
export function speedEnd(id: string): void {
  const t0 = started.get(id);
  if (t0 === undefined) return;
  started.delete(id);
  const done = () => {
    const ms = performance.now() - t0;
    if (ms <= 60_000) speedRecord(id, ms);
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(done, 0));
  else done();
}

let lastInputAt = -Infinity;
/** Desde initSpeed: la hora del último toque, clic o tecla (fase de captura, pasivo). */
function trackInput() {
  const note = (e: Event) => {
    lastInputAt = e.timeStamp > 0 && e.timeStamp <= performance.now() ? e.timeStamp : performance.now();
  };
  for (const type of ['pointerdown', 'keydown'] as const) window.addEventListener(type, note, { capture: true, passive: true });
}

/**
 * Lo que tardó desde el último toque, clic o tecla de la persona hasta el próximo cuadro pintado: abrir un chat,
 * que aparezca lo que se mandó. Sin un toque en los últimos `within` ms (algo que cambió solo), no anota nada.
 */
export function speedSinceInput(id: string, within = 10_000): void {
  if (!speedSampled() || typeof performance === 'undefined') return;
  const t0 = lastInputAt;
  if (!(performance.now() - t0 <= within)) return;
  lastInputAt = -Infinity;
  started.set(id, t0);
  speedEnd(id);
}

/** Desde que empezó a cargar la página (navegación completa): la lista visible en la primera carga. */
export function speedSinceLoad(id: string): void {
  if (!speedSampled() || typeof performance === 'undefined') return;
  const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
  // Solo la primera carga de la pestaña (una navegación dentro de la app no es "desde que cargó").
  if (!nav || performance.now() > 60_000 || loadedOnce.has(id)) return;
  loadedOnce.add(id);
  speedRecord(id, performance.now());
}

export function speedFlush(): void {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (!queue.length) return;
  const body = JSON.stringify({ d: speedDevice(), s: queue.splice(0, 40) });
  try {
    const blob = new Blob([body], { type: 'application/json' });
    if (typeof navigator !== 'undefined' && navigator.sendBeacon?.(ENDPOINT, blob)) return;
  } catch {
    /* sin sendBeacon */
  }
  void fetch(ENDPOINT, { method: 'POST', body, headers: { 'content-type': 'application/json' }, keepalive: true }).catch(() => null);
}

/** La app de la ruta (para el INP y la lista), o null fuera de Lines e Inbox. */
export function speedAppOf(path: string): 'lines' | 'inbox' | null {
  const p = path.replace(/^\/(es|en|pt)(?=\/)/, '');
  if (p.startsWith('/app/lines')) return 'lines';
  if (p.startsWith('/app/inbox')) return 'inbox';
  return null;
}

/**
 * Una vez por pestaña, en la app: el primer byte y el primer pintado de la carga, y la interacción más lenta
 * (aprox. del INP) de Lines o Inbox al irse de la página.
 */
export function initSpeed(): void {
  if (typeof window === 'undefined' || !speedSampled()) return;
  const w = window as Window & { __zsSpeedInit?: boolean };
  if (w.__zsSpeedInit) return;
  w.__zsSpeedInit = true;
  trackInput();
  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (nav && nav.responseStart > 0) speedRecord('shell.rum.ttfb', nav.responseStart);
    const fcp = performance.getEntriesByName('first-contentful-paint')[0];
    if (fcp) speedRecord('shell.rum.fcp', fcp.startTime);
    else if (typeof PerformanceObserver !== 'undefined') {
      const po = new PerformanceObserver((list) => {
        const e = list.getEntriesByName('first-contentful-paint')[0];
        if (e) {
          speedRecord('shell.rum.fcp', e.startTime);
          po.disconnect();
        }
      });
      po.observe({ type: 'paint', buffered: true });
    }
  } catch {
    /* navegador sin Navigation/Paint Timing */
  }
  // La interacción más lenta de la visita a Lines o Inbox (Event Timing), al ocultar la pestaña.
  try {
    if (typeof PerformanceObserver === 'undefined' || !PerformanceObserver.supportedEntryTypes?.includes('event')) return;
    const worst: Record<string, number> = {};
    const po = new PerformanceObserver((list) => {
      const app = speedAppOf(location.pathname);
      if (!app) return;
      for (const e of list.getEntries() as Array<PerformanceEntry & { interactionId?: number }>) {
        if (!e.interactionId) continue;
        worst[app] = Math.max(worst[app] ?? 0, e.duration);
      }
    });
    po.observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
    const report = () => {
      if (document.visibilityState !== 'hidden') return;
      for (const [app, ms] of Object.entries(worst)) speedRecord(`${app}.rum.inp`, ms);
      for (const k of Object.keys(worst)) delete worst[k];
      speedFlush();
    };
    document.addEventListener('visibilitychange', report);
  } catch {
    /* sin Event Timing */
  }
}

/** Tests: vuelve a decidir la muestra y vacía la cola. */
export function resetSpeedClientForTests(): void {
  sampled = null;
  queue = [];
  started.clear();
  loadedOnce.clear();
  lastInputAt = -Infinity;
  if (timer) clearTimeout(timer);
  timer = null;
}

export function speedQueueForTests(): Sample[] {
  return [...queue];
}
