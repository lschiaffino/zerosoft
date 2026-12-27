'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import IssuePrReview from './IssuePrReview';
import type { PrReviewRequest } from '@/lib/track-pr-review-core';

type State = { status: 'loading' } | { status: 'error'; code: string } | { status: 'ready'; rows: PrReviewRequest[] };

/** Errores con texto propio en la cola; el resto dice "no se pudo hablar con GitHub". */
const ERRORS = new Set(['github_unauthorized', 'github_rate_limited', 'rate_limited']);

/**
 * My issues › Reviews, debajo de los issues: los pull requests que le piden review a la persona en GitHub y no salen
 * arriba como issue (como la cola de Reviews de Linear, que también lista los PRs sin issue). Cada fila abre la misma
 * revisión que el issue (diff, comentarios, aprobar, mergear) con su cuenta de GitHub de Fleet. Al revisarlo o
 * mergearlo, sale de la lista. Sin pedidos, la sección no se muestra (el vacío de arriba ya lo dice).
 */
export default function TrackReviewRequests() {
  const t = useTranslations('track.myTasks.reviewPrs');
  const format = useFormatter();
  const headingId = useId();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [open, setOpen] = useState<PrReviewRequest | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/track/reviews', { cache: 'no-store' });
      const body = (await r.json().catch(() => ({}))) as { rows?: PrReviewRequest[]; error?: string | null };
      setNow(Date.now());
      if (!r.ok || body.error) setState({ status: 'error', code: body.error ?? 'error' });
      else setState({ status: 'ready', rows: body.rows ?? [] });
    } catch {
      setState({ status: 'error', code: 'error' });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const drop = (pr: PrReviewRequest) =>
    setState((s) => (s.status === 'ready' ? { status: 'ready', rows: s.rows.filter((r) => r.repo !== pr.repo || r.number !== pr.number) } : s));

  if (state.status === 'ready' && state.rows.length === 0) return null;

  return (
    <section className="track-review-prs" aria-labelledby={headingId} aria-busy={state.status === 'loading'} data-testid="track-review-prs">
      <header className="track-review-prs-head">
        <h2 id={headingId} className="track-review-prs-title">
          {t('title')}
          {state.status === 'ready' ? <span className="track-review-prs-count data">{state.rows.length}</span> : null}
        </h2>
        <p className="track-review-prs-hint">{t('hint')}</p>
      </header>
      {state.status === 'loading' ? (
        <div className="track-list-loading" data-testid="track-review-prs-loading">
          <span className="ui-skeleton ui-skeleton-row" />
          <span className="ui-skeleton ui-skeleton-row" />
        </div>
      ) : state.status === 'error' ? (
        <p className="track-review-prs-error" role="alert" data-testid="track-review-prs-error" data-code={state.code}>
          {t(`errors.${ERRORS.has(state.code) ? state.code : 'generic'}`)}{' '}
          {state.code === 'github_unauthorized' ? (
            <Link href="/app/fleet/settings">{t('fleet')}</Link>
          ) : (
            <button type="button" className="btn btn-sm" onClick={() => void load()} data-testid="track-review-prs-retry">
              {t('retry')}
            </button>
          )}
        </p>
      ) : (
        <ul className="track-review-prs-list">
          {state.rows.map((pr) => (
            <li key={`${pr.repo}#${pr.number}`} className="track-review-pr" data-testid="track-review-pr" data-pr={`${pr.repo}#${pr.number}`}>
              <button type="button" className="track-review-pr-open" onClick={() => setOpen(pr)} data-testid="track-review-pr-open">
                <span className="track-review-pr-ref data">
                  {pr.repo}#{pr.number}
                </span>
                <span className="track-review-pr-name">{pr.title || t('untitled')}</span>
              </button>
              <span className="track-review-pr-meta">
                {pr.draft ? <span className="track-review-pr-draft">{t('draft')}</span> : null}
                {pr.issue ? (
                  <Link href={`/app/track/issues/${pr.issue.id}`} className="track-review-pr-issue data" data-testid="track-review-pr-issue">
                    {pr.issue.identifier}
                  </Link>
                ) : null}
                {pr.author ? <span className="track-review-pr-author">{pr.author}</span> : null}
                {pr.updatedAt ? <span className="track-review-pr-when">{format.relativeTime(new Date(pr.updatedAt), new Date(now))}</span> : null}
                {pr.url ? (
                  <a href={pr.url} target="_blank" rel="noreferrer" className="track-review-pr-gh" aria-label={t('openGithub', { ref: `${pr.repo}#${pr.number}` })}>
                    GitHub
                  </a>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      {open ? (
        <IssuePrReview
          link={{ id: `${open.repo}#${open.number}`, ref: String(open.number), title: open.title }}
          endpoint={`/api/track/reviews/${open.repo}/${open.number}`}
          onClose={() => setOpen(null)}
          onSubmitted={() => {
            // GitHub quita el pedido al recibir la review: sale de la cola sin esperar a la próxima búsqueda.
            drop(open);
            setOpen(null);
          }}
          onMerged={() => drop(open)}
        />
      ) : null}
    </section>
  );
}
