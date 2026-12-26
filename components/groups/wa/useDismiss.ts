'use client';

import { useEffect, useId, useRef } from 'react';

/** Lo que cuenta como "adentro": un ref, una función que devuelve el elemento, o un selector (con `closest`). */
export type DismissInside = { current: Element | null } | (() => Element | null | undefined) | string;

/** El overlay abierto ahora (barra de reacciones, menú, bandeja de emojis, cuadro de reacciones): uno a la vez. */
let current: { id: string; close: () => void } | null = null;

function elementOf(inside: DismissInside): Element | null | undefined {
  if (typeof inside === 'string') return null;
  return typeof inside === 'function' ? inside() : inside.current;
}

function contains(inside: DismissInside, target: Element): boolean {
  if (typeof inside === 'string') return Boolean(target.closest(inside));
  const el = elementOf(inside);
  return Boolean(el && el.contains(target));
}

/**
 * Lo que abre otro overlay (otro menú, la bandeja de emojis, la barra de reacciones, el cuadro de reacciones): un clic
 * ahí cierra el menú y abre el otro de una, como pide "abrir uno cierra el otro" (tests/e2e/wa-overlays.spec.ts).
 */
const OPENS_OVERLAY = '[aria-haspopup]:not([aria-haspopup="false"]), [data-emoji-toggle], .wa-react-btn';

/**
 * El clic que cerró un menú no llega a lo de abajo, como en WhatsApp Web: con un menú abierto, un clic en la foto de
 * alguien, en otro chat o en un link solo cierra el menú. Se traga el `click` que sigue al `pointerdown` que cerró el
 * menú (salvo que sea sobre lo que abre otro overlay); si ese click no llega (se soltó en otro lado, o fue otro botón del mouse), el próximo `pointerdown` o un
 * tiempo corto lo desarman, así nunca se come un clic que no tenía que ver.
 */
function swallowNextClick() {
  const disarm = () => {
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('pointerdown', onNextDown, true);
    window.clearTimeout(timer);
  };
  const onClick = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    disarm();
  };
  const onNextDown = () => disarm();
  // Registrado después del pointerdown que lo arma (ya en curso): el próximo pointerdown es otro toque.
  window.setTimeout(() => document.addEventListener('pointerdown', onNextDown, true), 0);
  document.addEventListener('click', onClick, true);
  const timer = window.setTimeout(disarm, 1500);
}

/**
 * Cierre de los overlays pasajeros del chat (Inbox y Lines), todos igual:
 * - un toque o clic afuera (pointerdown, así sirve con mouse y con el dedo);
 * - Esc (en captura: lo cierra a él solo, no a lo de atrás, como un borrador o la respuesta);
 * - abrir otro overlay cierra este.
 * `inside` es el overlay y su botón: un toque en el botón no cuenta como afuera, así el
 * botón lo cierra (alterna) y el mismo toque no lo vuelve a abrir.
 * `swallow`: el clic afuera que lo cierra no hace nada más (los menús, como en WhatsApp Web; ver swallowNextClick).
 */
export function useDismiss(open: boolean, onDismiss: (reason: 'outside' | 'escape' | 'other') => void, inside: DismissInside[], opts: { escape?: boolean; swallow?: boolean } = {}) {
  const id = useId();
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  const insideRef = useRef(inside);
  insideRef.current = inside;
  const escape = opts.escape ?? true;
  const swallow = opts.swallow ?? false;

  useEffect(() => {
    if (!open) return;
    const me = { id, close: () => dismissRef.current('other') };
    if (current && current.id !== id) current.close();
    current = me;
    const onDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (insideRef.current.some((x) => contains(x, target))) return;
      // Un diálogo modal encima (una confirmación que abrió el overlay) no es "afuera" de lo que quedó atrás.
      const dlg = target.closest('dialog[open]');
      if (dlg && !insideRef.current.some((x) => dlg.contains(elementOf(x) ?? null))) return;
      // Solo el botón principal: el clic derecho sobre otro mensaje cierra este menú y abre el suyo.
      // Un clic en lo que abre otro overlay pasa: cambia de un overlay al otro con un solo clic.
      if (swallow && e.button === 0 && !target.closest(OPENS_OVERLAY)) swallowNextClick();
      dismissRef.current('outside');
    };
    const onKey = (e: KeyboardEvent) => {
      if (!escape || e.key !== 'Escape' || e.defaultPrevented) return;
      // Solo el último que se abrió.
      if (current !== me) return;
      e.preventDefault();
      e.stopPropagation();
      dismissRef.current('escape');
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      if (current === me) current = null;
    };
  }, [open, id, escape, swallow]);
}
