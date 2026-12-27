'use client';

import { useLayoutEffect, useRef, type RefObject } from 'react';

/** Las cajas de escribir de un chat abierto: la de Lines (ChatThread) y la de Inbox (inbox/Composer). */
const COMPOSERS = '.wa-composer, .ib-composer';
const GAP = 8;

/**
 * En el teléfono (hasta 720 px), cuánto subir los avisos para que no tapen la caja de escribir de un chat abierto
 * (el "Deshacer" de Enviar y cerrar quedaba encima del campo y del botón de mandar). Sin caja a la vista, nada.
 */
export function toastBottom(win: Pick<Window, 'innerWidth' | 'innerHeight'> = window, doc: Pick<Document, 'querySelectorAll'> = document): number | undefined {
  if (win.innerWidth > 720) return undefined;
  let top = Infinity;
  for (const el of doc.querySelectorAll<HTMLElement>(COMPOSERS)) {
    const r = el.getBoundingClientRect();
    if (r.height > 0 && r.width > 0 && r.bottom > 0 && r.top < win.innerHeight) top = Math.min(top, r.top);
  }
  if (!Number.isFinite(top)) return undefined;
  return Math.max(16, Math.round(win.innerHeight - top + GAP));
}

/**
 * Para `.ui-toasts`: cada vez que cambia el aviso (`key`) y hay uno a la vista, lo para arriba de la caja de escribir;
 * si no, vuelve al lugar de siempre (el de styles/ui.css).
 */
export function useToastLift<T extends HTMLElement>(key: unknown, active: boolean): RefObject<T | null> {
  const ref = useRef<T | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const bottom = active ? toastBottom() : undefined;
    el.style.bottom = bottom === undefined ? '' : `${bottom}px`;
  }, [key, active]);
  return ref;
}
