'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { DocsBlock } from '@/lib/docs-types';
import { presentNeedsPeople, slideCount, splitSlides, stepSlide } from '@/lib/docs-present';
import { peopleMap, useDbMembers } from './database/useDbMembers';
import DocsBlocksView from './DocsBlocksView';
import DocsGlyph from './DocsGlyphs';
import DocsPageIcon from './DocsPageIcon';
// La prosa de solo lectura (.dbv) vive en help.css; la ruta de Docs ya la carga, esto la asegura.
import '@/styles/help.css';
import '@/styles/docs-present.css';

const Chevron = ({ dir }: { dir: 'left' | 'right' }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={dir === 'left' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
  </svg>
);

/** Teclas que no se toman cuando el foco está en algo que las usa (un botón con Espacio, un campo). */
function ownsKey(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest('input, textarea, select, [contenteditable="true"]')) return true;
  if ((key === ' ' || key === 'Enter') && target.closest('button, a, summary')) return true;
  return false;
}

/**
 * Modo presentación (⌘⌥P o "Presentar" en el menú de la página), como Notion: la portada con el ícono
 * y el título, y después una diapositiva por cada tramo entre divisores (lib/docs-present.ts). Flechas,
 * Re Pág/Av Pág y Espacio pasan; Inicio/Fin saltan; Esc sale. En el teléfono, botones y deslizar.
 * Se dibuja con el render de solo lectura: los links siguen andando y los toggles se abren.
 */
export default function DocsPresent({
  title,
  icon,
  pageId,
  blocks,
  fileHref,
  people,
  membersUrl,
  locale,
  fallbackFocus,
  startAt = 0,
  onClose,
}: {
  title: string;
  icon?: string | null;
  pageId?: string;
  blocks: DocsBlock[];
  fileHref?: (blockId: string, opts?: { download?: boolean }) => string;
  people?: Record<string, string>;
  /**
   * De dónde traer los nombres si no llega `people` (desde el editor): sin ellos las columnas de personas
   * de las bases no se muestran. Es la misma pedida que hacen las bases de la página (queda en caché).
   */
  membersUrl?: string | null;
  locale?: string;
  /** Dónde va el foco al salir si lo que lo tenía al abrir ya no está (el ítem del menú). */
  fallbackFocus?: () => HTMLElement | null;
  /** Diapositiva inicial (0 = portada): "Presentar desde acá" (lib/docs-present.ts slideOfBlock). */
  startAt?: number;
  onClose: () => void;
}) {
  const t = useTranslations('docs');
  const slides = useMemo(() => splitSlides(blocks), [blocks]);
  const needsPeople = !people && !!membersUrl && presentNeedsPeople(blocks);
  const members = useDbMembers(needsPeople ? membersUrl ?? null : null);
  const shownPeople = useMemo(() => people ?? (members.length ? peopleMap(members) : undefined), [people, members]);
  const count = slideCount(slides);
  const [index, setIndex] = useState(startAt);
  const at = Math.min(index, count - 1);
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const canFullscreen = typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const fallbackRef = useRef(fallbackFocus);
  fallbackRef.current = fallbackFocus;

  const go = useCallback((delta: number) => setIndex((i) => stepSlide(Math.min(i, count - 1), delta, count)), [count]);

  // Foco adentro al abrir y de vuelta a donde estaba al cerrar; la página de atrás no se mueve.
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    rootRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = overflow;
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      const back = before && before !== document.body && before.isConnected ? before : fallbackRef.current?.() ?? null;
      back?.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // Cada diapositiva arranca arriba (las largas se desplazan adentro).
  useEffect(() => {
    stageRef.current?.scrollTo?.({ top: 0 });
  }, [at]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return;
    // Tab no se va a la página de atrás: da la vuelta adentro de la presentación.
    if (e.key === 'Tab' && rootRef.current) {
      const items = Array.from(rootRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'));
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === rootRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeRef.current();
      return;
    }
    if (ownsKey(e.target, e.key)) return;
    const delta =
      e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey) || e.key === 'Enter'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey) || e.key === 'Backspace'
          ? -1
          : e.key === 'Home'
            ? -Infinity
            : e.key === 'End'
              ? Infinity
              : 0;
    if (!delta) return;
    e.preventDefault();
    e.stopPropagation();
    go(delta);
  };

  // Deslizar de lado en pantallas táctiles; un desplazamiento vertical (diapositiva larga) no cuenta.
  const touch = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const p = e.touches[0];
    touch.current = e.touches.length === 1 && p ? { x: p.clientX, y: p.clientY } : null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touch.current;
    touch.current = null;
    const p = e.changedTouches[0];
    if (!start || !p) return;
    const dx = p.clientX - start.x;
    const dy = p.clientY - start.y;
    if (Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void rootRef.current?.requestFullscreen?.().catch(() => undefined);
  };

  const slide = at > 0 ? slides[at - 1] : null;
  const label = t('present.slide', { n: at + 1, total: count });

  return (
    <div
      ref={rootRef}
      className="docs-present"
      role="dialog"
      aria-modal="true"
      aria-label={t('present.title', { title: title || t('untitled') })}
      tabIndex={-1}
      data-testid="docs-present"
      onKeyDown={onKeyDown}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <div ref={stageRef} className="docs-present-stage" role="group" aria-roledescription={t('present.slideRole')} aria-label={label}>
        {slide ? (
          <DocsBlocksView
            key={at}
            blocks={slide}
            pageId={pageId}
            fileHref={fileHref}
            people={shownPeople}
            locale={locale}
            syncedNoAccess={t('editor.synced.noAccess')}
            className="docs-prose docs-present-body"
          />
        ) : (
          <div className="docs-present-cover">
            {icon && (
              <span className="docs-present-icon" aria-hidden="true">
                <DocsPageIcon icon={icon} pageId={pageId ?? ''} size={88} />
              </span>
            )}
            <h1 className="docs-present-title">{title || t('untitled')}</h1>
          </div>
        )}
      </div>
      <div className="docs-present-bar">
        <button type="button" className="btn btn-ghost btn-icon docs-present-btn" onClick={() => go(-1)} disabled={at === 0} aria-label={t('present.prev')} title={t('present.prev')}>
          <Chevron dir="left" />
        </button>
        <span className="docs-present-count" aria-live="polite" aria-atomic="true" data-testid="docs-present-count">
          <span className="sr-only">{label}</span>
          <span aria-hidden="true">
            {at + 1} / {count}
          </span>
        </span>
        <button type="button" className="btn btn-ghost btn-icon docs-present-btn" onClick={() => go(1)} disabled={at === count - 1} aria-label={t('present.next')} title={t('present.next')}>
          <Chevron dir="right" />
        </button>
        <span className="docs-present-spacer" />
        {canFullscreen && (
          <button
            type="button"
            className="btn btn-ghost btn-icon docs-present-btn docs-present-fs"
            onClick={toggleFullscreen}
            aria-pressed={fullscreen}
            aria-label={t('present.fullscreen')}
            title={t('present.fullscreen')}
          >
            <DocsGlyph name="expand" size={16} />
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-icon docs-present-btn" onClick={onClose} aria-label={t('present.close')} title={`${t('present.close')} (Esc)`}>
          <DocsGlyph name="close" size={16} />
        </button>
      </div>
    </div>
  );
}
