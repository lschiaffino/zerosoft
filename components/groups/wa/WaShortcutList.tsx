'use client';

import { useTranslations } from 'next-intl';
import { WA_SHORTCUT_KEYS } from './wa-shortcuts';

/**
 * La lista de atajos de WhatsApp Web, igual en Lines (chat sin elegir) y en la ayuda de Inbox. Enviar y cerrar dice
 * "marcar hecho" en Inbox, donde cerrar un chat es marcarlo hecho.
 */
export default function WaShortcutList({ app = 'lines' }: { app?: 'lines' | 'inbox' }) {
  const t = useTranslations('groups.wa.shortcuts');
  return (
    <section className="wa-shortcuts" aria-labelledby="wa-shortcuts-title" data-testid="wa-shortcuts">
      <h3 id="wa-shortcuts-title" className="wa-shortcuts-title">
        {t('title')}
      </h3>
      <dl className="wa-shortcuts-list">
        {WA_SHORTCUT_KEYS.map((s) => (
          <div key={s.id} data-shortcut={s.id}>
            <dt>
              {s.keys.map((k) => (
                <kbd key={k} className="kbd">
                  {k}
                </kbd>
              ))}
            </dt>
            <dd>{t(s.id === 'sendDone' && app === 'inbox' ? 'sendDoneInbox' : s.id)}</dd>
          </div>
        ))}
      </dl>
      <p className="wa-shortcuts-mac">{t('mac')}</p>
    </section>
  );
}
