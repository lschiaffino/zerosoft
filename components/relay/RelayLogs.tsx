'use client';

import { useCallback, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import LocalText from '@/components/ui/LocalText';
import type { RelayMessage, RelayNumber } from '@/lib/relay/core';
import { RELAY_DIRECTIONS, RELAY_LOG_DAYS, type RelayDirection } from '@/lib/relay/shared';
import { parseDbUtc } from '@/lib/utils';
import { StatusBadge } from './ui';

/** Registro de mensajes: lo último que entró y salió por tus números, con su estado de entrega. Solo lee. */
export default function RelayLogs({ numbers, initial, lines }: { numbers: RelayNumber[]; initial: RelayMessage[]; lines: boolean }) {
  const t = useTranslations('relay');
  const locale = useLocale();
  const [rows, setRows] = useState(initial);
  const [numberId, setNumberId] = useState('');
  const [direction, setDirection] = useState<RelayDirection>('all');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  // Solo cuenta la respuesta del último pedido: al cambiar de filtro rápido, una lenta del filtro anterior no pisa la lista.
  const lastReq = useRef(0);

  const load = useCallback(async (number: string, dir: RelayDirection) => {
    const req = ++lastReq.current;
    setBusy(true);
    setFailed(false);
    let next: RelayMessage[] | null = null;
    try {
      const qs = new URLSearchParams({ direction: dir, ...(number ? { number } : {}) });
      const res = await fetch(`/api/relay/messages?${qs}`);
      if (!res.ok) throw new Error(String(res.status));
      next = ((await res.json()) as { messages: RelayMessage[] }).messages;
    } catch {
      next = null;
    }
    if (req !== lastReq.current) return;
    if (next) setRows(next);
    else setFailed(true);
    setBusy(false);
  }, []);

  const fmt = (iso: string) => {
    const d = parseDbUtc(iso);
    return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' }).format(d);
  };
  const sourceText = (m: RelayMessage) => (m.direction === 'in' ? t('logs.inbound') : t.has(`logs.source.${m.source}`) ? t(`logs.source.${m.source}`) : m.source);

  return (
    <div className="app-page ui-page ry-page" data-testid="relay-logs">
      <PageHeader
        title={t('nav.logs')}
        description={t('logs.desc', { days: RELAY_LOG_DAYS })}
        actions={
          <button type="button" className="btn btn-secondary" onClick={() => void load(numberId, direction)} aria-busy={busy || undefined} data-testid="relay-logs-refresh">
            {t('logs.refresh')}
          </button>
        }
      />
      <div className="ry-toolbar">
        <div className="ui-tabs ry-tabs" role="tablist" aria-label={t('logs.direction')}>
          {RELAY_DIRECTIONS.map((d) => (
            <button
              key={d}
              type="button"
              role="tab"
              className="ui-tab"
              aria-selected={direction === d}
              onClick={() => {
                setDirection(d);
                void load(numberId, d);
              }}
              data-testid={`relay-logs-dir-${d}`}
            >
              {t(`logs.dir.${d}`)}
            </button>
          ))}
        </div>
        {numbers.length > 0 && (
          <label className="ry-inline-field">
            <span className="sr-only">{t('logs.number')}</span>
            <select
              className="select"
              value={numberId}
              onChange={(e) => {
                setNumberId(e.target.value);
                void load(e.target.value, direction);
              }}
              data-testid="relay-logs-number"
            >
              <option value="">{t('logs.allNumbers')}</option>
              {numbers.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {failed ? (
        <p className="ui-error" role="alert">
          {t('logs.loadError')}
        </p>
      ) : rows.length === 0 ? (
        <EmptyState product="relay" title={t('logs.emptyTitle')} body={lines ? t('logs.emptyBody', { days: RELAY_LOG_DAYS }) : t('numbers.noLines')} />
      ) : (
        <ul className="ry-rows ry-log" aria-label={t('nav.logs')} data-testid="relay-logs-list">
          {rows.map((m) => (
            <li key={m.id} className="ry-row ry-log-row" data-direction={m.direction}>
              <span className="ry-row-main">
                <span className="ry-log-head">
                  <span className="ry-log-arrow" aria-hidden="true">
                    {m.direction === 'out' ? '↑' : '↓'}
                  </span>
                  <strong className="ry-row-title">{m.contact}</strong>
                  <span className="ry-muted">{m.numberName}</span>
                </span>
                <span className="ry-log-preview">{m.preview || (m.media ? t(`logs.media.${m.media}`) : t('logs.noText'))}</span>
                {m.error && <span className="ui-error ry-small">{m.error}</span>}
              </span>
              <span className="ry-log-meta">
                <StatusBadge status={m.status} group="message" />
                <span className="ry-muted ry-small">{sourceText(m)}</span>
                <time className="data ry-muted ry-small" dateTime={m.createdAt}>
                  <LocalText>{fmt(m.createdAt)}</LocalText>
                </time>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
