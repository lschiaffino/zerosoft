'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import CopyButton from '@/components/link/CopyButton';
import type { RelayNumber } from '@/lib/relay/core';
import { snippetFor, type SnippetLang } from '@/lib/relay/snippets';
import { CodeBlock, LangTabs, SAMPLE_TO, StatusBadge, firstNumberId } from './ui';

/** Inicio de Relay: los números conectados en Lines y el ejemplo para mandar el primer mensaje por la API. */
export default function RelayOverview({ numbers, origin, admin, lines }: { numbers: RelayNumber[]; origin: string; admin: boolean; lines: boolean }) {
  const t = useTranslations('relay');
  const [numberId, setNumberId] = useState(() => firstNumberId(numbers));
  const [lang, setLang] = useState<SnippetLang>('curl');
  const code = snippetFor(lang, { origin, from: numberId || 'NUMBER_ID', to: SAMPLE_TO, body: t('snippet.sampleBody') });

  return (
    <div className="app-page ui-page ry-page" data-testid="relay-overview">
      <PageHeader
        title="Relay"
        description={t('overview.desc')}
        actions={
          <Link href="/app/relay/playground" className="btn btn-primary" data-testid="relay-open-playground">
            {t('overview.openPlayground')}
          </Link>
        }
      />

      <section className="ry-section" aria-labelledby="ry-numbers-title">
        <h2 className="ry-h2" id="ry-numbers-title">
          {t('numbers.title')}
        </h2>
        <p className="ui-help">{t('numbers.help')}</p>
        {numbers.length === 0 ? (
          <EmptyState
            product="relay"
            title={t('numbers.emptyTitle')}
            body={lines ? t('numbers.emptyBody') : t('numbers.noLines')}
            action={lines ? { label: t('numbers.connect'), href: '/app/lines/settings' } : undefined}
          />
        ) : (
          <ul className="ry-rows" data-testid="relay-numbers">
            {numbers.map((n) => (
              <li key={n.id} className="ry-row">
                <span className="ry-row-main">
                  <strong className="ry-row-title">{n.name}</strong>
                  <span className="ry-muted">{n.phone || t('numbers.noPhone')}</span>
                </span>
                <StatusBadge status={n.status} group="number" />
                <span className="ry-id">
                  <code className="data ry-id-text" data-testid="relay-number-id">
                    {n.id}
                  </code>
                  <CopyButton text={n.id} className="btn btn-ghost btn-sm" label={t('numbers.copyId')} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="ry-section" aria-labelledby="ry-quick-title">
        <h2 className="ry-h2" id="ry-quick-title">
          {t('quick.title')}
        </h2>
        <ol className="ry-steps">
          <li>
            {admin ? (
              <>
                {t('quick.step1')}{' '}
                <Link href="/app/relay/keys" className="ry-link">
                  {t('quick.step1Link')}
                </Link>
              </>
            ) : (
              t('quick.step1Member')
            )}
          </li>
          <li>{t('quick.step2', { placeholder: 'zs_YOUR_API_KEY' })}</li>
          <li>{t('quick.step3')}</li>
        </ol>
        {numbers.length > 1 && (
          <label className="ui-field ry-field">
            <span className="label">{t('fields.from')}</span>
            <select className="select" value={numberId} onChange={(e) => setNumberId(e.target.value)} data-testid="relay-quick-number">
              {numbers.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                  {n.phone ? ` ${n.phone}` : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        <LangTabs value={lang} onChange={setLang} />
        <CodeBlock label={t('snippet.request')} code={code} testid="relay-snippet" />
        <p className="ui-help">
          {t('quick.docs')}{' '}
          <Link href="/docs" className="ry-link">
            {t('quick.docsLink')}
          </Link>
        </p>
      </section>

      <section className="ry-section" aria-labelledby="ry-next-title">
        <h2 className="ry-h2" id="ry-next-title">
          {t('next.title')}
        </h2>
        <ul className="ry-next">
          <li>
            <Link href="/app/relay/playground" className="ry-link">
              {t('nav.playground')}
            </Link>
            <span className="ry-muted">{t('next.playground')}</span>
          </li>
          <li>
            <Link href="/app/relay/webhooks" className="ry-link">
              {t('nav.webhooks')}
            </Link>
            <span className="ry-muted">{t('next.webhooks')}</span>
          </li>
          <li>
            <Link href="/app/relay/logs" className="ry-link">
              {t('nav.logs')}
            </Link>
            <span className="ry-muted">{t('next.logs')}</span>
          </li>
        </ul>
      </section>
    </div>
  );
}
