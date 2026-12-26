'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { ApiError, api, notifyChanged } from './client';

export interface InsightDashboardRef {
  id: string;
  name: string;
  insightIds: string[];
}

/**
 * En qué tableros está un insight: una casilla por tablero del proyecto para
 * ponerlo o sacarlo, búsqueda por nombre y crear un tablero nuevo con el
 * insight adentro (el "Add to dashboard" de PostHog). Cada cambio se guarda al
 * momento sobre la lista actual del tablero.
 */
export function InsightDashboardsDialog({
  open,
  onClose,
  projectId,
  insightId,
  dashboards,
  onChange,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
  insightId: string;
  dashboards: InsightDashboardRef[];
  onChange: (next: InsightDashboardRef[]) => void;
}) {
  const t = useTranslations('analytics.editor.dashboards');
  const tc = useTranslations('analytics.common');
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState('');

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setQ('');
      setError(null);
      setNewName('');
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? dashboards.filter((d) => d.name.toLowerCase().includes(needle)) : dashboards;
  }, [dashboards, q]);

  const errorText = (err: unknown) => (err instanceof ApiError && t.has(`errors.${err.code}`) ? t(`errors.${err.code}`) : tc('error'));

  // Optimista: la casilla cambia al momento y vuelve atrás si el servidor dice que no.
  const toggle = async (d: InsightDashboardRef, on: boolean) => {
    const before = dashboards;
    const optimistic = on ? [...d.insightIds.filter((x) => x !== insightId), insightId] : d.insightIds.filter((x) => x !== insightId);
    onChange(before.map((x) => (x.id === d.id ? { ...x, insightIds: optimistic } : x)));
    setBusy(d.id);
    setError(null);
    try {
      const r = await api<{ dashboard: InsightDashboardRef }>(`/api/analytics/dashboards/${encodeURIComponent(d.id)}`, { method: 'PATCH', body: { insight: { id: insightId, on } } });
      onChange(before.map((x) => (x.id === d.id ? { ...x, insightIds: r.dashboard.insightIds } : x)));
      notifyChanged();
    } catch (err) {
      onChange(before);
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const create = async () => {
    const name = newName.trim();
    if (!name) return;
    setBusy('new');
    setError(null);
    try {
      const { dashboard } = await api<{ dashboard: InsightDashboardRef }>('/api/analytics/dashboards', { body: { projectId, name } });
      const r = await api<{ dashboard: InsightDashboardRef }>(`/api/analytics/dashboards/${encodeURIComponent(dashboard.id)}`, { method: 'PATCH', body: { insight: { id: insightId, on: true } } });
      const next = [...dashboards, { id: dashboard.id, name: dashboard.name, insightIds: r.dashboard.insightIds }].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
      onChange(next);
      setNewName('');
      notifyChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <dialog
      ref={ref}
      className="ui-modal an-dash-picker"
      aria-labelledby={`${id}-t`}
      data-testid="an-insight-dashboards-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {open && (
        <>
          <div className="ui-modal-head">
            <h2 className="ui-modal-title" id={`${id}-t`}>
              {t('title')}
            </h2>
          </div>
          <div className="ui-modal-body ui-fields">
            <p className="an-muted an-small">{t('body')}</p>
            {dashboards.length > 5 && (
              <input
                className="input"
                type="search"
                placeholder={t('search')}
                aria-label={t('search')}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                data-testid="an-insight-dashboards-search"
              />
            )}
            {dashboards.length === 0 ? (
              <p className="an-muted" data-testid="an-insight-dashboards-empty">
                {t('empty')}
              </p>
            ) : shown.length === 0 ? (
              <p className="an-muted">{t('noMatch')}</p>
            ) : (
              <ul className="an-dash-picker-list" role="list" aria-label={t('title')}>
                {shown.map((d) => {
                  const on = d.insightIds.includes(insightId);
                  return (
                    <li key={d.id} className="an-dash-picker-row">
                      <label className="ui-check">
                        <input
                          type="checkbox"
                          checked={on}
                          disabled={busy !== null}
                          aria-busy={busy === d.id}
                          onChange={(e) => void toggle(d, e.target.checked)}
                          data-testid="an-insight-dashboard-toggle"
                          data-dashboard-id={d.id}
                        />{' '}
                        <span className="an-ellipsis" title={d.name}>{d.name}</span>
                      </label>
                      <span className="an-muted an-small an-nowrap">{t('count', { count: d.insightIds.length })}</span>
                    </li>
                  );
                })}
              </ul>
            )}
            <form
              className="an-dash-picker-new"
              onSubmit={(e) => {
                e.preventDefault();
                void create();
              }}
            >
              <label className="ui-field">
                <span className="label">{t('newLabel')}</span>
                <input
                  className="input"
                  value={newName}
                  maxLength={200}
                  placeholder={t('newPlaceholder')}
                  onChange={(e) => setNewName(e.target.value)}
                  data-testid="an-insight-dashboards-new-name"
                />
              </label>
              <button type="submit" className="btn btn-sm" disabled={!newName.trim() || busy !== null} aria-busy={busy === 'new'} data-testid="an-insight-dashboards-create">
                {t('create')}
              </button>
            </form>
            {error && (
              <p className="ui-error" role="alert">
                {error}
              </p>
            )}
          </div>
          <div className="ui-modal-foot">
            <button type="button" className="btn btn-sm btn-primary" onClick={onClose} disabled={busy !== null}>
              {t('done')}
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}

/** Los tableros donde está el insight, como links, debajo del resultado. */
export function InsightDashboardLinks({ insightId, dashboards }: { insightId: string; dashboards: InsightDashboardRef[] }) {
  const t = useTranslations('analytics.editor.dashboards');
  const on = dashboards.filter((d) => d.insightIds.includes(insightId));
  if (!on.length) return <span data-testid="an-insight-dashboards-none">{t('onNone')}</span>;
  return (
    <span data-testid="an-insight-dashboards-on">
      {t('onLabel')}{' '}
      {on.map((d, i) => (
        <span key={d.id}>
          {i > 0 && ', '}
          <Link href={`/app/pulse/dashboards/${encodeURIComponent(d.id)}`} className="an-link" data-testid="an-insight-dashboard-link" data-dashboard-id={d.id}>
            {d.name}
          </Link>
        </span>
      ))}
    </span>
  );
}
