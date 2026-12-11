'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import FormSection from '@/components/ui/FormSection';
import EmptyState from '@/components/ui/EmptyState';
import KeyPicker from '@/components/track/KeyPicker';
import TrackIcon from '@/components/track/TrackIcon';
import { Popover } from '@/components/track/InlineEditors';
import { STATUS_PALETTE } from '@/lib/track-color';
import { canArchivePlanStatus, planStatusSource, sortPlanStatuses, teamChain, type PlanStatusDef } from '@/lib/track-plan-status-core';
import { PLAN_STATUSES, type PlanStatus } from '@/lib/track-planning-schema';
import { api, LoadingRows, PlanStatusIcon } from './shared';

/**
 * Ajustes › Estados de project (como Linear "Project statuses"): los del
 * workspace y, por team, si usa los suyos o hereda (del team padre más
 * cercano que tenga propios, o del workspace). Cada
 * estado es de una de las seis categorías fijas; se crea, renombra, recolorea,
 * reordena (dentro de su categoría) y archiva. Solo admins editan.
 */
export default function PlanStatusesSettings({ isAdmin }: { isAdmin: boolean }) {
  const t = useTranslations('trackPlanning');
  const [rows, setRows] = useState<PlanStatusDef[] | null>(null);
  const [teams, setTeams] = useState<Array<{ id: string; name: string }>>([]);
  const [parents, setParents] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState('');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<PlanStatus>('in_progress');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const [s, m] = await Promise.all([
      api<{ rows: PlanStatusDef[]; parents?: Record<string, string> }>('/api/track/plan-statuses'),
      api<{ teams: Array<{ id: string; name: string }> }>('/api/track/plans?meta=only'),
    ]);
    if (!s.ok) {
      setFailed(true);
      setRows([]);
      return;
    }
    setRows(s.data.rows);
    setParents(s.data.parents ?? {});
    if (m.ok) setTeams(m.data.teams ?? []);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const fail = (status: number, code?: string) =>
    setError(status === 403 ? t('statusSettings.adminOnly') : code === 'last_in_category' ? t('statusSettings.lastInCategory') : t('common.saveError'));

  const teamId = scope || null;
  const own = teamId ? (rows ?? []).some((s) => s.project_id === teamId) : true;
  const list = sortPlanStatuses((rows ?? []).filter((s) => s.project_id === teamId));
  const label = (s: PlanStatusDef) => s.name.trim() || t(`status.${s.category}`);
  const teamName = (id: string) => teams.find((x) => x.id === id)?.name ?? '';
  // De dónde salen los estados de un team que no tiene propios: el padre más cercano con propios, o el workspace.
  const inheritedFrom = (id: string) => planStatusSource(rows ?? [], parents[id] ?? null, parents);
  const hasParent = (id: string) => teamChain(id, parents).length > 1;

  async function patch(id: string, body: Record<string, unknown>): Promise<boolean> {
    setError(null);
    const res = await api<{ rows: PlanStatusDef[]; error?: string }>(`/api/track/plan-statuses/${id}`, 'PATCH', body);
    if (!res.ok) {
      fail(res.status, res.data.error);
      return false;
    }
    setRows(res.data.rows);
    return true;
  }

  async function move(s: PlanStatusDef, dir: -1 | 1) {
    const same = list.filter((x) => x.category === s.category);
    const i = same.findIndex((x) => x.id === s.id);
    const j = i + dir;
    if (j < 0 || j >= same.length) return;
    const nextSame = [...same];
    [nextSame[i], nextSame[j]] = [nextSame[j], nextSame[i]];
    // El orden se manda entero (todas las categorías del alcance); la categoría manda igual.
    const order = PLAN_STATUSES.flatMap((c) => (c === s.category ? nextSame : list.filter((x) => x.category === c))).map((x) => x.id);
    await patch(s.id, { order });
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim() || busy) return;
    setBusy(true);
    setError(null);
    const res = await api<PlanStatusDef & { error?: string }>('/api/track/plan-statuses', 'POST', {
      category: newCategory,
      name: newName.trim(),
      teamId,
    });
    setBusy(false);
    if (!res.ok) return fail(res.status, res.data.error);
    setRows((cur) => [...(cur ?? []), res.data]);
    setNewName('');
  }

  async function setTeamMode(mode: 'own' | 'inherit') {
    if (!teamId || busy) return;
    setBusy(true);
    setError(null);
    const res = await api<{ rows: PlanStatusDef[]; error?: string }>('/api/track/plan-statuses', 'POST', { teamMode: mode, teamId });
    setBusy(false);
    if (!res.ok) return fail(res.status, res.data.error);
    setRows(res.data.rows);
  }

  const scopeName = teamId ? (teams.find((x) => x.id === teamId)?.name ?? '') : t('statusSettings.workspace');

  return (
    <FormSection title={t('statusSettings.title')} description={t('statusSettings.help')}>
      <div className="tp-statuses" data-testid="tp-statuses-settings">
        <div className="tp-statuses-scope">
          <KeyPicker
            ariaLabel={t('statusSettings.scope')}
            className="tp-chip"
            testId="tp-statuses-scope"
            value={scope}
            options={[
              { value: '', label: t('statusSettings.workspace') },
              ...teams.map((x) => ({
                value: x.id,
                label: x.name,
                meta: (rows ?? []).some((s) => s.project_id === x.id)
                  ? t('statusSettings.ownShort')
                  : inheritedFrom(x.id)
                    ? t('statusSettings.inheritsFromShort', { team: teamName(inheritedFrom(x.id) as string) })
                    : t('statusSettings.inheritsShort'),
                icon: <TrackIcon name="team" size={13} />,
              })),
            ]}
            onSelect={(v) => setScope(v)}
            trigger={
              <>
                <TrackIcon name={teamId ? 'team' : 'settings'} size={12} />
                <span className="track-inline-text">{scopeName}</span>
              </>
            }
          />
          {teamId && isAdmin && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void setTeamMode(own ? 'inherit' : 'own')}
              aria-busy={busy || undefined}
              data-testid={own ? 'tp-statuses-inherit' : 'tp-statuses-own'}
            >
              {own ? (hasParent(teamId) ? t('statusSettings.useParent') : t('statusSettings.useWorkspace')) : t('statusSettings.useOwn')}
            </button>
          )}
        </div>
        {error && (
          <p className="ui-error" role="alert">
            {error}
          </p>
        )}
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
        ) : !own ? (
          <p className="ui-help" data-testid="tp-statuses-inherits" data-source={(teamId && inheritedFrom(teamId)) || 'workspace'}>
            {teamId && inheritedFrom(teamId)
              ? t('statusSettings.teamInheritsFrom', { team: scopeName, parent: teamName(inheritedFrom(teamId) as string) })
              : t('statusSettings.teamInherits', { team: scopeName })}
          </p>
        ) : (
          <fieldset className="track-x-fieldset" disabled={!isAdmin}>
            {PLAN_STATUSES.map((cat) => {
              const items = list.filter((s) => s.category === cat);
              return (
                <section key={cat} className="tp-statuses-cat" aria-label={t(`status.${cat}`)} data-testid={`tp-statuses-cat-${cat}`}>
                  <h3 className="track-labels-section-title">{t(`status.${cat}`)}</h3>
                  <ul className="track-status-list" role="list">
                    {items.map((s, i) => (
                      <li key={s.id} className="track-status-item" data-testid="tp-status-row" data-status-id={s.id}>
                        <Popover
                          ariaLabel={`${t('statusSettings.color')}: ${label(s)}`}
                          className="track-status-color-btn"
                          width={196}
                          disabled={!isAdmin}
                          trigger={<PlanStatusIcon status={s.category} color={s.color} />}
                        >
                          {(close) => (
                            <div className="track-status-palette" role="group" aria-label={t('statusSettings.color')}>
                              <button
                                type="button"
                                role="menuitemradio"
                                aria-checked={!s.color}
                                aria-label={t('statusSettings.categoryColor')}
                                title={t('statusSettings.categoryColor')}
                                className="track-status-swatch tp-status-swatch-default"
                                onClick={() => {
                                  close();
                                  void patch(s.id, { color: null });
                                }}
                              >
                                <PlanStatusIcon status={s.category} />
                              </button>
                              {STATUS_PALETTE.map((c) => (
                                <button
                                  key={c}
                                  type="button"
                                  role="menuitemradio"
                                  aria-checked={s.color?.toLowerCase() === c}
                                  aria-label={c}
                                  className="track-status-swatch"
                                  style={{ background: c }}
                                  onClick={() => {
                                    close();
                                    void patch(s.id, { color: c });
                                  }}
                                />
                              ))}
                            </div>
                          )}
                        </Popover>
                        <input
                          key={`${s.id}:${s.name}`}
                          className="input track-status-name"
                          defaultValue={label(s)}
                          placeholder={t(`status.${s.category}`)}
                          aria-label={`${t('statusSettings.name')}: ${label(s)}`}
                          maxLength={60}
                          data-testid="tp-status-name"
                          onBlur={async (e) => {
                            const el = e.target;
                            const v = el.value.trim();
                            // Sin cambios (o el nombre de fábrica tal cual): nada. Vacío vuelve al de fábrica.
                            if (v === label(s)) return;
                            if (!(await patch(s.id, { name: v }))) el.value = label(s);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                            if (e.key === 'Escape') {
                              (e.target as HTMLInputElement).value = label(s);
                              (e.target as HTMLInputElement).blur();
                            }
                          }}
                        />
                        <span className="track-status-tools">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm btn-icon"
                            onClick={() => void move(s, -1)}
                            disabled={i === 0}
                            aria-label={`${t('statusSettings.moveUp')}: ${label(s)}`}
                            title={t('statusSettings.moveUp')}
                          >
                            <TrackIcon name="up" />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm btn-icon"
                            onClick={() => void move(s, 1)}
                            disabled={i === items.length - 1}
                            aria-label={`${t('statusSettings.moveDown')}: ${label(s)}`}
                            title={t('statusSettings.moveDown')}
                          >
                            <TrackIcon name="down" />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm btn-icon track-status-remove"
                            onClick={() => void patch(s.id, { archived: true })}
                            disabled={!canArchivePlanStatus(rows, s.id)}
                            aria-label={`${t('statusSettings.archive')}: ${label(s)}`}
                            title={canArchivePlanStatus(rows, s.id) ? t('statusSettings.archive') : t('statusSettings.lastInCategory')}
                            data-testid="tp-status-archive"
                          >
                            <TrackIcon name="archive" />
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
            {isAdmin ? (
              <form className="track-status-add" onSubmit={add} data-testid="tp-status-add">
                <input
                  className="input"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={t('statusSettings.newPlaceholder')}
                  aria-label={t('statusSettings.newPlaceholder')}
                  maxLength={60}
                  data-testid="tp-status-new-name"
                />
                <select
                  className="select"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as PlanStatus)}
                  aria-label={t('statusSettings.category')}
                  data-testid="tp-status-new-category"
                >
                  {PLAN_STATUSES.map((c) => (
                    <option key={c} value={c}>
                      {t(`status.${c}`)}
                    </option>
                  ))}
                </select>
                <button type="submit" className="btn btn-sm" disabled={!newName.trim()} aria-busy={busy || undefined} data-testid="tp-status-add-submit">
                  {t('statusSettings.add')}
                </button>
              </form>
            ) : (
              <p className="ui-help">{t('statusSettings.adminOnly')}</p>
            )}
          </fieldset>
        )}
      </div>
    </FormSection>
  );
}
