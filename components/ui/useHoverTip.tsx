'use client';

import { useEffect, useId, useState, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { useMounted } from './useMounted';

const MAX_W = 260;

/**
 * Ayuda corta al pasar el mouse o con foco, debajo del control (el title nativo
 * tarda, no aparece con el teclado y no se cierra con Esc). Esc la cierra y al
 * apretar el control se va. El texto queda en el DOM aunque esté oculto: el
 * lector de pantalla lo lee como descripción del control (aria-describedby).
 */
export function useHoverTip(text: string) {
  const id = useId();
  const mounted = useMounted();
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const hide = () => setPos(null);
  const show = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const w = Math.min(MAX_W, window.innerWidth - 16);
    setPos({ x: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), y: r.bottom + 6 });
  };

  // Si algo se desplaza o cambia el tamaño, la posición ya no vale: se oculta.
  useEffect(() => {
    if (!pos) return;
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, [pos]);

  const triggerProps = {
    'aria-describedby': id,
    onMouseEnter: (e: MouseEvent<HTMLElement>) => show(e.currentTarget),
    onMouseLeave: hide,
    onFocus: (e: FocusEvent<HTMLElement>) => {
      if (e.currentTarget.matches(':focus-visible')) show(e.currentTarget);
    },
    onBlur: hide,
    onPointerDown: hide,
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.key === 'Escape' && pos) {
        e.stopPropagation();
        hide();
      }
    },
  };

  const tip = mounted
    ? createPortal(
        <span id={id} role="tooltip" className="ui-tip" hidden={!pos} style={pos ? { left: pos.x, top: pos.y, maxWidth: MAX_W } : undefined}>
          {text}
        </span>,
        document.body,
      )
    : null;

  return { triggerProps, tip };
}
