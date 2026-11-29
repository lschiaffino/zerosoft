'use client';

import { useEffect, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Link, useRouter } from '@/i18n/navigation';
import { inboxListHref } from '@/lib/track-inbox-panel';
import TrackIcon from './TrackIcon';
import { isTypingTarget } from './trackCommands';

/**
 * Un project o una iniciativa abiertos desde un aviso, en el panel de la
 * bandeja (como un issue): arriba, el link a su página y la cruz; Esc cierra
 * el panel y la bandeja queda donde estaba.
 */
export default function InboxEntityPane({ kind, id, children }: { kind: 'project' | 'initiative'; id: string; children: ReactNode }) {
  const ti = useTranslations('track.inbox.panel');
  const router = useRouter();
  const close = () => router.replace(inboxListHref(window.location.search), { scroll: false });
  // El aviso abierto (n) y su ancla (pat): J/K entre avisos del mismo project cambian solo estos.
  const sp = useSearchParams();
  const notice = sp.get('n');
  // El recordatorio de update (pnew) baja hasta el composer, sin darle el foco (J/K siguen en la lista).
  const anchorParam = sp.get('pat') ?? (sp.get('pnew') === '1' ? 'tp-compose-form' : null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      // Primero se cierra lo que esté abierto encima (menú, diálogo, paleta) o se suelta la selección de issues.
      if (document.querySelector('[role="dialog"], dialog[open], .cmdk, [role="menu"], [role="listbox"], .track-menu, .track-bulk-bar')) return;
      if (document.querySelector('.track-inbox-pane [data-issue-id].is-selected, .track-inbox-pane input[type="checkbox"]:checked')) return;
      e.preventDefault();
      e.stopPropagation();
      router.replace(inboxListHref(window.location.search), { scroll: false });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [router]);

  // El ancla del aviso (?pat=comments): se baja el panel hasta ahí cuando el contenido llegó.
  useEffect(() => {
    const anchor = anchorParam;
    if (!anchor || !/^[a-z-]{1,40}$/.test(anchor)) {
      // Otro aviso sin ancla: el panel vuelve arriba.
      const pane = document.querySelector<HTMLElement>('.track-inbox-pane');
      if (pane) pane.scrollTop = 0;
      return;
    }
    let tries = 0;
    const timer = window.setInterval(() => {
      const pane = document.querySelector<HTMLElement>('.track-inbox-pane');
      const el = pane?.querySelector<HTMLElement>(`#${anchor}`);
      if (!el || !pane) {
        if (++tries > 30) window.clearInterval(timer);
        return;
      }
      window.clearInterval(timer);
      // En la compu el panel scrollea solo (si no le sobra alto, no se mueve nada: la página de atrás tampoco);
      // en el teléfono, la página.
      const paneBox = pane.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      // El composer del recordatorio: solo si no se ve entero (arriba quedan el título y las pestañas).
      if (anchor === 'tp-compose-form' && box.top >= paneBox.top && box.bottom <= Math.min(paneBox.bottom, window.innerHeight)) return;
      if (getComputedStyle(pane).overflowY !== 'visible') {
        pane.scrollTop += box.top - paneBox.top - 12;
      } else {
        el.scrollIntoView({ block: 'start' });
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [id, notice, anchorParam]);

  const page = kind === 'project' ? `/app/track/projects/${id}` : `/app/track/initiatives/${id}`;
  return (
    <div className="track-inbox-entity" data-testid="track-inbox-entity" data-kind={kind}>
      <div className="track-inbox-entity-bar">
        <Link href={page} className="btn btn-ghost btn-sm track-inbox-entity-open" data-testid="track-inbox-entity-open">
          {kind === 'project' ? ti('openProject') : ti('openInitiative')}
        </Link>
        <button
          type="button"
          className="btn btn-ghost btn-icon track-head-icon track-panel-close"
          onClick={close}
          aria-label={ti('close')}
          title={`${ti('close')} · Esc`}
          aria-keyshortcuts="Escape"
          data-testid="track-inbox-panel-close"
        >
          <TrackIcon name="close" size={14} />
        </button>
      </div>
      {children}
    </div>
  );
}
