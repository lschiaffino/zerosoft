'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import type { AlertCheckDto, AlertDto, CorrelationResult, FunnelQuery, InsightResult } from '@/lib/analytics/types';
import { csvLines, resultRows } from '@/lib/analytics/compute-more';
import { ApiError, api, fmtNumber, fmtPercent, fmtTime, notifyChanged } from './client';

interface ShareRowDto {
  id: string;
  token: string;
  created_at: string;
  options: { theme?: 'system' | 'light' | 'dark'; legend?: boolean };
  passwords: Array<{ id: string; note: string; createdAt: string }>;
}
interface ShareLogDto {
  action: string;
  personId: string | null;
  createdAt: string;
}

/** Link público de un insight o un tablero: crear, copiar, código para embeber y revocar. Solo admins. */
export function ShareDialog({ open, onClose, projectId, target }: { open: boolean; onClose: () => void; projectId: string; target: { insightId?: string; dashboardId?: string } }) {
  const t = useTranslations('analytics.share');
  const tc = useTranslations('analytics.common');
  const locale = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  const [shares, setShares] = useState<ShareRowDto[] | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const [log, setLog] = useState<ShareLogDto[]>([]);
  const [dependsOn, setDependsOn] = useState<Array<{ kind: 'cohort' | 'action'; name: string }>>([]);
  const [note, setNote] = useState('');
  const [shown, setShown] = useState<{ share: string; password: string } | null>(null);
  const param = target.insightId ? `insight=${encodeURIComponent(target.insightId)}` : `dashboard=${encodeURIComponent(target.dashboardId ?? '')}`;

  useEffect(() => {
    setOrigin(window.location.origin);
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setError(false);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, projectId, param]);

  const load = () =>
    api<{ shares: ShareRowDto[]; log: ShareLogDto[]; dependsOn: Array<{ kind: 'cohort' | 'action'; name: string }> }>(`/api/analytics/shares?project=${encodeURIComponent(projectId)}&${param}`)
      .then((r) => {
        setShares(r.shares);
        setLog(r.log);
        setDependsOn(r.dependsOn);
      })
      .catch(() => setError(true));
  /** Un cambio en un link y volver a leer: las opciones, las contraseñas y el historial. */
  const change = async (id: string, body: { options?: ShareRowDto['options'] } & Record<string, unknown>) => {
    setBusy(true);
    setError(false);
    // La opción se ve cambiada al toque; si falla, load() la vuelve a como está guardada.
    if (body.options) setShares((list) => (list ?? []).map((x) => (x.id === id ? { ...x, options: { ...x.options, ...body.options } } : x)));
    try {
      const r = await api<{ password?: { password: string } }>(`/api/analytics/shares/${id}`, { method: 'PATCH', body });
      if (r.password) setShown({ share: id, password: r.password.password });
      await load();
    } catch {
      setError(true);
      await load();
    } finally {
      setBusy(false);
    }
  };
  const create = async () => {
    setBusy(true);
    setError(false);
    try {
      const r = await api<{ share: ShareRowDto }>('/api/analytics/shares', { body: { projectId, ...target } });
      setShares((s) => [r.share, ...(s ?? [])]);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  const revoke = async (id: string) => {
    setBusy(true);
    try {
      await api(`/api/analytics/shares/${id}`, { method: 'DELETE' });
      setShares((s) => (s ?? []).filter((x) => x.id !== id));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  const copy = (text: string, key: string) => {
    void navigator.clipboard?.writeText(text);
    setCopied(key);
  };

  return (
    <dialog
      ref={ref}
      className="ui-modal an-share-dialog"
      aria-labelledby="an-share-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ui-modal-head">
        <h2 id="an-share-title" className="ui-modal-title">
          {t('title')}
        </h2>
      </div>
      <div className="ui-modal-body an-form">
        <p className="an-note">{t('warning')}</p>
        {error && (
          <p className="ui-error" role="alert">
            {tc('error')}
          </p>
        )}
        {shares === null && !error && <span className="ui-skeleton ui-skeleton-block" />}
        {shares?.length === 0 && <p className="an-muted">{t('none')}</p>}
        {shares?.map((s) => {
          const url = `${origin}/${locale}/stats/a/${s.token}`;
          const embed = `<iframe name="zs-${s.id}" src="${url}?embed=1" width="100%" height="480" style="border:0" title="zerosoft Pulse"></iframe>\n<script>addEventListener('message',function(e){if(e.data&&e.data.event==='zs:dimensions'&&e.data.name==='zs-${s.id}')document.querySelector('iframe[name="zs-${s.id}"]').height=e.data.height})</script>`;
          return (
            <div key={s.id} className="an-share-row" data-testid="an-share-row">
              <input className="input an-mono" readOnly value={url} aria-label={t('link')} onFocus={(e) => e.currentTarget.select()} />
              <div className="an-row an-wrap">
                <button type="button" className="btn btn-sm" onClick={() => copy(url, `${s.id}:u`)}>
                  {copied === `${s.id}:u` ? tc('copied') : t('copyLink')}
                </button>
                <button type="button" className="btn btn-sm" onClick={() => copy(embed, `${s.id}:e`)}>
                  {copied === `${s.id}:e` ? tc('copied') : t('copyEmbed')}
                </button>
                <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void change(s.id, { rotateToken: true })}>
                  {t('rotate')}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void revoke(s.id)}>
                  {t('revoke')}
                </button>
              </div>
              <div className="an-row an-wrap">
                <label className="ui-field an-inline-field">
                  <span className="label">{t('theme')}</span>
                  <select className="select" value={s.options.theme ?? 'system'} disabled={busy} onChange={(e) => void change(s.id, { options: { theme: e.target.value as 'system' | 'light' | 'dark' } })}>
                    <option value="system">{t('themeSystem')}</option>
                    <option value="light">{t('themeLight')}</option>
                    <option value="dark">{t('themeDark')}</option>
                  </select>
                </label>
                <label className="ui-check">
                  <input type="checkbox" checked={s.options.legend !== false} disabled={busy} onChange={(e) => void change(s.id, { options: { legend: e.target.checked } })} /> {t('showLegend')}
                </label>
              </div>
              <div className="an-form-tight">
                <span className="label">{t('passwords')}</span>
                <p className="ui-help">{s.passwords.length ? t('passwordsOn') : t('passwordsOff')}</p>
                {s.passwords.map((p) => (
                  <div key={p.id} className="an-row an-wrap">
                    <span className="an-small">{p.note || t('passwordNoNote')}</span>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void change(s.id, { removePassword: p.id })}>
                      {t('passwordRemove')}
                    </button>
                  </div>
                ))}
                <div className="an-row an-wrap">
                  <input className="input an-filter-key" aria-label={t('passwordNote')} placeholder={t('passwordNote')} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={busy}
                    onClick={() => {
                      void change(s.id, { addPassword: { note } });
                      setNote('');
                    }}
                  >
                    {t('passwordAdd')}
                  </button>
                </div>
                {shown?.share === s.id && (
                  <p className="an-note" role="status">
                    {t('passwordOnce')} <code className="an-mono" data-testid="an-share-password">{shown.password}</code>
                  </p>
                )}
              </div>
            </div>
          );
        })}
        {shares && shares.length > 0 && dependsOn.length > 0 && (
          <p className="an-note" data-testid="an-share-depends">
            {t('dependsOn', { list: dependsOn.map((d) => d.name).join(', ') })}
          </p>
        )}
        {log.length > 0 && (
          <details className="an-more">
            <summary>{t('history')}</summary>
            <ul className="an-share-log" role="list">
              {log.map((l, i) => (
                <li key={i} className="an-small">
                  {t(`logActions.${l.action}`)} · {new Date(l.createdAt).toLocaleString(locale)}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <div className="ui-modal-foot">
        <button type="button" className="btn btn-sm" onClick={onClose}>
          {tc('close')}
        </button>
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void create()}>
          {t('create')}
        </button>
      </div>
    </dialog>
  );
}

/** Descarga un resultado de insight como CSV (sin ir al servidor: es lo que ya se está viendo). */
export function downloadCsv(result: InsightResult, name: string): void {
  const blob = new Blob([csvLines(resultRows(result))], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 80) || 'insight'}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
}

const CONDITIONS = ['above', 'below', 'increase_pct', 'decrease_pct'] as const;

/**
 * Un valor de alerta para leer. En un embudo el valor es la conversión en %
 * (12,5 = 12,5 %); el umbral también, salvo en las condiciones de cambio
 * porcentual, que ya dicen % en su nombre.
 */
export function alertValueLabel(kind: 'trends' | 'funnel', value: number, locale: string, condition?: AlertDto['condition']): string {
  const pct = kind === 'funnel' && (condition === undefined || condition === 'above' || condition === 'below');
  return pct ? fmtPercent(value / 100, locale) : fmtNumber(value, locale);
}

/**
 * Alertas de un insight guardado de tendencias o de embudo: cuándo avisar y
 * estado actual. En un embudo se vigila la conversión total en %.
 */
export function AlertsPanel({
  projectId,
  insightId,
  insightName,
  seriesLabels,
  kind = 'trends',
}: {
  projectId: string;
  insightId: string;
  insightName: string;
  seriesLabels: string[];
  kind?: 'trends' | 'funnel';
}) {
  const t = useTranslations('analytics.alerts');
  const tc = useTranslations('analytics.common');
  const locale = useLocale();
  const id = useId();
  const [alerts, setAlerts] = useState<AlertDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const funnel = kind === 'funnel';
  const [condition, setCondition] = useState<(typeof CONDITIONS)[number]>(funnel ? 'below' : 'above');
  const [threshold, setThreshold] = useState(funnel ? '10' : '100');
  const [frequency, setFrequency] = useState<'hourly' | 'daily'>('daily');
  const [seriesIndex, setSeriesIndex] = useState(0);
  const [email, setEmail] = useState(true);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<AlertDto | null>(null);
  const [hooking, setHooking] = useState<AlertDto | null>(null);
  const [history, setHistory] = useState<AlertDto | null>(null);

  const load = () =>
    api<{ alerts: AlertDto[] }>(`/api/analytics/alerts?project=${encodeURIComponent(projectId)}&insight=${encodeURIComponent(insightId)}`)
      .then((r) => setAlerts(r.alerts))
      .catch(() => setError(tc('error')));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, insightId]);

  const add = async () => {
    const value = Number(threshold);
    if (!Number.isFinite(value)) {
      setError(t('invalidThreshold'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api('/api/analytics/alerts', {
        body: {
          projectId,
          insightId,
          name: t('defaultName', { insight: insightName.slice(0, 120), condition: t(`conditions.${condition}`), value: alertValueLabel(kind, value, locale, condition) }),
          seriesIndex: funnel ? 0 : seriesIndex,
          condition,
          threshold: value,
          frequency,
          email,
          ...(webhookUrl.trim() ? { webhookUrl: webhookUrl.trim() } : {}),
        },
      });
      setWebhookUrl('');
      await load();
      notifyChanged();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      setError(code === 'too_many_alerts' ? t('tooMany') : code === 'invalid_webhook_url' ? t('webhookInvalid') : code === 'private_webhook_url' ? t('webhookPrivate') : tc('error'));
    } finally {
      setBusy(false);
    }
  };

  // El cambio se ve en el acto; si el servidor lo rechaza, se vuelve a lo guardado.
  const patch = async (a: AlertDto, body: { enabled?: boolean; email?: boolean }) => {
    setError(null);
    setAlerts((cur) => cur?.map((x) => (x.id === a.id ? { ...x, ...body } : x)) ?? cur);
    try {
      await api(`/api/analytics/alerts/${a.id}`, { method: 'PATCH', body });
    } catch {
      setError(tc('error'));
    }
    await load();
  };

  return (
    <section className="an-panel an-form" aria-labelledby={id} data-testid="an-alerts-panel">
      <h2 id={id} className="an-h3">
        {t('title')}
      </h2>
      <p className="an-note">{funnel ? t('helpFunnel') : t('help')}</p>
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
      {alerts === null && !error && <span className="ui-skeleton ui-skeleton-block" />}
      {alerts?.length === 0 && <p className="an-muted an-small">{t('none')}</p>}
      {alerts && alerts.length > 0 && (
        <ul className="an-alert-list" role="list">
          {alerts.map((a) => (
            <li key={a.id}>
              <span className={`an-alert-state is-${a.enabled ? a.state : 'off'}`}>{a.enabled ? t(`states.${a.state}`) : t('states.off')}</span>
              <span className="an-alert-text">
                {t('line', { condition: t(`conditions.${a.condition}`), value: alertValueLabel(a.insightKind, a.threshold, locale, a.condition), frequency: t(`frequencies.${a.frequency}`) })}
                {a.lastValue !== null && <span className="an-muted"> · {t('lastValue', { value: alertValueLabel(a.insightKind, a.lastValue, locale) })}</span>}
                {a.webhook && (
                  <span className={`an-alert-hook${a.webhookError ? ' is-error' : ''}`} data-testid="an-alert-hook">
                    {' · '}
                    {a.webhookError ? t('webhookFailedShort', { kind: t(`webhookKinds.${a.webhook.kind}`) }) : t(`webhookKinds.${a.webhook.kind}`)}
                  </span>
                )}
              </span>
              <label className="ui-check an-small">
                <input type="checkbox" data-testid="an-alert-email" checked={a.email} onChange={(e) => void patch(a, { email: e.target.checked })} aria-label={`${t('email')}: ${a.name}`} /> {t('email')}
              </label>
              <button type="button" className="btn btn-ghost btn-sm" data-testid="an-alert-webhook" onClick={() => setHooking(a)} aria-label={`${t('webhook')}: ${a.name}`}>
                {t('webhook')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" data-testid="an-alert-history" onClick={() => setHistory(a)} aria-label={`${t('history')}: ${a.name}`}>
                {t('history')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void patch(a, { enabled: !a.enabled })}>
                {a.enabled ? t('pause') : t('resume')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDeleting(a)} aria-label={`${tc('delete')}: ${a.name}`}>
                {tc('delete')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="an-row an-wrap"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        {!funnel && seriesLabels.length > 1 && (
          <select className="select" aria-label={t('series')} value={seriesIndex} onChange={(e) => setSeriesIndex(Number(e.target.value))}>
            {seriesLabels.map((l, i) => (
              <option key={i} value={i}>
                {l.slice(0, 60)}
              </option>
            ))}
          </select>
        )}
        <select className="select" aria-label={t('condition')} value={condition} onChange={(e) => setCondition(e.target.value as (typeof CONDITIONS)[number])}>
          {CONDITIONS.map((c) => (
            <option key={c} value={c}>
              {t(`conditions.${c}`)}
            </option>
          ))}
        </select>
        <span className="an-alert-threshold">
          <input
            className="input an-num-input"
            type="number"
            step="any"
            data-testid="an-alert-threshold"
            aria-label={funnel && (condition === 'above' || condition === 'below') ? t('thresholdConversion') : t('threshold')}
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
            required
          />
          {funnel && (condition === 'above' || condition === 'below') && (
            <span className="an-muted" aria-hidden="true">
              %
            </span>
          )}
        </span>
        <select className="select" aria-label={t('frequency')} value={frequency} onChange={(e) => setFrequency(e.target.value as 'hourly' | 'daily')}>
          <option value="hourly">{t('frequencies.hourly')}</option>
          <option value="daily">{t('frequencies.daily')}</option>
        </select>
        <label className="ui-check an-small">
          <input type="checkbox" data-testid="an-alert-email-new" checked={email} onChange={(e) => setEmail(e.target.checked)} /> {t('emailNew')}
        </label>
        <input
          className="input an-alert-hook-input"
          type="url"
          inputMode="url"
          data-testid="an-alert-webhook-new"
          aria-label={t('webhookNew')}
          placeholder={t('webhookNew')}
          value={webhookUrl}
          maxLength={1000}
          onChange={(e) => setWebhookUrl(e.target.value)}
        />
        <button type="submit" className="btn btn-sm" data-testid="an-alert-add" disabled={busy}>
          {t('add')}
        </button>
      </form>
      <AlertWebhookDialog
        alert={hooking}
        onClose={() => setHooking(null)}
        onChanged={(next) => {
          setAlerts((cur) => cur?.map((x) => (x.id === next.id ? next : x)) ?? cur);
          setHooking(next);
        }}
      />
      <AlertHistoryDialog alert={history} onClose={() => setHistory(null)} />
      <ConfirmDialog
        open={deleting !== null}
        title={t('deleteTitle', { name: deleting?.name ?? '' })}
        body={t('deleteBody')}
        confirmLabel={tc('delete')}
        cancelLabel={tc('cancel')}
        danger
        busy={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          setBusy(true);
          try {
            await api(`/api/analytics/alerts/${deleting.id}`, { method: 'DELETE' });
            setDeleting(null);
            await load();
            notifyChanged();
          } catch {
            setError(tc('error'));
          } finally {
            setBusy(false);
          }
        }}
      />
    </section>
  );
}

/**
 * Webhook de una alerta: pegar una URL de Slack, Discord o cualquiera que
 * reciba JSON, mandar una prueba y quitarla. La URL guardada nunca vuelve al
 * navegador: se muestra el tipo y una pista.
 */
function AlertWebhookDialog({ alert, onClose, onChanged }: { alert: AlertDto | null; onClose: () => void; onChanged: (a: AlertDto) => void }) {
  const t = useTranslations('analytics.alerts');
  const tc = useTranslations('analytics.common');
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const openId = alert?.id ?? null;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (openId && !d.open) d.showModal();
    if (!openId && d.open) d.close();
    setUrl('');
    setStatus(null);
  }, [openId]);

  const errorText = (code: string) => (code === 'invalid_webhook_url' ? t('webhookInvalid') : code === 'private_webhook_url' ? t('webhookPrivate') : tc('error'));

  const save = async (value: string | null) => {
    if (!alert) return;
    setBusy(true);
    setStatus(null);
    try {
      const r = await api<{ alert: AlertDto }>(`/api/analytics/alerts/${alert.id}`, { method: 'PATCH', body: { webhookUrl: value } });
      setUrl('');
      onChanged(r.alert);
      setStatus({ tone: 'ok', text: value ? t('webhookSaved') : t('webhookRemoved') });
    } catch (err) {
      setStatus({ tone: 'error', text: errorText(err instanceof ApiError ? err.code : '') });
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    if (!alert) return;
    setBusy(true);
    setStatus(null);
    try {
      const r = await api<{ ok: boolean; error?: string; alert: AlertDto }>(`/api/analytics/alerts/${alert.id}`, { method: 'POST', body: {} });
      onChanged(r.alert);
      setStatus(r.ok ? { tone: 'ok', text: t('webhookTestOk') } : { tone: 'error', text: t('webhookFailed', { error: r.error ?? '' }) });
    } catch {
      setStatus({ tone: 'error', text: tc('error') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      className="ui-modal"
      aria-labelledby={`${id}-t`}
      data-testid="an-alert-webhook-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      {alert && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim() && !busy) void save(url.trim());
          }}
        >
          <div className="ui-modal-head">
            <h2 className="ui-modal-title" id={`${id}-t`}>
              {t('webhookTitle', { name: alert.name })}
            </h2>
          </div>
          <div className="ui-modal-body ui-fields">
            <p className="an-note">{t('webhookHelp')}</p>
            {alert.webhook ? (
              <p className="an-small" data-testid="an-alert-webhook-current">
                {t('webhookCurrent', { kind: t(`webhookKinds.${alert.webhook.kind}`), hint: alert.webhook.hint })}
                {alert.webhookError ? <span className="an-alert-hook is-error"> {t('webhookFailed', { error: alert.webhookError })}</span> : null}
              </p>
            ) : (
              <p className="an-small an-muted">{t('webhookNone')}</p>
            )}
            <label className="ui-field">
              <span className="label">{alert.webhook ? t('webhookReplace') : t('webhookUrl')}</span>
              {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
              <input
                className="input"
                type="url"
                inputMode="url"
                data-testid="an-alert-webhook-url"
                placeholder="https://hooks.slack.com/services/…"
                value={url}
                maxLength={1000}
                onChange={(e) => setUrl(e.target.value)}
                autoFocus
              />
            </label>
            {status && (
              <p className={status.tone === 'ok' ? 'an-small an-ok' : 'ui-error'} role={status.tone === 'ok' ? 'status' : 'alert'} data-testid="an-alert-webhook-status" data-tone={status.tone}>
                {status.text}
              </p>
            )}
          </div>
          <div className="ui-modal-foot an-hook-foot">
            {alert.webhook && (
              <button type="button" className="btn btn-sm btn-ghost an-hook-remove" data-testid="an-alert-webhook-remove" disabled={busy} onClick={() => void save(null)}>
                {t('webhookRemove')}
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={onClose} disabled={busy}>
              {tc('close')}
            </button>
            {alert.webhook && (
              <button type="button" className="btn btn-sm" data-testid="an-alert-webhook-test" disabled={busy || Boolean(url.trim())} onClick={() => void test()}>
                {t('webhookTest')}
              </button>
            )}
            <button type="submit" className="btn btn-sm btn-primary" data-testid="an-alert-webhook-save" disabled={busy || !url.trim()} aria-busy={busy}>
              {tc('save')}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}

/**
 * Historial de una alerta: los últimos 50 chequeos del cron, con el valor, si
 * disparó y a quién se avisó (en la app, por email y al webhook).
 */
function AlertHistoryDialog({ alert, onClose }: { alert: AlertDto | null; onClose: () => void }) {
  const t = useTranslations('analytics.alerts');
  const tc = useTranslations('analytics.common');
  const locale = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [checks, setChecks] = useState<AlertCheckDto[] | null>(null);
  const [error, setError] = useState(false);
  const openId = alert?.id ?? null;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (openId && !d.open) d.showModal();
    if (!openId && d.open) d.close();
    setChecks(null);
    setError(false);
    if (!openId) return;
    const ctrl = new AbortController();
    api<{ checks: AlertCheckDto[] }>(`/api/analytics/alerts/${encodeURIComponent(openId)}`, { signal: ctrl.signal })
      .then((r) => setChecks(r.checks ?? []))
      .catch(() => {
        if (!ctrl.signal.aborted) setError(true);
      });
    return () => ctrl.abort();
  }, [openId]);

  const hookKind = alert?.webhook ? t(`webhookKinds.${alert.webhook.kind}`) : t('webhookKinds.generic');

  return (
    <dialog
      ref={ref}
      className="ui-modal"
      aria-labelledby={`${id}-t`}
      data-testid="an-alert-history-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {alert && (
        <>
          <div className="ui-modal-head">
            <h2 className="ui-modal-title" id={`${id}-t`}>
              {t('historyTitle', { name: alert.name })}
            </h2>
          </div>
          <div className="ui-modal-body">
            <p className="an-note">{t('historyHelp')}</p>
            {error && (
              <p className="ui-error" role="alert">
                {tc('error')}
              </p>
            )}
            {checks === null && !error && <span className="ui-skeleton ui-skeleton-block" aria-busy="true" />}
            {checks?.length === 0 && (
              <p className="an-muted an-small" data-testid="an-alert-history-empty">
                {t('historyEmpty')}
              </p>
            )}
            {checks && checks.length > 0 && (
              <ol className="an-alert-checks" data-testid="an-alert-history-list">
                {checks.map((c) => (
                  <li key={c.id} data-testid="an-alert-check" data-outcome={c.outcome}>
                    <div className="an-alert-check-head">
                      <span className={`an-alert-state is-${c.outcome === 'fired' || c.outcome === 'firing' ? 'firing' : c.outcome === 'ok' ? 'ok' : c.outcome === 'error' ? 'error' : 'off'}`}>
                        {t(`outcomes.${c.outcome}`)}
                      </span>
                      <time className="an-muted an-small" dateTime={new Date(c.checkedAt).toISOString()}>
                        {fmtTime(c.checkedAt, locale)}
                      </time>
                    </div>
                    {c.value !== null && (
                      <p className="an-small an-flush">
                        {c.previous !== null
                          ? t('historyValuePrev', { value: alertValueLabel(alert.insightKind, c.value, locale), previous: alertValueLabel(alert.insightKind, c.previous, locale) })
                          : t('historyValue', { value: alertValueLabel(alert.insightKind, c.value, locale) })}
                      </p>
                    )}
                    {c.outcome === 'fired' && (
                      <p className="an-small an-muted an-flush" data-testid="an-alert-check-sent">
                        {[
                          t('historyNotified', { count: c.notified }),
                          ...(c.emailed > 0 ? [t('historyEmailed', { count: c.emailed })] : []),
                          ...(c.webhook ? [c.webhook === 'ok' ? t('historyHookOk', { kind: hookKind }) : t('historyHookFailed', { kind: hookKind, error: c.webhook })] : []),
                        ].join(' · ')}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
          <div className="ui-modal-foot">
            <button type="button" className="btn btn-sm" onClick={onClose} data-testid="an-alert-history-close">
              {tc('close')}
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}

/** Correlación de un embudo: qué eventos o propiedades acercan o alejan de convertir. */
export function CorrelationPanel({ projectId, funnel }: { projectId: string; funnel: FunnelQuery }) {
  const t = useTranslations('analytics.correlation');
  const tc = useTranslations('analytics.common');
  const locale = useLocale();
  const [source, setSource] = useState<'events' | 'properties'>('events');
  const [result, setResult] = useState<CorrelationResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(false);

  const run = async (src = source) => {
    setRunning(true);
    setError(false);
    try {
      const r = await api<{ result: CorrelationResult }>('/api/analytics/correlation', { body: { projectId, query: { kind: 'correlation', funnel, source: src } } });
      setResult(r.result);
    } catch {
      setError(true);
      setResult(null);
    } finally {
      setRunning(false);
    }
  };

  const rows = result ? [...result.positive, ...result.negative] : [];
  return (
    <section className="an-panel an-form" aria-label={t('title')} data-testid="an-correlation">
      <div className="an-row an-wrap an-between">
        <h2 className="an-h3 an-flush">{t('title')}</h2>
        <div className="an-row an-wrap">
          <select
            className="select"
            aria-label={t('source')}
            value={source}
            onChange={(e) => {
              const s = e.target.value as 'events' | 'properties';
              setSource(s);
              if (result) void run(s);
            }}
          >
            <option value="events">{t('sources.events')}</option>
            <option value="properties">{t('sources.properties')}</option>
          </select>
          <button type="button" className="btn btn-sm" disabled={running} onClick={() => void run()}>
            {running ? tc('loading') : t('run')}
          </button>
        </div>
      </div>
      <p className="an-note">{t('help')}</p>
      {error && (
        <p className="ui-error" role="alert">
          {tc('error')}
        </p>
      )}
      {result && (
        <p className="an-note">{t('compared', { converted: fmtNumber(result.convertedPeople, locale), dropped: fmtNumber(result.droppedPeople, locale) })}</p>
      )}
      {result && rows.length === 0 && <p className="an-muted">{t('nothing')}</p>}
      {result && rows.length > 0 && (
        <div className="table-wrap">
          <table className="table table-compact an-table">
            <thead>
              <tr>
                <th scope="col">{t('signal')}</th>
                <th scope="col" className="num">
                  {t('odds')}
                </th>
                <th scope="col" className="num">
                  {t('converted', { total: fmtNumber(result.convertedPeople, locale) })}
                </th>
                <th scope="col" className="num">
                  {t('dropped', { total: fmtNumber(result.droppedPeople, locale) })}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name}>
                  <td className="an-wrap-cell">
                    <span className={r.odds >= 1 ? 'an-delta is-up' : 'an-delta is-down'} aria-hidden="true">
                      {r.odds >= 1 ? '↑' : '↓'}
                    </span>{' '}
                    {r.name}
                    {!r.significant && <span className="an-muted an-small"> · {t('weak')}</span>}
                  </td>
                  <td className="num">{r.odds >= 1 ? `×${fmtNumber(r.odds, locale)}` : `÷${fmtNumber(1 / Math.max(r.odds, 0.001), locale)}`}</td>
                  <td className="num">{fmtNumber(r.converted, locale)}</td>
                  <td className="num">{fmtNumber(r.dropped, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {result?.truncated && <p className="an-note">{t('truncated')}</p>}
    </section>
  );
}
