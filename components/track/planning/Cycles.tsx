'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Link, useRouter } from '@/i18n/navigation';
import Icon from '@/components/app/icons';
import KeyPicker from '@/components/track/KeyPicker';
import TrackIcon from '@/components/track/TrackIcon';
import { isTypingTarget } from '@/components/track/trackCommands';
import { addDays, daysBetween } from '@/lib/track-tasks';
import EmptyState from '@/components/ui/EmptyState';
import type { CycleListItem, CycleMetricsResult } from '@/lib/track-cycle-metrics';
import { api, fmtDay, LoadingRows, ProgressBar } from './shared';
import { LineChart } from './charts';
import { TEAMS_PATH, teamPath } from '@/lib/track-routes';
import { fetchAllTrackTeams } from '@/components/track/fetchAllTeams';
import TrackIssueList from '@/components/track/TrackIssueList';
import { TRACK_ISSUES_CHANGED } from '@/components/track/trackEvents';
import type { IssueGroupBy } from '@/lib/track-views';
import { cycleListSignature } from '@/lib/track-cycle-view';
import type { TrackIssueWithStatus } from '@/lib/track-data';
import FavoriteStar from './FavoriteStar';

const localToday = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** Cycles de todos los equipos: en curso, próximos y pasados, con avance. */
export function CyclesIndex() {
  const t = useTranslations('trackPlanning');
  const locale = useLocale();
  const router = useRouter();
  // ?team=MOB (o el id): los cycles de un team (sidebar › team › Cycles), como Linear.
  const team = useSearchParams().get('team');
  const [allRows, setRows] = useState<CycleListItem[] | null>(null);
  const [teams, setTeams] = useState<Array<{ id: string; name: string; slug: string }>>([]);
  const teamMatch = (r: { project_id: string; project_slug?: string }) => r.project_id === team || (r.project_slug ?? '').toLowerCase() === (team ?? '').toLowerCase();
  const rows = allRows && team ? allRows.filter(teamMatch) : allRows;
  const currentTeam = team ? (teams.find((x) => x.id === team || x.slug.toLowerCase() === team.toLowerCase()) ?? null) : null;
  const [createError, setCreateError] = useState<string | null>(null);
  useEffect(() => {
    void fetchAllTrackTeams<{ id: string; name: string; slug: string; status: string }>().then((rows) => {
      if (rows) setTeams(rows.filter((p) => p.status === 'active'));
    });
  }, []);
  // "New cycle" (como Linear): arranca el día después del último cycle del team y dura dos semanas.
  const createCycle = async (teamId: string) => {
    setCreateError(null);
    const own = (allRows ?? []).filter((r) => r.project_id === teamId).sort((a, b) => b.end_at.localeCompare(a.end_at));
    const today = localToday();
    const lastEnd = own[0]?.end_at.slice(0, 10);
    const start = lastEnd && lastEnd >= today ? addDays(lastEnd, 1) : today;
    const end = addDays(start, 13);
    const res = await api<{ id: string; error?: string }>(`/api/track/projects/${teamId}/cycles`, 'POST', {
      name: t('cycles.newName', { n: own.length + 1 }),
      startAt: start,
      endAt: end,
    });
    if (!res.ok) {
      setCreateError(res.data.error === 'cycle_overlap' ? t('cycles.overlap') : t('common.saveError'));
      return;
    }
    router.push(`/app/track/cycles/${res.data.id}`);
  };
  // J/K recorren los cycles y Enter abre (como las listas de Linear).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (document.querySelector('.cmdk, [role="menu"], [role="listbox"], dialog[open]')) return;
      if (e.key !== 'j' && e.key !== 'k') return;
      const links = [...document.querySelectorAll<HTMLAnchorElement>('[data-testid="tp-cycles"] .tp-row-link')];
      if (!links.length) return;
      e.preventDefault();
      const cur = links.indexOf(document.activeElement as HTMLAnchorElement);
      const next = cur < 0 ? 0 : Math.max(0, Math.min(links.length - 1, cur + (e.key === 'j' ? 1 : -1)));
      links[next].focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const res = await api<{ rows: CycleListItem[] }>(`/api/track/cycles?today=${localToday()}`);
    setFailed(!res.ok);
    setRows(res.ok ? res.data.rows : []);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const newCycle = currentTeam ? (
    <button type="button" className="btn btn-sm" onClick={() => void createCycle(currentTeam.id)} data-testid="tp-new-cycle">
      <TrackIcon name="plus" size={12} /> {t('cycles.new')}
    </button>
  ) : teams.length > 0 ? (
    <KeyPicker
      ariaLabel={t('cycles.new')}
      className="btn btn-sm"
      testId="tp-new-cycle"
      placeholder={t('cycles.pickTeam')}
      options={teams.map((x) => ({
        value: x.id,
        label: x.name,
        meta: x.slug.toUpperCase(),
      }))}
      onSelect={(id) => void createCycle(id)}
      trigger={
        <>
          <TrackIcon name="plus" size={12} /> {t('cycles.new')}
        </>
      }
    />
  ) : null;
  const toolbar = (
    <div className="tp-toolbar tp-cycles-toolbar">
      {currentTeam && <span className="tp-cycles-team">{currentTeam.name}</span>}
      <span className="tp-toolbar-spacer" />
      {newCycle}
      {createError && (
        <p className="ui-error" role="alert">
          {createError}
        </p>
      )}
    </div>
  );

  if (rows === null) return <LoadingRows />;
  if (failed)
    return (
      <EmptyState
        quiet
        title={t('common.loadError')}
        action={
          <button type="button" className="btn btn-primary" onClick={() => void load()}>
            {t('common.retry')}
          </button>
        }
      />
    );
  if (!rows.length)
    return (
      <>
        {toolbar}
        <EmptyState title={t('cycles.emptyTitle')} body={t('cycles.emptyBody')} action={currentTeam ? undefined : { label: t('cycles.goTeams'), href: TEAMS_PATH }} />
      </>
    );
  const sections = (['active', 'upcoming', 'past'] as const).map((s) => ({
    key: s,
    rows: rows.filter((r) => r.state === s).sort((a, b) => (s === 'upcoming' ? a.start_at.localeCompare(b.start_at) : b.start_at.localeCompare(a.start_at))),
  }));
  return (
    <>
      {toolbar}
      <div className="tp-list tp-cycles-list" data-testid="tp-cycles">
        {sections
          .filter((s) => s.rows.length)
          .map((s) => (
            <section key={s.key} className="tp-group" aria-label={t(`cycles.${s.key}`)}>
              <h2 className="tp-group-head">
                <span>{t(`cycles.${s.key}`)}</span>
                <span className="tp-group-count">{s.rows.length}</span>
              </h2>
              <ul className="tp-rows" role="list">
                {s.rows.map((c) => (
                  <li key={c.id} className="tp-row" data-testid="tp-cycle-row">
                    <Link href={`/app/track/cycles/${c.id}`} className="tp-row-link">
                      <span className="tp-row-icon" aria-hidden="true">
                        {c.project_icon ?? ''}
                      </span>
                      <span className="tp-row-name" data-testid="tp-cycle-row-name">
                        {c.name}
                      </span>
                      <span className="tp-row-summary">{c.project_name}</span>
                    </Link>
                    <span className="tp-row-cell tp-row-date tp-row-wide" data-testid="tp-cycle-row-date">
                      {fmtDay(c.start_at, locale)} – {fmtDay(c.end_at, locale)}
                    </span>
                    <span className="tp-row-cell tp-row-lead">{t('cycles.doneOf', { done: c.done, total: c.total })}</span>
                    <span className="tp-row-cell tp-row-progress">
                      <ProgressBar percent={c.total ? (c.done / c.total) * 100 : 0} />
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
      </div>
    </>
  );
}

type MetricsResponse = CycleMetricsResult & {
  project: { id: string; name: string; icon: string | null };
};

const CYCLE_GROUPS: readonly IssueGroupBy[] = ['none', 'status', 'assignee', 'priority', 'plan', 'label', 'release'];
// Como la lista del team: por estado y en orden Manual; sin la propiedad Cycle, que acá es siempre la misma.
const CYCLE_LIST_DEFAULTS = { group: 'status' as const, sort: 'manual' as const, props: ['id', 'priority', 'labels', 'due', 'assignee'] as Array<'id' | 'priority' | 'labels' | 'due' | 'assignee'> };
type CycleTab = 'issues' | 'progress';
/** El panel de avance al lado de la lista (pantallas anchas): se recuerda abierto o cerrado en el navegador. */
const PANEL_KEY = 'track:cycle:panel';

/**
 * Un cycle (como en Linear): la vista de trabajo. Arriba el nombre, las fechas y el avance; debajo, los issues
 * del cycle con la lista de siempre (filtros, display, tablero, teclado, alta con el cycle puesto) y, en la
 * pestaña Progress, el burn-up, el alcance, lo que tiene cada persona y los cycles anteriores.
 */
export function CycleDetail({ cycleId, userId, canDelete = false }: { cycleId: string; userId: string; canDelete?: boolean }) {
  const t = useTranslations('trackPlanning');
  const locale = useLocale();
  const [data, setData] = useState<MetricsResponse | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'missing' | 'error'>('loading');
  const [tab, setTab] = useState<CycleTab>(useSearchParams().get('tab') === 'progress' ? 'progress' : 'issues');
  // Cantidad de la pestaña Issues: la da la lista; en Progress la lista no está y se queda con la última.
  const [count, setCount] = useState(0);
  const tabRef = useRef(tab);
  tabRef.current = tab;
  // Panel de avance al lado de la lista, como el de Linear: abierto salvo que la persona lo haya cerrado.
  const [panel, setPanel] = useState(true);
  useEffect(() => {
    try {
      if (window.localStorage.getItem(PANEL_KEY) === '0') setPanel(false);
    } catch {
      // Sin almacenamiento (modo privado): queda abierto.
    }
  }, []);
  const togglePanel = () =>
    setPanel((open) => {
      try {
        window.localStorage.setItem(PANEL_KEY, open ? '0' : '1');
      } catch {
        // Sin almacenamiento: vale para esta visita.
      }
      return !open;
    });
  const onCount = useCallback((n: number) => {
    if (tabRef.current === 'issues') setCount(n);
  }, []);
  const today = localToday();
  const load = useCallback(async () => {
    const res = await api<MetricsResponse>(`/api/track/cycles/${cycleId}/metrics?today=${localToday()}`);
    if (res.status === 404) return setState('missing');
    // Un refresco que falla deja lo que ya se veía.
    if (!res.ok) return setState((prev) => (prev === 'ok' ? 'ok' : 'error'));
    setData(res.data);
    setState('ok');
  }, [cycleId]);
  useEffect(() => {
    void load();
  }, [load]);
  // Los números de arriba siguen a la lista: un cambio (propio o de otra persona) los vuelve a pedir, una vez por ráfaga.
  const timer = useRef(0);
  const refresh = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void load(), 1200);
  }, [load]);
  useEffect(() => {
    window.addEventListener(TRACK_ISSUES_CHANGED, refresh);
    return () => {
      window.removeEventListener(TRACK_ISSUES_CHANGED, refresh);
      window.clearTimeout(timer.current);
    };
  }, [refresh]);
  // Lo que cambia el avance en la lista (alta, estado, estimación, asignado): la primera carga no cuenta.
  const signature = useRef<string | null>(null);
  const onIssuesChange = useCallback(
    (issues: TrackIssueWithStatus[]) => {
      const next = cycleListSignature(issues);
      const prev = signature.current;
      signature.current = next;
      if (prev !== null && prev !== next) refresh();
    },
    [refresh],
  );
  // La pestaña queda en la URL (un link a Progress abre Progress) sin volver a pedir la página.
  const selectTab = (next: CycleTab) => {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === 'progress') url.searchParams.set('tab', 'progress');
    else url.searchParams.delete('tab');
    window.history.replaceState(window.history.state, '', url);
    if (next === 'progress') void load();
  };
  const teamId = data?.project.id;
  const scope = useMemo(() => (teamId ? { projectId: teamId, cycleId } : null), [teamId, cycleId]);
  const createTeamIds = useMemo(() => (teamId ? [teamId] : []), [teamId]);
  const createDefaults = useMemo(() => ({ cycleId }), [cycleId]);
  const teamCycleList = data?.cycles;
  const teamCycles = useMemo(() => (teamId && teamCycleList ? { projectId: teamId, cycles: teamCycleList } : undefined), [teamId, teamCycleList]);

  if (state === 'loading') return <LoadingRows rows={5} />;
  if (state === 'missing') return <EmptyState title={t('cycles.notFound')} action={{ label: t('cycles.back'), href: '/app/track/cycles' }} />;
  if (state === 'error' || !data || !scope)
    return (
      <EmptyState
        title={t('common.loadError')}
        action={
          <button type="button" className="btn btn-primary" onClick={() => void load()}>
            {t('common.retry')}
          </button>
        }
      />
    );
  const unit = data.byPoints ? t('cycles.points') : t('cycles.issues');
  const end = data.cycle.end_at.slice(0, 10);
  const start = data.cycle.start_at.slice(0, 10);
  const when =
    data.state === 'active'
      ? t('cycles.daysLeft', { count: Math.max(0, daysBetween(today, end)) })
      : data.state === 'upcoming'
        ? t('cycles.startsIn', { count: Math.max(1, daysBetween(today, start)) })
        : null;
  const neighbour = (c: { id: string; name: string } | null, dir: 'previous' | 'next') => {
    const arrow = <Icon name="chevronRight" size={14} />;
    if (!c) {
      return (
        <span className={`btn btn-ghost btn-sm btn-icon tp-cycle-nav tp-cycle-nav-${dir} is-off`} aria-hidden="true">
          {arrow}
        </span>
      );
    }
    const label = t(dir === 'previous' ? 'cycles.previousCycle' : 'cycles.nextCycle', { name: c.name });
    return (
      <Link href={`/app/track/cycles/${c.id}`} className={`btn btn-ghost btn-sm btn-icon tp-cycle-nav tp-cycle-nav-${dir}`} aria-label={label} title={label} data-testid={`tp-cycle-${dir}`}>
        {arrow}
      </Link>
    );
  };
  const tabs = (
    <div className="track-team-tabs track-list-pagetabs" role="tablist" aria-label={data.cycle.name} data-testid="tp-cycle-tabs">
      <button type="button" role="tab" aria-selected={tab === 'issues'} className={`track-team-tab${tab === 'issues' ? ' is-on' : ''}`} onClick={() => selectTab('issues')} data-testid="tp-cycle-tab-issues">
        {t('cycles.tabIssues')}
        {count > 0 && <span className="track-team-tab-count">{count}</span>}
      </button>
      <button type="button" role="tab" aria-selected={tab === 'progress'} className={`track-team-tab${tab === 'progress' ? ' is-on' : ''}`} onClick={() => selectTab('progress')} data-testid="tp-cycle-tab-progress">
        {t('cycles.tabProgress')}
      </button>
    </div>
  );
  return (
    <div className="tp-cycle" data-testid="tp-cycle-detail" data-track-project-id={data.project.id}>
      <div className="tp-cycle-top">
        <nav className="tp-crumbs" aria-label={t('cycles.title')}>
          <Link href="/app/track/cycles">{t('cycles.title')}</Link>
          <span aria-hidden="true">›</span>
          <Link href={teamPath(data.project)}>{data.project.name}</Link>
          <span aria-hidden="true">›</span>
          <span>{data.cycle.name}</span>
        </nav>
        <div className="tp-cycle-navs">
          <FavoriteStar kind="cycle" id={data.cycle.id} />
          {tab === 'issues' && (
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-icon tp-cycle-nav tp-cycle-panel-toggle"
              aria-pressed={panel}
              aria-controls="tp-cycle-panel"
              aria-label={t(panel ? 'cycles.hidePanel' : 'cycles.showPanel')}
              title={t(panel ? 'cycles.hidePanel' : 'cycles.showPanel')}
              onClick={togglePanel}
              data-testid="tp-cycle-panel-toggle"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M3 4h18v16H3zM15 4v16" />
              </svg>
            </button>
          )}
          {neighbour(data.previous, 'previous')}
          {neighbour(data.next, 'next')}
        </div>
      </div>
      <div className="tp-cycle-head">
        <h1 className="tp-cycle-title">{data.cycle.name}</h1>
        <span className="tp-cycle-state" data-testid="tp-cycle-state">
          {t(`cycles.${data.state}`)}
        </span>
        <span className="ui-help">
          {fmtDay(data.cycle.start_at, locale, true)} – {fmtDay(data.cycle.end_at, locale, true)}
          {when ? ` · ${when}` : ''}
        </span>
      </div>
      <div className="tp-cycle-summary" data-testid="tp-cycle-summary">
        <ProgressBar percent={data.completionPercent} label={t('cycles.completed')} />
        <span data-testid="tp-cycle-summary-done">{t('cycles.summaryDone', { done: data.completed, total: data.scope, unit })}</span>
        <span>{t('cycles.summaryStarted', { count: data.started })}</span>
        {data.added > 0 && <span>{t('cycles.summaryAdded', { count: data.added })}</span>}
      </div>

      <div className={`tp-cycle-body${panel && tab === 'issues' ? ' has-panel' : ''}`}>
      <TrackIssueList
        scope={scope}
        viewKey={`cycle:${data.project.id}`}
        userId={userId}
        groups={CYCLE_GROUPS}
        defaults={CYCLE_LIST_DEFAULTS}
        createTeamIds={createTeamIds}
        createDefaults={createDefaults}
        teamCycles={teamCycles}
        canDelete={canDelete}
        tabs={tabs}
        empty={{ title: t('cycles.noIssues'), body: t('cycles.noIssuesBody') }}
        onCount={onCount}
        onLiveChange={refresh}
        onIssuesChange={onIssuesChange}
        testId="tp-cycle-issues"
        override={tab === 'progress' ? <CycleProgress data={data} unit={unit} /> : undefined}
      />
      {panel && tab === 'issues' && <CyclePanel data={data} unit={unit} onMore={() => selectTab('progress')} />}
      </div>
    </div>
  );
}

/**
 * Panel de avance al lado de los issues del cycle (pantallas anchas), como el de Linear: las cifras, el burn-up
 * y lo que tiene cada persona, a la vista mientras se trabaja la lista. Lo demás queda en la pestaña Progress.
 */
function CyclePanel({ data, unit, onMore }: { data: MetricsResponse; unit: string; onMore: () => void }) {
  const t = useTranslations('trackPlanning');
  const locale = useLocale();
  const figures = [
    { key: 'scope', label: t('cycles.scope'), value: data.scope, percent: null as number | null },
    { key: 'started', label: t('cycles.started'), value: data.started, percent: data.scope ? Math.round((data.started / data.scope) * 100) : 0 },
    { key: 'completed', label: t('cycles.completed'), value: data.completed, percent: data.completionPercent },
  ];
  return (
    <aside id="tp-cycle-panel" className="tp-cycle-panel" aria-label={t('cycles.panel')} data-testid="tp-cycle-panel">
      <h2 className="tp-cycle-panel-title">{t('cycles.tabProgress')}</h2>
      <dl className="tp-cycle-figures">
        {figures.map((f) => (
          <div key={f.key} className="tp-cycle-figure" data-testid={`tp-cycle-panel-${f.key}`}>
            <dt>{f.label}</dt>
            <dd>
              <span className="tp-cycle-figure-value">{f.value}</span>
              <span className="tp-cycle-figure-hint">{f.percent === null ? unit : `${f.percent}%`}</span>
            </dd>
          </div>
        ))}
      </dl>
      {data.points.length > 0 ? (
        <LineChart
          label={t('cycles.burnup')}
          labels={data.points.map((p) => fmtDay(p.day, locale))}
          height={150}
          legend={false}
          series={[
            { key: 'scope', label: t('cycles.legendScope'), color: 'var(--ink)', values: data.points.map((p) => p.scope) },
            { key: 'started', label: t('cycles.legendStarted'), color: 'var(--c-notes)', values: data.points.map((p) => p.started + p.completed), area: true },
            { key: 'completed', label: t('cycles.legendCompleted'), color: 'var(--accent)', values: data.points.map((p) => p.completed), area: true },
          ]}
        />
      ) : (
        <p className="ui-help">{t('cycles.notStarted')}</p>
      )}
      {data.byAssignee.length > 0 && (
        <>
          <h3 className="tp-cycle-panel-sub">{t('cycles.assignees')}</h3>
          <ul className="tp-cycle-panel-people" role="list" data-testid="tp-cycle-panel-assignees">
            {data.byAssignee.map((a) => (
              <li key={a.id ?? 'none'} className="tp-cycle-panel-person">
                <span className="tp-cycle-person-name">{a.id === null ? t('cycles.unassigned') : (a.name ?? t('cycles.unknownPerson'))}</span>
                <span className="tp-cycle-person-count">{t('cycles.doneOf', { done: a.done, total: a.total })}</span>
                <ProgressBar percent={a.total ? (a.done / a.total) * 100 : 0} />
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" className="btn btn-ghost btn-sm tp-cycle-panel-more" onClick={onMore} data-testid="tp-cycle-panel-more">
        {t('cycles.panelMore')}
      </button>
    </aside>
  );
}

/** Pestaña Progress del cycle: cifras, burn-up, lo que tiene cada persona y los cycles anteriores. */
function CycleProgress({ data, unit }: { data: MetricsResponse; unit: string }) {
  const t = useTranslations('trackPlanning');
  const locale = useLocale();
  const cap = data.capacityPercent;
  const days = data.points.map((p) => fmtDay(p.day, locale));
  const ideal = data.points.map((_, i) => (data.points.length <= 1 ? data.scope : Math.round(((data.initialScope || data.scope) * i) / (data.points.length - 1))));
  return (
    <div className="tp-cycle-progress" role="tabpanel" data-testid="tp-cycle-progress">
      <div className="tp-stats" role="list">
        <Stat label={t('cycles.scope')} value={`${data.scope}`} hint={unit} />
        <Stat label={t('cycles.started')} value={`${data.started}`} hint={unit} />
        <Stat label={t('cycles.completed')} value={`${data.completed}`} hint={`${data.completionPercent}%`} testId="tp-stat-completed" />
        <Stat
          label={t('cycles.scopeCreep')}
          value={`+${data.added}`}
          hint={t('cycles.scopeCreepHint', {
            percent: data.scopeCreepPercent,
            removed: data.removed,
          })}
          testId="tp-stat-creep"
        />
        <Stat label={t('cycles.carried')} value={`${data.carriedOver}`} hint={t('cycles.carriedHint')} />
        <Stat
          label={t('cycles.velocity')}
          value={data.velocity === null ? '—' : String(data.velocity)}
          hint={data.velocity === null ? t('cycles.noVelocity') : t('cycles.velocityHint', { count: data.history.length })}
        />
        <Stat
          label={t('cycles.capacity')}
          value={cap === null ? '—' : `${cap}%`}
          hint={cap === null ? t('cycles.noVelocity') : cap > 100 ? t('cycles.overCapacity') : t('cycles.underCapacity')}
          tone={cap !== null && cap > 100 ? 'bad' : undefined}
          testId="tp-stat-capacity"
        />
      </div>

      <section className="tp-card" aria-labelledby="tp-burnup-h">
        <h3 id="tp-burnup-h" className="tp-card-title">
          {t('cycles.burnup')}
        </h3>
        {data.points.length === 0 ? (
          <p className="ui-help">{t('cycles.notStarted')}</p>
        ) : (
          <LineChart
            label={t('cycles.burnup')}
            labels={days}
            series={[
              {
                key: 'scope',
                label: t('cycles.legendScope'),
                color: 'var(--ink)',
                values: data.points.map((p) => p.scope),
              },
              {
                key: 'started',
                label: t('cycles.legendStarted'),
                color: 'var(--c-notes)',
                values: data.points.map((p) => p.started + p.completed),
                area: true,
              },
              {
                key: 'completed',
                label: t('cycles.legendCompleted'),
                color: 'var(--accent)',
                values: data.points.map((p) => p.completed),
                area: true,
              },
              {
                key: 'ideal',
                label: t('cycles.legendIdeal'),
                color: 'var(--brand-gray-3)',
                values: ideal,
                dashed: true,
              },
            ]}
          />
        )}
      </section>

      {data.byAssignee.length > 0 && (
        <section className="tp-card" aria-labelledby="tp-assignees-h">
          <h3 id="tp-assignees-h" className="tp-card-title">
            {t('cycles.assignees')}
          </h3>
          <ul className="tp-cycle-people" role="list" data-testid="tp-cycle-assignees">
            {data.byAssignee.map((a) => (
              <li key={a.id ?? 'none'} className="tp-cycle-person">
                <span className="tp-cycle-person-name">{a.id === null ? t('cycles.unassigned') : (a.name ?? t('cycles.unknownPerson'))}</span>
                <span className="tp-cycle-person-count">{t('cycles.personLoad', { done: a.done, total: a.total, started: a.started })}</span>
                <ProgressBar percent={a.total ? (a.done / a.total) * 100 : 0} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.history.length > 0 && (
        <section className="tp-card" aria-labelledby="tp-hist-h">
          <h3 id="tp-hist-h" className="tp-card-title">
            {t('cycles.history')}
          </h3>
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th scope="col">{t('cycles.title')}</th>
                  <th scope="col" className="num">
                    {t('cycles.scope')}
                  </th>
                  <th scope="col" className="num">
                    {t('cycles.completed')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.history.map((h) => (
                  <tr key={h.id}>
                    <td>
                      <Link href={`/app/track/cycles/${h.id}`} className="cell-link">
                        {h.name}
                      </Link>
                    </td>
                    <td className="num">{h.scope}</td>
                    <td className="num">{h.completed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <p className="ui-help">{t('cycles.rolloverHelp')}</p>
    </div>
  );
}

function Stat({ label, value, hint, tone, testId }: { label: string; value: string; hint?: string; tone?: 'bad'; testId?: string }) {
  return (
    <div className={`tp-stat${tone ? ` tp-stat-${tone}` : ''}`} role="listitem" data-testid={testId}>
      <span className="tp-stat-label">{label}</span>
      <span className="tp-stat-value">{value}</span>
      {hint && <span className="tp-stat-hint">{hint}</span>}
    </div>
  );
}
