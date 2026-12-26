'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { TRACK_SHORTCUTS, filterTrackShortcuts, trackKeyLabel, type TrackShortcutGroupId } from '@/lib/track-shortcuts';
import { isTypingTarget } from './trackCommands';
import TrackIcon from './TrackIcon';

/** Evento para abrir la hoja desde otro lado (⌘K › Atajos de teclado, en components/app/CommandSearch). */
export const TRACK_SHORTCUTS_HELP_EVENT = 'zs:track-shortcuts-help';

/**
 * Hoja de atajos de Track, como la de Linear: ? la abre (fuera de un campo de
 * texto o de otro diálogo), un panel a la derecha con todos los atajos por
 * grupo y una búsqueda arriba. Esc, la X o un clic en el telón la cierran y el
 * foco vuelve a donde estaba.
 */
export default function TrackShortcutsHelp() {
  const t = useTranslations('track.shortcutsHelp');
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [isMac, setIsMac] = useState(true);

  useEffect(() => {
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent));
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '?' || e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.defaultPrevented) return;
      if (isTypingTarget(e.target)) return;
      if (document.querySelector('[role="dialog"]:not([data-track-peek]):not(.zs-tour), dialog[open], .cmdk, [role="menu"]')) return;
      e.preventDefault();
      setOpen(true);
    };
    const onEvent = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener(TRACK_SHORTCUTS_HELP_EVENT, onEvent);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(TRACK_SHORTCUTS_HELP_EVENT, onEvent);
    };
  }, []);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      // showModal enfoca el primer botón (la X): la búsqueda va primero, como en Linear.
      searchRef.current?.focus();
    }
    if (!open && d.open) d.close();
    if (!open) setQuery('');
  }, [open]);

  const groupLabel = (g: TrackShortcutGroupId) => t(`groups.${g}`);
  const groups = filterTrackShortcuts(TRACK_SHORTCUTS, query, (k) => t(`items.${k}`), groupLabel);
  const combo = (keys: string[], k: string) => (
    <span key={k} className="track-kbd-combo">
      {keys.map((key) => (
        <kbd key={key}>{trackKeyLabel(key, isMac)}</kbd>
      ))}
    </span>
  );

  return (
    <dialog
      ref={ref}
      className="ui-drawer track-drawer track-shortcuts-help"
      aria-modal="true"
      aria-labelledby={`${id}-title`}
      data-testid="track-shortcuts-help"
      onCancel={(e) => {
        e.preventDefault();
        setOpen(false);
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      {open && (
        <>
          <div className="ui-drawer-head">
            <h2 className="ui-drawer-title" id={`${id}-title`}>
              {t('title')}
            </h2>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={() => setOpen(false)}
              aria-label={t('close')}
              data-testid="track-shortcuts-help-close"
            >
              <TrackIcon name="close" size={16} />
            </button>
          </div>
          <div className="track-shortcuts-search">
            <input
              type="search"
              className="input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                // Esc con texto borra la búsqueda (como Linear); con la búsqueda vacía cierra la hoja.
                if (e.key !== 'Escape') return;
                e.preventDefault();
                if (query) setQuery('');
                else setOpen(false);
              }}
              placeholder={t('search')}
              aria-label={t('search')}
              ref={searchRef}
              data-testid="track-shortcuts-help-search"
            />
          </div>
          <div className="ui-drawer-body track-shortcuts-body">
            {groups.length === 0 ? (
              <p className="track-shortcuts-empty" data-testid="track-shortcuts-help-empty">
                {t('empty')}
              </p>
            ) : (
              groups.map((g) => (
                <section key={g.id} className="track-shortcuts-group" aria-labelledby={`${id}-${g.id}`} data-testid={`track-shortcuts-group-${g.id}`}>
                  <h3 className="track-shortcuts-label" id={`${id}-${g.id}`}>
                    {groupLabel(g.id)}
                  </h3>
                  <dl className="track-shortcuts-list">
                    {g.items.map((it) => (
                      <div key={it.id} className="track-shortcuts-row" data-testid={`track-shortcut-${it.id}`}>
                        <dt>{t(`items.${it.id}`)}</dt>
                        <dd>
                          {it.keys.map((keys, i) => (
                            <span key={i} className="track-kbd-alt">
                              {i > 0 && <span className="track-kbd-sep">{t('or')}</span>}
                              {combo(keys, `k${i}`)}
                            </span>
                          ))}
                          {it.then && (
                            <>
                              <span className="track-kbd-sep">{t('then')}</span>
                              {combo(it.then, 'then')}
                            </>
                          )}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))
            )}
          </div>
        </>
      )}
    </dialog>
  );
}
