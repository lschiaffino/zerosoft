'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { MUTE_CHOICES, type MuteChoice } from '@/lib/mute';

/**
 * "Silenciar notificaciones" de WhatsApp Web: elegir 8 horas, 1 semana o
 * siempre y confirmar. Arranca en 8 horas, como WhatsApp. Esc y el telón
 * cancelan, Enter confirma, las flechas cambian la opción (radios nativos).
 */
export default function MuteDialog({
  open,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  busy?: boolean;
  onConfirm: (choice: MuteChoice) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('groups.wa.muteDialog');
  const tc = useTranslations('groups.common');
  const ref = useRef<HTMLDialogElement>(null);
  const firstRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const name = useId();
  const [choice, setChoice] = useState<MuteChoice>('8h');

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setChoice('8h');
      d.showModal();
      requestAnimationFrame(() => firstRef.current?.focus());
    }
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="ui-modal ui-confirm"
      aria-labelledby={open ? titleId : undefined}
      aria-describedby={open ? bodyId : undefined}
      aria-modal="true"
      data-testid="mute-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      {open && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) onConfirm(choice);
          }}
          // Enter con el foco en una opción también confirma (un radio no envía el formulario solo).
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || (e.target as HTMLElement).tagName === 'BUTTON') return;
            e.preventDefault();
            if (!busy) onConfirm(choice);
          }}
        >
          <div className="ui-modal-head">
            <h2 className="ui-modal-title" id={titleId}>
              {t('title')}
            </h2>
          </div>
          <div className="ui-modal-body wa-mute-body">
            <p id={bodyId}>{t('body')}</p>
            <div role="radiogroup" aria-labelledby={titleId} className="wa-mute-options">
              {MUTE_CHOICES.map((c, i) => (
                <label key={c} className="gr-check-label">
                  <input
                    ref={i === 0 ? firstRef : undefined}
                    type="radio"
                    name={name}
                    value={c}
                    checked={choice === c}
                    disabled={busy}
                    onChange={() => setChoice(c)}
                    data-testid={`mute-choice-${c}`}
                  />
                  {t(c)}
                </label>
              ))}
            </div>
          </div>
          <div className="ui-modal-foot">
            <button type="button" className="btn btn-sm" data-testid="mute-cancel" onClick={onCancel} disabled={busy}>
              {tc('cancel')}
            </button>
            <button type="submit" className="btn btn-sm btn-primary" data-testid="mute-confirm" aria-busy={busy} disabled={busy}>
              {t('action')}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
