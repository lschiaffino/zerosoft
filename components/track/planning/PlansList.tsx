'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { useSearchParams } from 'next/navigation';
import EmptyState from '@/components/ui/EmptyState';
import type { PlanSummary } from '@/lib/track-plans';
import { PLAN_PRIORITIES, PLAN_STATUSES, type PlanStatus } from '@/lib/track-planning-schema';
import { PLAN_LIST_SORTS, sortPlans, type PlanListSort } from '@/lib/track-plan-list';
import { api, HealthDot, LoadingRows, Modal, PlanStatusIcon, personName, type Person } from './shared';
import { projectPath } from '@/lib/track-routes';
import KeyPicker, { type KeyPickerHandle } from '@/components/track/KeyPicker';
import { isTypingTarget } from '@/components/track/trackCommands';
import TrackIcon from '@/components/track/TrackIcon';
import { DateChip } from './pickers';
import { usePlanTemplates } from './PlanTemplates';
import { PriorityIcon, TrackToast } from '@/components/track/InlineEditors';
import { pushUndo } from '@/components/track/trackUndo';
import { sortPlanStatuses, type PlanStatusDef } from '@/lib/track-plan-status-core';
import { PlanStatusGlyph, planStatusOptions, usePlanStatusLabel } from './planStatusUi';

export interface PlansMeta {
  members: Person[];
  teams: Array<{ id: string; name: string; icon: string | null }>;
  initiatives: Array<{ id: string; name: string }>;
  /** Estados de project (del workspace y de los teams con propios). */
  statuses?: PlanStatusDef[];
  /** Team padre de cada sub-team (hereda sus estados si no tiene propios). */
  teamParents?: Record<string, string>;
  me: string;
}

type Group = 'status' | 'lead' | 'leadTeam' | 'label' | 'none';

/** Valor del selector de estado: un estado propio (id) o, sin estados cargados, la categoría. */
export function statusPatch(v: string): { status: PlanStatus } | { statusId: string } {
  return (PLAN_STATUSES as readonly string[]).includes(v) ? { status: v as PlanStatus } : { statusId: v };
}

/** Opciones de estado para un project según su team líder; sin estados cargados, las seis categorías. */
export function useStatusOptions(meta: PlansMeta | null) {
  const t = useTranslations('trackPlanning');
  const label = usePlanStatusLabel();
  return (leadTeamId: string | null | undefined) => {
    const opts = planStatusOptions(meta?.statuses, leadTeamId, label, meta?.teamParents);
    return opts.length ? opts : PLAN_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`), icon: <PlanStatusIcon status={s} /> }));
  };
}

function statusDefOf(meta: PlansMeta | null, v: string): PlanStatusDef | null {
  return meta?.statuses?.find((s) => s.id === v) ?? null;
}

function categoryOf(meta: PlansMeta | null, v: string): PlanStatus {
  return statusDefOf(meta, v)?.category ?? ((PLAN_STATUSES as readonly string[]).includes(v) ? (v as PlanStatus) : 'planned');
}

/**
 * Plans (los projects de Linear): lista agrupada por estado con salud, lead,
 * fecha objetivo y progreso; filtros por estado, lead y equipo en la URL.
 */
export default function PlansList() {
  const t = useTranslations('trackPlanning');
  const locale = useLocale();
  const router = useRouter();
  const sp = useSearchParams();
  const [rows, setRows] = useState<PlanSummary[] | null>(null);
  const [meta, setMeta] = useState<PlansMeta | null>(null);
  const [failed, setFailed] = useState(false);
  const statusOptions = useStatusOptions(meta);
  const [creating, setCreating] = useState(sp.get('new') === '1');
  const wantsNew = sp.get('new') === '1';
  useEffect(() => {
    if (wantsNew) setCreating(true);
  }, [wantsNew]);
  const status = sp.get('status') ?? 'all';
  const lead = sp.get('lead') ?? '';
  const team = sp.get('team') ?? '';
  const leadTeam = sp.get('leadTeam') ?? '';
  const labelFilter = sp.get('label') ?? '';
  const statusLabel = usePlanStatusLabel();
  const group = (sp.get('group') as Group) || 'status';
  const health = sp.get('health') ?? '';
  const showArchived = sp.get('archived') === '1';
  const [notice, setNotice] = useState<string | null>(null);
  const sort: PlanListSort = (PLAN_LIST_SORTS as readonly string[]).includes(sp.get('sort') ?? '') ? (sp.get('sort') as PlanListSort) : 'manual';

  const load = useCallback(async () => {
    setFailed(false);
    const res = await api<{ rows: PlanSummary[] } & PlansMeta>(`/api/track/plans?meta=1${showArchived ? '&archived=1' : ''}`);
    if (!res.ok) {
      setFailed(true);
      setRows([]);
      return;
    }
    setRows(res.data.rows);
    setMeta({
      members: res.data.members,
      teams: res.data.teams,
      initiatives: res.data.initiatives,
      statuses: res.data.statuses,
      teamParents: res.data.teamParents,
      me: res.data.me,
    });
  }, [showArchived]);

  // Editar una celda de la tabla: se ve al instante, se guarda y deja Deshacer (como Linear).
  const patchRow = useCallback(
    async (id: string, body: Record<string, unknown>, undo = true) => {
      const before = rows?.find((r) => r.id === id);
      const res = await api<PlanSummary & { error?: string }>(`/api/track/plans/${id}`, 'PATCH', body);
      if (!res.ok) {
        setNotice(res.data.error === 'invalid_range' ? t('plan.invalidRange') : t('common.saveError'));
        return;
      }
      setRows((cur) => (cur ? cur.map((r) => (r.id === id ? res.data : r)) : cur));
      if (!undo || !before) return;
      const prev: Record<string, unknown> = {};
      if ('status' in body) prev.status = before.status;
      if ('statusId' in body) Object.assign(prev, before.status_def ? { statusId: before.status_def.id } : { status: before.status });
      if ('leadTeamId' in body) prev.leadTeamId = before.lead_team_id ?? null;
      if ('priority' in body) prev.priority = before.priority;
      if ('leadId' in body) prev.leadId = before.lead_id;
      if ('targetDate' in body) prev.targetDate = before.target_date;
      pushUndo(
        t('plans.updated', { name: before.name }),
        () => patchRow(id, prev, false),
        () => patchRow(id, body, false),
      );
    },
    [rows, t],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onNew = () => setCreating(true);
    window.addEventListener('zs:track-new-plan', onNew);
    return () => window.removeEventListener('zs:track-new-plan', onNew);
  }, []);

  // F como en las listas de issues: elegir la propiedad y después el valor, todo con teclado.
  const filterRef = useRef<KeyPickerHandle>(null);
  const statusRef = useRef<KeyPickerHandle>(null);
  const leadRef = useRef<KeyPickerHandle>(null);
  const teamRef = useRef<KeyPickerHandle>(null);
  const leadTeamRef = useRef<KeyPickerHandle>(null);
  const healthRef = useRef<KeyPickerHandle>(null);
  const labelRef = useRef<KeyPickerHandle>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'f' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || isTypingTarget(e.target)) return;
      if (document.querySelector('dialog[open], [role="dialog"], [role="menu"], .cmdk, .track-keypicker')) return;
      e.preventDefault();
      filterRef.current?.open();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(sp.toString());
    if (value && value !== 'all') next.set(key, value);
    else next.delete(key);
    next.delete('new');
    router.replace(`/app/track/projects${next.toString() ? `?${next}` : ''}`);
  };

  const filtered = useMemo(() => {
    if (!rows) return [];
    return rows.filter((p) => {
      if (status === 'active' && !['planned', 'in_progress', 'paused'].includes(p.status)) return false;
      // Un estado propio (id) o una categoría (enlaces viejos con ?status=planned).
      if (status !== 'all' && status !== 'active' && p.status !== status && p.status_def?.id !== status) return false;
      if (lead && p.lead_id !== lead) return false;
      if (team && !p.teams.some((x) => x.id === team)) return false;
      if (leadTeam && (leadTeam === 'none' ? !!p.lead_team_id : p.lead_team_id !== leadTeam)) return false;
      if (health && p.health !== health) return false;
      if (labelFilter && (labelFilter === 'none' ? (p.labels ?? []).length > 0 : !(p.labels ?? []).some((l) => l.id === labelFilter))) return false;
      return true;
    });
  }, [rows, status, lead, team, leadTeam, health, labelFilter]);

  // Labels en uso en la lista (del workspace y de los teams), por nombre.
  const usedLabels = useMemo(() => {
    const seen = new Map<string, { id: string; name: string; color: string }>();
    for (const p of rows ?? []) for (const l of p.labels ?? []) if (!seen.has(l.id)) seen.set(l.id, l);
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [rows]);

  const groups = useMemo((): Array<{ key: string; label: string; rows: PlanSummary[]; def?: PlanSummary['status_def']; category?: PlanStatus }> => {
    if (group === 'none') return [{ key: 'all', label: '', rows: sortPlans(filtered, sort) }];
    if (group === 'lead') {
      const keys = [...new Set(filtered.map((p) => p.lead_id ?? ''))];
      return keys.map((k) => ({
        key: k || 'none',
        label: k ? personName(meta?.members.find((m) => m.id === k)) || filtered.find((p) => p.lead_id === k)?.lead_name || '' : t('common.noLead'),
        rows: sortPlans(filtered.filter((p) => (p.lead_id ?? '') === k), sort),
      }));
    }
    if (group === 'label') {
      // Como Linear: un grupo por label (un project con varios aparece en cada uno) y al final los que no tienen.
      const ids = new Set(filtered.flatMap((p) => (p.labels ?? []).map((l) => l.id)));
      const out = usedLabels
        .filter((l) => ids.has(l.id))
        .map((l) => ({ key: l.id, label: l.name, rows: sortPlans(filtered.filter((p) => (p.labels ?? []).some((x) => x.id === l.id)), sort) }));
      const none = filtered.filter((p) => !(p.labels ?? []).length);
      return none.length ? [...out, { key: 'none', label: t('plans.noLabels'), rows: sortPlans(none, sort) }] : out;
    }
    if (group === 'leadTeam') {
      // Como Linear: un grupo por team líder (por nombre) y al final los que no tienen.
      const name = (k: string) =>
        meta?.teams.find((x) => x.id === k)?.name ?? filtered.find((p) => p.lead_team_id === k)?.teams.find((x) => x.id === k)?.name ?? '';
      const keys = [...new Set(filtered.map((p) => p.lead_team_id ?? ''))].sort((a, b) => (!a || !b ? (a ? -1 : b ? 1 : 0) : name(a).localeCompare(name(b))));
      return keys.map((k) => ({
        key: k || 'none',
        label: k ? name(k) : t('plans.noLeadTeam'),
        rows: sortPlans(filtered.filter((p) => (p.lead_team_id ?? '') === k), sort),
      }));
    }
    // Por estado: un grupo por estado propio, en el orden de Linear (categoría y posición).
    const key = (p: PlanSummary) => p.status_def?.id ?? p.status;
    const seen = new Map<string, PlanSummary>();
    for (const p of filtered) if (!seen.has(key(p))) seen.set(key(p), p);
    const order = sortPlanStatuses(
      [...seen.entries()].map(([id, p]) => ({
        id,
        category: p.status_def?.category ?? p.status,
        position: meta?.statuses?.find((s) => s.id === id)?.position ?? 0,
      })),
    );
    return order.map((o) => {
      const sample = seen.get(o.id) as PlanSummary;
      return {
        key: o.id,
        label: statusLabel(sample.status_def, sample.status),
        def: sample.status_def,
        category: sample.status,
        rows: sortPlans(filtered.filter((p) => key(p) === o.id), sort),
      };
    });
  }, [filtered, group, meta, t, sort, statusLabel, usedLabels]);
  const teamName = team ? meta?.teams.find((m) => m.id === team)?.name : undefined;

  return (
    <>
      <div className="tp-toolbar" role="toolbar" aria-label={t('plans.filters')}>
        {/* Filtros como chips con menú tipeado (sin <select>), como el Filter de Linear. */}
        <KeyPicker
          ref={filterRef}
          ariaLabel={t('plans.filter')}
          className="btn btn-ghost btn-sm tp-filter-btn"
          testId="tp-filter"
          options={[
            { value: 'status', label: t('plans.filterStatus'), icon: <PlanStatusIcon status="in_progress" /> },
            { value: 'lead', label: t('plans.filterLead'), icon: <TrackIcon name="user" size={13} /> },
            { value: 'team', label: t('plans.filterTeam'), icon: <TrackIcon name="team" size={13} /> },
            { value: 'leadTeam', label: t('plans.filterLeadTeam'), icon: <TrackIcon name="team" size={13} /> },
            { value: 'health', label: t('plans.filterHealth'), icon: <HealthDot health="on_track" label="" /> },
            { value: 'label', label: t('plans.filterLabel'), icon: <TrackIcon name="tag" size={13} /> },
          ]}
          onSelect={(v) => {
            const next =
              v === 'status' ? statusRef : v === 'lead' ? leadRef : v === 'health' ? healthRef : v === 'leadTeam' ? leadTeamRef : v === 'label' ? labelRef : teamRef;
            // En el mismo tick (no se pierden letras tipeadas enseguida): el de valores toma el foco al montarse.
            next.current?.open();
          }}
          trigger={
            <>
              <TrackIcon name="filter" size={12} />
              <span>{t('plans.filter')}</span>
              <kbd className="kbd" aria-hidden>
                f
              </kbd>
            </>
          }
        />
        <KeyPicker
          ref={statusRef}
          ariaLabel={t('plans.filterStatus')}
          className={`tp-chip${status === 'all' ? ' is-empty' : ''}`}
          testId="tp-filter-status"
          value={status}
          options={[
            { value: 'all', label: t('plans.anyStatus') },
            { value: 'active', label: t('plans.activeOnly') },
            // Los estados propios del workspace y, con su team al lado, los de los teams que tienen los suyos.
            ...sortPlanStatuses(meta?.statuses ?? []).map((s) => ({
              value: s.id,
              label: statusLabel(s, s.category),
              meta: s.project_id ? meta?.teams.find((x) => x.id === s.project_id)?.name : undefined,
              icon: <PlanStatusGlyph def={s} status={s.category} />,
            })),
            ...(meta?.statuses?.length ? [] : PLAN_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`), icon: <PlanStatusIcon status={s} /> }))),
          ]}
          onSelect={(v) => setParam('status', v)}
          trigger={
            <>
              {status !== 'all' && status !== 'active' && <PlanStatusGlyph def={statusDefOf(meta, status)} status={categoryOf(meta, status)} />}
              <span className="track-inline-text">
                {status === 'all'
                  ? t('plans.anyStatus')
                  : status === 'active'
                    ? t('plans.activeOnly')
                    : statusLabel(statusDefOf(meta, status), categoryOf(meta, status))}
              </span>
            </>
          }
        />
        <KeyPicker
          ref={leadRef}
          ariaLabel={t('plans.filterLead')}
          className={`tp-chip${lead ? '' : ' is-empty'}`}
          testId="tp-filter-lead"
          value={lead}
          options={[{ value: '', label: t('plans.anyLead') }, ...(meta?.members ?? []).map((m) => ({ value: m.id, label: personName(m), keywords: m.email ?? '' }))]}
          onSelect={(v) => setParam('lead', v)}
          trigger={
            <span className="track-inline-text">{lead ? personName(meta?.members.find((m) => m.id === lead)) : t('plans.anyLead')}</span>
          }
        />
        <KeyPicker
          ref={teamRef}
          ariaLabel={t('plans.filterTeam')}
          className={`tp-chip${team ? '' : ' is-empty'}`}
          testId="tp-filter-team"
          value={team}
          options={[{ value: '', label: t('plans.anyTeam') }, ...(meta?.teams ?? []).map((m) => ({ value: m.id, label: m.name }))]}
          onSelect={(v) => setParam('team', v)}
          trigger={<span className="track-inline-text">{team ? (meta?.teams.find((m) => m.id === team)?.name ?? '') : t('plans.anyTeam')}</span>}
        />
        <KeyPicker
          ref={leadTeamRef}
          ariaLabel={t('plans.filterLeadTeam')}
          className={`tp-chip${leadTeam ? '' : ' is-empty'}`}
          testId="tp-filter-lead-team"
          value={leadTeam}
          options={[
            { value: '', label: t('plans.anyLeadTeam') },
            { value: 'none', label: t('plans.noLeadTeam') },
            ...(meta?.teams ?? []).map((m) => ({ value: m.id, label: m.name })),
          ]}
          onSelect={(v) => setParam('leadTeam', v)}
          trigger={
            <span className="track-inline-text">
              {leadTeam === 'none'
                ? t('plans.noLeadTeam')
                : leadTeam
                  ? t('plans.leadTeamIs', { team: meta?.teams.find((m) => m.id === leadTeam)?.name ?? '' })
                  : t('plans.anyLeadTeam')}
            </span>
          }
        />
        <KeyPicker
          ref={healthRef}
          ariaLabel={t('plans.filterHealth')}
          className={`tp-chip${health ? '' : ' is-empty'}`}
          testId="tp-filter-health"
          value={health}
          options={[
            { value: '', label: t('plans.anyHealth') },
            ...(['on_track', 'at_risk', 'off_track', 'missing', 'none'] as const).map((h) => ({ value: h, label: t(`health.${h}`), icon: <HealthDot health={h} label="" /> })),
          ]}
          onSelect={(v) => setParam('health', v)}
          trigger={<span className="track-inline-text">{health ? t(`health.${health}`) : t('plans.anyHealth')}</span>}
        />
        <KeyPicker
          ref={labelRef}
          ariaLabel={t('plans.filterLabel')}
          className={`tp-chip${labelFilter ? '' : ' is-empty'}`}
          testId="tp-filter-label"
          value={labelFilter}
          options={[
            { value: '', label: t('plans.anyLabel') },
            { value: 'none', label: t('plans.noLabels') },
            ...usedLabels.map((l) => ({ value: l.id, label: l.name, icon: <span className="track-label-dot" style={{ background: l.color }} aria-hidden /> })),
          ]}
          onSelect={(v) => setParam('label', v)}
          trigger={
            <span className="track-inline-text">
              {labelFilter === 'none'
                ? t('plans.noLabels')
                : labelFilter
                  ? (usedLabels.find((l) => l.id === labelFilter)?.name ?? t('plans.anyLabel'))
                  : t('plans.anyLabel')}
            </span>
          }
        />
        <span className="tp-toolbar-end">
          {/* Display: agrupación (y la vista de línea de tiempo), como el botón Display de Linear. */}
          <KeyPicker
            ariaLabel={t('plans.groupBy')}
            className="btn btn-ghost btn-sm track-display-btn"
            testId="tp-group"
            value={showArchived ? [group, 'archived'] : group}
            options={[
              { value: 'status', label: t('plans.groupStatus'), group: t('plans.grouping') },
              { value: 'lead', label: t('plans.groupLead'), group: t('plans.grouping') },
              { value: 'leadTeam', label: t('plans.groupLeadTeam'), group: t('plans.grouping') },
              { value: 'label', label: t('plans.groupLabel'), group: t('plans.grouping') },
              { value: 'none', label: t('plans.groupNone'), group: t('plans.grouping') },
              { value: 'archived', label: t('plans.showArchived'), group: t('plans.show'), icon: <TrackIcon name="archive" size={13} /> },
            ]}
            onSelect={(v) => (v === 'archived' ? setParam('archived', showArchived ? '' : '1') : setParam('group', v === 'status' ? '' : v))}
            trigger={
              <>
                <TrackIcon name="settings" size={12} />
                <span>{t('plans.display')}</span>
              </>
            }
          />
          <KeyPicker
            ariaLabel={t('plans.orderBy')}
            className="btn btn-ghost btn-sm"
            testId="tp-sort"
            value={sort}
            options={PLAN_LIST_SORTS.map((v) => ({ value: v, label: t(`plans.sorts.${v}`) }))}
            onSelect={(v) => setParam('sort', v === 'manual' ? '' : v)}
            trigger={
              <span className="track-inline-text">
                <span className="tp-sort-label">{t('plans.orderBy')}:</span> {t(`plans.sorts.${sort}`)}
              </span>
            }
          />
          <Link href="/app/track/roadmap" className="btn btn-sm btn-ghost">
            {t('plans.timeline')}
          </Link>
        </span>
      </div>

      {rows === null ? (
        <LoadingRows />
      ) : failed ? (
        <EmptyState
          quiet
          title={t('common.loadError')}
          action={
            <button type="button" className="btn btn-primary" onClick={() => void load()}>
              {t('common.retry')}
            </button>
          }
        />
      ) : rows.length === 0 ? (
        <EmptyState
          title={t('plans.emptyTitle')}
          body={t('plans.emptyBody')}
          action={
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)} data-testid="tp-new-plan-empty">
              {t('plans.new')}
            </button>
          }
          secondary={t('plans.linearNote')}
        />
      ) : filtered.length === 0 ? (
        <EmptyState quiet title={t('plans.noMatches')} />
      ) : (
        <div className="tp-list tp-plans-table" data-testid="tp-plans-list" aria-label={teamName ? t('plans.teamTitle', { team: teamName }) : t('plans.title')}>
          {/* Encabezado visual de columnas (cada celda ya dice lo suyo a los lectores de pantalla). */}
          <div className="tp-row tp-row-headrow" aria-hidden="true">
            <span>{t('plans.colName')}</span>
            <span className="tp-row-health">{t('plans.colHealth')}</span>
            <span className="tp-row-priority">{t('plans.colPriority')}</span>
            <span className="tp-row-lead">{t('plans.colLead')}</span>
            <span className="tp-row-date">{t('plans.colTarget')}</span>
            <span className="tp-row-progress">{t('plans.colStatus')}</span>
          </div>
          {groups.map((g) => (
            <section key={g.key} className="tp-group" aria-label={g.label || t('plans.title')} data-testid="tp-plan-group" data-group-key={g.key}>
              {g.label && (
                <h2 className="tp-group-head">
                  {group === 'status' && g.category && <PlanStatusGlyph def={g.def} status={g.category} />}
                  {group === 'leadTeam' && <TrackIcon name="team" size={13} />}
                  {group === 'label' && g.key !== 'none' && (
                    <span className="track-label-dot" style={{ background: usedLabels.find((l) => l.id === g.key)?.color }} aria-hidden />
                  )}
                  <span>{g.label}</span>
                  <span className="tp-group-count">{g.rows.length}</span>
                </h2>
              )}
              <ul className="tp-rows" role="list">
                {g.rows.map((p) => (
                  <PlanRow key={p.id} p={p} meta={meta} locale={locale} onPatch={(id, body) => void patchRow(id, body)} statusOptions={statusOptions} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <TrackToast message={notice} onDismiss={() => setNotice(null)} dismissLabel={t('common.dismiss')} />
      <NewPlanModal
        open={creating}
        meta={meta}
        defaultTeamId={team || undefined}
        onClose={() => setCreating(false)}
        onCreated={(id) => {
          setCreating(false);
          router.push(projectPath(id));
        }}
      />
    </>
  );
}

/**
 * Fila de la tabla de projects (como Linear): el nombre manda (el resumen va
 * después, en gris, y se oculta en angosto), y cada celda se edita ahí mismo
 * con los chips compactos (status, prioridad, lead, fecha objetivo). La salud
 * es de solo lectura: sale del último update. La fila es destino de issues
 * arrastrados (TrackIssueDnd: data-track-drop="plan:<id>").
 */
function PlanRow({
  p,
  meta,
  locale,
  onPatch,
  statusOptions,
}: {
  p: PlanSummary;
  meta: PlansMeta | null;
  locale: string;
  onPatch: (id: string, body: Record<string, unknown>) => void;
  statusOptions: ReturnType<typeof useStatusOptions>;
}) {
  const t = useTranslations('trackPlanning');
  const statusLabel = usePlanStatusLabel();
  const initials = (s: string) => (s.trim()[0] ?? '?').toUpperCase();
  const leadName = p.lead_name || p.lead_email || '';
  return (
    <li
      className={`tp-row${p.archived_at ? ' is-archived' : ''}`}
      data-testid="tp-plan-row"
      data-plan-id={p.id}
      data-track-drop={`plan:${p.id}`}
      data-track-drop-name={p.name}
    >
      <Link href={projectPath(p.id)} className="tp-row-link">
        <span className="tp-row-icon" aria-hidden="true">
          {p.icon || <PlanStatusGlyph def={p.status_def} status={p.status} />}
        </span>
        <span className="tp-row-name">{p.name}</span>
        {p.archived_at && <span className="tp-row-tag">{t('plan.archived')}</span>}
        {p.summary && <span className="tp-row-summary">{p.summary}</span>}
      </Link>
      <span className="tp-row-cell tp-row-health">
        <HealthDot health={p.health} label={t(`health.${p.health}`)} />
      </span>
      <span className="tp-row-cell tp-row-priority">
        <KeyPicker
          ariaLabel={t('plan.priority')}
          className="tp-chip tp-cell-chip is-icon"
          testId="tp-row-priority"
          value={p.priority}
          options={PLAN_PRIORITIES.map((v) => ({ value: v, label: t(`priority.${v}`), icon: <PriorityIcon priority={v} /> }))}
          onSelect={(v) => onPatch(p.id, { priority: v })}
          trigger={<PriorityIcon priority={p.priority} />}
        />
      </span>
      <span className="tp-row-cell tp-row-lead">
        <KeyPicker
          ariaLabel={t('plan.lead')}
          className={`tp-chip tp-cell-chip${p.lead_id ? '' : ' is-empty'}`}
          testId="tp-row-lead"
          value={p.lead_id ?? ''}
          options={[
            { value: '', label: t('common.noLead'), icon: <span className="track-avatar track-avatar-empty" aria-hidden /> },
            ...(meta?.members ?? []).map((m) => ({
              value: m.id,
              label: personName(m),
              keywords: m.email,
              icon: <span className="track-avatar">{initials(personName(m))}</span>,
            })),
          ]}
          onSelect={(v) => onPatch(p.id, { leadId: v || null })}
          trigger={
            p.lead_id ? (
              <>
                <span className="track-avatar" aria-hidden>
                  {initials(leadName)}
                </span>
                <span className="track-inline-text">{leadName}</span>
              </>
            ) : (
              <span className="track-inline-text">{t('common.noLead')}</span>
            )
          }
        />
      </span>
      <span className="tp-row-cell tp-row-date">
        <DateChip
          value={p.target_date}
          onChange={(d) => onPatch(p.id, { targetDate: d })}
          label={t('plan.targetDate')}
          emptyLabel={t('common.noDate')}
          locale={locale}
          className="tp-cell-chip"
          testId="tp-row-target"
        />
      </span>
      <span className="tp-row-cell tp-row-progress">
        <KeyPicker
          ariaLabel={`${t('plan.status')}: ${statusLabel(p.status_def, p.status)}`}
          className="tp-chip tp-cell-chip"
          testId="tp-row-status"
          value={p.status_def?.id ?? p.status}
          options={statusOptions(p.lead_team_id)}
          onSelect={(v) => onPatch(p.id, statusPatch(v))}
          trigger={
            <>
              <PlanStatusGlyph def={p.status_def} status={p.status} />
              <span className="tp-row-pct" aria-label={t('plans.progressAria', { percent: p.progress.percent })}>
                {p.progress.percent}%
              </span>
            </>
          }
        />
      </span>
    </li>
  );
}

// Borrador del project nuevo: Esc o Cancelar lo guardan (como Linear) y vuelve al abrir.
let planDraft: { name: string; summary: string } | null = null;

export function NewPlanModal({
  open,
  meta,
  onClose,
  onCreated,
  initiativeId,
  defaultTeamId,
}: {
  open: boolean;
  meta: PlansMeta | null;
  onClose: () => void;
  onCreated: (id: string) => void;
  initiativeId?: string;
  /** Lista de projects de un team (?team=): el project nuevo nace en ese team, como en Linear. */
  defaultTeamId?: string;
}) {
  const t = useTranslations('trackPlanning');
  const locale = useLocale();
  const [name, setName] = useState('');
  const [summary, setSummary] = useState('');
  // Estado propio elegido (id) o, sin estados cargados, la categoría.
  const [status, setStatus] = useState<string>('planned');
  const statusOptions = useStatusOptions(meta);
  const statusLabel = usePlanStatusLabel();
  const [lead, setLead] = useState('');
  const [team, setTeam] = useState('');
  const [start, setStart] = useState('');
  const [target, setTarget] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const templates = usePlanTemplates(open);
  const template = templates.rows?.find((x) => x.id === templateId);

  useEffect(() => {
    if (open) {
      setTemplateId('');
      setName(planDraft?.name ?? '');
      setSummary(planDraft?.summary ?? '');
      setStatus('planned');
      setLead(meta?.me ?? '');
      setTeam(defaultTeamId ?? '');
      setStart('');
      setTarget('');
      setError(null);
    }
    // Solo al abrir: si las personas (meta) llegan después, no se borra lo ya tipeado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultTeamId]);
  // El lead por defecto (quien crea) apenas se sabe quién es, sin pisar uno elegido.
  useEffect(() => {
    if (open && meta?.me) setLead((cur) => cur || meta.me);
  }, [open, meta?.me]);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    const res = await api<{ id: string; error?: string }>('/api/track/plans', 'POST', {
      name: name.trim(),
      summary: summary.trim() || undefined,
      ...statusPatch(status),
      leadId: lead || null,
      teamIds: team ? [team] : [],
      // El team elegido al crear queda como team líder (como Linear).
      leadTeamId: team || null,
      startDate: start || null,
      targetDate: target || null,
      initiativeIds: initiativeId ? [initiativeId] : undefined,
      templateId: templateId || undefined,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.data.error === 'invalid_range' ? t('plan.invalidRange') : t('common.saveError'));
      return;
    }
    planDraft = null;
    onCreated(res.data.id);
  };

  const closeKeeping = () => {
    planDraft = name.trim() || summary.trim() ? { name, summary } : null;
    onClose();
  };

  return (
    <Modal
      open={open}
      title={t('plans.new')}
      onClose={closeKeeping}
      testId="tp-new-plan-modal"
      footer={
        <>
          <button type="button" className="btn btn-sm" onClick={closeKeeping}>
            {t('common.cancel')}
          </button>
          <button type="submit" form="tp-new-plan-form" className="btn btn-sm btn-primary" disabled={!name.trim() || busy} aria-busy={busy}>
            {t('plans.create')}
          </button>
        </>
      }
    >
      <form
        id="tp-new-plan-form"
        className="ui-fields"
        onSubmit={submit}
        onKeyDown={(e) => {
          // ⌘↵ crea desde cualquier campo, como el composer de issues.
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void submit();
          }
        }}
      >
        {error && (
          <p className="ui-error" role="alert">
            {error}
          </p>
        )}
        <div className="ui-field">
          <label className="label" htmlFor="tp-plan-name">
            {t('plans.nameLabel')}
          </label>
          <input
            id="tp-plan-name"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('plans.namePlaceholder')}
            maxLength={200}
            autoFocus
            required
          />
        </div>
        <div className="ui-field">
          <label className="label" htmlFor="tp-plan-summary">
            {t('plans.summaryLabel')} <span className="ui-optional">{t('common.optional')}</span>
          </label>
          <input
            id="tp-plan-summary"
            className="input"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder={t('plans.summaryPlaceholder')}
            maxLength={255}
          />
        </div>
        {/* Propiedades como chips (como el "New project" de Linear): sin selects ni fechas mm/dd/yyyy. */}
        <div className="tp-new-plan-chips" role="group" aria-label={t('plan.properties')}>
          {(templates.rows?.length ?? 0) > 0 && (
            <KeyPicker
              ariaLabel={t('templates.pick')}
              className={`tp-chip${templateId ? '' : ' is-empty'}`}
              testId="tp-new-template"
              value={templateId}
              options={[
                { value: '', label: t('templates.none') },
                ...(templates.rows ?? []).map((x) => ({
                  value: x.id,
                  label: x.name,
                  meta: t('templates.contents', { milestones: x.milestones, issues: x.issues }),
                  keywords: x.description,
                })),
              ]}
              onSelect={(v) => setTemplateId(v)}
              trigger={
                <>
                  <TrackIcon name="plans" size={13} />
                  <span className="track-inline-text">{template ? template.name : t('templates.pick')}</span>
                </>
              }
            />
          )}
          <KeyPicker
            ariaLabel={t('plan.status')}
            className="tp-chip"
            testId="tp-new-status"
            value={status}
            options={statusOptions(team || null)}
            onSelect={(v) => setStatus(v)}
            trigger={
              <>
                <PlanStatusGlyph def={statusDefOf(meta, status)} status={categoryOf(meta, status)} />
                <span className="track-inline-text">{statusLabel(statusDefOf(meta, status), categoryOf(meta, status))}</span>
              </>
            }
          />
          <KeyPicker
            ariaLabel={t('plan.lead')}
            className={`tp-chip${lead ? '' : ' is-empty'}`}
            testId="tp-new-lead"
            value={lead}
            options={[
              { value: '', label: t('common.noLead'), icon: <span className="track-avatar track-avatar-empty" aria-hidden /> },
              ...(meta?.members ?? []).map((m) => ({
                value: m.id,
                label: personName(m),
                keywords: m.email,
                icon: <span className="track-avatar">{personName(m).charAt(0).toUpperCase()}</span>,
              })),
            ]}
            onSelect={(v) => setLead(v)}
            trigger={
              <>
                <TrackIcon name="user" size={13} />
                <span className="track-inline-text">{lead ? personName(meta?.members.find((m) => m.id === lead)) : t('plan.lead')}</span>
              </>
            }
          />
          <KeyPicker
            ariaLabel={t('plan.team')}
            className={`tp-chip${team ? '' : ' is-empty'}`}
            testId="tp-new-team"
            value={team}
            options={[{ value: '', label: t('common.none') }, ...(meta?.teams ?? []).map((m) => ({ value: m.id, label: m.name }))]}
            onSelect={(v) => {
              setTeam(v);
              // Otro team líder puede tener otros estados: se queda la categoría del elegido.
              setStatus((cur) => statusDefOf(meta, cur)?.category ?? cur);
            }}
            trigger={
              <>
                <TrackIcon name="team" size={13} />
                <span className="track-inline-text">{team ? (meta?.teams.find((m) => m.id === team)?.name ?? '') : t('plan.team')}</span>
              </>
            }
          />
          <DateChip
            value={start || null}
            onChange={(d) => setStart(d ?? '')}
            label={t('plan.startDate')}
            emptyLabel={t('plan.startDate')}
            locale={locale}
            icon={<TrackIcon name="calendar" size={13} />}
            testId="tp-new-start"
          />
          <DateChip
            value={target || null}
            onChange={(d) => setTarget(d ?? '')}
            label={t('plan.targetDate')}
            emptyLabel={t('plan.targetDate')}
            locale={locale}
            icon={<TrackIcon name="flag" size={13} />}
            testId="tp-new-target"
          />
        </div>
        {template && (
          <p className="ui-help" role="status" data-testid="tp-new-template-note">
            {t('templates.willCreate', { milestones: template.milestones, issues: template.issues })}
            {template.issues > 0 && !team && template.teams === 0 ? ` ${t('templates.needsTeam')}` : ''}
            {template.datedMilestones && !start ? ` ${t('templates.datesFromStart')}` : ''}
          </p>
        )}
      </form>
    </Modal>
  );
}
