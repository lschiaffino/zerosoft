'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { chatLockAction, notifyChatLockChanged, type LockApp } from './chat-lock-client';

export type PinMode = 'set' | 'unlock' | 'change';

/**
 * El PIN de los chats bloqueados (lib/chat-lock.ts), con el modal de la app: 'set' lo pone la primera vez (dos veces,
 * para no equivocarse), 'unlock' abre "Chats bloqueados" y 'change' lo cambia con el actual. Esc y clic afuera
 * cierran, Enter confirma. En 'unlock', "Olvidé el PIN" desbloquea todos los chats y borra el PIN, con confirmación.
 */
export default function PinDialog({
  app,
  mode,
  open,
  onClose,
  onDone,
}: {
  app: LockApp;
  mode: PinMode;
  open: boolean;
  onClose: () => void;
  /** Después de poner el PIN, abrir la carpeta o borrar el PIN ('reset'). */
  onDone: (how: 'ok' | 'reset') => void;
}) {
  const t = useTranslations('inboxWa.chatLock');
  const ref = useRef<HTMLDialogElement>(null);
  const firstRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const [current, setCurrent] = useState('');
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setCurrent('');
      setPin('');
      setAgain('');
      setError('');
      d.showModal();
      firstRef.current?.focus();
    }
    if (!open && d.open) d.close();
  }, [open]);

  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 12);

  async function submit() {
    if (busy) return;
    setError('');
    if (mode !== 'unlock' && !/^\d{4,12}$/.test(pin)) return setError(t('errors.invalid_pin'));
    if (mode !== 'unlock' && pin !== again) return setError(t('errors.mismatch'));
    if (mode === 'unlock' && !pin) return setError(t('errors.wrong_pin'));
    setBusy(true);
    const r =
      mode === 'unlock'
        ? await chatLockAction(app, { action: 'unlock', pin })
        : await chatLockAction(app, { action: 'setPin', pin, ...(mode === 'change' ? { current } : {}) });
    setBusy(false);
    if (!r.ok) {
      const known = ['wrong_pin', 'invalid_pin', 'rate_limited', 'no_pin', 'pin_exists'];
      setError(t(`errors.${known.includes(r.error) ? r.error : 'generic'}`));
      return;
    }
    notifyChatLockChanged(app);
    onDone('ok');
  }

  async function reset() {
    setBusy(true);
    const r = await chatLockAction(app, { action: 'reset' });
    setBusy(false);
    setForgot(false);
    if (!r.ok) return setError(t('errors.generic'));
    notifyChatLockChanged(app);
    onDone('reset');
  }

  const field = (id: string, label: string, value: string, set: (v: string) => void, first: boolean, auto: string) => (
    <label className="ui-field">
      <span className="label">{label}</span>
      <input
        ref={first ? firstRef : undefined}
        className="input zs-pin-input"
        type="password"
        inputMode="numeric"
        autoComplete={auto}
        pattern="[0-9]*"
        maxLength={12}
        value={value}
        onChange={(e) => set(digits(e.target.value))}
        data-testid={`chat-lock-${id}`}
        aria-invalid={error ? true : undefined}
      />
    </label>
  );

  return (
    <>
      <dialog
        ref={ref}
        className="ui-modal zs-pin-dialog"
        aria-labelledby={titleId}
        data-testid="chat-lock-pin-dialog"
        onCancel={(e) => {
          e.preventDefault();
          if (!busy) onClose();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget && !busy) onClose();
        }}
      >
        {open && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div className="ui-modal-head">
              <h2 className="ui-modal-title" id={titleId}>
                {t(`title.${mode}`)}
              </h2>
            </div>
            <div className="ui-modal-body ui-fields">
              <p className="ui-help">{t(`help.${mode}`)}</p>
              {mode === 'change' && field('current', t('current'), current, setCurrent, true, 'current-password')}
              {field('pin', mode === 'unlock' ? t('pin') : t('newPin'), pin, setPin, mode !== 'change', mode === 'unlock' ? 'current-password' : 'new-password')}
              {mode !== 'unlock' && field('again', t('again'), again, setAgain, false, 'new-password')}
              {error && (
                <p className="ui-error" role="alert" data-testid="chat-lock-error">
                  {error}
                </p>
              )}
            </div>
            <div className="ui-modal-foot">
              {mode === 'unlock' && (
                <button type="button" className="btn btn-sm btn-ghost zs-pin-forgot" onClick={() => setForgot(true)} disabled={busy} data-testid="chat-lock-forgot">
                  {t('forgot')}
                </button>
              )}
              <button type="button" className="btn btn-sm" onClick={onClose} disabled={busy}>
                {t('cancel')}
              </button>
              <button type="submit" className="btn btn-sm btn-primary" aria-busy={busy} disabled={busy} data-testid="chat-lock-submit">
                {t(`submit.${mode}`)}
              </button>
            </div>
          </form>
        )}
      </dialog>
      <ConfirmDialog
        open={forgot}
        title={t('resetTitle')}
        body={t('resetBody')}
        confirmLabel={t('resetConfirm')}
        cancelLabel={t('cancel')}
        danger
        busy={busy}
        onConfirm={() => void reset()}
        onCancel={() => setForgot(false)}
      />
    </>
  );
}
