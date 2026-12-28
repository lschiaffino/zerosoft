'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useLocale, useTranslations } from 'next-intl';
import type { EditVersion } from '@/lib/wa-edit-history';
import { Close } from './icons';
import { useDismiss } from './useDismiss';

/**
 * "Editado" en el pie de un mensaje. Si hay versiones guardadas (lib/wa-edit-history.ts), es un botón que abre las
 * ediciones anteriores al lado del mensaje (en el teléfono, una hoja desde abajo): el texto de ahora arriba y las
 * versiones anteriores debajo, de la más nueva a la más vieja, cada una con su hora. Igual que el texto de un mensaje
 * borrado, lo ve quien ve el mensaje. Un mensaje editado antes de que se guardaran no tiene lista: solo "Editado".
 * La comparten Lines (components/groups/ChatThread.tsx) e Inbox (components/inbox/wa/WaConversation.tsx).
 */

const SHEET_QUERY = '(max-width: 600px)';

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export default function EditHistory({ label, versions, current, currentAt }: { label: string; versions: EditVersion[] | undefined; current: string; currentAt?: string | null }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  if (!versions?.length) return <span className="wa-edited">{label}</span>;
  return (
    <>
      <EditedButton btnRef={btn} label={label} count={versions.length} open={open} onToggle={() => setOpen((o) => !o)} />
      {open && btn.current && (
        <EditHistoryPop
          anchor={btn.current}
          versions={versions}
          current={current}
          currentAt={currentAt ?? null}
          onClose={(restore) => {
            setOpen(false);
            if (restore) btn.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </>
  );
}

function EditedButton({ btnRef, label, count, open, onToggle }: { btnRef: RefObject<HTMLButtonElement | null>; label: string; count: number; open: boolean; onToggle: () => void }) {
  const t = useTranslations('groups.wa.editHistory');
  const stop = (e: ReactMouseEvent) => e.stopPropagation();
  return (
    <button
      ref={btnRef}
      type="button"
      className="wa-edited is-history"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={t('open', { count })}
      title={t('open', { count })}
      data-testid="msg-edit-history"
      onPointerDown={stop}
      onContextMenu={stop}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
    >
      {label}
    </button>
  );
}

function EditHistoryPop({ anchor, versions, current, currentAt, onClose }: { anchor: HTMLElement; versions: EditVersion[]; current: string; currentAt: string | null; onClose: (restoreFocus: boolean) => void }) {
  const t = useTranslations('groups.wa.editHistory');
  const ti = useTranslations('groups.wa.info');
  const locale = useLocale();
  const titleId = useId();
  const pop = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const [sheet, setSheet] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(SHEET_QUERY).matches);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const bubble = anchor.closest<HTMLElement>('.gr-bubble') ?? anchor;
  const chatStyle = anchor.closest<HTMLElement>('[data-chat-style]')?.dataset.chatStyle;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const mq = window.matchMedia?.(SHEET_QUERY);
    if (!mq) return;
    const on = () => setSheet(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // Al lado del globito (a la izquierda de uno propio), alineado con su borde de arriba; si no entra, debajo o encima.
  useLayoutEffect(() => {
    if (sheet || !pop.current) return;
    const a = bubble.getBoundingClientRect();
    const p = pop.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 8;
    const clampTop = (top: number) => Math.min(Math.max(8, top), Math.max(8, vh - p.height - 8));
    const clampLeft = (left: number) => Math.min(Math.max(8, left), Math.max(8, vw - p.width - 8));
    if (a.left - gap - p.width >= 8) return setPos({ top: clampTop(a.top), left: a.left - gap - p.width });
    if (a.right + gap + p.width <= vw - 8) return setPos({ top: clampTop(a.top), left: a.right + gap });
    const below = vh - a.bottom - gap - 8;
    const up = p.height > below && a.top - gap - 8 > below;
    setPos({ top: clampTop(up ? a.top - gap - p.height : a.bottom + gap), left: clampLeft(a.right - p.width) });
  }, [bubble, sheet]);

  useEffect(() => {
    pop.current?.focus({ preventScroll: true });
  }, []);

  const close = useCallback((restore: boolean) => closeRef.current(restore), []);
  useDismiss(true, (reason) => close(reason === 'escape'), [pop, backdrop, { current: anchor }]);

  // El chat se mueve (scroll) o cambia el tamaño de la ventana: se cierra, como la info del mensaje.
  useEffect(() => {
    const onScroll = (e: Event) => {
      const target = e.target;
      if (target instanceof Node && pop.current?.contains(target)) return;
      if (!(target instanceof Node) || target.contains(anchor)) closeRef.current(false);
    };
    const onResize = () => {
      if (!window.matchMedia?.(SHEET_QUERY).matches) closeRef.current(false);
    };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [anchor]);

  // Tab da la vuelta dentro del cuadro (es un diálogo).
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return;
    const all = [...(pop.current?.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? [])];
    if (!all.length) return;
    const i = all.indexOf(document.activeElement as HTMLElement);
    if (e.shiftKey && i <= 0) {
      e.preventDefault();
      all[all.length - 1].focus();
    } else if (!e.shiftKey && i === all.length - 1) {
      e.preventDefault();
      all[0].focus();
    }
  };

  const when = (iso: string | null): string => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const time = d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
    const day = sameDay(d, now)
      ? ti('today')
      : sameDay(d, yesterday)
        ? ti('yesterday')
        : d.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
    return ti('at', { day, time });
  };

  const previous = [...versions].reverse();
  const body = (
    <div
      ref={pop}
      className={`wa-rx-pop wa-info-pop wa-edits-pop${sheet ? ' is-sheet' : ''}`}
      data-chat-style={chatStyle}
      data-testid="msg-edit-history-pop"
      role="dialog"
      aria-modal={sheet ? true : undefined}
      aria-labelledby={titleId}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      style={sheet ? undefined : pos ? { top: pos.top, left: pos.left } : { top: -9999, left: -9999 }}
    >
      {sheet && <span className="wa-rx-grip" aria-hidden="true" />}
      <div className="wa-info-head">
        <h2 className="wa-rx-title" id={titleId}>
          {t('title')}
        </h2>
        <button type="button" className="wa-info-close" aria-label={ti('close')} title={ti('close')} data-testid="msg-edit-history-close" onClick={() => close(true)}>
          <Close size={18} />
        </button>
      </div>
      <div className="wa-edits-body">
        <section className="wa-edits-now" aria-labelledby={`${titleId}-now`}>
          <h3 className="wa-edits-label" id={`${titleId}-now`}>
            <span>{t('current')}</span>
            {currentAt && <time dateTime={currentAt}>{when(currentAt)}</time>}
          </h3>
          <p className="wa-edits-text" data-testid="msg-edit-history-current">
            {current}
          </p>
        </section>
        <section className="wa-edits-prev" aria-labelledby={`${titleId}-prev`}>
          <h3 className="wa-edits-label" id={`${titleId}-prev`}>
            <span>{t('previous', { count: previous.length })}</span>
          </h3>
          <ol className="wa-edits-list">
            {previous.map((v, i) => (
              <li key={`${v.at}-${i}`} className="wa-edits-item" data-testid="msg-edit-history-version">
                <p className="wa-edits-text">{v.body}</p>
                {v.at && (
                  <time className="wa-edits-when" dateTime={v.at}>
                    {when(v.at)}
                  </time>
                )}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(
    sheet ? (
      <div ref={backdrop} className="wa-rx-backdrop" data-chat-style={chatStyle} onClick={(e) => e.target === e.currentTarget && close(false)}>
        {body}
      </div>
    ) : (
      body
    ),
    document.body,
  );
}
