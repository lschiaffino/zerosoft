/**
 * La fecha de cada día (`.wa-dayblock > .wa-day`) es sticky: al desplazar queda fija arriba y pasa por encima de los
 * mensajes. Esta función, en cada scroll de Lines (components/groups/ChatThread.tsx) y de Inbox
 * (components/inbox/wa/WaConversation.tsx), marca:
 *
 * - `is-stuck` en las fechas que ya no están en su lugar (styles/groups-wa.css: con fondo mientras se desplaza,
 *   escondidas al quedar quieta). Se mira dónde está la fecha contra dónde estaría sin sticky (el borde de arriba de
 *   su día más su margen), no contra el borde de la conversación: sticky cuenta el relleno de arriba de la
 *   conversación, y la cuenta vieja dejaba sin marcar una fecha que ya se había corrido unos px.
 * - `is-covering` en la fecha pegada que en este momento queda encima de la hora de un mensaje: se esconde mientras
 *   la hora pasa por debajo (en el teléfono las burbujas medianas tienen la hora justo en el medio, donde va la
 *   fecha), así la fecha nunca se monta sobre una hora.
 *
 * Primero se leen todas las medidas y después se cambian las clases (una sola pasada de layout por evento de scroll).
 */
export function markStuckDays(scroller: HTMLElement): void {
  const view = scroller.getBoundingClientRect();
  const marks: Array<[HTMLElement, boolean, boolean]> = [];
  for (const block of scroller.querySelectorAll<HTMLElement>('.wa-dayblock')) {
    const chip = block.firstElementChild as HTMLElement | null;
    if (!chip?.classList.contains('wa-day')) continue;
    const b = block.getBoundingClientRect();
    // Un día que no está a la vista no tiene fecha pegada.
    if (b.bottom < view.top || b.top > view.bottom) {
      marks.push([chip, b.bottom < view.top, false]);
      continue;
    }
    const natural = b.top + (parseFloat(getComputedStyle(chip).marginTop) || 0);
    const label = (chip.firstElementChild as HTMLElement | null) ?? chip;
    const c = label.getBoundingClientRect();
    const stuck = chip.getBoundingClientRect().top > natural + 0.5;
    marks.push([chip, stuck, stuck && coversTime(block, c)]);
  }
  for (const [chip, stuck, covering] of marks) {
    chip.classList.toggle('is-stuck', stuck);
    chip.classList.toggle('is-covering', covering);
  }
}

/** ¿La caja de la fecha se cruza con la hora de algún mensaje de su día? Las horas están en orden: búsqueda binaria. */
function coversTime(block: HTMLElement, c: DOMRect): boolean {
  const times = block.querySelectorAll<HTMLElement>('.gr-msg-foot time');
  let lo = 0;
  let hi = times.length;
  // La primera hora que termina por debajo del borde de arriba de la fecha.
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid].getBoundingClientRect().bottom <= c.top) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < times.length; i++) {
    const r = times[i].getBoundingClientRect();
    if (r.top >= c.bottom) break;
    if (r.width && r.left < c.right && c.left < r.right) return true;
  }
  return false;
}

/**
 * La fecha pegada se ve mientras la persona desplaza la conversación (rueda, dedo, teclas, la barra), como en
 * WhatsApp Web. El scroll que hace la app sola (abrir el chat abajo de todo, una foto que terminó de cargar, un
 * mensaje que llegó) no la muestra: antes, abrir un chat dejaba la fecha encima de los mensajes un segundo y medio.
 * Una vez que se ve, sigue mientras sigan los eventos de scroll (la inercia del dedo en el teléfono).
 */
export const SCROLL_INTENT_MS = 1000;

/** ¿Este scroll lo hizo la persona? `intentAt`: cuándo tocó, giró la rueda o apretó una tecla (null: nunca). */
export function isPersonScroll(scrolling: boolean, intentAt: number | null, now: number): boolean {
  if (scrolling) return true;
  return intentAt !== null && now - intentAt >= 0 && now - intentAt < SCROLL_INTENT_MS;
}

const intents = new WeakMap<HTMLElement, number>();

/** Para onWheel, onTouchMove, onPointerDown y onKeyDown de la conversación: la persona va a desplazar. */
export function markScrollIntent(e: { currentTarget: EventTarget }): void {
  intents.set(e.currentTarget as HTMLElement, performance.now());
}

/** En el onScroll de la conversación: ¿se muestra la fecha pegada (clase `is-scrolling`)? */
export function personScrolling(scroller: HTMLElement): boolean {
  return isPersonScroll(scroller.classList.contains('is-scrolling'), intents.get(scroller) ?? null, performance.now());
}
