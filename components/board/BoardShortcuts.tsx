'use client';

import { useTranslations } from 'next-intl';
import { usePopover } from '@/components/notes/usePopover';
import { BOARD_SHORTCUTS, modKeyLabel } from '@/lib/board-shortcuts';

/** Hoja con los atajos propios de Board (sticky, minimapa, presentar). */
export default function BoardShortcuts() {
  const t = useTranslations('board.shortcuts');
  const pop = usePopover();
  // La hoja solo se dibuja abierta (en el cliente), así que leer navigator no rompe la hidratación.
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  return (
    <div className="board-shortcuts-wrap" ref={pop.wrapRef}>
      <button
        ref={pop.buttonRef}
        type="button"
        className={`board-canvas-tool${pop.open ? ' is-on' : ''}`}
        onClick={pop.toggle}
        aria-expanded={pop.open}
        aria-haspopup="dialog"
        aria-label={t('button')}
        title={t('button')}
        data-testid="board-shortcuts"
      >
        <span aria-hidden="true">?</span>
      </button>
      {pop.open && (
        <div className="board-pop board-shortcuts-pop" role="dialog" aria-label={t('title')} data-testid="board-shortcuts-sheet">
          <p className="board-pop-title">{t('title')}</p>
          {BOARD_SHORTCUTS.map((g) => (
            <section key={g.id} className="board-pop-section" data-testid={`board-shortcuts-${g.id}`}>
              <h3 className="board-pop-label">{t(`groups.${g.id}`)}</h3>
              <dl className="board-shortcuts-list">
                {g.items.map((it) => (
                  <div key={it.id} className="board-shortcuts-row" data-testid={`board-shortcut-${it.id}`}>
                    <dt>{t(`items.${it.id}`)}</dt>
                    <dd>
                      {it.keys.map((combo, i) => (
                        <span key={i} className="board-shortcuts-combo">
                          {combo.map((k) => (
                            <kbd key={k}>{modKeyLabel(k, isMac)}</kbd>
                          ))}
                        </span>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          <p className="board-pop-hint">{t('more')}</p>
        </div>
      )}
    </div>
  );
}
