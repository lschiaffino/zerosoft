'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import EmptyState from '@/components/ui/EmptyState';
import type { ChatDto } from '@/lib/groups';
import { LINES_DRAFT_PREFIX } from '@/lib/optimistic-send';
import { api, useRelativeTime } from './ui';
import { useToast } from './toast';
import { discardLinesDraft, draftPreview, listLinesDrafts } from './lines-drafts';

type Row = { chat: Pick<ChatDto, 'id' | 'name' | 'lastMessageAt'>; text: string };
type State = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; rows: Row[] };

function store(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Lines, la vista Borradores (la contraparte de Borradores de Inbox, como en Superhuman y Gmail): cada chat con algo
 * escrito sin mandar en esta pestaña, con su texto, para retomarlo o descartarlo. Los borradores de Lines viven en el
 * navegador (./lines-drafts.ts): mandarlo o vaciar el campo en el chat lo saca de la lista. Un chat que ya no está o
 * que quien mira dejó de ver no aparece.
 */
export default function LinesDrafts({ me }: { me: string }) {
  const t = useTranslations('groups.drafts');
  const tc = useTranslations('groups.common');
  const tw = useTranslations('groups.wa');
  const when = useRelativeTime();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [toast, showToast] = useToast();

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    const drafts = listLinesDrafts(me, store());
    const got = await Promise.all(
      drafts.map(async (d) => {
        const res = await api<{ chat: ChatDto }>(`/api/groups/chats/${encodeURIComponent(d.chatId)}`);
        if (res.data) return { row: { chat: res.data.chat, text: d.text } as Row, failed: false };
        // Borrado o sin acceso: no se lista (el borrador queda por si vuelve).
        return { row: null, failed: res.error !== 'not_found' && res.error !== 'forbidden' };
      }),
    );
    if (got.some((g) => g.failed)) return setState({ kind: 'error' });
    const rows = got.flatMap((g) => (g.row ? [g.row] : []));
    rows.sort((a, b) => (b.chat.lastMessageAt ?? '').localeCompare(a.chat.lastMessageAt ?? ''));
    setState({ kind: 'ready', rows });
  }, [me]);

  useEffect(() => {
    void load();
    // Otra pestaña no comparte sessionStorage; volver a esta (después de mandar o escribir en un chat) relee la lista.
    const onShow = () => document.visibilityState === 'visible' && void load();
    const onStorage = (e: StorageEvent) => e.key?.startsWith(`${LINES_DRAFT_PREFIX}${me}:`) && void load();
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('storage', onStorage);
    return () => {
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('storage', onStorage);
    };
  }, [load, me]);

  function discard(row: Row) {
    discardLinesDraft(me, row.chat.id, store());
    setState((s) => (s.kind === 'ready' ? { kind: 'ready', rows: s.rows.filter((r) => r.chat.id !== row.chat.id) } : s));
    showToast(t('discarded'), false, {
      label: t('undo'),
      onClick: () => {
        try {
          store()?.setItem(`${LINES_DRAFT_PREFIX}${me}:${row.chat.id}`, row.text);
        } catch {
          // Sin storage: no se puede devolver.
        }
        void load();
      },
    });
  }

  if (state.kind === 'loading') {
    return (
      <div className="ui-loading-stack" role="status" aria-label={tc('loading')} data-testid="lines-drafts-loading">
        {Array.from({ length: 3 }, (_, i) => (
          <span key={i} className="ui-skeleton ui-skeleton-row" />
        ))}
      </div>
    );
  }
  if (state.kind === 'error') {
    return (
      <div className="gr-drafts-error" role="alert" data-testid="lines-drafts-error">
        <p className="ui-error">{t('error')}</p>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
          {tc('retry')}
        </button>
      </div>
    );
  }
  return (
    <>
      {state.rows.length === 0 ? (
        <EmptyState title={t('emptyTitle')} body={t('emptyBody')} action={{ label: t('emptyAction'), href: '/app/lines/inbox' }} product="groups" />
      ) : (
        <ul className="gr-later-list gr-drafts-list" data-testid="lines-drafts-list">
          {state.rows.map((row) => (
            <li key={row.chat.id} className="gr-later-item gr-drafts-item" data-testid="lines-draft" data-chat={row.chat.id}>
              <div className="gr-later-main">
                <p className="gr-later-head">
                  <Link href={`/app/lines/inbox/${row.chat.id}`} className="gr-later-chat" data-testid="lines-draft-open">
                    {row.chat.name}
                  </Link>
                  {row.chat.lastMessageAt && <span className="gr-drafts-when">{when(row.chat.lastMessageAt)}</span>}
                </p>
                <p className="gr-later-body gr-drafts-text">
                  <span className="gr-row-draft">{tw('draft')}</span> {draftPreview(row.text)}
                </p>
              </div>
              <div className="gr-later-actions">
                <Link href={`/app/lines/inbox/${row.chat.id}`} className="btn btn-ghost btn-sm" aria-label={t('openLabel', { name: row.chat.name })}>
                  {t('open')}
                </Link>
                <button type="button" className="btn btn-ghost btn-sm" data-testid="lines-draft-discard" aria-label={t('discardLabel', { name: row.chat.name })} onClick={() => discard(row)}>
                  {t('discard')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {toast}
    </>
  );
}
