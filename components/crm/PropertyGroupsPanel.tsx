'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';

interface Group {
  name: string;
  count: number;
}

interface Props {
  /** Grupos de cada objeto, en el orden de sus tarjetas en la ficha (lib/crm-property-groups.ts). */
  initialGroups: Record<string, Group[]>;
  entities: Array<{ value: string; label: string }>;
}

/**
 * Grupos de propiedades en un solo lugar (como "Property groups" de HubSpot):
 * por objeto, renombrar (si el nombre ya es de otro grupo, se juntan), subir o
 * bajar (el orden de las tarjetas en la ficha) y borrar pasando sus
 * propiedades a otro grupo o a ninguno. Solo admins.
 */
export default function PropertyGroupsPanel({ initialGroups, entities }: Props) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [entity, setEntity] = useState(entities[0]?.value ?? 'contacts');
  const [byEntity, setByEntity] = useState(initialGroups);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Grupo que se está por borrar y a dónde van sus propiedades ('' = sin grupo). */
  const [deleting, setDeleting] = useState<{ name: string; moveTo: string } | null>(null);
  const groups = byEntity[entity] ?? [];

  async function send(res: Promise<Response | null>) {
    setBusy(true);
    setError(null);
    const r = await res;
    setBusy(false);
    const data = (await r?.json().catch(() => null)) as { groups?: Group[]; error?: string } | null;
    if (!r?.ok || !data?.groups) {
      const code = data?.error;
      setError(code === 'group_not_found' || code === 'invalid_group' ? t(`propertyGroups.errors.${code}`) : t('errors.generic'));
      return false;
    }
    setByEntity((prev) => ({ ...prev, [entity]: data.groups! }));
    router.refresh();
    return true;
  }

  const patch = (body: Record<string, string>) =>
    send(
      fetch('/api/crm/property-groups', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ entity, ...body }),
      }).catch(() => null),
    );

  async function rename(group: Group, value: string) {
    const next = value.trim();
    if (!next || next === group.name) return;
    await patch({ name: group.name, rename: next });
  }

  async function confirmDelete() {
    if (!deleting) return;
    const qs = new URLSearchParams({ entity, name: deleting.name, ...(deleting.moveTo ? { moveTo: deleting.moveTo } : {}) });
    if (await send(fetch(`/api/crm/property-groups?${qs}`, { method: 'DELETE' }).catch(() => null))) setDeleting(null);
  }

  return (
    <div className="pg-panel" data-testid="property-groups">
      <label className="pg-entity">
        <span className="ui-help">{t('propertyGroups.object')}</span>
        <select
          className="filter-select"
          value={entity}
          onChange={(e) => {
            setEntity(e.target.value);
            setDeleting(null);
            setError(null);
          }}
          data-testid="pg-entity"
        >
          {entities.map((en) => (
            <option key={en.value} value={en.value}>
              {en.label}
            </option>
          ))}
        </select>
      </label>
      {groups.length === 0 ? (
        <p className="ui-help" data-testid="pg-empty">
          {t('propertyGroups.empty')}
        </p>
      ) : (
        <ol className="pg-list">
          {groups.map((g, i) => (
            <li key={`${entity}:${g.name}`} className="pg-row" data-testid="pg-row" data-group={g.name}>
              <div className="pg-head">
                <input
                  className="input pg-name"
                  defaultValue={g.name}
                  maxLength={80}
                  aria-label={t('propertyGroups.name')}
                  disabled={busy}
                  onBlur={(e) => void rename(g, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                    if (e.key === 'Escape') {
                      e.currentTarget.value = g.name;
                      e.currentTarget.blur();
                    }
                  }}
                  data-testid="pg-name"
                />
                <span className="ui-help pg-count">{t('propertyGroups.count', { count: g.count })}</span>
                <span className="pg-actions">
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={busy || i === 0}
                    onClick={() => void patch({ name: g.name, move: 'up' })}
                    aria-label={t('propertyGroups.moveUp', { name: g.name })}
                    title={t('propertyGroups.moveUp', { name: g.name })}
                    data-testid="pg-up"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M6 15l6-6 6 6" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={busy || i === groups.length - 1}
                    onClick={() => void patch({ name: g.name, move: 'down' })}
                    aria-label={t('propertyGroups.moveDown', { name: g.name })}
                    title={t('propertyGroups.moveDown', { name: g.name })}
                    data-testid="pg-down"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busy}
                    onClick={() => setDeleting({ name: g.name, moveTo: '' })}
                    data-testid="pg-delete"
                  >
                    {t('propertyGroups.delete')}
                  </button>
                </span>
              </div>
              {deleting?.name === g.name && (
                <div className="pg-confirm" role="group" aria-label={t('propertyGroups.deleteTitle', { name: g.name })} data-testid="pg-confirm">
                  <label className="pg-move">
                    <span className="ui-help">{t('propertyGroups.moveTo')}</span>
                    <select
                      className="filter-select"
                      value={deleting.moveTo}
                      onChange={(e) => setDeleting({ name: g.name, moveTo: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setDeleting(null);
                      }}
                      autoFocus
                      data-testid="pg-move-to"
                    >
                      <option value="">{t('propertyGroups.noGroup')}</option>
                      {groups
                        .filter((o) => o.name !== g.name)
                        .map((o) => (
                          <option key={o.name} value={o.name}>
                            {o.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <span className="pg-actions">
                    <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => void confirmDelete()} data-testid="pg-confirm-delete">
                      {t('propertyGroups.confirmDelete')}
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setDeleting(null)}>
                      {t('common.cancel')}
                    </button>
                  </span>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {error && (
        <p className="form-error" role="alert" data-testid="pg-error">
          {error}
        </p>
      )}
      <p className="muted pg-note">{t('propertyGroups.note')}</p>
    </div>
  );
}
