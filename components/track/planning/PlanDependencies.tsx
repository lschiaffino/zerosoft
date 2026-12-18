'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import KeyPicker from '@/components/track/KeyPicker';
import TrackIcon from '@/components/track/TrackIcon';
import type { PlanDependencies as Deps, PlanDependencyRef } from '@/lib/track-plan-dependencies';
import type { PlanDependencyType } from '@/lib/track-planning-schema';
import type { PlanSummary } from '@/lib/track-plans';
import { projectPath } from '@/lib/track-routes';
import { api, fmtDay, PlanStatusIcon } from './shared';

/**
 * Dependencias del project (como Linear): los projects que lo bloquean y los
 * que bloquea, con aviso cuando las fechas no las respetan. Se suman con dos
 * buscadores ("Bloqueado por" y "Bloquea a") y se quitan con la ✕.
 */
export default function PlanDependencies({ plan }: { plan: PlanSummary }) {
  const t = useTranslations('trackPlanning');
  const locale = useLocale();
  const [deps, setDeps] = useState<Deps | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [others, setOthers] = useState<PlanSummary[] | null>(null);

  const load = useCallback(async () => {
    const res = await api<Deps>(`/api/track/plans/${plan.id}/dependencies`);
    setFailed(!res.ok);
    if (res.ok) setDeps(res.data);
  }, [plan.id]);

  // Las fechas del project cambian los avisos de conflicto: se vuelve a pedir al moverlas.
  useEffect(() => {
    void load();
  }, [load, plan.start_date, plan.target_date]);

  // Búsqueda en el servidor (un workspace puede tener cientos de projects): lo tipeado, con una pausa corta.
  const seq = useRef(0);
  const timer = useRef<number | null>(null);
  const search = useCallback((q: string) => {
    if (timer.current) window.clearTimeout(timer.current);
    const n = ++seq.current;
    timer.current = window.setTimeout(
      async () => {
        const res = await api<{ rows: PlanSummary[] }>(`/api/track/plans${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`);
        if (n === seq.current) setOthers(res.ok ? res.data.rows : []);
      },
      q ? 150 : 0,
    );
  }, []);
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );

  const linked = new Set([...(deps?.blockedBy ?? []), ...(deps?.blocking ?? [])].map((d) => d.id));
  const options = (others ?? [])
    .filter((p) => p.id !== plan.id && !linked.has(p.id))
    .map((p) => ({ value: p.id, label: p.name, icon: p.icon ? <span aria-hidden="true">{p.icon}</span> : <PlanStatusIcon status={p.status} /> }));

  const change = async (method: 'POST' | 'DELETE', otherId: string, type: PlanDependencyType) => {
    setError(null);
    const res = await api<Deps & { error?: string }>(`/api/track/plans/${plan.id}/dependencies`, method, { otherId, type });
    if (!res.ok) {
      setError(res.data.error === 'exists' ? t('plan.depExists') : res.data.error === 'cycle' ? t('plan.depCycle') : t('common.saveError'));
      return;
    }
    setDeps(res.data);
  };

  const picker = (type: PlanDependencyType) => (
    <KeyPicker
      ariaLabel={t(type === 'blocked_by' ? 'plan.addBlockedByLabel' : 'plan.addBlockingLabel')}
      placeholder={t('plan.depSearch')}
      className="btn btn-sm btn-ghost"
      testId={`tp-dep-add-${type}`}
      options={options}
      emptyLabel={others === null ? t('plan.depLoading') : t('plan.depNoProjects')}
      onQueryChange={search}
      onSelect={(id) => void change('POST', id, type)}
      trigger={
        <>
          <TrackIcon name="plus" size={12} /> {t(type === 'blocked_by' ? 'plan.blockedBy' : 'plan.blocking')}
        </>
      }
    />
  );

  const item = (d: PlanDependencyRef, type: PlanDependencyType) => (
    <li key={d.id} className={`tp-dep${d.conflict ? ' is-conflict' : ''}`} data-testid="tp-dep" data-dep-type={type} data-conflict={d.conflict ? '1' : '0'}>
      <span className="tp-row-icon" aria-hidden="true">
        {d.icon || <PlanStatusIcon status={d.status} />}
      </span>
      <Link href={projectPath(d.id)} className="tp-dep-name">
        {d.name}
      </Link>
      {d.conflict ? (
        <span className="tp-dep-conflict" data-testid="tp-dep-conflict">
          <TrackIcon name="flag" size={12} />
          {t(type === 'blocked_by' ? 'plan.depConflictBlockedBy' : 'plan.depConflictBlocking')}
        </span>
      ) : type === 'blocked_by' && d.target_date ? (
        <span className="tp-dep-date">{t('plan.depEnds', { date: fmtDay(d.target_date, locale, true) })}</span>
      ) : type === 'blocking' && d.start_date ? (
        <span className="tp-dep-date">{t('plan.depStarts', { date: fmtDay(d.start_date, locale, true) })}</span>
      ) : null}
      <button
        type="button"
        className="btn btn-sm btn-ghost btn-icon"
        aria-label={t('plan.removeDependency', { name: d.name })}
        onClick={() => void change('DELETE', d.id, type)}
        data-testid="tp-dep-remove"
      >
        <TrackIcon name="close" size={12} />
      </button>
    </li>
  );

  const group = (type: PlanDependencyType, rows: PlanDependencyRef[]) =>
    rows.length > 0 && (
      <div className="tp-dep-group">
        <h4 className="tp-dep-label" id={`tp-dep-${type}`}>
          {t(type === 'blocked_by' ? 'plan.blockedBy' : 'plan.blocking')}
        </h4>
        <ul className="tp-deps" role="list" aria-labelledby={`tp-dep-${type}`} data-testid={`tp-deps-${type}`}>
          {rows.map((d) => item(d, type))}
        </ul>
      </div>
    );

  return (
    <section className="tp-card" aria-labelledby="tp-deps-h" data-testid="tp-dependencies">
      <div className="tp-card-head">
        <h3 id="tp-deps-h" className="tp-card-title">
          {t('plan.dependencies')}
        </h3>
        <div className="tp-dep-actions">
          {picker('blocked_by')}
          {picker('blocking')}
        </div>
      </div>
      {deps === null && !failed ? (
        <span className="ui-skeleton ui-skeleton-text" />
      ) : failed ? (
        <p className="ui-error" role="alert">
          {t('common.loadError')}{' '}
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => void load()}>
            {t('common.retry')}
          </button>
        </p>
      ) : deps && deps.blockedBy.length + deps.blocking.length === 0 ? (
        <p className="ui-help">{t('plan.depsEmpty')}</p>
      ) : (
        deps && (
          <>
            {group('blocked_by', deps.blockedBy)}
            {group('blocking', deps.blocking)}
          </>
        )
      )}
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
