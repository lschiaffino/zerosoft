'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { DEFAULT_PIN_SECONDS, PIN_DURATIONS, type PinDuration } from '@/lib/wa-pins';

/**
 * "Elegí cuánto dura el mensaje fijado" de WhatsApp: 24 horas, 7 días o 30 días, y Fijar. Arranca en 7 días, como
 * WhatsApp. Lines e Inbox. Esc y el telón cancelan, Enter confirma, las flechas cambian la opción (radios nativos).
 */
export default function PinDialog({
  open,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  busy?: boolean;
  onConfirm: (duration: PinDuration) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('groups.wa.pinDialog');
  const tc = useTranslations('groups.common');
  const ref = useRef<HTMLDialogElement>(null);
  const choiceRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const name = useId();
  const [choice, setChoice] = useState<PinDuration>(DEFAULT_PIN_SECONDS);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setChoice(DEFAULT_PIN_SECONDS);
      d.showModal();
      requestAnimationFrame(() => choiceRef.current?.focus());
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
      data-testid="pin-dialog"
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
              {PIN_DURATIONS.map((d) => (
                <label key={d} className="gr-check-label">
                  <input
                    // El foco arranca en la opción marcada (7 días), como en un grupo de radios.
                    ref={d === DEFAULT_PIN_SECONDS ? choiceRef : undefined}
                    type="radio"
                    name={name}
                    value={d}
                    checked={choice === d}
                    disabled={busy}
                    onChange={() => setChoice(d)}
                    data-testid={`pin-choice-${d}`}
                  />
                  {t(String(d))}
                </label>
              ))}
            </div>
          </div>
          <div className="ui-modal-foot">
            <button type="button" className="btn btn-sm" data-testid="pin-cancel" onClick={onCancel} disabled={busy}>
              {tc('cancel')}
            </button>
            <button type="submit" className="btn btn-sm btn-primary" data-testid="pin-confirm" aria-busy={busy} disabled={busy}>
              {t('action')}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
