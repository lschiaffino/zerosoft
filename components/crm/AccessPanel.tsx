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

type Visibility = 'all' | 'mine' | 'team';
const VIS_RANK: Record<Visibility, number> = { mine: 1, team: 2, all: 3 };

type ObjectEntity = 'contact' | 'company' | 'deal' | 'lead' | 'ticket';
const OBJECT_ENTITIES: ObjectEntity[] = ['contact', 'company', 'deal', 'lead', 'ticket'];
/** Nivel propio de un objeto (lib/crm-record-access.ts): null = el de todos los members. */
type ObjectLevels = Partial<Record<ObjectEntity, { edit: WriteLevel | null; delete: WriteLevel | null }>>;

/** Excepción de una persona (lib/crm-member-access.ts): null = el nivel de todos los members. */
interface Override {
  personId: string;
  visibility: Visibility | null;
  edit: WriteLevel | null;
  delete: WriteLevel | null;
}

interface Props {
  visibility: Visibility;
  /** Qué editan y qué borran los members (lib/crm-record-access.ts); nunca más que lo que ven. */
  editLevel?: WriteLevel;
  deleteLevel?: WriteLevel;
  /** Objetos con su propio nivel de edición o borrado, como los permisos por objeto de HubSpot. */
  objectLevels?: ObjectLevels;
  teams: Team[];
  people: Person[];
  /** Personas con rol member: las únicas que pueden tener una excepción (admins y owner hacen todo). */
  members?: Person[];
  overrides?: Override[];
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
  objectLevels: initialObjectLevels = {},
  teams: initialTeams,
  people,
  members = [],
  overrides: initialOverrides = [],
  canEdit,
}: Props) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [visibility, setVisibility] = useState(initialVisibility);
  const [levels, setLevels] = useState<{ edit: WriteLevel; delete: WriteLevel }>({ edit: editLevel, delete: deleteLevel });
  /** Lo que vale: editar y borrar nunca pasan de lo que ve (como en el servidor). */
  const effective = (level: WriteLevel): WriteLevel => (RANK[level] <= RANK[visibility] ? level : visibility);
  const [overrides, setOverrides] = useState<Override[]>(initialOverrides);
  const [objectLevels, setObjectLevels] = useState<ObjectLevels>(initialObjectLevels);
  const [adding, setAdding] = useState('');
  const memberName = (id: string) => members.find((m) => m.id === id)?.label ?? people.find((p) => p.id === id)?.label ?? '';
  const withoutOverride = members.filter((m) => !overrides.some((o) => o.personId === m.id));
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

  /** Cambia el nivel propio de un objeto para editar o borrar ('' = el de todos). */
  async function saveObjectLevel(entity: ObjectEntity, action: 'edit' | 'delete', raw: string) {
    const before = objectLevels;
    const value = raw === '' ? null : (raw as WriteLevel);
    setObjectLevels((prev) => {
      const cur = prev[entity] ?? { edit: null, delete: null };
      return { ...prev, [entity]: { ...cur, [action]: value } };
    });
    setError(null);
    const res = await fetch('/api/crm/visibility', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ objects: { [entity]: { [action]: value } } }),
    }).catch(() => null);
    if (!res?.ok) {
      setObjectLevels(before);
      setError(t('errors.generic'));
    } else router.refresh();
  }

  /** Cambia un nivel de la excepción de una persona ('' = el de todos). */
  async function savePersonLevel(personId: string, key: 'visibility' | 'edit' | 'delete', raw: string) {
    const before = overrides;
    const value = raw === '' ? null : raw;
    setOverrides((prev) => prev.map((o) => (o.personId === personId ? ({ ...o, [key]: value } as Override) : o)));
    setError(null);
    const res = await fetch('/api/crm/visibility/members', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ personId, [key]: value }),
    }).catch(() => null);
    if (!res?.ok) {
      setOverrides(before);
      setError(t('errors.generic'));
    }
  }

  async function removeOverride(personId: string) {
    const before = overrides;
    setOverrides((prev) => prev.filter((o) => o.personId !== personId));
    setError(null);
    const res = await fetch(`/api/crm/visibility/members?personId=${encodeURIComponent(personId)}`, { method: 'DELETE' }).catch(() => null);
    if (!res?.ok) {
      setOverrides(before);
      setError(t('errors.generic'));
    }
  }

  /** Suma a la persona con los niveles de todos; se guarda al cambiar el primero. */
  function addOverride(personId: string) {
    if (!personId) return;
    setOverrides((prev) => [...prev, { personId, visibility: null, edit: null, delete: null }]);
    setAdding('');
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
        <div className="access-objects" data-testid="crm-access-objects">
          <p className="section-label">{t('access.write.objects.title')}</p>
          <p className="muted access-note">{t('access.write.objects.desc')}</p>
          <table className="access-objects-table">
            <thead>
              <tr>
                <th scope="col">{t('access.write.objects.object')}</th>
                <th scope="col">{t('access.write.edit')}</th>
                <th scope="col">{t('access.write.delete')}</th>
              </tr>
            </thead>
            <tbody>
              {OBJECT_ENTITIES.map((entity) => (
                <tr key={entity} data-testid="crm-access-object" data-entity={entity}>
                  <th scope="row">{t(`access.write.objects.entity.${entity}`)}</th>
                  {(['edit', 'delete'] as const).map((action) => {
                    const own = objectLevels[entity]?.[action] ?? null;
                    const objectName = t(`access.write.objects.entity.${entity}`);
                    return (
                      <td key={action} data-label={t(`access.write.${action}`)}>
                        <select
                          className="input"
                          value={own ? effective(own) : ''}
                          onChange={(e) => saveObjectLevel(entity, action, e.target.value)}
                          aria-label={t(`access.write.objects.${action}For`, { object: objectName })}
                          data-testid={`crm-access-object-${action}`}
                        >
                          <option value="">{t('access.write.objects.same', { level: t(`access.write.level.${effective(levels[action])}`) })}</option>
                          {WRITE_LEVELS.map((level) => (
                            <option key={level} value={level} disabled={RANK[level] > RANK[visibility]}>
                              {t(`access.write.level.${level}`)}
                            </option>
                          ))}
                        </select>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </fieldset>

      {canEdit && (
        <div className="access-people" data-testid="crm-access-people">
          <p className="section-label">{t('access.people.title')}</p>
          <p className="muted access-note">{t('access.people.desc')}</p>
          {overrides.length === 0 && (
            <p className="ui-help" data-testid="crm-access-people-empty">
              {members.length ? t('access.people.none') : t('access.people.noMembers')}
            </p>
          )}
          {overrides.length > 0 && (
            <ul className="access-people-list">
              {overrides.map((o) => {
                const name = memberName(o.personId);
                // Lo que ve esta persona: su nivel o el de todos. Editar y borrar nunca pasan de ahí.
                const sees = o.visibility ?? visibility;
                const capped = (level: WriteLevel) => RANK[level] > VIS_RANK[sees];
                return (
                  <li key={o.personId} className="access-person" data-testid="crm-access-person" data-person-id={o.personId}>
                    <div className="access-person-head">
                      <strong className="access-person-name">{name}</strong>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => removeOverride(o.personId)}
                        aria-label={t('access.people.removeFor', { name })}
                        data-testid="crm-access-person-remove"
                      >
                        {t('access.people.remove')}
                      </button>
                    </div>
                    <div className="access-person-levels">
                      <label className="access-person-level">
                        <span className="ui-help">{t('access.people.sees')}</span>
                        <select
                          className="input"
                          value={o.visibility ?? ''}
                          onChange={(e) => savePersonLevel(o.personId, 'visibility', e.target.value)}
                          data-testid="crm-access-person-visibility"
                        >
                          <option value="">{t('access.people.default', { level: t(`access.vis.${visibility}`) })}</option>
                          {(['all', 'team', 'mine'] as const).map((v) => (
                            <option key={v} value={v}>
                              {t(`access.vis.${v}`)}
                            </option>
                          ))}
                        </select>
                      </label>
                      {(['edit', 'delete'] as const).map((action) => {
                        const current = o[action];
                        // El de todos, topado por lo que ve esta persona (como en el servidor).
                        const fallback: WriteLevel = capped(levels[action]) ? sees : levels[action];
                        return (
                          <label key={action} className="access-person-level">
                            <span className="ui-help">{t(`access.people.${action}`)}</span>
                            <select
                              className="input"
                              value={current && !capped(current) ? current : current ? sees : ''}
                              onChange={(e) => savePersonLevel(o.personId, action, e.target.value)}
                              data-testid={`crm-access-person-${action}`}
                            >
                              <option value="">{t('access.people.default', { level: t(`access.write.level.${fallback}`) })}</option>
                              {WRITE_LEVELS.map((level) => (
                                <option key={level} value={level} disabled={capped(level)}>
                                  {t(`access.write.level.${level}`)}
                                </option>
                              ))}
                            </select>
                          </label>
                        );
                      })}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {withoutOverride.length > 0 && (
            <label className="access-person-add">
              <span className="ui-help">{t('access.people.add')}</span>
              <select
                className="input"
                value={adding}
                onChange={(e) => addOverride(e.target.value)}
                data-testid="crm-access-person-add"
              >
                <option value="">{t('access.people.pick')}</option>
                {withoutOverride.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}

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
