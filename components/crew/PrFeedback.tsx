'use client';

import { useTranslations } from 'next-intl';
import type { PrComment, PrFeedback as Feedback } from '@/lib/crew/types';

/**
 * Lo que dice el pull request de la tarea, dentro del formulario de seguimiento: los checks en rojo (con el final del
 * log) y los comentarios, cada uno con su casilla. Se lee de GitHub solo cuando la dueña lo pide (nada de polling) y
 * lo elegido sale con el próximo seguimiento: el navegador manda los ids y el servidor vuelve a leer el texto.
 */
export default function PrFeedback({
  feedback,
  loading,
  picked,
  onLoad,
  onPick,
}: {
  feedback: Feedback | null;
  loading: boolean;
  picked: ReadonlySet<string>;
  onLoad: () => void;
  onPick: (id: string, on: boolean) => void;
}) {
  const t = useTranslations('crew.prfb');
  const where = (c: PrComment) =>
    c.path ? (c.line ? t('at', { path: c.path, line: c.line }) : t('atFile', { path: c.path })) : c.kind === 'review' ? t('review') : t('conversation');

  return (
    <section className="cw-prfb" aria-labelledby="cw-prfb-title" data-testid="crew-pr-feedback">
      <div className="cw-prfb-head">
        <h3 id="cw-prfb-title" className="cw-prfb-title">
          {t('title')}
        </h3>
        <button type="button" className="btn" disabled={loading} onClick={onLoad} data-testid="crew-pr-feedback-load">
          {loading ? t('loading') : feedback ? t('reload') : t('load')}
        </button>
      </div>
      {!feedback ? (
        <p className="ui-help">{t('hint')}</p>
      ) : (
        <>
          {feedback.unavailable.includes('checks') && <p className="ui-help">{t('unavailableChecks')}</p>}
          {feedback.unavailable.includes('comments') && <p className="ui-help">{t('unavailableComments')}</p>}
          {!feedback.checks.length && !feedback.comments.length ? (
            <p className="ui-help" role="status" data-testid="crew-pr-feedback-empty">
              {t('empty')}
            </p>
          ) : (
            <>
              {feedback.checks.length > 0 && (
                <fieldset className="cw-prfb-group">
                  <legend className="cw-prfb-legend">{t('checks')}</legend>
                  <ul className="cw-prfb-list">
                    {feedback.checks.map((c) => (
                      <li key={c.id} className="cw-prfb-item" data-testid="crew-pr-check">
                        <label className="ui-check cw-prfb-check">
                          <input type="checkbox" checked={picked.has(c.id)} onChange={(e) => onPick(c.id, e.target.checked)} data-testid="crew-pr-feedback-pick" />
                          <span className="cw-prfb-text">
                            <span className="cw-prfb-name">{c.name}</span>
                            {c.steps.length > 0 && <span className="ui-help cw-block">{t('failedStep', { steps: c.steps.join(', ') })}</span>}
                          </span>
                        </label>
                        {c.url && (
                          <a className="cw-prfb-link" href={c.url} target="_blank" rel="noopener noreferrer">
                            {t('open')}
                          </a>
                        )}
                        {c.log && (
                          <details className="cw-turn-log cw-prfb-log">
                            <summary>{t('log')}</summary>
                            <pre className="cw-term cw-term-small" tabIndex={0} aria-label={t('log')}>
                              {c.log}
                            </pre>
                          </details>
                        )}
                      </li>
                    ))}
                  </ul>
                </fieldset>
              )}
              {feedback.comments.length > 0 && (
                <fieldset className="cw-prfb-group">
                  <legend className="cw-prfb-legend">{t('comments')}</legend>
                  <ul className="cw-prfb-list">
                    {feedback.comments.map((c) => (
                      <li key={c.id} className="cw-prfb-item" data-testid="crew-pr-comment">
                        <label className="ui-check cw-prfb-check">
                          <input type="checkbox" checked={picked.has(c.id)} onChange={(e) => onPick(c.id, e.target.checked)} data-testid="crew-pr-feedback-pick" />
                          <span className="cw-prfb-text">
                            <span className="cw-prfb-meta">
                              <span className="cw-prfb-name">{c.author ? `@${c.author}` : t('someone')}</span>
                              <span className={c.path ? 'ui-help cw-mono' : 'ui-help'}>{where(c)}</span>
                            </span>
                            <span className="cw-prfb-body">{c.body}</span>
                          </span>
                        </label>
                        {c.url && (
                          <a className="cw-prfb-link" href={c.url} target="_blank" rel="noopener noreferrer">
                            {t('open')}
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                </fieldset>
              )}
              <p className="ui-help">{t('untrusted')}</p>
            </>
          )}
        </>
      )}
    </section>
  );
}
