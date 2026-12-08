'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import EmptyState from '@/components/ui/EmptyState';
import LocalDate from '@/components/ui/LocalDate';
import type { TrackIssueDraft } from '@/lib/track-drafts';
import TrackIcon from './TrackIcon';
import { TRACK_DRAFTS_CHANGED, TRACK_OPEN_DRAFT_EVENT } from './trackEvents';
import { pushNotice } from './trackUndo';

/**
 * Borradores de issues (como Linear): los que quedaron al cerrar el composer
 * con algo escrito, en este dispositivo o en otro, y las copias de issues
 * guardadas como borrador. Abrir uno lo carga en el composer; crearlo o
 * descartarlo lo saca de la lista.
 */
export default function DraftsPage({
  locale,
  initialDrafts,
  teams,
  title,
}: {
  locale: string;
  initialDrafts: TrackIssueDraft[];
  teams: Record<string, string>;
  title: string;
}) {
  const t = useTranslations('track.drafts');
  const [drafts, setDrafts] = useState(initialDrafts);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/track/drafts');
      if (!res.ok) throw new Error(String(res.status));
      setDrafts(((await res.json()) as { rows: TrackIssueDraft[] }).rows);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  // Un borrador guardado, creado o descartado desde el composer: la lista se pone al día.
  useEffect(() => {
    const on = () => void reload();
    window.addEventListener(TRACK_DRAFTS_CHANGED, on);
    window.addEventListener('focus', on);
    return () => {
      window.removeEventListener(TRACK_DRAFTS_CHANGED, on);
      window.removeEventListener('focus', on);
    };
  }, [reload]);

  const open = (d: TrackIssueDraft) => {
    window.dispatchEvent(new CustomEvent(TRACK_OPEN_DRAFT_EVENT, { detail: { id: d.id, data: d.data } }));
  };

  const remove = async (d: TrackIssueDraft) => {
    setDrafts((cur) => cur.filter((x) => x.id !== d.id));
    const res = await fetch(`/api/track/drafts?id=${encodeURIComponent(d.id)}`, { method: 'DELETE' }).catch(() => null);
    if (!res?.ok) {
      pushNotice(t('deleteError'));
      void reload();
      return;
    }
    pushNotice(t('deleted'));
  };

  return (
    <div className="app-page track-page ui-page track-drafts-page" data-testid="track-drafts">
      <div className="track-drafts-head">
        <h1 className="track-list-title">{title}</h1>
        {loading && (
          <span className="track-drafts-loading" role="status">
            {t('loading')}
          </span>
        )}
      </div>
      {error && (
        <p className="ui-error" role="alert" data-testid="track-drafts-error">
          {t('loadError')}{' '}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void reload()}>
            {t('retry')}
          </button>
        </p>
      )}
      {drafts.length === 0 ? (
        <EmptyState title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <ul className="track-drafts-rows" role="list" data-testid="track-drafts-list">
          {drafts.map((d) => {
            const name = d.title.trim() || t('untitled');
            return (
              <li key={d.id} className="track-draft-row" data-testid="track-draft-row" data-draft-id={d.id}>
                <button type="button" className="track-draft-open" onClick={() => open(d)} data-testid="track-draft-open">
                  <TrackIcon name="pencil" size={13} />
                  <span className="track-draft-title">{name}</span>
                </button>
                <span className="track-draft-team">{(d.projectId && teams[d.projectId]) || ''}</span>
                <LocalDate className="track-draft-date" value={d.updatedAt} locale={locale} kind="date" />
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-icon"
                  onClick={() => void remove(d)}
                  aria-label={`${t('delete')}: ${name}`}
                  title={t('delete')}
                  data-testid="track-draft-delete"
                >
                  <TrackIcon name="close" size={13} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
