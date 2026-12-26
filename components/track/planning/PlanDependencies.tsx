'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import KeyPicker from '@/components/track/KeyPicker';
import TrackIcon from '@/components/track/TrackIcon';
import type { PlanDependencies as Deps, PlanDependencyMilestone as Milestone, PlanDependencyRef } from '@/lib/track-plan-dependencies';
import type { PlanDependencyType } from '@/lib/track-planning-schema';
import type { PlanSummary } from '@/lib/track-plans';
import { projectPath } from '@/lib/track-routes';
import { api, fmtDay, PlanStatusIcon } from './shared';

/**
 * Dependencias del project (como Linear): los projects que lo bloquean y los
 * que bloquea, con aviso cuando las fechas no las respetan. Se suman con dos
 * buscadores ("Bloqueado por" y "Bloquea a") y se quitan con la ✕. El rombo
 * de cada una abre sus anclas: un milestone del que bloquea en lugar de su
 * final y uno del bloqueado en lugar de su inicio (Esc lo cierra).
 */
export default function PlanDependencies({ plan }: { plan: PlanSummary }) {
  const t = useTranslations('trackPlanning');
  const locale = useLocale();
  const [deps, setDeps] = useState<Deps | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [others, setOthers] = useState<PlanSummary[] | null>(null);
  /** La dependencia con el editor de anclas abierto (`tipo:id`). */
  const [openAnchor, setOpenAnchor] = useState<string | null>(null);
  const anchorBtns = useRef(new Map<string, HTMLButtonElement>());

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

  const change = async (
    method: 'POST' | 'PATCH' | 'DELETE',
    otherId: string,
    type: PlanDependencyType,
    anchors: { blockerMilestoneId?: string | null; blockedMilestoneId?: string | null } = {},
  ) => {
    setError(null);
    const res = await api<Deps & { error?: string }>(`/api/track/plans/${plan.id}/dependencies`, method, { otherId, type, ...anchors });
    if (!res.ok) {
      setError(res.data.error === 'exists' ? t('plan.depExists') : res.data.error === 'cycle' ? t('plan.depCycle') : t('common.saveError'));
      return;
    }
    if (method === 'DELETE' && openAnchor?.endsWith(`:${otherId}`)) setOpenAnchor(null);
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

  const msLabel = (m: Milestone) => (m.target_date ? t('plan.depMilestoneOption', { name: m.name, date: fmtDay(m.target_date, locale, true) }) : m.name);

  /** La fecha que importa del otro project: su milestone ancla o su final (si bloquea) o inicio (si es bloqueado). */
  const dateInfo = (d: PlanDependencyRef, type: PlanDependencyType) => {
    const ms = type === 'blocked_by' ? d.blocker_milestone : d.blocked_milestone;
    if (ms) return ms.target_date ? t('plan.depMilestoneOn', { name: ms.name, date: fmtDay(ms.target_date, locale, true) }) : null;
    if (type === 'blocked_by' && d.target_date) return t('plan.depEnds', { date: fmtDay(d.target_date, locale, true) });
    if (type === 'blocking' && d.start_date) return t('plan.depStarts', { date: fmtDay(d.start_date, locale, true) });
    return null;
  };

  /** Las dos puntas ancladas (como en Linear): un milestone del que bloquea en lugar de su final, uno del bloqueado en lugar de su inicio. */
  const anchorEditor = (d: PlanDependencyRef, type: PlanDependencyType) => {
    const own = deps?.milestones ?? [];
    const thisName = t('plan.depThisProject');
    const sides = [
      {
        key: 'blocker' as const,
        name: type === 'blocked_by' ? d.name : thisName,
        list: type === 'blocked_by' ? d.milestones : own,
        value: d.blocker_milestone?.id ?? '',
        whole: t('plan.depAnchorEnd'),
        label: 'plan.depAnchorBlocker' as const,
      },
      {
        key: 'blocked' as const,
        name: type === 'blocked_by' ? thisName : d.name,
        list: type === 'blocked_by' ? own : d.milestones,
        value: d.blocked_milestone?.id ?? '',
        whole: t('plan.depAnchorStart'),
        label: 'plan.depAnchorBlocked' as const,
      },
    ];
    return (
      <div
        className="tp-dep-anchors"
        id={`tp-dep-anchors-${type}-${d.id}`}
        data-testid="tp-dep-anchors"
      >
        {sides.map((s) => {
          const fieldId = `tp-dep-${s.key}-${type}-${d.id}`;
          return (
            <label key={s.key} className="tp-dep-anchor-field" htmlFor={fieldId}>
              <span className="tp-dep-anchor-label">{t(s.label, { name: s.name })}</span>
              <select
                id={fieldId}
                className="select"
                value={s.value}
                onChange={(e) => {
                  const v = e.target.value || null;
                  void change('PATCH', d.id, type, s.key === 'blocker' ? { blockerMilestoneId: v } : { blockedMilestoneId: v });
                }}
                data-testid={`tp-dep-anchor-${s.key}`}
              >
                <option value="">{s.whole}</option>
                {s.list.map((m) => (
                  <option key={m.id} value={m.id}>
                    {msLabel(m)}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
        {own.length + d.milestones.length === 0 && <p className="ui-help">{t('plan.depAnchorNoMilestones')}</p>}
      </div>
    );
  };

  const item = (d: PlanDependencyRef, type: PlanDependencyType) => {
    const open = openAnchor === `${type}:${d.id}`;
    const anchored = !!(d.blocker_milestone || d.blocked_milestone);
    const info = dateInfo(d, type);
    const anchorFrom = d.blocker_milestone?.name ?? t('plan.depAnchorEndShort');
    const anchorTo = d.blocked_milestone?.name ?? t('plan.depAnchorStartShort');
    return (
      <li
        key={d.id}
        className={`tp-dep${d.conflict ? ' is-conflict' : ''}${open ? ' is-open' : ''}${anchored ? ' is-anchored' : ''}`}
        data-testid="tp-dep"
        data-dep-type={type}
        data-conflict={d.conflict ? '1' : '0'}
        data-anchored={anchored ? '1' : '0'}
        onKeyDown={
          open
            ? (e) => {
                // Esc en el rombo o en los selectores cierra las anclas y deja el foco en el rombo.
                if (e.key !== 'Escape') return;
                e.stopPropagation();
                setOpenAnchor(null);
                anchorBtns.current.get(`${type}:${d.id}`)?.focus();
              }
            : undefined
        }
      >
        <span className="tp-row-icon" aria-hidden="true">
          {d.icon || <PlanStatusIcon status={d.status} />}
        </span>
        <Link href={projectPath(d.id)} className="tp-dep-name">
          {d.name}
        </Link>
        {anchored && (
          // Debajo del nombre: de qué punto del que bloquea a qué punto del bloqueado (el primero se corta si es largo).
          <span className="tp-dep-anchor" data-testid="tp-dep-anchor" title={`${anchorFrom} → ${anchorTo}`}>
            <TrackIcon name="milestone" size={12} />
            <span className="tp-dep-anchor-from">{anchorFrom}</span>
            <span className="tp-dep-anchor-arrow" aria-hidden="true">
              →
            </span>
            <span className="tp-dep-anchor-to">{anchorTo}</span>
          </span>
        )}
        {d.conflict ? (
          <span className="tp-dep-conflict" data-testid="tp-dep-conflict">
            <TrackIcon name="flag" size={12} />
            {anchored ? t('plan.depConflictAnchored') : t(type === 'blocked_by' ? 'plan.depConflictBlockedBy' : 'plan.depConflictBlocking')}
          </span>
        ) : info ? (
          <span className="tp-dep-date">{info}</span>
        ) : null}
        <span className="tp-dep-tools">
          <button
            type="button"
            ref={(el) => {
              if (el) anchorBtns.current.set(`${type}:${d.id}`, el);
              else anchorBtns.current.delete(`${type}:${d.id}`);
            }}
            className={`btn btn-sm btn-ghost btn-icon${anchored ? ' is-active' : ''}`}
            aria-label={t('plan.depAnchorButton', { name: d.name })}
            aria-expanded={open}
            aria-controls={open ? `tp-dep-anchors-${type}-${d.id}` : undefined}
            onClick={() => {
              setOpenAnchor(open ? null : `${type}:${d.id}`);
              // Milestones recién creados en cualquiera de los dos projects.
              if (!open) void load();
            }}
            data-testid="tp-dep-anchor-toggle"
          >
            <TrackIcon name="milestone" size={12} />
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost btn-icon"
            aria-label={t('plan.removeDependency', { name: d.name })}
            onClick={() => void change('DELETE', d.id, type)}
            data-testid="tp-dep-remove"
          >
            <TrackIcon name="close" size={12} />
          </button>
        </span>
        {open && anchorEditor(d, type)}
      </li>
    );
  };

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
