'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useChatStyle } from '@/components/chat-style/ChatStyle';
import { Lock } from '@/components/groups/wa/icons';
import { waShortcutOf } from '@/components/groups/wa/wa-shortcuts';
import { clearOfflineData } from '@/lib/offline-queue';
import { signOutWithSso } from '@/lib/sso-sign-out';
import { chatLockAction, type LockApp } from './chat-lock-client';
import { ACTIVE_WRITE_MS, LOCK_NOW_EVENT, TICK_MS, idleExpired, idleMs, lockCookieString, parseLockCookie, readLockCookie } from './screen-lock-core';

const ACTIVITY = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousemove'] as const;

function writeCookie(value: 'L' | number) {
  document.cookie = lockCookieString(value, window.location.protocol === 'https:');
}

/**
 * El bloqueo de pantalla de Lines e Inbox (components/chat-lock/screen-lock-core.ts), en el layout de cada app. Con
 * el ajuste apagado no hace nada. Bloqueada, un modal a pantalla completa tapa todo (el resto queda inerte): el
 * candado, el PIN de los chats bloqueados y "Cerrar sesión" para quien no lo recuerda, como WhatsApp Web. Esc no lo
 * cierra: es un bloqueo. `initialLocked` viene del servidor (la cookie), así una página recargada no muestra nada.
 */
export default function ScreenLock({ app, initialLocked }: { app: LockApp; initialLocked: boolean }) {
  const t = useTranslations('inboxWa.screenLock');
  const { display, setDisplay } = useChatStyle();
  const setting = display.screenLock;
  const on = idleMs(setting) !== null;
  const [locked, setLocked] = useState(initialLocked && on);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastActive = useRef(0);
  const lastWrite = useRef(0);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const titleId = useId();

  const lock = useCallback(() => {
    if (lockedRef.current) return;
    writeCookie('L');
    lockedRef.current = true;
    setLocked(true);
  }, []);

  // Apagado: se olvida el bloqueo (y una pantalla tapada se destapa).
  useEffect(() => {
    if (on) return;
    if (parseLockCookie(readLockCookie(document.cookie)).locked) writeCookie(Date.now());
    setLocked(false);
  }, [on]);

  // El uso de la app, el tiempo sin uso y lo que hagan las otras pestañas.
  useEffect(() => {
    if (!on) return;
    const mark = () => {
      if (lockedRef.current) return;
      const now = Date.now();
      lastActive.current = now;
      if (now - lastWrite.current >= ACTIVE_WRITE_MS) {
        lastWrite.current = now;
        // Otra pestaña acaba de bloquear: no se pisa su 'L' (la destaparía); el próximo tick tapa esta.
        if (parseLockCookie(readLockCookie(document.cookie)).locked) return;
        writeCookie(now);
      }
    };
    if (!lockedRef.current) {
      lastWrite.current = 0;
      mark();
    }
    const tick = () => {
      const c = parseLockCookie(readLockCookie(document.cookie));
      if (c.locked) {
        if (!lockedRef.current) {
          lockedRef.current = true;
          setLocked(true);
        }
        return;
      }
      if (lockedRef.current) {
        // Otra pestaña la desbloqueó.
        lockedRef.current = false;
        lastActive.current = Date.now();
        setLocked(false);
        return;
      }
      const last = Math.max(lastActive.current, c.at ?? 0);
      if (idleExpired(last, Date.now(), setting)) lock();
    };
    const opts = { passive: true, capture: true } as const;
    for (const ev of ACTIVITY) window.addEventListener(ev, mark, opts);
    const onVisible = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', onVisible);
    const id = window.setInterval(tick, TICK_MS);
    return () => {
      for (const ev of ACTIVITY) window.removeEventListener(ev, mark, opts);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(id);
    };
  }, [on, setting, lock]);

  // Bloquear ahora: el botón del candado (LOCK_NOW_EVENT) y Ctrl+Alt+L, como WhatsApp Web.
  useEffect(() => {
    if (!on) return;
    const onNow = () => lock();
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || waShortcutOf(e) !== 'lockApp') return;
      e.preventDefault();
      lock();
    };
    window.addEventListener(LOCK_NOW_EVENT, onNow);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener(LOCK_NOW_EVENT, onNow);
      window.removeEventListener('keydown', onKey);
    };
  }, [on, lock]);

  // El modal: arriba de todo lo demás (también de otro modal abierto) y con el resto inerte.
  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (locked && !d.open) {
      setPin('');
      setError('');
      (document.activeElement as HTMLElement | null)?.blur?.();
      d.showModal();
      inputRef.current?.focus();
    }
    if (!locked && d.open) d.close();
  }, [locked]);

  async function submit() {
    if (busy) return;
    if (!pin) return setError(t('errors.wrong_pin'));
    setBusy(true);
    setError('');
    const r = await chatLockAction(app, { action: 'verify', pin });
    setBusy(false);
    if (!r.ok && r.error === 'no_pin') {
      // Sin PIN (se borró con "Olvidé el PIN"), el bloqueo no tiene con qué abrirse: se apaga.
      void setDisplay({ screenLock: 'off' });
    } else if (!r.ok) {
      setPin('');
      setError(t(`errors.${['wrong_pin', 'rate_limited'].includes(r.error) ? r.error : 'generic'}`));
      inputRef.current?.focus();
      return;
    }
    const now = Date.now();
    writeCookie(now);
    lastActive.current = now;
    lastWrite.current = now;
    lockedRef.current = false;
    setLocked(false);
    setPin('');
  }

  function logOut() {
    // La próxima vez que entre, la pantalla no sale tapada.
    writeCookie(Date.now());
    void clearOfflineData().finally(() => signOutWithSso('/'));
  }

  if (!on) return null;
  return (
    <>
      {/* Antes de que cargue el JavaScript, la página recargada ya sale tapada. */}
      {locked && <div className="zs-screen-lock-cover" aria-hidden="true" />}
      <dialog
        ref={dialogRef}
        className="zs-screen-lock"
        aria-labelledby={titleId}
        data-testid="screen-lock"
        onCancel={(e) => e.preventDefault()}
        // Chrome cierra igual un modal con un segundo Esc seguido (sin otro gesto en el medio): si sigue bloqueada, se
        // vuelve a abrir (mientras tanto la tapa de abajo no deja ver nada).
        onClose={() => {
          const d = dialogRef.current;
          if (lockedRef.current && d && !d.open) {
            d.showModal();
            inputRef.current?.focus();
          }
        }}
      >
        {locked && (
          <form
            className="zs-screen-lock-inner"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <span className="zs-screen-lock-icon" aria-hidden="true">
              <Lock size={32} />
            </span>
            <h2 className="zs-screen-lock-title" id={titleId}>
              {t('title')}
            </h2>
            <p className="zs-screen-lock-body">{t('body')}</p>
            <label className="ui-field zs-screen-lock-field">
              <span className="sr-only">{t('pin')}</span>
              <input
                ref={inputRef}
                className="input zs-pin-input"
                type="password"
                inputMode="numeric"
                autoComplete="current-password"
                pattern="[0-9]*"
                maxLength={12}
                placeholder={t('pin')}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 12))}
                aria-invalid={error ? true : undefined}
                data-testid="screen-lock-pin"
              />
            </label>
            {error && (
              <p className="ui-error" role="alert" data-testid="screen-lock-error">
                {error}
              </p>
            )}
            <button type="submit" className="btn btn-primary btn-sm zs-screen-lock-submit" aria-busy={busy} disabled={busy} data-testid="screen-lock-submit">
              {t('unlock')}
            </button>
            <p className="zs-screen-lock-forgot">
              {t('forgot')}{' '}
              <button type="button" className="btn btn-ghost btn-sm" onClick={logOut} data-testid="screen-lock-logout">
                {t('logOut')}
              </button>
            </p>
          </form>
        )}
      </dialog>
    </>
  );
}
