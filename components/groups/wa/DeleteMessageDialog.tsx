'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';

/**
 * "Borrar" del menú de un mensaje, como WhatsApp Web: un solo ítem en el menú y
 * acá se elige "Borrar para todos" (si se puede: mensaje propio y a tiempo),
 * "Borrar para mí" o "Cancelar". Lo comparten Lines e Inbox.
 *
 * El mismo modal que ConfirmDialog (<dialog class="ui-modal ui-confirm">): Esc y
 * el telón cancelan, el foco arranca en Cancelar porque es destructivo y el Tab
 * gira entre los botones.
 */
export default function DeleteMessageDialog({
  open,
  forMe,
  forEveryone,
  body,
  busy = false,
  onForMe,
  onForEveryone,
  onCancel,
}: {
  open: boolean;
  /** Se puede borrar solo para quien lo pide. */
  forMe: boolean;
  /** Se puede borrar para todos (mensaje propio, dentro del plazo de WhatsApp). */
  forEveryone: boolean;
  /** Una línea debajo del título (Lines: qué ve el equipo). */
  body?: ReactNode;
  busy?: boolean;
  onForMe: () => void;
  onForEveryone: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('groups.wa.deleteMessage');
  const ref = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const bodyId = useId();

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
      aria-describedby={body ? bodyId : undefined}
      data-testid="delete-message-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
      onKeyDown={(e) => {
        // Foco atrapado entre los botones.
        if (e.key !== 'Tab') return;
        const all = Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? []);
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
            <h2 className="ui-modal-title" id={titleId}>
              {t('title')}
            </h2>
          </div>
          {body && (
            <div className="ui-modal-body" id={bodyId}>
              {body}
            </div>
          )}
          <div className="ui-modal-foot wa-delete-foot">
            <button ref={cancelRef} type="button" className="btn btn-sm" data-testid="delete-message-cancel" onClick={onCancel} disabled={busy}>
              {t('cancel')}
            </button>
            {forMe && (
              <button type="button" className="btn btn-sm btn-danger" data-testid="delete-message-for-me" onClick={onForMe} disabled={busy}>
                {t('forMe')}
              </button>
            )}
            {forEveryone && (
              <button type="button" className="btn btn-sm btn-primary btn-danger" data-testid="delete-message-for-everyone" onClick={onForEveryone} aria-busy={busy} disabled={busy}>
                {t('forEveryone')}
              </button>
            )}
          </div>
        </>
      )}
    </dialog>
  );
}
