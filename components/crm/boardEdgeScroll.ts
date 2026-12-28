/**
 * Auto-scroll del board de deals mientras se arrastra una card: cerca del
 * borde izquierdo o derecho del board se corre de costado, y cerca del borde
 * de arriba o de abajo de la pantalla, la página. Así se llega a una etapa que
 * no entra en la pantalla (Ganado y Perdido suelen quedar a la derecha) sin
 * soltar la card. El drag del board es con pointer events, que el navegador no
 * auto-scrollea como el drag nativo de Leads y Tickets.
 *
 * Sigue andando con el puntero quieto en el borde (un loop de frames), no solo
 * cuando se mueve.
 */

/** Ancho de la franja del borde que hace scroll. */
export const EDGE_ZONE = 56;
/** Píxeles por frame en el borde mismo. */
export const EDGE_MAX_SPEED = 22;

/**
 * Velocidad (px por frame, con signo) para un puntero en `pos` dentro de
 * [start, end]: crece hacia el borde, 0 fuera de las franjas. Con una zona
 * más angosta que dos franjas no hace nada (no hay medio donde soltar).
 */
export function edgeSpeed(pos: number, start: number, end: number, zone = EDGE_ZONE, max = EDGE_MAX_SPEED): number {
  if (end - start < zone * 2) return 0;
  if (pos < start + zone) return -Math.ceil(max * Math.min(1, (start + zone - pos) / zone));
  if (pos > end - zone) return Math.ceil(max * Math.min(1, (pos - (end - zone)) / zone));
  return 0;
}

/** El primer ancestro que scrollea en vertical (o null: la ventana). */
function verticalScroller(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

export interface EdgeScroller {
  /** Posición actual del puntero durante el drag. */
  move(x: number, y: number): void;
  stop(): void;
}

/**
 * `onScrolled` corre después de cada frame que movió algo, con la última
 * posición del puntero: la card sigue apuntando a la columna que ahora queda
 * debajo.
 */
export function createEdgeScroller(board: HTMLElement, onScrolled: (x: number, y: number) => void): EdgeScroller {
  let x = 0;
  let y = 0;
  let frame = 0;
  const vScroller = verticalScroller(board);

  const tick = () => {
    frame = 0;
    const b = board.getBoundingClientRect();
    const v = vScroller?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
    const dx = edgeSpeed(x, Math.max(b.left, 0), Math.min(b.right, window.innerWidth));
    const dy = edgeSpeed(y, Math.max(v.top, 0), Math.min(v.bottom, window.innerHeight));
    let moved = false;
    if (dx) {
      const before = board.scrollLeft;
      board.scrollLeft += dx;
      moved = board.scrollLeft !== before;
    }
    if (dy) {
      if (vScroller) {
        const before = vScroller.scrollTop;
        vScroller.scrollTop += dy;
        moved = moved || vScroller.scrollTop !== before;
      } else {
        const before = window.scrollY;
        window.scrollBy(0, dy);
        moved = moved || window.scrollY !== before;
      }
    }
    if (moved) {
      onScrolled(x, y);
      frame = requestAnimationFrame(tick);
    }
  };

  return {
    move(nx, ny) {
      x = nx;
      y = ny;
      if (!frame) frame = requestAnimationFrame(tick);
    },
    stop() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}
