'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { StatusDot } from './glyphs';
import { clearRecent, RECENT_URL, syncRecent } from './recentIssues';
import type { RecentIssue } from '@/lib/track-recent';

/**
 * Track › Search sin búsqueda: los issues que la persona abrió hace poco, en cualquiera de sus dispositivos (como
 * "Recently viewed" de Linear). Las filas usan el mismo testid que los resultados, así J/K y las flechas las recorren igual.
 */
export default function TrackRecentIssues({ userId }: { userId: string }) {
  const t = useTranslations('trackList');
  const [rows, setRows] = useState<RecentIssue[] | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    syncRecent(userId)
      .then(() => fetch(RECENT_URL, { signal: ctrl.signal }))
      .then((r) => (r.ok ? (r.json() as Promise<{ rows: RecentIssue[] }>) : { rows: [] }))
      .then((d) => setRows(d.rows))
      .catch(() => {
        if (!ctrl.signal.aborted) setRows([]);
      });
    return () => ctrl.abort();
  }, [userId]);

  if (!rows?.length) return null;
  return (
    <section className="track-find-recent" data-testid="track-search-recent" aria-labelledby="track-find-recent-title">
      <div className="track-find-recent-head">
        <h2 id="track-find-recent-title" className="track-find-recent-title">
          {t('search.recent')}
        </h2>
        <button
          type="button"
          className="btn btn-ghost btn-sm track-find-recent-clear"
          data-testid="track-search-recent-clear"
          onClick={() => {
            setRows([]);
            void clearRecent(userId);
            // El botón desaparece con la lista: el foco vuelve al campo de búsqueda en vez de caer al body.
            document.querySelector<HTMLInputElement>('[data-testid="track-search-input"]')?.focus();
          }}
        >
          {t('search.recentClear')}
        </button>
      </div>
      <ul className="track-find-results" role="list">
        {rows.map((r) => (
          <li key={r.id}>
            <Link href={`/app/track/issues/${r.id}`} className="track-find-hit" data-testid="track-search-hit" data-match="recent">
              <span className="track-find-hit-main">
                <StatusDot color={r.status_color} category={r.status_category} />
                <span className="track-identifier track-find-id">{r.identifier}</span>
                <span className="track-find-title">{r.title}</span>
              </span>
              <span className="track-find-meta">{[r.team_name, r.status_name].filter(Boolean).join(' · ')}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
