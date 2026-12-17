'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { formatMoney } from '@/lib/crm-money';
import type { AppCardContent, AppCardError, AppCardProperty } from '@/lib/crm-app-cards-shared';

type State = { kind: 'loading' } | { kind: 'ok'; content: AppCardContent } | { kind: 'error'; code: AppCardError | 'failed'; status?: number };

/**
 * Cuerpo de una tarjeta de app de la ficha (las app cards de HubSpot): pide su
 * contenido a /api/crm/app-cards al abrirse (la app del workspace lo sirve,
 * lib/crm-app-cards.ts) y lo dibuja de solo lectura: cada ítem con su título,
 * link y propiedades, y abajo la acción principal y "ver todo" de la app.
 */
export default function RecordAppCard({ entity, recordId, cardId }: { entity: string; recordId: string; cardId: string }) {
  const t = useTranslations('crm.recordLayout.appCard');
  const locale = useLocale();
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    const qs = new URLSearchParams({ entity, id: recordId, card: cardId });
    const res = await fetch(`/api/crm/app-cards?${qs}`, { cache: 'no-store' }).catch(() => null);
    const body = res?.ok ? ((await res.json().catch(() => null)) as { ok: boolean; content?: AppCardContent; error?: AppCardError; status?: number } | null) : null;
    if (body?.ok && body.content) setState({ kind: 'ok', content: body.content });
    else setState({ kind: 'error', code: body?.error ?? 'failed', status: body?.status });
  }, [entity, recordId, cardId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (state.kind === 'loading') {
    return (
      <p className="muted rec-report-note" role="status" data-testid="record-app-card-loading">
        {t('loading')}
      </p>
    );
  }
  if (state.kind === 'error') {
    return (
      <div className="rec-app-error" data-testid="record-app-card-error" data-code={state.code}>
        <p className="muted rec-report-note">{t(`errors.${state.code}`, { status: state.status ?? 0 })}</p>
        {state.code !== 'not_configured' && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()} data-testid="record-app-card-retry">
            {t('retry')}
          </button>
        )}
      </div>
    );
  }
  const { results, total, primaryAction, allItemsUrl } = state.content;
  return (
    <div className="rec-app" data-testid="record-app-card-body">
      {results.length === 0 ? (
        <p className="muted rec-report-note" data-testid="record-app-card-empty">
          {t('empty')}
        </p>
      ) : (
        <ul className="rec-app-list">
          {results.map((r, i) => (
            <li key={i} className="rec-app-item" data-testid="record-app-card-item">
              {r.title &&
                (r.link ? (
                  <a className="rec-app-title" href={r.link} target="_blank" rel="noopener noreferrer" data-testid="record-app-card-item-link">
                    {r.title}
                  </a>
                ) : (
                  <span className="rec-app-title">{r.title}</span>
                ))}
              {r.properties.length > 0 && (
                <dl className="atl-app-details rec-app-props">
                  {r.properties.map((p, j) => (
                    <div key={j} className="atl-app-detail">
                      <dt>{p.label}</dt>
                      <dd data-testid="record-app-card-value" data-type={p.type}>
                        <PropertyValue p={p} locale={locale} yes={t('yes')} no={t('no')} />
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          ))}
        </ul>
      )}
      {(primaryAction || allItemsUrl) && (
        <p className="rec-report-foot rec-app-foot">
          {primaryAction ? (
            <a className="btn btn-secondary btn-sm" href={primaryAction.href} target="_blank" rel="noopener noreferrer" data-testid="record-app-card-action">
              {primaryAction.label}
            </a>
          ) : (
            <span />
          )}
          {allItemsUrl && (
            <a className="record-summary-more" href={allItemsUrl} target="_blank" rel="noopener noreferrer" data-testid="record-app-card-all">
              {total ? t('seeAllCount', { count: total }) : t('seeAll')}
            </a>
          )}
        </p>
      )}
    </div>
  );
}

function PropertyValue({ p, locale, yes, no }: { p: AppCardProperty; locale: string; yes: string; no: string }) {
  switch (p.type) {
    case 'LINK':
    case 'EMAIL':
      return (
        <a href={p.href} {...(p.type === 'LINK' ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
          {p.value}
        </a>
      );
    case 'CURRENCY':
      return <>{formatMoney(Number(p.value), p.currency ?? 'USD', locale, true)}</>;
    case 'NUMBER':
      return <>{new Intl.NumberFormat(locale).format(Number(p.value))}</>;
    case 'DATE':
      return <>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(p.value))}</>;
    case 'DATETIME':
      return <>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(p.value))}</>;
    case 'BOOLEAN':
      return <>{p.value === 'true' ? yes : no}</>;
    case 'STATUS':
      return (
        <span className="rec-app-status" data-tone={p.tone}>
          {p.value}
        </span>
      );
    default:
      return <>{p.value}</>;
  }
}
