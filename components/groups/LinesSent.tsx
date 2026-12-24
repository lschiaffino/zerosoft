'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import EmptyState from '@/components/ui/EmptyState';
import type { SentChat } from '@/lib/groups-sent';
import { api, useRelativeTime } from './ui';

type State = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; chats: SentChat[] };

/**
 * Lines, la vista Enviados (la contraparte de Enviados de Inbox, como en Superhuman y Gmail): los chats donde escribiste,
 * del último mensaje tuyo al más viejo, con lo que mandaste y si el chat espera respuesta. Volver a la pestaña relee la
 * lista.
 */
export default function LinesSent() {
  const t = useTranslations('groups.sent');
  const tc = useTranslations('groups.common');
  const when = useRelativeTime();
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setState({ kind: 'loading' });
    const res = await api<{ chats: SentChat[] }>('/api/groups/sent');
    setState(res.data ? { kind: 'ready', chats: res.data.chats } : { kind: 'error' });
  }, []);

  useEffect(() => {
    void load();
    const onShow = () => document.visibilityState === 'visible' && void load(true);
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [load]);

  if (state.kind === 'loading') {
    return (
      <div className="ui-loading-stack" role="status" aria-label={tc('loading')} data-testid="lines-sent-loading">
        {Array.from({ length: 3 }, (_, i) => (
          <span key={i} className="ui-skeleton ui-skeleton-row" />
        ))}
      </div>
    );
  }
  if (state.kind === 'error') {
    return (
      <div className="gr-drafts-error" role="alert" data-testid="lines-sent-error">
        <p className="ui-error">{t('error')}</p>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
          {tc('retry')}
        </button>
      </div>
    );
  }
  if (state.chats.length === 0) {
    return <EmptyState title={t('emptyTitle')} body={t('emptyBody')} action={{ label: t('emptyAction'), href: '/app/lines/inbox' }} product="groups" />;
  }
  return (
    <ul className="gr-later-list gr-drafts-list" data-testid="lines-sent-list">
      {state.chats.map((c) => (
        <li key={c.chatId} className="gr-later-item gr-drafts-item" data-testid="lines-sent" data-chat={c.chatId}>
          <div className="gr-later-main">
            <p className="gr-later-head">
              <Link href={`/app/lines/inbox/${c.chatId}`} className="gr-later-chat" data-testid="lines-sent-open" aria-label={t('openLabel', { name: c.name })}>
                {c.name}
              </Link>
              <span className="gr-drafts-when" data-testid="lines-sent-when">
                {when(c.lastSentAt)}
              </span>
            </p>
            <p className="gr-later-body gr-drafts-text">
              <span className="gr-sent-you">{t('you')}</span> {c.lastSentText || (c.lastSentMedia ? t('attachment') : '')}
            </p>
          </div>
          {c.awaitingReply && (
            <div className="gr-later-actions">
              <span className="gr-sent-awaiting" data-testid="lines-sent-awaiting">
                {t('awaitingReply')}
              </span>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
