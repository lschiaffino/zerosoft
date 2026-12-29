'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';

/**
 * "Vaciar chat" del menú del chat, como en WhatsApp: confirma y deja conservar los mensajes destacados (marcado de
 * entrada). El texto dice lo que pasa de verdad: se borran acá (en Lines, para todo el equipo), no en el teléfono ni
 * para la otra persona. Lo comparten Lines e Inbox (lib/groups-clear.ts, lib/inbox/clear.ts).
 *
 * El mismo modal que ReportDialog (<dialog class="ui-modal ui-confirm">: Esc y el telón cancelan, el foco arranca en
 * Cancelar porque es destructivo), con la casilla adentro del giro del Tab.
 */
export default function ClearChatDialog({
  open,
  name,
  shared,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  /** El nombre del chat, para el título. */
  name: string;
  /** Lines: el chat es del equipo, y vaciarlo lo vacía para todos. */
  shared: boolean;
  busy?: boolean;
  onConfirm: (opts: { keepStarred: boolean }) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('groups.wa.clearChat');
  const tc = useTranslations('groups.common');
  const ref = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const [keep, setKeep] = useState(true);
  // Al cerrar vuelve a quedar marcada: la próxima vez arranca conservando los destacados.
  const cancel = () => {
    setKeep(true);
    onCancel();
  };
  const confirm = () => {
    setKeep(true);
    onConfirm({ keepStarred: keep });
  };

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      cancelRef.current?.focus();
    }
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="ui-modal ui-confirm"
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      data-testid="clear-chat-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) cancel();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) cancel();
      }}
      onKeyDown={(e) => {
        // Foco atrapado entre la casilla y los dos botones.
        if (e.key !== 'Tab') return;
        const all = Array.from(ref.current?.querySelectorAll<HTMLElement>('input:not([disabled]), button:not([disabled])') ?? []);
        if (all.length === 0) return;
        const first = all[0];
        const last = all[all.length - 1];
        if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        } else if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        }
      }}
    >
      {open && (
        <>
          <div className="ui-modal-head">
            {/* Un nombre largo no estira el diálogo: dos renglones como mucho, el resto en el tooltip. */}
            <h2 className="ui-modal-title wa-clear-title" id={titleId} title={t('title', { name })}>
              {t('title', { name })}
            </h2>
          </div>
          <div className="ui-modal-body wa-report-body">
            <p id={bodyId}>{shared ? t('bodyShared') : t('body')}</p>
            <label className="gr-check-label">
              <input type="checkbox" className="ui-check" checked={keep} disabled={busy} onChange={(e) => setKeep(e.target.checked)} data-testid="clear-chat-keep-starred" />
              {t('keepStarred')}
            </label>
          </div>
          <div className="ui-modal-foot">
            <button ref={cancelRef} type="button" className="btn btn-sm" data-testid="clear-chat-cancel" onClick={cancel} disabled={busy}>
              {tc('cancel')}
            </button>
            <button
              type="button"
              data-testid="clear-chat-confirm"
              className="btn btn-sm btn-primary btn-danger"
              onClick={confirm}
              aria-busy={busy}
              disabled={busy}
            >
              {t('action')}
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
