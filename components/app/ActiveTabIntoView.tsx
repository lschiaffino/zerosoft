'use client';

import { useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { usePathname } from '@/i18n/navigation';
import { revealTab } from '@/lib/tab-row';

const ACTIVE = '[aria-current="page"], [aria-current="true"], [aria-selected="true"], .active, .is-active';

/**
 * En una fila de pestañas con scroll (teléfono; también las de Track, como Mis issues), la activa queda a la vista, fuera de la sombra de los bordes,
 * al entrar y al cambiar de pestaña. Si ya se ve así, la fila no se mueve (lib/tab-row.ts).
 */
export default function ActiveTabIntoView() {
  const pathname = usePathname();
  const search = useSearchParams()?.toString();
  useEffect(() => {
    for (const row of document.querySelectorAll<HTMLElement>('.ui-tabs, .app-tabs, .track-team-tabs')) {
      if (row.scrollWidth <= row.clientWidth + 1) continue;
      const tab = row.querySelector<HTMLElement>(ACTIVE);
      if (tab) revealTab(row, tab, 'center');
    }
    // En un sidebar largo, la página abierta queda a la vista dentro de su propia lista.
    const open = document.querySelector<HTMLElement>('.side-stop.active');
    if (open && open.offsetParent) {
      const list = open.closest<HTMLElement>('[data-side-scroll]') ?? open.parentElement;
      for (let el: HTMLElement | null = list; el && el !== document.body; el = el.parentElement) {
        if (el.scrollHeight > el.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) {
          const a = open.getBoundingClientRect();
          const r = el.getBoundingClientRect();
          if (a.top < r.top) el.scrollTop -= r.top - a.top;
          else if (a.bottom > r.bottom) el.scrollTop += a.bottom - r.bottom;
          break;
        }
      }
    }
  }, [pathname, search]);
  return null;
}
