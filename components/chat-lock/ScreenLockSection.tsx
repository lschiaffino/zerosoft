'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useChatStyle } from '@/components/chat-style/ChatStyle';
import { DISPLAY_OPTIONS, type ChatDisplay } from '@/lib/chat-display';
import { useChatLock } from './useChatLock';
import { LOCK_NOW_EVENT } from './screen-lock-core';
import type { LockApp } from './chat-lock-client';

const UI = { section: 'ui-section', head: 'ui-section-head', title: 'ui-section-title', help: 'ui-help', body: 'ui-section-body' };
const INBOX = { section: 'ib-section', head: 'ib-section-head', title: 'ib-h2', help: 'ib-help', body: 'wa-contents' };

/**
 * Ajustes › Bloqueo de pantalla (Lines e Inbox), como "Bloqueo de la app" de WhatsApp Web: apagado, o tapar la
 * pantalla después de 1, 15 o 60 minutos sin uso. Abre con el PIN de los chats bloqueados; sin PIN, primero lo pide
 * (dos veces). Con el bloqueo prendido, "Bloquear ahora" y "Cambiar PIN". Vale para las dos apps (un ajuste por
 * persona, components/chat-lock/ScreenLock.tsx).
 */
export default function ScreenLockSection({ app, variant = 'ui' }: { app: LockApp; variant?: 'ui' | 'inbox' }) {
  const c = variant === 'inbox' ? INBOX : UI;
  const t = useTranslations('inboxWa.screenLock');
  const { display, setDisplay } = useChatStyle();
  const [state, setState] = useState<'' | 'saved' | 'error'>('');
  const pending = useRef<ChatDisplay['screenLock'] | null>(null);
  const save = async (v: ChatDisplay['screenLock']) => {
    setState('');
    setState((await setDisplay({ screenLock: v })) ? 'saved' : 'error');
  };
  const chatLock = useChatLock(app, {
    // Poner el PIN abre "Chats bloqueados" en este navegador; acá solo se quería el PIN: se cierra y se guarda el ajuste.
    onOpen: () => {
      const v = pending.current;
      pending.current = null;
      if (!v) return;
      void chatLock.relock().then(() => save(v));
    },
  });
  const pick = async (v: ChatDisplay['screenLock']) => {
    if (v === display.screenLock) return;
    if (v === 'off') return save(v);
    const s = (await chatLock.refresh()) ?? chatLock.state;
    if (s.hasPin) return save(v);
    pending.current = v;
    void chatLock.openFolder();
  };
  const on = display.screenLock !== 'off';
  return (
    <section className={`${c.section} zs-screen-lock-settings`} id="screen-lock" aria-labelledby="screen-lock-h" data-setting="screen-lock">
      <div className={c.body}>
        <div className={c.head}>
          <h2 className={c.title} id="screen-lock-h">
            {t('settingsTitle')}
          </h2>
        </div>
        <p className={c.help}>{t('settingsHelp')}</p>
        <div className="wa-display-row" role="group" aria-labelledby="screen-lock-after">
          <span className="wa-display-label" id="screen-lock-after">
            {t('after')}
          </span>
          <span className="btn-group wa-display-seg">
            {DISPLAY_OPTIONS.screenLock.map((v) => (
              <button
                key={v}
                type="button"
                className="btn btn-secondary btn-sm"
                aria-pressed={display.screenLock === v}
                data-option={`screenLock-${v}`}
                onClick={() => void pick(v)}
              >
                {t(`options.${v}`)}
              </button>
            ))}
          </span>
        </div>
        {on && (
          <div className="zs-screen-lock-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.dispatchEvent(new Event(LOCK_NOW_EVENT))} data-testid="screen-lock-settings-now">
              {t('lockNow')}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={chatLock.changePin} data-testid="screen-lock-change-pin">
              {t('changePin')}
            </button>
          </div>
        )}
        {state === 'saved' && (
          <p className={c.help} role="status">
            {t('saved')}
          </p>
        )}
        {state === 'error' && (
          <p className="ui-error" role="alert">
            {t('error')}
          </p>
        )}
      </div>
      {chatLock.dialogs}
    </section>
  );
}
