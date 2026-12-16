'use client';

import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { parsePatch, type DiffFile } from '@/lib/crew/types';
import type { TrackIssueLink } from '@/lib/track-github';
import {
  lineKey,
  type DiffSide,
  type DraftComment,
  type PrReviewComment,
  type PrReviewData,
  type PrReviewEvent,
} from '@/lib/track-pr-review-core';

const EVENTS: PrReviewEvent[] = ['COMMENT', 'APPROVE', 'REQUEST_CHANGES'];
/** Errores con texto propio; el resto dice "no se pudo hablar con GitHub". */
const KNOWN_ERRORS = [
  'github_not_connected',
  'github_unauthorized',
  'pr_not_found',
  'github_no_write',
  'own_pull_request',
  'comment_outside_diff',
  'review_body_required',
  'github_rate_limited',
  'rate_limited',
] as const;
/** Estos se arreglan en Fleet (la cuenta de GitHub de la persona): el error trae el link. */
const FLEET_ERRORS = new Set(['github_not_connected', 'github_unauthorized', 'github_no_write', 'pr_not_found']);

type DiffLine = DiffFile['lines'][number];

function sideOf(l: DiffLine): { side: DiffSide; line: number } | null {
  if (l.kind === 'del' && l.oldNo) return { side: 'LEFT', line: l.oldNo };
  if ((l.kind === 'add' || l.kind === 'ctx') && l.newNo) return { side: 'RIGHT', line: l.newNo };
  return null;
}

/**
 * Revisar el pull request vinculado sin salir del issue (como Diffs de Linear): el diff archivo por archivo, las
 * reviews y los comentarios en líneas que ya tiene; comentar una línea con el botón de su margen (o Enter sobre la
 * línea enfocada) y enviar la review como la propia persona: comentar, aprobar o pedir cambios. Esc cierra el
 * comentario abierto y después el diálogo; con comentarios sin enviar, pregunta antes de descartarlos.
 */
export default function IssuePrReview({
  issueId,
  link,
  onClose,
  onSubmitted,
}: {
  issueId: string;
  link: TrackIssueLink;
  onClose: () => void;
  onSubmitted: (r: { login: string; state: 'approved' | 'changes_requested' | 'commented' }) => void;
}) {
  const t = useTranslations('track.github.review');
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [data, setData] = useState<PrReviewData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<DraftComment[]>([]);
  const [composer, setComposer] = useState<{ path: string; side: DiffSide; line: number; text: string } | null>(null);
  const [summary, setSummary] = useState('');
  const [event, setEvent] = useState<PrReviewEvent>('COMMENT');
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement as HTMLElement | null;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
      opener?.focus?.();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void fetch(`/api/track/issues/${issueId}/github/${link.id}/review`, { cache: 'no-store' })
      .then(async (r) => {
        const body = (await r.json().catch(() => ({}))) as PrReviewData & { error?: string };
        if (!alive) return;
        if (r.ok) setData(body);
        else setLoadError(body.error ?? 'error');
      })
      .catch(() => alive && setLoadError('error'));
    return () => {
      alive = false;
    };
  }, [issueId, link.id]);

  const files = useMemo(() => (data ? parsePatch(data.patch) : []), [data]);
  const threads = useMemo(() => {
    const m = new Map<string, PrReviewComment[]>();
    for (const c of data?.comments ?? []) {
      const k = lineKey(c.path, c.side, c.line);
      m.set(k, [...(m.get(k) ?? []), c]);
    }
    return m;
  }, [data]);
  const dirty = drafts.length > 0 || summary.trim().length > 0 || Boolean(composer?.text.trim());

  function requestClose() {
    if (busy) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }

  function addDraft() {
    if (!composer || !composer.text.trim()) return;
    setDrafts((d) => [...d, { path: composer.path, side: composer.side, line: composer.line, body: composer.text.trim() }]);
    setComposer(null);
  }

  async function submit() {
    if (!data || busy) return;
    setBusy(true);
    setSubmitError(null);
    try {
      const r = await fetch(`/api/track/issues/${issueId}/github/${link.id}/review`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ event, body: summary, comments: drafts, commitId: data.pr.headSha }),
      });
      const body = (await r.json().catch(() => ({}))) as { error?: string; login?: string; state?: 'approved' | 'changes_requested' | 'commented' };
      if (!r.ok || !body.state) {
        setSubmitError(body.error ?? 'error');
        setBusy(false);
        return;
      }
      onSubmitted({ login: body.login ?? data.viewer, state: body.state });
    } catch {
      setSubmitError('error');
      setBusy(false);
    }
  }

  const errorText = (code: string) => t(`errors.${(KNOWN_ERRORS as readonly string[]).includes(code) ? code : 'generic'}`);
  const needsBody = !summary.trim() && (event === 'REQUEST_CHANGES' || (event === 'COMMENT' && drafts.length === 0));

  return (
    <dialog
      ref={ref}
      className="ui-modal track-pr-review"
      aria-labelledby={titleId}
      data-testid="track-pr-review"
      onCancel={(e) => {
        e.preventDefault();
        // React propaga el cancel del ConfirmDialog anidado hasta acá: ese Esc es solo de la confirmación.
        if (e.target !== e.currentTarget) return;
        if (composer) setComposer(null);
        else requestClose();
      }}
    >
      <div className="ui-modal-head">
        <h2 className="ui-modal-title track-pr-title" id={titleId}>
          <span className="data">#{link.ref}</span> {data?.pr.title || link.title}
        </h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={requestClose} data-testid="track-pr-review-close">
          {t('close')}
        </button>
      </div>
      <div className="ui-modal-body track-pr-body">
        {loadError ? (
          <div className="track-pr-error" role="alert" data-testid="track-pr-review-error" data-error={loadError}>
            <p>{errorText(loadError)}</p>
            {FLEET_ERRORS.has(loadError) ? (
              <Link href="/app/fleet/settings" className="btn btn-sm">
                {t('openFleet')}
              </Link>
            ) : null}
          </div>
        ) : !data ? (
          <p className="ui-help" aria-busy="true" data-testid="track-pr-review-loading">
            {t('loading')}
          </p>
        ) : (
          <>
            <div className="track-pr-meta" data-testid="track-pr-meta">
              <span className={`badge track-gh-state is-${data.pr.draft ? 'draft' : data.pr.state}`}>{t(`prState.${data.pr.draft ? 'draft' : data.pr.state}`)}</span>
              <span className="data track-pr-branch">{t('branches', { head: data.pr.headRef, base: data.pr.baseRef })}</span>
              {data.pr.author ? <span>{t('by', { author: data.pr.author })}</span> : null}
              <span className="track-pr-stat data">
                <span className="track-pr-add">+{data.pr.additions}</span> <span className="track-pr-del">−{data.pr.deletions}</span>
              </span>
              <span>{t('files', { count: data.pr.changedFiles || files.length })}</span>
              {data.pr.url ? (
                <a href={data.pr.url} target="_blank" rel="noreferrer" className="track-pr-gh-link">
                  {t('openOnGithub')}
                </a>
              ) : null}
            </div>

            <section className="track-pr-reviews" aria-label={t('reviewsTitle')} data-testid="track-pr-reviews">
              <h3 className="track-pr-h">{t('reviewsTitle')}</h3>
              {data.reviews.length === 0 ? (
                <p className="ui-help">{t('noReviews')}</p>
              ) : (
                <ul className="track-pr-review-list">
                  {data.reviews.map((r) => (
                    <li key={r.id} className={`track-pr-review-item is-${r.state}`} data-testid="track-pr-review-item" data-state={r.state}>
                      <span className="track-pr-who">{r.login}</span> <span className="track-pr-verdict">{t(`states.${r.state}`)}</span>
                      {r.body ? <p className="track-pr-text">{r.body}</p> : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {data.truncated ? <p className="ui-help">{t('truncated')}</p> : null}
            {files.length === 0 && !data.truncated ? <p className="ui-help">{t('noChanges')}</p> : null}
            <div className="track-pr-diff" data-testid="track-pr-diff">
              {files.map((f) => (
                <details key={`${f.oldPath}>${f.path}`} className="track-pr-file" open data-testid="track-pr-file" data-path={f.path}>
                  <summary className="track-pr-file-head">
                    <span className="track-pr-path data">{f.status === 'renamed' ? `${f.oldPath} → ${f.path}` : f.path}</span>
                    <span className="track-pr-kind">{t(`kind.${f.status}`)}</span>
                    <span className="track-pr-stat data">
                      <span className="track-pr-add">+{f.additions}</span> <span className="track-pr-del">−{f.deletions}</span>
                    </span>
                  </summary>
                  {f.binary ? (
                    <p className="track-pr-note">{t('binary')}</p>
                  ) : (
                    <div className="track-pr-scroll" tabIndex={0} role="region" aria-label={f.path}>
                      <table className="track-pr-table">
                        <tbody>
                          {f.lines.map((l, i) => {
                            if (l.kind === 'hunk') {
                              return (
                                <tr key={i} className="track-pr-line is-hunk">
                                  <td colSpan={4}>{l.text}</td>
                                </tr>
                              );
                            }
                            const at = sideOf(l);
                            const key = at ? lineKey(f.path, at.side, at.line) : '';
                            const thread = at ? threads.get(key) ?? [] : [];
                            const mine = at ? drafts.filter((d) => lineKey(d.path, d.side, d.line) === key) : [];
                            const composing = at && composer && lineKey(composer.path, composer.side, composer.line) === key;
                            return (
                              <Fragment key={i}>
                                <tr className={`track-pr-line is-${l.kind}`} data-line={at ? `${at.side}:${at.line}` : undefined}>
                                  <td className="track-pr-gutter">
                                    {at && data.pr.state !== 'merged' ? (
                                      <button
                                        type="button"
                                        className="track-pr-add-comment"
                                        aria-label={t('commentOnLine', { line: at.line })}
                                        data-testid="track-pr-line-comment"
                                        onClick={() => setComposer({ path: f.path, side: at.side, line: at.line, text: composer && composing ? composer.text : '' })}
                                      >
                                        +
                                      </button>
                                    ) : null}
                                  </td>
                                  <td className="track-pr-ln data" aria-hidden="true">
                                    {l.oldNo ?? ''}
                                  </td>
                                  <td className="track-pr-ln data" aria-hidden="true">
                                    {l.newNo ?? ''}
                                  </td>
                                  <td className="track-pr-code">
                                    <span className="sr-only">{l.kind === 'add' ? t('added') : l.kind === 'del' ? t('removed') : ''}</span>
                                    <span aria-hidden="true">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>
                                    {l.text}
                                  </td>
                                </tr>
                                {thread.length > 0 || mine.length > 0 || composing ? (
                                  <tr className="track-pr-thread-row">
                                    <td colSpan={4}>
                                      <div className="track-pr-thread" data-testid="track-pr-thread">
                                        {thread.map((c) => (
                                          <div key={c.id} className="track-pr-comment" data-testid="track-pr-comment">
                                            <span className="track-pr-who">{c.login}</span>
                                            <p className="track-pr-text">{c.body}</p>
                                          </div>
                                        ))}
                                        {mine.map((d, j) => (
                                          <div key={`d${j}`} className="track-pr-comment is-draft" data-testid="track-pr-draft">
                                            <span className="track-pr-who">
                                              {data.viewer} <span className="badge">{t('pending')}</span>
                                            </span>
                                            <p className="track-pr-text">{d.body}</p>
                                            <button
                                              type="button"
                                              className="btn btn-ghost btn-sm"
                                              data-testid="track-pr-draft-remove"
                                              onClick={() => setDrafts((all) => all.filter((x) => x !== d))}
                                            >
                                              {t('remove')}
                                            </button>
                                          </div>
                                        ))}
                                        {composing && composer ? (
                                          <div className="track-pr-composer">
                                            <textarea
                                              className="input"
                                              rows={3}
                                              autoFocus
                                              maxLength={10000}
                                              aria-label={t('commentOnLine', { line: composer.line })}
                                              placeholder={t('commentPlaceholder')}
                                              value={composer.text}
                                              data-testid="track-pr-composer"
                                              onChange={(e) => setComposer({ ...composer, text: e.target.value })}
                                              onKeyDown={(e) => {
                                                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                                                  e.preventDefault();
                                                  addDraft();
                                                }
                                              }}
                                            />
                                            <div className="track-pr-composer-actions">
                                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setComposer(null)}>
                                                {t('cancel')}
                                              </button>
                                              <button
                                                type="button"
                                                className="btn btn-sm"
                                                disabled={!composer.text.trim()}
                                                onClick={addDraft}
                                                data-testid="track-pr-composer-add"
                                              >
                                                {t('addToReview')}
                                              </button>
                                            </div>
                                          </div>
                                        ) : null}
                                      </div>
                                    </td>
                                  </tr>
                                ) : null}
                              </Fragment>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </details>
              ))}
            </div>
          </>
        )}
      </div>
      {data && data.pr.state !== 'merged' ? (
        <form
          className="track-pr-foot"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label className="sr-only" htmlFor={`${titleId}-summary`}>
            {t('summary')}
          </label>
          <textarea
            id={`${titleId}-summary`}
            className="input track-pr-summary"
            rows={2}
            maxLength={10000}
            placeholder={t('summaryPlaceholder')}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            data-testid="track-pr-summary"
          />
          <div className="track-pr-foot-row">
            <fieldset className="track-pr-events">
              <legend className="sr-only">{t('verdict')}</legend>
              {EVENTS.map((ev) => (
                <label key={ev} className="ui-check">
                  <input type="radio" name="event" value={ev} checked={event === ev} onChange={() => setEvent(ev)} data-testid={`track-pr-event-${ev}`} />
                  <span>{t(`events.${ev}`)}</span>
                </label>
              ))}
            </fieldset>
            <span className="track-pr-count" data-testid="track-pr-draft-count">
              {t('draftCount', { count: drafts.length })}
            </span>
            <button type="submit" className="btn btn-primary" disabled={needsBody || busy} aria-busy={busy || undefined} data-testid="track-pr-submit">
              {t('submit')}
            </button>
          </div>
          {submitError ? (
            <p className="ui-error" role="alert" data-testid="track-pr-submit-error" data-error={submitError}>
              {errorText(submitError)}{' '}
              {FLEET_ERRORS.has(submitError) ? <Link href="/app/fleet/settings">{t('openFleet')}</Link> : null}
            </p>
          ) : null}
        </form>
      ) : null}
      <ConfirmDialog
        open={confirmDiscard}
        title={t('discardTitle')}
        body={t('discardBody')}
        confirmLabel={t('discard')}
        cancelLabel={t('keep')}
        danger
        onConfirm={() => {
          setConfirmDiscard(false);
          onClose();
        }}
        onCancel={() => setConfirmDiscard(false)}
      />
    </dialog>
  );
}
