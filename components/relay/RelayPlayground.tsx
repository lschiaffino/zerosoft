'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import type { RelayNumber } from '@/lib/relay/core';
import { curlSnippet, rawRequest } from '@/lib/relay/snippets';
import { CodeBlock, NumberOptions, SAMPLE_TO, firstNumberId } from './ui';

interface Result {
  status: number;
  response: unknown;
}

/**
 * Playground: elegís un número, un destinatario y un texto, y sale por el mismo camino que POST /api/v1/groups/messages.
 * Al lado quedan el pedido exacto, la respuesta tal cual y el curl equivalente.
 */
export default function RelayPlayground({ numbers, origin, lines }: { numbers: RelayNumber[]; origin: string; lines: boolean }) {
  const t = useTranslations('relay');
  const [from, setFrom] = useState(() => firstNumberId(numbers));
  const [to, setTo] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');

  const connected = numbers.some((n) => n.status === 'connected');
  const input = { origin, from: from || 'NUMBER_ID', to: to.trim() || SAMPLE_TO, body: body || t('snippet.sampleBody') };
  const ready = Boolean(from && to.trim() && body.trim()) && numbers.find((n) => n.id === from)?.status === 'connected';

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const res = await fetch('/api/relay/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ from, to: to.trim(), body }),
      });
      const json = (await res.json().catch(() => null)) as (Result & { error?: string }) | null;
      if (res.ok && json && typeof json.status === 'number') setResult({ status: json.status, response: json.response });
      else setError(res.status === 429 ? t('playground.rateLimited') : t('playground.failed'));
    } catch {
      setError(t('playground.failed'));
    }
    setBusy(false);
  }

  if (numbers.length === 0) {
    return (
      <div className="app-page ui-page ry-page" data-testid="relay-playground">
        <PageHeader title={t('nav.playground')} description={t('playground.desc')} />
        <EmptyState
          product="relay"
          title={t('numbers.emptyTitle')}
          body={lines ? t('numbers.emptyBody') : t('numbers.noLines')}
          action={lines ? { label: t('numbers.connect'), href: '/app/lines/settings' } : undefined}
        />
      </div>
    );
  }

  return (
    <div className="app-page ui-page ry-page" data-testid="relay-playground">
      <PageHeader title={t('nav.playground')} description={t('playground.desc')} />
      <div className="ry-split">
        <form className="ry-form" onSubmit={send} aria-label={t('playground.formLabel')}>
          <label className="ui-field">
            <span className="label">{t('fields.from')}</span>
            <select className="select" value={from} onChange={(e) => setFrom(e.target.value)} data-testid="relay-pg-from">
              <NumberOptions numbers={numbers} />
            </select>
          </label>
          {!connected && (
            <p className="ui-help">
              {t('playground.notConnected')}{' '}
              <Link href="/app/lines/settings" className="ry-link">
                {t('numbers.connect')}
              </Link>
            </p>
          )}
          <label className="ui-field">
            <span className="label">{t('fields.to')}</span>
            <input
              className="input"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder={SAMPLE_TO}
              maxLength={40}
              data-testid="relay-pg-to"
            />
            <span className="ui-help">{t('fields.toHelp')}</span>
          </label>
          <label className="ui-field">
            <span className="label">{t('fields.body')}</span>
            <textarea className="textarea" rows={4} value={body} onChange={(e) => setBody(e.target.value)} maxLength={4096} data-testid="relay-pg-body" />
          </label>
          <p className="ui-help">{t('playground.realMessage')}</p>
          <div>
            <button type="submit" className="btn btn-primary" disabled={!ready} aria-busy={busy || undefined} data-testid="relay-pg-send">
              {t('playground.send')}
            </button>
          </div>
          {error && (
            <p className="ui-error" role="alert">
              {error}
            </p>
          )}
        </form>

        <div className="ry-io">
          <CodeBlock label={t('snippet.request')} code={rawRequest(input)} testid="relay-pg-request" />
          <div aria-live="polite">
            {result ? (
              <CodeBlock
                label={t('playground.response')}
                code={JSON.stringify(result.response, null, 2)}
                testid="relay-pg-response"
                actions={
                  <span className={`badge ${result.status < 300 ? 'badge-ok' : 'badge-bad'}`} data-testid="relay-pg-status">
                    {result.status}
                  </span>
                }
              />
            ) : (
              <p className="ui-help ry-placeholder">{t('playground.noResponse')}</p>
            )}
          </div>
          <CodeBlock label={t('playground.curl')} code={curlSnippet(input)} testid="relay-pg-curl" />
        </div>
      </div>
    </div>
  );
}
