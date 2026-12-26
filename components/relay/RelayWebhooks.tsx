'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import LocalText from '@/components/ui/LocalText';
import CopyButton from '@/components/link/CopyButton';
import type { WebhookDeliveryDto, WebhookDto } from '@/lib/webhooks';
import { parseDbUtc } from '@/lib/utils';
import { StatusBadge } from './ui';

const DEFAULT_EVENTS = ['groups.message.received', 'groups.message.sent'];

type Api<T> = { data: T; error: null } | { data: null; error: string };

/** fetch con JSON: { data } o { error: código }. Nunca tira. */
async function call<T = Record<string, unknown>>(url: string, init: { method?: string; body?: unknown } = {}): Promise<Api<T>> {
  try {
    const res = await fetch(url, {
      method: init.method ?? (init.body !== undefined ? 'POST' : 'GET'),
      headers: init.body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) return { data: null, error: typeof json.error === 'string' ? json.error : 'server_error' };
    return { data: json as T, error: null };
  } catch {
    return { data: null, error: 'network_error' };
  }
}

/**
 * Webhooks de WhatsApp: los mismos del workspace (firma HMAC, reintentos y registro de entregas de lib/webhooks.ts),
 * filtrados a los eventos de mensajería. Crear, pausar, probar, reintentar una entrega y borrar: solo dueños y admins.
 */
export default function RelayWebhooks({ admin }: { admin: boolean }) {
  const t = useTranslations('relay');
  const locale = useLocale();
  const [rows, setRows] = useState<WebhookDto[] | null>(null);
  const [events, setEvents] = useState<string[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [url, setUrl] = useState('');
  const [picked, setPicked] = useState<string[]>(DEFAULT_EVENTS);
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState<{ text: string; bad: boolean } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [log, setLog] = useState<WebhookDeliveryDto[] | null>(null);
  const [removing, setRemoving] = useState<WebhookDto | null>(null);

  const errText = useCallback((code: string) => (t.has(`webhooks.errors.${code}`) ? t(`webhooks.errors.${code}`) : t('webhooks.errors.generic')), [t]);

  const load = useCallback(async () => {
    const res = await call<{ webhooks: WebhookDto[]; events: string[] }>('/api/groups/webhooks');
    if (res.data) {
      setRows(res.data.webhooks);
      setEvents(res.data.events);
      setLoadError(false);
    } else setLoadError(true);
  }, []);
  useEffect(() => {
    if (admin) void load();
  }, [admin, load]);

  const loadLog = useCallback(async (id: string) => {
    const res = await call<{ deliveries: WebhookDeliveryDto[] }>(`/api/groups/webhooks/${id}`);
    setLog(res.data?.deliveries ?? []);
  }, []);

  if (!admin) {
    return (
      <div className="app-page ui-page ry-page" data-testid="relay-webhooks">
        <PageHeader title={t('nav.webhooks')} description={t('webhooks.desc')} />
        <EmptyState product="relay" title={t('webhooks.adminOnlyTitle')} body={t('webhooks.adminOnlyBody')} />
      </div>
    );
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!url.trim() || picked.length === 0 || busy) return;
    setBusy('create');
    setNotice(null);
    const res = await call<{ id: string; secret: string }>('/api/groups/webhooks', { body: { url: url.trim(), events: picked } });
    setBusy('');
    if (!res.data) return setNotice({ text: errText(res.error), bad: true });
    setSecret(res.data.secret);
    setUrl('');
    await load();
  }

  async function toggleLog(w: WebhookDto) {
    if (openId === w.id) return setOpenId(null);
    setOpenId(w.id);
    setLog(null);
    await loadLog(w.id);
  }

  async function test(w: WebhookDto) {
    setBusy(`test:${w.id}`);
    const res = await call(`/api/groups/webhooks/${w.id}`, { method: 'PATCH', body: { action: 'test' } });
    setBusy('');
    setNotice(res.data ? { text: t('webhooks.testSent'), bad: false } : { text: errText(res.error), bad: true });
    await load();
    // El ping queda en el registro: se abre para que se vea cómo le fue.
    setOpenId(w.id);
    await loadLog(w.id);
  }

  async function toggleActive(w: WebhookDto) {
    setBusy(`toggle:${w.id}`);
    const res = await call(`/api/groups/webhooks/${w.id}`, { method: 'PATCH', body: { active: !w.active } });
    setBusy('');
    if (!res.data) setNotice({ text: errText(res.error), bad: true });
    await load();
  }

  async function retry(w: WebhookDto, d: WebhookDeliveryDto) {
    setBusy(`retry:${d.id}`);
    const res = await call(`/api/groups/webhooks/deliveries/${d.id}`, { body: {} });
    setBusy('');
    setNotice(res.data ? { text: t('webhooks.retried'), bad: false } : { text: errText(res.error), bad: true });
    await Promise.all([load(), loadLog(w.id)]);
  }

  async function remove() {
    if (!removing) return;
    const res = await call(`/api/groups/webhooks/${removing.id}`, { method: 'DELETE' });
    if (!res.data) setNotice({ text: errText(res.error), bad: true });
    if (openId === removing.id) setOpenId(null);
    setRemoving(null);
    await load();
  }

  const fmt = (iso: string) => {
    const d = parseDbUtc(iso);
    return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' }).format(d);
  };

  return (
    <div className="app-page ui-page ry-page" data-testid="relay-webhooks">
      <PageHeader title={t('nav.webhooks')} description={t('webhooks.desc')} />

      <form className="ry-form ry-section" onSubmit={create} aria-label={t('webhooks.add')}>
        <label className="ui-field">
          <span className="label">{t('webhooks.url')}</span>
          <input className="input" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/webhooks/whatsapp" maxLength={2000} required data-testid="relay-wh-url" />
        </label>
        <fieldset className="ry-fieldset">
          <legend className="label">{t('webhooks.events')}</legend>
          <div className="ry-events">
            {events.map((ev) => (
              <label key={ev} className="ry-check">
                <input type="checkbox" checked={picked.includes(ev)} onChange={() => setPicked((p) => (p.includes(ev) ? p.filter((x) => x !== ev) : [...p, ev]))} />
                <span className="data">{ev}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <button type="submit" className="btn btn-primary" disabled={!url.trim() || picked.length === 0} aria-busy={busy === 'create' || undefined} data-testid="relay-wh-add">
            {t('webhooks.add')}
          </button>
        </div>
      </form>

      {secret && (
        <div className="ry-reveal" role="status" data-testid="relay-wh-secret">
          <p className="label">{t('webhooks.secretTitle')}</p>
          <div className="ry-reveal-row">
            <code className="data ry-id-text">{secret}</code>
            <CopyButton text={secret} className="btn btn-secondary btn-sm" />
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSecret(null)}>
              {t('webhooks.dismiss')}
            </button>
          </div>
          <p className="ui-help">{t('webhooks.secretHelp')}</p>
        </div>
      )}

      {notice && (
        <p className={notice.bad ? 'ui-error' : 'ui-help'} role={notice.bad ? 'alert' : 'status'} data-testid="relay-wh-notice">
          {notice.text}
        </p>
      )}

      {loadError ? (
        <p className="ui-error" role="alert">
          {t('webhooks.loadError')}
        </p>
      ) : rows === null ? (
        <p className="ui-help" aria-busy="true">
          {t('webhooks.loading')}
        </p>
      ) : rows.length === 0 ? (
        <EmptyState product="relay" title={t('webhooks.emptyTitle')} body={t('webhooks.emptyBody')} />
      ) : (
        <ul className="ry-rows" aria-label={t('nav.webhooks')} data-testid="relay-wh-list">
          {rows.map((w) => {
            const open = openId === w.id;
            return (
              <li key={w.id} className="ry-hook" data-testid="relay-wh-row">
                <div className="ry-row">
                  <span className="ry-row-main">
                    <strong className="data ry-row-title">{w.url}</strong>
                    <span className="ry-muted ry-small">
                      {t('webhooks.eventsCount', { count: w.events.filter((e) => e.startsWith('groups.')).length })}
                      {w.lastDelivery ? ` · ${t('webhooks.last', { code: String(w.lastDelivery.responseCode ?? '-') })}` : ''}
                    </span>
                  </span>
                  <span className={`badge ${w.active ? 'badge-ok' : 'badge-outline'}`}>{w.active ? t('webhooks.active') : t('webhooks.paused')}</span>
                  <span className="ry-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void test(w)} aria-busy={busy === `test:${w.id}` || undefined} data-testid="relay-wh-test">
                      {t('webhooks.test')}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open} onClick={() => void toggleLog(w)} data-testid="relay-wh-log-toggle">
                      {t('webhooks.deliveries')}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void toggleActive(w)} aria-busy={busy === `toggle:${w.id}` || undefined}>
                      {w.active ? t('webhooks.pause') : t('webhooks.resume')}
                    </button>
                    <button type="button" className="btn btn-ghost btn-danger btn-sm" onClick={() => setRemoving(w)} data-testid="relay-wh-delete">
                      {t('webhooks.delete')}
                    </button>
                  </span>
                </div>
                {open && (
                  <div className="ry-deliveries" data-testid="relay-wh-deliveries">
                    {log === null ? (
                      <p className="ui-help">{t('webhooks.loading')}</p>
                    ) : log.length === 0 ? (
                      <p className="ui-help">{t('webhooks.noDeliveries')}</p>
                    ) : (
                      <ul className="ry-rows">
                        {log.map((d) => (
                          <li key={d.id} className="ry-row ry-delivery" data-testid="relay-wh-delivery">
                            <span className="ry-row-main">
                              <strong className="data">{d.event}</strong>
                              <span className="ry-muted ry-small">
                                {t('webhooks.attempts', { count: d.attempts })}
                                {' · '}
                                {d.responseCode != null ? t('webhooks.code', { code: d.responseCode }) : d.error ? d.error : t('webhooks.noCode')}
                                {' · '}
                                <LocalText>{fmt(d.createdAt)}</LocalText>
                              </span>
                              {!d.payloadHidden && (
                                <details className="ry-details">
                                  <summary>{t('webhooks.payload')}</summary>
                                  <pre className="data ry-pre">{d.payload}</pre>
                                </details>
                              )}
                            </span>
                            <StatusBadge status={d.status} group="delivery" />
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => void retry(w, d)}
                              disabled={d.payloadHidden === true}
                              aria-busy={busy === `retry:${d.id}` || undefined}
                              data-testid="relay-wh-retry"
                            >
                              {t('webhooks.retry')}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={!!removing}
        title={t('webhooks.deleteTitle')}
        body={removing?.url ?? ''}
        confirmLabel={t('webhooks.delete')}
        cancelLabel={t('webhooks.cancel')}
        danger
        onConfirm={() => void remove()}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}
