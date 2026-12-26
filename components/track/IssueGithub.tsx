'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { TrackIssueLink } from '@/lib/track-github';
import IssuePrReview from './IssuePrReview';

export interface GithubData {
  branchName: string;
  /** El workspace tiene GitHub conectado. */
  connected: boolean;
  rows: TrackIssueLink[];
}

/** PRs y commits vinculados: se pide una sola vez por issue y se comparte. */
export function useIssueGithub(issueId: string): GithubData | null {
  const [data, setData] = useState<GithubData | null>(null);
  useEffect(() => {
    let alive = true;
    void fetch(`/api/track/issues/${issueId}/github`)
      .then((r) => (r.ok ? (r.json() as Promise<GithubData>) : null))
      .then((d) => alive && setData(d))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [issueId]);
  return data;
}

const REVIEW_STATES = ['approved', 'changes_requested', 'commented', 'requested'] as const;

/** Reviews del PR (login → estado) en el orden en que llegaron. */
function reviewsOf(l: TrackIssueLink): Array<[string, (typeof REVIEW_STATES)[number]]> {
  try {
    const v = JSON.parse(l.reviews ?? '{}') as Record<string, string>;
    return Object.entries(v).filter((e): e is [string, (typeof REVIEW_STATES)[number]] =>
      (REVIEW_STATES as readonly string[]).includes(e[1]),
    );
  } catch {
    return [];
  }
}

/** PRs y commits de GitHub vinculados al issue: solo con GitHub conectado o con vínculos. */
export function IssueGithubPanel({ data, issueId }: { data: GithubData | null; issueId: string }) {
  const t = useTranslations('track');
  // Reviews enviadas desde acá: se ven al toque, sin esperar el webhook de GitHub.
  const [sent, setSent] = useState<Record<string, Record<string, string>>>({});
  const [reviewing, setReviewing] = useState<TrackIssueLink | null>(null);
  const [notice, setNotice] = useState(false);
  // PRs mergeados desde la revisión: se ven mergeados al toque; el issue lo mueve el webhook cuando llega.
  const [merged, setMerged] = useState<Set<string>>(() => new Set());
  if (!data || (!data.connected && data.rows.length === 0)) return null;
  const rows = data.rows.map((row) => {
    const l = merged.has(row.id) ? { ...row, state: 'merged' as const } : row;
    const mine = sent[l.id];
    if (!mine) return l;
    let base: Record<string, string> = {};
    try {
      base = JSON.parse(l.reviews ?? '{}') as Record<string, string>;
    } catch {
      base = {};
    }
    return { ...l, reviews: JSON.stringify({ ...base, ...mine }) };
  });
  return (
    <section className="track-detail-section" data-testid="track-issue-github">
      <h2 className="track-section-title">{t('github.linked')}</h2>
      {notice ? (
        <p className="ui-help" role="status" data-testid="track-pr-review-sent">
          {t('github.review.submitted')}
        </p>
      ) : null}
      {rows.length === 0 ? (
        <p className="ui-help">{t('github.noLinks')}</p>
      ) : (
        <ul className="track-gh-list">
          {rows.map((l) => (
            <li key={l.id} className="track-gh-item">
              <span className="track-gh-kind data">{l.kind === 'pr' ? `#${l.ref}` : l.ref.slice(0, 7)}</span>
              <a href={l.url} target="_blank" rel="noreferrer" className="track-gh-title">
                {l.title || l.url}
              </a>
              <span className="track-gh-badges">
                <span className={`badge track-gh-state is-${l.state}`}>{t(`github.states.${l.state}`)}</span>
                {l.kind === 'pr' && l.checks ? (
                  <span
                    className={`badge track-gh-checks ${l.checks === 'success' ? 'badge-ok' : l.checks === 'failure' ? 'badge-bad' : 'badge-warn'}`}
                    data-testid="track-gh-checks"
                  >
                    {t(`github.checks.${l.checks}`)}
                  </span>
                ) : null}
              </span>
              <span className="track-gh-repo data">{l.repo}</span>
              {l.kind === 'pr' && reviewsOf(l).length > 0 ? (
                <span className="track-gh-reviews" data-testid="track-gh-reviews">
                  {reviewsOf(l).map(([login, st]) => (
                    <span key={login} className={`track-gh-review is-${st}`}>
                      {login} · {t(`github.reviews.${st}`)}
                    </span>
                  ))}
                </span>
              ) : null}
              {l.kind === 'pr' && l.closes === 0 ? <span className="st-muted track-gh-ref">{t('github.refOnly')}</span> : null}
              {l.kind === 'pr' ? (
                <span className="track-gh-actions">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setNotice(false);
                      setReviewing(l);
                    }}
                    data-testid="track-gh-review-open"
                  >
                    {l.state === 'merged' || l.state === 'closed' ? t('github.review.view') : t('github.review.open')}
                  </button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {reviewing ? (
        <IssuePrReview
          issueId={issueId}
          link={reviewing}
          onClose={() => setReviewing(null)}
          onSubmitted={({ login, state }) => {
            const id = reviewing.id;
            setSent((s) => ({ ...s, [id]: { ...s[id], [login]: state } }));
            setReviewing(null);
            setNotice(true);
          }}
          onMerged={() => {
            const id = reviewing.id;
            setMerged((m) => new Set(m).add(id));
          }}
        />
      ) : null}
    </section>
  );
}
