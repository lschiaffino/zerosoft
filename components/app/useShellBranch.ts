'use client';

import { useEffect, useState } from 'react';

const DESKTOP = '(min-width: 1024px)';

/**
 * Hueco #side-branch del sidebar del shell, donde un producto cuelga su lista
 * (páginas de Docs, pizarras, proyectos de Track). Solo en ≥1024px y con el
 * sidebar abierto: colapsado (solo íconos) o en mobile (drawer) devuelve null.
 * `id` elige otro hueco del mismo sidebar (los Favoritos de Track).
 */
export function useShellBranch(id = 'side-branch'): HTMLElement | null {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP);
    const update = () => {
      const frame = document.querySelector('.app-frame');
      const collapsed = frame?.classList.contains('sidebar-collapsed') ?? false;
      setEl(mq.matches && !collapsed ? document.getElementById(id) : null);
    };
    return watchShellBranch(mq, update, id);
  }, [id]);
  return el;
}

/**
 * Llama a `update` ahora y cada vez que puede cambiar el hueco: el ancho, la
 * clase del marco (colapsado) o el propio #side-branch. El hueco puede llegar
 * tarde (al entrar desde otro producto) o cambiar de nodo (React rehace el
 * sidebar si se recupera de un error de hidratación): con el nodo viejo el
 * portal quedaba fuera de la página y "Your teams" de Track se veía vacío.
 * Los cambios del DOM se juntan en un frame.
 */
function watchShellBranch(mq: MediaQueryList, update: () => void, id = 'side-branch'): () => void {
  let raf = 0;
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(() => {
      raf = 0;
      update();
    });
  };
  update();
  mq.addEventListener('change', update);
  const mo = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'attributes') {
        if ((r.target as Element).classList.contains('app-frame')) return schedule();
        continue;
      }
      // Solo importa si entró o salió un nodo que es (o contiene) un hueco.
      for (const n of [...Array.from(r.addedNodes), ...Array.from(r.removedNodes)]) {
        if (n instanceof Element && (n.id === id || n.querySelector(`#${id}`) || n.classList.contains('app-frame'))) return schedule();
      }
    }
  });
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  return () => {
    mq.removeEventListener('change', update);
    mo.disconnect();
    cancelAnimationFrame(raf);
  };
}

/**
 * El mismo hueco #side-branch, pero solo con el sidebar colapsado (≥1024px): ahí
 * un producto cuelga una versión angosta de su lista (las carpetas como íconos).
 */
export function useCollapsedBranch(): HTMLElement | null {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP);
    const update = () => {
      const collapsed = document.querySelector('.app-frame')?.classList.contains('sidebar-collapsed') ?? false;
      setEl(mq.matches && collapsed ? document.getElementById('side-branch') : null);
    };
    return watchShellBranch(mq, update);
  }, []);
  return el;
}
