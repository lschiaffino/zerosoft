'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { treeOrder, withDescendants } from '@/lib/crm-team-tree-shared';

interface Person {
  id: string;
  label: string;
}

interface Team {
  id: string;
  name: string;
  members: string[];
  /** Equipo padre (null = de primer nivel). */
  parentId: string | null;
  /** Miembros para los que es su equipo principal (los demás lo tienen de equipo extra). */
  primaryMembers?: string[];
}

type WriteLevel = 'all' | 'team' | 'mine' | 'none';
const WRITE_LEVELS: WriteLevel[] = ['all', 'team', 'mine', 'none'];
const RANK: Record<WriteLevel, number> = { none: 0, mine: 1, team: 2, all: 3 };

interface Props {
  visibility: 'all' | 'mine' | 'team';
  /** Qué editan y qué borran los members (lib/crm-record-access.ts); nunca más que lo que ven. */
  editLevel?: WriteLevel;
  deleteLevel?: WriteLevel;
  teams: Team[];
  people: Person[];
  canEdit: boolean;
}

/**
 * Visibilidad de registros para members (todos / solo los suyos / los de su
 * equipo) y equipos de venta (grupos de members que comparten visibilidad).
 * Los equipos se anidan como en HubSpot: los de un equipo ven también lo de
 * sus subequipos (lib/crm-team-tree.ts), nunca lo del padre.
 */
export default function AccessPanel({
  visibility: initialVisibility,
  editLevel = 'all',
  deleteLevel = 'all',
  teams: initialTeams,
  people,
  canEdit,
}: Props) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [visibility, setVisibility] = useState(initialVisibility);
  const [levels, setLevels] = useState<{ edit: WriteLevel; delete: WriteLevel }>({ edit: editLevel, delete: deleteLevel });
  /** Lo que vale: editar y borrar nunca pasan de lo que ve (como en el servidor). */
  const effective = (level: WriteLevel): WriteLevel => (RANK[level] <= RANK[visibility] ? level : visibility);
  const [teams, setTeams] = useState<Team[]>(initialTeams);
  const [newName, setNewName] = useState('');
  const [newParent, setNewParent] = useState('');
  const parents = new Map(teams.map((x) => [x.id, x.parentId]));
  const ordered = treeOrder(teams);
  const nameOf = (id: string) => teams.find((x) => x.id === id)?.name ?? '';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function saveVisibility(v: Props['visibility']) {
    setVisibility(v);
    setError(null);
    const res = await fetch('/api/crm/visibility', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ visibility: v }),
    }).catch(() => null);
    if (!res?.ok) setError(t('errors.generic'));
    else router.refresh();
  }

  async function saveLevel(action: 'edit' | 'delete', level: WriteLevel) {
    const before = levels;
    setLevels((prev) => ({ ...prev, [action]: level }));
    setError(null);
    const res = await fetch('/api/crm/visibility', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ [action]: level }),
    }).catch(() => null);
    if (!res?.ok) {
      setLevels(before);
      setError(t('errors.generic'));
    } else router.refresh();
  }

  async function createTeam() {
    if (!newName.trim() || busy) return;
    setBusy(true);
    const res = await fetch('/api/crm/sales-teams', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: newName.trim(), members: [], parentId: newParent || null }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      const team = (await res.json()) as Team;
      setTeams((prev) => [...prev, team]);
      setNewName('');
      setNewParent('');
      setError(null);
    } else setError(await errorOf(res));
  }

  async function errorOf(res: Response | null): Promise<string> {
    const code = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined;
    return code === 'invalid_parent' || code === 'too_deep' ? t(`access.errors.${code}`) : t('errors.generic');
  }

  /** El equipo principal de cada persona lo decide el servidor (el elegido, o el más viejo de los suyos). */
  async function reloadTeams() {
    const res = await fetch('/api/crm/sales-teams').catch(() => null);
    if (res?.ok) setTeams(((await res.json()) as { teams: Team[] }).teams);
  }

  async function patchTeam(id: string, patch: Partial<Pick<Team, 'name' | 'members' | 'parentId'>> & { primaryFor?: string[] }) {
    const before = teams;
    const { primaryFor, ...local } = patch;
    setTeams((prev) =>
      prev.map((x) => {
        if (primaryFor) {
          // Optimista: pasa a ser el principal de esas personas y deja de serlo de los demás equipos.
          const others = (x.primaryMembers ?? []).filter((m) => !primaryFor.includes(m));
          return x.id === id ? { ...x, ...local, primaryMembers: [...others, ...primaryFor] } : { ...x, primaryMembers: others };
        }
        return x.id === id ? { ...x, ...local } : x;
      }),
    );
    const res = await fetch(`/api/crm/sales-teams/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(patch),
    }).catch(() => null);
    if (!res?.ok) {
      setError(await errorOf(res));
      // Lo que el servidor no guardó no queda en pantalla (un padre rechazado o un principal, sobre todo).
      if (patch.parentId !== undefined || primaryFor) setTeams(before);
    } else {
      setError(null);
      if (patch.members || primaryFor) await reloadTeams();
    }
  }

  /** Personas en dos o más equipos: eligen su equipo principal (los demás son extra). */
  const multi = people
    .map((p) => ({ person: p, mine: ordered.filter((x) => x.members.includes(p.id)) }))
    .filter((x) => x.mine.length > 1);

  async function deleteTeam(id: string) {
    if (!confirm(t('access.deleteTeamConfirm'))) return;
    const res = await fetch(`/api/crm/sales-teams/${id}`, {
      method: 'DELETE',
    }).catch(() => null);
    // Sus subequipos quedan de primer nivel (como en el servidor).
    if (res?.ok) setTeams((prev) => prev.filter((x) => x.id !== id).map((x) => (x.parentId === id ? { ...x, parentId: null } : x)));
  }

  return (
    <div className="access-panel">
      <fieldset className="access-vis" disabled={!canEdit}>
        <legend className="section-label">{t('access.visibility')}</legend>
        {(['all', 'mine', 'team'] as const).map((v) => (
          <label key={v} className="access-radio">
            <input
              type="radio"
              name="crm-visibility"
              value={v}
              checked={visibility === v}
              onChange={() => saveVisibility(v)}
              data-testid={`visibility-${v}`}
            />
            <span className="access-vis-text">
              <strong>{t(`access.vis.${v}`)}</strong>
              <span className="ui-help">{t(`access.visDesc.${v}`)}</span>
            </span>
          </label>
        ))}
        <p className="muted access-note">{t('access.adminsSeeAll')}</p>
      </fieldset>

      <fieldset className="access-vis access-write" disabled={!canEdit} data-testid="crm-access-write">
        <legend className="section-label">{t('access.write.title')}</legend>
        {(['edit', 'delete'] as const).map((action) => (
          <label key={action} className="access-write-row">
            <span className="access-vis-text">
              <strong>{t(`access.write.${action}`)}</strong>
              <span className="ui-help">{t(`access.write.${action}Desc`)}</span>
            </span>
            <select
              className="input"
              value={effective(levels[action])}
              onChange={(e) => saveLevel(action, e.target.value as WriteLevel)}
              data-testid={`crm-access-${action}`}
            >
              {WRITE_LEVELS.map((level) => (
                <option key={level} value={level} disabled={RANK[level] > RANK[visibility]}>
                  {t(`access.write.level.${level}`)}
                </option>
              ))}
            </select>
          </label>
        ))}
        <p className="muted access-note">{t('access.write.note')}</p>
      </fieldset>

      <div className="access-teams">
        <p className="section-label">{t('access.teams')}</p>
        <p className="muted access-note">{t('access.teamsDesc')}</p>
        {teams.length === 0 && <p className="ui-help">{t('access.noTeams')}</p>}
        {teams.length > 0 && (
          <ul className="access-team-list" data-testid="crm-team-tree">
            {ordered.map((team) => {
              // Un equipo no puede quedar dentro de sí mismo ni de uno de sus subequipos.
              const blocked = withDescendants([team.id], parents);
              const below = [...blocked].filter((id) => id !== team.id).map(nameOf).sort((a, b) => a.localeCompare(b));
              return (
              <li
                key={team.id}
                className="access-team"
                data-testid="crm-team-row"
                data-team-id={team.id}
                data-depth={team.depth}
                style={team.depth ? { paddingInlineStart: `${Math.min(team.depth, 4) * 24}px` } : undefined}
              >
                <div className="access-team-head">
                  <input
                    className="input"
                    defaultValue={team.name}
                    onBlur={(e) =>
                      e.target.value.trim() && e.target.value !== team.name && patchTeam(team.id, { name: e.target.value.trim() })
                    }
                    aria-label={t('access.teamName')}
                    disabled={!canEdit}
                  />
                  <label className="access-parent">
                    <span className="ui-help">{t('access.parentTeam')}</span>
                    <select
                      className="input"
                      value={team.parentId ?? ''}
                      onChange={(e) => patchTeam(team.id, { parentId: e.target.value || null })}
                      disabled={!canEdit}
                      data-testid="crm-team-parent"
                    >
                      <option value="">{t('access.noParent')}</option>
                      {ordered
                        .filter((o) => !blocked.has(o.id))
                        .map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  {canEdit && (
                    <button type="button" className="btn btn-ghost btn-danger btn-sm" onClick={() => deleteTeam(team.id)}>
                      {t('common.delete')}
                    </button>
                  )}
                </div>
                {below.length > 0 && (
                  <p className="ui-help access-below" data-testid="crm-team-sees-below">
                    {t('access.seesBelow', { names: below.join(', ') })}
                  </p>
                )}
                <div className="access-members">
                  {people.map((p) => (
                    <label key={p.id} className="fb-check">
                      <input
                        type="checkbox"
                        checked={team.members.includes(p.id)}
                        onChange={(e) =>
                          patchTeam(team.id, {
                            members: e.target.checked ? [...team.members, p.id] : team.members.filter((m) => m !== p.id),
                          })
                        }
                        disabled={!canEdit}
                      />
                      {p.label}
                    </label>
                  ))}
                </div>
              </li>
              );
            })}
          </ul>
        )}
        {multi.length > 0 && (
          <div className="access-primary" data-testid="crm-primary-teams">
            <p className="section-label">{t('access.primaryTeams')}</p>
            <p className="muted access-note">{t('access.primaryTeamsDesc')}</p>
            <ul className="access-primary-list">
              {multi.map(({ person, mine }) => {
                const current = mine.find((x) => x.primaryMembers?.includes(person.id))?.id ?? '';
                return (
                  <li key={person.id} className="access-primary-row" data-testid="crm-primary-team-row" data-person-id={person.id}>
                    <label className="access-primary-name" htmlFor={`crm-primary-${person.id}`}>
                      {person.label}
                    </label>
                    <select
                      id={`crm-primary-${person.id}`}
                      className="input"
                      value={current}
                      onChange={(e) => e.target.value && patchTeam(e.target.value, { primaryFor: [person.id] })}
                      disabled={!canEdit}
                      data-testid="crm-primary-team"
                    >
                      {!current && <option value="">{t('access.pickPrimary')}</option>}
                      {mine.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {canEdit && (
          <div className="access-new">
            <input
              className="input"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && createTeam()}
              placeholder={t('access.teamNamePh')}
              aria-label={t('access.teamName')}
            />
            {teams.length > 0 && (
              <select
                className="input"
                value={newParent}
                onChange={(e) => setNewParent(e.target.value)}
                aria-label={t('access.parentTeam')}
                data-testid="crm-new-team-parent"
              >
                <option value="">{t('access.noParent')}</option>
                {ordered.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            )}
            <button type="button" className="btn btn-secondary btn-sm" onClick={createTeam} disabled={busy || !newName.trim()}>
              {t('access.createTeam')}
            </button>
          </div>
        )}
      </div>
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}
