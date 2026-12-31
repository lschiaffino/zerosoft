'use client';

/**
 * Cursor de teclado de las listas de Track (J/K), guardado por id de issue y
 * no por elemento del DOM: cuando un issue cambia de grupo (S, P, A, ⌘Z) la
 * fila se vuelve a montar en otro lado y el cursor la sigue; si el issue se
 * borró o salió de la vista, pasa al vecino (como Linear). La clase
 * `.is-kb-active` se re-aplica en cada mutación del DOM, así P/A/L y X siguen
 * actuando sobre la misma fila.
 */

let activeId: string | null = null;
/** Orden visible la última vez que el issue activo estaba en pantalla (para elegir vecino). */
let lastOrder: string[] = [];
let missingSince = 0;
let frame = 0;
let missTimer = 0;

/** Si se borra o sale de la vista, cuánto se espera antes de pasar al vecino (re-render en curso). */
const MISSING_GRACE_MS = 350;

export function visibleRows(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-issue-row]')).filter((el) => el.offsetParent !== null);
}

function rowFor(id: string, rows = visibleRows()): HTMLElement | null {
  return rows.find((r) => r.dataset.issueKey === id) ?? null;
}

export function getActiveIssueId(): string | null {
  return activeId;
}

/** Fila del cursor si está en pantalla. */
export function activeRowElement(): HTMLElement | null {
  return activeId ? rowFor(activeId) : null;
}

function paint(rows: HTMLElement[]) {
  for (const el of document.querySelectorAll<HTMLElement>('[data-issue-key].is-kb-active')) {
    if (el.dataset.issueKey !== activeId || !rows.includes(el)) {
      el.classList.remove('is-kb-active');
      el.removeAttribute('aria-current');
    }
  }
  const row = activeId ? rowFor(activeId, rows) : null;
  if (row && !row.classList.contains('is-kb-active')) {
    row.classList.add('is-kb-active');
    row.setAttribute('aria-current', 'true');
  }
}

export function setActiveIssue(id: string | null, opts: { scroll?: boolean } = {}): void {
  activeId = id;
  missingSince = 0;
  const rows = visibleRows();
  if (id) lastOrder = rows.map((r) => r.dataset.issueKey ?? '').filter(Boolean);
  paint(rows);
  if (opts.scroll && id) rowFor(id, rows)?.scrollIntoView({ block: 'nearest' });
}

/** J/K: mueve el cursor `delta` filas (arranca en la primera). */
export function moveActive(delta: number): string | null {
  const rows = visibleRows();
  if (rows.length === 0) return null;
  const ids = rows.map((r) => r.dataset.issueKey ?? '');
  const cur = activeId ? ids.indexOf(activeId) : -1;
  const next = cur === -1 ? 0 : Math.max(0, Math.min(rows.length - 1, cur + delta));
  setActiveIssue(ids[next] || null, { scroll: true });
  return activeId;
}

// Al volver de un issue con Esc, el cursor queda en ese issue apenas su fila aparece (como Linear).
let pendingId: string | null = null;
let pendingUntil = 0;
export function restoreCursorOnReturn(id: string): void {
  pendingId = id;
  pendingUntil = Date.now() + 8000;
}

/**
 * El issue abierto a página completa. Al salir de su página hacia una que no es un issue (Atrás, Esc, un
 * link), TrackShortcuts lo pasa a `restoreCursorOnReturn` desde el cambio de ruta: no depende del orden en
 * que corren los listeners de popstate (el de Next pinta la lista y desmonta el issue en el mismo evento).
 */
let returnId: string | null = null;
export function noteOpenIssue(id: string): void {
  returnId = id;
}
export function takeReturnIssue(): string | null {
  const id = returnId;
  returnId = null;
  return id;
}

/**
 * Al volver (Esc o Atrás), la lista puede moverse después de que el cursor ya bajó hasta la fila: el
 * navegador repone el scroll, o la lista se vuelve a pintar con los datos frescos y la página cambia de
 * alto. Mientras dura `settle`, cada render (y unos timers) vuelve a traer la fila si quedó fuera de la
 * vista; cualquier gesto de la persona (rueda, toque, tecla, clic) lo corta.
 */
const SETTLE_MS = 3000;
const SETTLE_STOP_EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
let settle: { id: string; until: number } | null = null;
let settleTimers: number[] = [];

function stopSettle(): void {
  settle = null;
  for (const t of settleTimers) window.clearTimeout(t);
  settleTimers = [];
  for (const ev of SETTLE_STOP_EVENTS) window.removeEventListener(ev, stopSettle, true);
}

function keepInView(): void {
  if (!settle) return;
  if (Date.now() > settle.until || activeId !== settle.id) return stopSettle();
  const row = rowFor(settle.id);
  if (!row) return;
  const r = row.getBoundingClientRect();
  if (r.bottom <= 0 || r.top >= window.innerHeight) row.scrollIntoView({ block: 'nearest' });
}

function startSettle(id: string): void {
  stopSettle();
  settle = { id, until: Date.now() + SETTLE_MS };
  for (const ev of SETTLE_STOP_EVENTS) window.addEventListener(ev, stopSettle, { capture: true, passive: true });
  settleTimers = [120, 300, 600, 1000, 1600, 2400].map((ms) => window.setTimeout(keepInView, ms));
}

/** Re-aplica el cursor tras un render; si el issue ya no está, pasa al vecino. */
export function syncCursor(): void {
  if (pendingId) {
    if (Date.now() > pendingUntil) pendingId = null;
    else if (visibleRows().some((r) => r.dataset.issueKey === pendingId)) {
      const id = pendingId;
      pendingId = null;
      setActiveIssue(id, { scroll: true });
      startSettle(id);
      return;
    }
  }
  keepInView();
  if (!activeId) return;
  const rows = visibleRows();
  // Sin ninguna fila la lista se está volviendo a montar (esqueleto de carga, al volver con Atrás): no es
  // un borrado. El cursor se queda, y el reacomodo espera a que vuelvan las filas para traer la suya.
  if (rows.length === 0) {
    if (settle && settle.id === activeId) settle.until = Math.max(settle.until, Date.now() + 1000);
    return;
  }
  const ids = rows.map((r) => r.dataset.issueKey ?? '');
  if (ids.includes(activeId)) {
    missingSince = 0;
    lastOrder = ids;
    paint(rows);
    return;
  }
  if (!missingSince) {
    missingSince = Date.now();
    window.clearTimeout(missTimer);
    missTimer = window.setTimeout(syncCursor, MISSING_GRACE_MS + 20);
    return;
  }
  if (Date.now() - missingSince < MISSING_GRACE_MS) return;
  // Borrado (o filtrado): el siguiente que siga en pantalla, si no el anterior.
  const at = lastOrder.indexOf(activeId);
  const present = new Set(ids);
  let next: string | null = null;
  if (at >= 0) {
    next = lastOrder.slice(at + 1).find((x) => present.has(x)) ?? [...lastOrder.slice(0, at)].reverse().find((x) => present.has(x)) ?? null;
  }
  setActiveIssue(next);
}

/** Observa el DOM y mantiene el cursor; devuelve la limpieza. */
export function installCursor(): () => void {
  const obs = new MutationObserver(() => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      syncCursor();
    });
  });
  obs.observe(document.body, { childList: true, subtree: true });
  return () => {
    obs.disconnect();
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    window.clearTimeout(missTimer);
  };
}

/**
 * Al navegar a otra página, el cursor se suelta. Salvo el que se acaba de reponer al volver de un issue:
 * el efecto del cambio de ruta puede correr después de que la fila apareció y lo marcó.
 */
export function resetCursor(): void {
  if (settle && Date.now() <= settle.until && activeId === settle.id) return;
  stopSettle();
  activeId = null;
  lastOrder = [];
  missingSince = 0;
}
