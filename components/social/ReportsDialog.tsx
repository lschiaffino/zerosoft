'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { api, useToast, type ApiError } from './shared';

type Frequency = 'weekly' | 'monthly';

interface ReportRow {
  id: string;
  frequency: Frequency;
  hour: number;
  weekday: number;
  monthday: number;
  timezone: string;
  recipients: Array<{ id: string; name: string }>;
  nextRunAt: string;
  lastSentAt: string | null;
  lastError: string | null;
  canEdit: boolean;
}

function browserTz(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * Social, analítica: el botón "Reportes por email" y su diálogo, como los
 * reportes programados de Hootsuite. Lista los envíos que la persona ve
 * (cuándo, a quién, el próximo) y arma uno nuevo, semanal o mensual, a la
 * hora elegida en la zona de quien lo programa. Un admin de Social elige
 * entre las personas que usan Social; el resto lo programa para sí. "Ver el
 * email" abre el email de hoy con las cuentas de quien mira, sin mandarlo.
 */
export default function ReportsButton() {
  const t = useTranslations('social.analytics.reports');
  const [open, setOpen] = useState(false);
  const [toast, showToast] = useToast();
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    // El foco vuelve al botón que lo abrió (Esc, Cerrar o clic afuera).
    requestAnimationFrame(() => button.current?.focus());
  }, []);
  return (
    <>
      <button ref={button} type="button" className="btn btn-sm btn-ghost" data-testid="sc-reports-open" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {t('button')}
      </button>
      {open && <ReportsDialog onClose={close} onDone={showToast} />}
      {toast}
    </>
  );
}

function ReportsDialog({ onClose, onDone }: { onClose: () => void; onDone: (msg: string) => void }) {
  const t = useTranslations('social.analytics.reports');
  const locale = useLocale();
  const tz = useMemo(browserTz, []);
  const ref = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [eligible, setEligible] = useState<Array<{ id: string; name: string }>>([]);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [frequency, setFrequency] = useState<Frequency>('weekly');
  const [weekday, setWeekday] = useState(1);
  const [monthday, setMonthday] = useState(1);
  const [hour, setHour] = useState(8);
  const [recipients, setRecipients] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // El envío que se está cambiando (el formulario pasa de "nuevo" a "editar"), o null.
  const [editing, setEditing] = useState<ReportRow | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  const onlySelf = state === 'ready' && eligible.every((p) => p.id === selfId);

  const load = useCallback(async () => {
    setState('loading');
    try {
      const data = await api<{ rows: ReportRow[]; eligible: Array<{ id: string; name: string }>; self: string }>('/reports');
      setRows(data.rows);
      setEligible(data.eligible);
      setSelfId(data.self);
      // Para sí queda elegido de entrada: es el caso más común (y el único para quien no es admin).
      setRecipients(new Set(data.eligible.filter((p) => p.id === data.self).map((p) => p.id)));
      setState('ready');
    } catch {
      setState('error');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const timeFmt = useMemo(() => new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }), [locale]);
  const dayFmt = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }), [locale]);
  const whenFmt = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }), [locale]);
  const time = (h: number) => timeFmt.format(new Date(Date.UTC(2023, 0, 1, h)));
  // El 1 de enero de 2023 fue domingo (0).
  const dayName = (d: number) => dayFmt.format(new Date(Date.UTC(2023, 0, 1 + d)));
  const whenOf = (r: Pick<ReportRow, 'frequency' | 'hour' | 'weekday' | 'monthday'>) =>
    r.frequency === 'weekly' ? t('when.weekly', { day: dayName(r.weekday), time: time(r.hour) }) : t('when.monthly', { day: r.monthday, time: time(r.hour) });
  const dateOf = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : whenFmt.format(d);
  };

  // Al editar se mantiene su zona: la hora elegida sigue siendo la de quien lo programó.
  const formTz = editing?.timezone ?? tz;
  const canSubmit = state === 'ready' && recipients.size > 0 && !busy;
  const previewHref = `/api/social/reports/preview?${new URLSearchParams({ frequency, tz: formTz, locale })}`;

  function resetForm() {
    setEditing(null);
    setFrequency('weekly');
    setWeekday(1);
    setMonthday(1);
    setHour(8);
    setError(null);
    setRecipients(new Set(eligible.filter((p) => p.id === selfId).map((p) => p.id)));
  }

  function startEdit(r: ReportRow) {
    setError(null);
    setEditing(r);
    setFrequency(r.frequency);
    setWeekday(r.weekday);
    setMonthday(r.monthday);
    setHour(r.hour);
    // Solo quien hoy puede recibirlo: el resto no está en la lista y el servidor lo rechazaría.
    const allowed = new Set(eligible.map((p) => p.id));
    setRecipients(new Set(r.recipients.map((p) => p.id).filter((id) => allowed.has(id))));
  }

  const errorText = (err: unknown) => {
    const code = (err as ApiError)?.code ?? '';
    if (code === 'recipient_not_allowed' || code === 'too_many') return t(`errors.${code}`);
    if (code === 'rate_limited' || code === 'http_429') return t('errors.rate');
    return t('errors.generic');
  };

  async function submit() {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    const json = { frequency, hour, weekday, monthday, timezone: formTz, recipients: [...recipients] };
    try {
      const row = editing
        ? await api<ReportRow>(`/reports?id=${encodeURIComponent(editing.id)}`, { method: 'PATCH', json })
        : await api<ReportRow>('/reports', { method: 'POST', json });
      setRows((prev) => (editing ? prev.map((r) => (r.id === row.id ? row : r)) : [...prev, row]));
      resetForm();
      onDone(t(editing ? 'saved' : 'created'));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function stop(id: string) {
    setError(null);
    try {
      await api(`/reports?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      setRows((prev) => prev.filter((r) => r.id !== id));
      if (editing?.id === id) resetForm();
      onDone(t('stopped'));
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <dialog
      ref={ref}
      className="ui-modal sc-rep"
      aria-labelledby="sc-rep-title"
      data-testid="sc-reports"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ui-modal-head">
        <h2 className="ui-modal-title" id="sc-rep-title">
          {t('title')}
        </h2>
      </div>
      <div className="ui-modal-body sc-rep-body">
        <p className="sc-rep-muted">{t('intro')}</p>
        {state === 'loading' && (
          <p className="sc-rep-muted" role="status" aria-live="polite" data-testid="sc-reports-loading">
            {t('loading')}
          </p>
        )}
        {state === 'error' && (
          <p className="form-error" role="alert">
            {t('loadError')}
          </p>
        )}
        {state === 'ready' && (
          <section className="sc-rep-section" aria-labelledby="sc-rep-scheduled">
            <h3 className="label" id="sc-rep-scheduled">
              {t('scheduled')}
            </h3>
            {rows.length ? (
              <ul className="sc-rep-list" data-testid="sc-reports-list">
                {rows.map((r) => {
                  const when = whenOf(r);
                  return (
                    <li key={r.id} className="sc-rep-row" data-testid="sc-reports-row" aria-current={editing?.id === r.id ? 'true' : undefined}>
                      <span className="sc-rep-text">
                        <span className="sc-rep-when">{when}</span>
                        <span className="sc-rep-muted">{t('to', { names: r.recipients.map((p) => p.name).join(', ') })}</span>
                        <span className="sc-rep-muted">{t('next', { when: dateOf(r.nextRunAt) })}</span>
                        {r.lastError && <span className="sc-rep-warn">{t('failed')}</span>}
                      </span>
                      {r.canEdit && (
                        <span className="sc-rep-acts">
                          <button type="button" className="btn btn-sm" data-testid="sc-reports-edit" aria-label={t('editFor', { when })} aria-pressed={editing?.id === r.id} onClick={() => startEdit(r)}>
                            {t('edit')}
                          </button>
                          <button type="button" className="btn btn-sm" data-testid="sc-reports-stop" aria-label={t('stopFor', { when })} onClick={() => void stop(r.id)}>
                            {t('stop')}
                          </button>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="sc-rep-muted" data-testid="sc-reports-empty">
                {t('none')}
              </p>
            )}
          </section>
        )}
        {state === 'ready' && (
          <form
            id="sc-rep-form"
            className="sc-rep-section sc-rep-new"
            aria-labelledby="sc-rep-new"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div className="sc-rep-head">
              <h3 className="label" id="sc-rep-new">
                {editing ? t('editing') : t('new')}
              </h3>
              {editing && (
                <button type="button" className="btn btn-sm btn-ghost" data-testid="sc-reports-cancel" onClick={resetForm}>
                  {t('cancelEdit')}
                </button>
              )}
            </div>
            <div className="sc-rep-grid">
              <label className="ui-field">
                <span className="label">{t('frequency')}</span>
                <select className="select" data-testid="sc-reports-frequency" value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
                  {(['weekly', 'monthly'] as const).map((f) => (
                    <option key={f} value={f}>
                      {t(`freq.${f}`)}
                    </option>
                  ))}
                </select>
              </label>
              {frequency === 'weekly' ? (
                <label className="ui-field">
                  <span className="label">{t('weekday')}</span>
                  <select className="select" data-testid="sc-reports-weekday" value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
                    {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                      <option key={d} value={d}>
                        {dayName(d)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="ui-field">
                  <span className="label">{t('monthday')}</span>
                  <select className="select" data-testid="sc-reports-monthday" value={monthday} onChange={(e) => setMonthday(Number(e.target.value))}>
                    {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="ui-field">
                <span className="label">{t('hour')}</span>
                <select className="select" data-testid="sc-reports-hour" value={hour} onChange={(e) => setHour(Number(e.target.value))}>
                  {Array.from({ length: 24 }, (_, i) => i).map((h) => (
                    <option key={h} value={h}>
                      {time(h)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="ui-help">
              {t(`covers.${frequency}`)} {t('tz', { tz: formTz })}
            </p>
            <fieldset className="sc-rep-choice">
              <legend className="label">{t('recipients')}</legend>
              {eligible.length ? (
                <ul className="sc-rep-people" data-testid="sc-reports-recipients">
                  {eligible.map((p) => (
                    <li key={p.id}>
                      <label className="sc-rep-person">
                        <input
                          type="checkbox"
                          value={p.id}
                          checked={recipients.has(p.id)}
                          disabled={onlySelf}
                          onChange={(e) => {
                            const on = e.target.checked;
                            setRecipients((prev) => {
                              const next = new Set(prev);
                              if (on) next.add(p.id);
                              else next.delete(p.id);
                              return next;
                            });
                          }}
                        />
                        <span>{p.name}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="sc-rep-muted">{t('noRecipients')}</p>
              )}
              <p className="ui-help">{onlySelf ? t('onlyYou') : t('recipientsHint')}</p>
            </fieldset>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
          </form>
        )}
      </div>
      <div className="ui-modal-foot sc-rep-foot">
        {state === 'ready' && (
          <a className="btn btn-sm btn-ghost sc-rep-preview" href={previewHref} target="_blank" rel="noopener" data-testid="sc-reports-preview">
            {t('preview')}
          </a>
        )}
        <button type="button" className="btn btn-sm" data-testid="sc-reports-close" onClick={onClose}>
          {t('close')}
        </button>
        <button type="submit" form="sc-rep-form" className="btn btn-sm btn-primary" data-testid="sc-reports-submit" disabled={!canSubmit}>
          {editing ? t('save') : t('create')}
        </button>
      </div>
    </dialog>
  );
}
