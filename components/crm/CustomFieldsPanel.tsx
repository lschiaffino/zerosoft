'use client';

import { useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { CRM_CUSTOM_FIELD_TYPES, type CrmCustomFieldRow } from '@/lib/schema/types';
import { fieldCurrency, fieldSlug, UNIQUE_FIELD_ENTITIES, UNIQUE_FIELD_TYPES } from '@/lib/crm-custom-fields';
import { ARCHIVE_RETENTION_DAYS, matchesPropertyFilter, NO_GROUP, propertiesCsv, propertyGroups } from '@/lib/crm-property-list';
import type { ArchivedProperty } from '@/lib/crm-property-archive';
import { useSyncedState } from './useSyncedState';

interface CustomFieldsPanelProps {
  initialFields: CrmCustomFieldRow[];
  /**
   * Entidades que se pueden elegir (valor + label). Sin la prop: contactos,
   * empresas, deals y leads. Los objetos propios usan `obj:<id>`.
   */
  entities?: Array<{ value: string; label: string }>;
  /** Owner/admin: puede pedir valor único (regla de todo el workspace). */
  canEditUnique?: boolean;
  /** Owner/admin: archiva, restaura y borra del archivo. */
  canArchive?: boolean;
  /** Registros con valor por id de propiedad (solo owner/admin: cuenta todo el workspace). */
  usage?: Record<string, number>;
  /** Propiedades archivadas de estos objetos (solo owner/admin). */
  archived?: ArchivedProperty[];
}

const FIXED_ENTITIES = ['contacts', 'companies', 'deals', 'leads', 'tickets'] as const;
const TYPES = CRM_CUSTOM_FIELD_TYPES;
/** Tipos con lista de opciones (separadas por coma). */
const WITH_OPTIONS = new Set<string>(['select', 'multiselect']);
const CURRENCIES = ['USD', 'EUR', 'GBP', 'ARS', 'BRL', 'MXN', 'CLP', 'COP', 'PEN', 'UYU', 'CAD', 'AUD', 'JPY'];

/** Slug válido para el schema: /^[a-z][a-z0-9_]*$/. */
const slugify = fieldSlug;

function parseOptions(json: string): string[] {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((o): o is string => typeof o === 'string') : [];
  } catch {
    return [];
  }
}

/** Alta, edición inline y borrado de custom fields por entidad. */
/** ¿El campo admite valor único? Contactos, empresas y deals; texto, número, url o teléfono. */
function uniqueAllowed(f: Pick<CrmCustomFieldRow, 'entity' | 'type'>): boolean {
  return (UNIQUE_FIELD_ENTITIES as readonly string[]).includes(f.entity) && UNIQUE_FIELD_TYPES.has(f.type);
}

export default function CustomFieldsPanel({
  initialFields,
  entities,
  canEditUnique = false,
  canArchive = false,
  usage,
  archived: initialArchived = [],
}: CustomFieldsPanelProps) {
  const t = useTranslations('crm');
  const router = useRouter();
  const ENTITIES = entities ?? FIXED_ENTITIES.map((value) => ({ value, label: t(`settings.entities.${value}`) }));
  // Otro admin crea, cambia o borra una propiedad: la página se recarga sola (en vivo) y la lista la toma.
  const [fields, setFields] = useSyncedState<CrmCustomFieldRow[]>(initialFields);
  const [entity, setEntity] = useState<string>(ENTITIES[0]?.value ?? 'contacts');
  const [label, setLabel] = useState('');
  const [name, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [type, setType] = useState<(typeof TYPES)[number]>('text');
  const [options, setOptions] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [group, setGroup] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [archived, setArchived] = useSyncedState<ArchivedProperty[]>(initialArchived);
  const [showArchived, setShowArchived] = useState(false);
  const [confirmPurgeId, setConfirmPurgeId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [fEntity, setFEntity] = useState('');
  const [fType, setFType] = useState('');
  const [fGroup, setFGroup] = useState('');
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function flashSaved() {
    setSaved(true);
    if (savedTimer.current) clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => setSaved(false), 2000);
  }

  async function api(path: string, init: RequestInit): Promise<{ status: number; data: unknown }> {
    const res = await fetch(path, {
      ...init,
      headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
    }).catch(() => null);
    if (!res) return { status: 0, data: null };
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    return { status: res.status, data };
  }

  function errorText(data: unknown): string {
    const code = (data as { error?: string } | null)?.error;
    return code && t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic');
  }

  function optionsArray(): string[] {
    return options
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean);
  }

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    const finalName = (nameTouched ? name : slugify(label)) || slugify(label);
    if (!label.trim() || !finalName || busy) return;
    setError(null);
    setBusy(true);
    const { status, data } = await api('/api/crm/custom-fields', {
      method: 'POST',
      body: JSON.stringify({
        entity,
        name: finalName,
        label: label.trim(),
        type,
        options: WITH_OPTIONS.has(type) ? optionsArray() : type === 'currency' ? [currency] : [],
        position: fields.filter((f) => f.entity === entity).length,
        group: group.trim(),
      }),
    });
    if (status === 201 && data) {
      setFields((prev) => [...prev, data as CrmCustomFieldRow]);
      setLabel('');
      setName('');
      setNameTouched(false);
      setType('text');
      setOptions('');
      setGroup('');
      flashSaved();
      router.refresh();
    } else {
      setError(errorText(data));
    }
    setBusy(false);
  }

  async function onPatch(
    id: string,
    patch: { label?: string; options?: string[]; group?: string; description?: string; isUnique?: boolean },
  ) {
    // Sin cortar por `busy`: un blur mientras otro guardado está en vuelo no se pierde.
    setBusy(true);
    const { status, data } = await api(`/api/crm/custom-fields/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (status === 200 && data) {
      const row = data as CrmCustomFieldRow;
      setFields((prev) => prev.map((f) => (f.id === id ? row : f)));
      setError(null);
      flashSaved();
      router.refresh();
    } else {
      setError(errorText(data));
    }
    setBusy(false);
  }

  /** Archivar: la propiedad sale de fichas y formularios; sus valores se guardan para restaurarla. */
  async function onArchive(id: string) {
    if (busy) return;
    setBusy(true);
    const field = fields.find((f) => f.id === id);
    const { status, data } = await api(`/api/crm/custom-fields/${id}/archive`, { method: 'POST' });
    setConfirmId(null);
    if (status === 200) {
      setFields((prev) => prev.filter((f) => f.id !== id));
      if (field) {
        setArchived((prev) => [
          { id, entity: field.entity, name: field.name, label: field.label, type: field.type, group: field.group_name ?? '', archivedAt: new Date().toISOString(), purgeAt: new Date(Date.now() + ARCHIVE_RETENTION_DAYS * 86_400_000).toISOString() },
          ...prev.filter((a) => a.id !== id),
        ]);
      }
      flashSaved();
      router.refresh();
    } else {
      setError(errorText(data));
    }
    setBusy(false);
  }

  async function onRestore(id: string) {
    if (busy) return;
    setBusy(true);
    const { status, data } = await api(`/api/crm/custom-fields/archived/${id}`, { method: 'POST' });
    if (status === 200 && data) {
      setArchived((prev) => prev.filter((a) => a.id !== id));
      setFields((prev) => [...prev.filter((f) => f.id !== id), data as CrmCustomFieldRow]);
      setError(null);
      flashSaved();
      router.refresh();
    } else {
      setError(errorText(data));
    }
    setBusy(false);
  }

  async function onPurge(id: string) {
    if (busy) return;
    setBusy(true);
    const { status, data } = await api(`/api/crm/custom-fields/archived/${id}`, { method: 'DELETE' });
    setConfirmPurgeId(null);
    if (status === 204) {
      setArchived((prev) => prev.filter((a) => a.id !== id));
      flashSaved();
      router.refresh();
    } else {
      setError(errorText(data));
    }
    setBusy(false);
  }

  const entityLabel = (value: string) => ENTITIES.find((en) => en.value === value)?.label ?? value;
  const typeLabel = (ty: string) => (t.has(`settings.types.${ty}`) ? t(`settings.types.${ty}`) : ty);
  const ownFields = fields.filter((f) => ENTITIES.some((en) => en.value === f.entity));
  const ownArchived = archived.filter((a) => ENTITIES.some((en) => en.value === a.entity));
  const allGroups = useMemo(() => propertyGroups(ownFields), [ownFields]);
  const usedTypes = TYPES.filter((ty) => ownFields.some((f) => f.type === ty));
  const filtering = !!(query.trim() || fEntity || fType || fGroup);
  const shown = ownFields.filter((f) => matchesPropertyFilter(f, { query, entity: fEntity, type: fType, group: fGroup }));

  function clearFilters() {
    setQuery('');
    setFEntity('');
    setFType('');
    setFGroup('');
  }

  function onExport() {
    const csv = propertiesCsv(
      shown,
      {
        headers: [
          t('settings.fieldLabel'),
          t('settings.fieldName'),
          t('settings.propList.object'),
          t('settings.fieldType'),
          t('settings.fieldGroup'),
          t('settings.fieldDescription'),
          t('settings.propList.options'),
          t('settings.fieldUnique'),
          t('settings.propList.records'),
        ],
        entity: entityLabel,
        type: typeLabel,
        yes: t('common.yes'),
        no: t('common.no'),
      },
      usage,
    );
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'properties.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** Grupos ya usados en cada objeto (sugerencias del campo Grupo). */
  function groupListId(ent: string): string {
    return `cf-groups-${ent.replace(/[^a-z0-9]/gi, '-')}`;
  }
  const groupsByEntity = new Map<string, string[]>();
  for (const f of fields) {
    const g = (f.group_name ?? '').trim();
    if (!g) continue;
    const list = groupsByEntity.get(f.entity) ?? [];
    if (!list.some((x) => x.toLowerCase() === g.toLowerCase())) list.push(g);
    groupsByEntity.set(f.entity, list);
  }

  return (
    <div className="cf-panel">
      {ENTITIES.map((en) => (
        <datalist key={en.value} id={groupListId(en.value)}>
          {(groupsByEntity.get(en.value) ?? []).map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>
      ))}
      <form className="cf-create" onSubmit={onCreate}>
        {ENTITIES.length > 1 && (
          <select
            className="filter-select"
            value={entity}
            onChange={(e) => setEntity(e.target.value)}
            aria-label={t('settings.fieldEntity')}
          >
            {ENTITIES.map((en) => (
              <option key={en.value} value={en.value}>
                {en.label}
              </option>
            ))}
          </select>
        )}
        <input
          className="input"
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder={t('settings.fieldLabel')}
          aria-label={t('settings.fieldLabel')}
          maxLength={200}
        />
        <input
          className="input mono"
          type="text"
          value={nameTouched ? name : slugify(label)}
          onChange={(e) => {
            setNameTouched(true);
            setName(e.target.value);
          }}
          placeholder={t('settings.fieldName')}
          aria-label={t('settings.fieldName')}
          maxLength={64}
        />
        <select
          className="filter-select"
          value={type}
          onChange={(e) => setType(e.target.value as (typeof TYPES)[number])}
          aria-label={t('settings.fieldType')}
        >
          {TYPES.map((ty) => (
            <option key={ty} value={ty}>
              {t(`settings.types.${ty}`)}
            </option>
          ))}
        </select>
        {type === 'currency' && (
          <select
            className="filter-select"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            aria-label={t('settings.fieldCurrency')}
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
        {WITH_OPTIONS.has(type) && (
          <input
            className="input"
            type="text"
            value={options}
            onChange={(e) => setOptions(e.target.value)}
            placeholder={t('settings.fieldOptions')}
            aria-label={t('settings.fieldOptions')}
          />
        )}
        <input
          className="input"
          type="text"
          value={group}
          onChange={(e) => setGroup(e.target.value)}
          placeholder={t('settings.fieldGroup')}
          aria-label={t('settings.fieldGroup')}
          list={groupListId(entity)}
          maxLength={80}
          data-testid="cf-create-group"
        />
        <button type="submit" className="btn btn-solid btn-small" disabled={busy || !label.trim()}>
          {busy ? t('common.creating') : t('settings.newField')}
        </button>
      </form>

      <div className="cf-feedback">
        {saved && <span className="saved-note">{t('common.saved')}</span>}
        {error && <p className="form-error">{error}</p>}
      </div>

      {ownFields.length > 0 && (
        <div className="cf-toolbar" data-testid="cf-toolbar">
          <div className="cf-toolbar-row">
            <input
              className="input cf-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.stopPropagation();
                  setQuery('');
                }
              }}
              placeholder={t('settings.propList.search')}
              aria-label={t('settings.propList.search')}
              data-testid="cf-search"
            />
            <button type="button" className="btn btn-secondary btn-sm" onClick={onExport} disabled={shown.length === 0} data-testid="cf-export">
              {t('settings.propList.export')}
            </button>
          </div>
          <div className="cf-toolbar-row">
            {ENTITIES.length > 1 && (
              <select
                className="filter-select"
                value={fEntity}
                onChange={(e) => setFEntity(e.target.value)}
                aria-label={t('settings.propList.object')}
                data-testid="cf-filter-entity"
              >
                <option value="">{t('settings.propList.allObjects')}</option>
                {ENTITIES.map((en) => (
                  <option key={en.value} value={en.value}>
                    {en.label}
                  </option>
                ))}
              </select>
            )}
            <select
              className="filter-select"
              value={fType}
              onChange={(e) => setFType(e.target.value)}
              aria-label={t('settings.fieldType')}
              data-testid="cf-filter-type"
            >
              <option value="">{t('settings.propList.allTypes')}</option>
              {usedTypes.map((ty) => (
                <option key={ty} value={ty}>
                  {typeLabel(ty)}
                </option>
              ))}
            </select>
            <select
              className="filter-select"
              value={fGroup}
              onChange={(e) => setFGroup(e.target.value)}
              aria-label={t('settings.fieldGroup')}
              data-testid="cf-filter-group"
            >
              <option value="">{t('settings.propList.allGroups')}</option>
              <option value={NO_GROUP}>{t('settings.propList.noGroup')}</option>
              {allGroups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
            <span className="cf-count muted" data-testid="cf-count" aria-live="polite">
              {filtering
                ? t('settings.propList.countOf', { shown: shown.length, total: ownFields.length })
                : t('settings.propList.count', { count: ownFields.length })}
            </span>
          </div>
        </div>
      )}

      {ownFields.length === 0 ? (
        <p className="muted">{t('settings.noFields')}</p>
      ) : shown.length === 0 ? (
        <p className="muted cf-no-match" data-testid="cf-no-match">
          {t('settings.propList.noMatch')}{' '}
          <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>
            {t('settings.propList.clear')}
          </button>
        </p>
      ) : (
        ENTITIES.map((en) => {
          const rows = shown.filter((f) => f.entity === en.value);
          if (rows.length === 0) return null;
          return (
            <div className="cf-group" key={en.value}>
              {ENTITIES.length > 1 && <p className="label cf-group-title">{en.label}</p>}
              {rows.map((f) => (
                <div className="cf-item" key={f.id} data-testid="cf-item" data-field={f.name}>
                <div className="cf-row">
                  <input
                    // Cada campo se vuelve a armar solo si cambia su valor (otro admin, en vivo): el resto conserva el foco.
                    key={`label:${f.label}`}
                    className="input"
                    type="text"
                    defaultValue={f.label}
                    aria-label={t('settings.fieldLabel')}
                    maxLength={200}
                    onBlur={(e) => {
                      const v = e.target.value.trim();
                      if (v && v !== f.label) onPatch(f.id, { label: v });
                      else if (!v) e.target.value = f.label;
                    }}
                  />
                  <span className="mono cf-name" title={f.name}>
                    {f.name}
                  </span>
                  <span className="badge">{t(`settings.types.${f.type}`)}</span>
                  {f.type === 'currency' ? (
                    <select
                      key={`currency:${f.options}`}
                      className="filter-select"
                      defaultValue={fieldCurrency(f)}
                      aria-label={t('settings.fieldCurrency')}
                      onChange={(e) => onPatch(f.id, { options: [e.target.value] })}
                    >
                      {[...new Set([fieldCurrency(f), ...CURRENCIES])].map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  ) : WITH_OPTIONS.has(f.type) ? (
                    <input
                      key={`options:${f.options}`}
                      className="input"
                      type="text"
                      defaultValue={parseOptions(f.options).join(', ')}
                      aria-label={t('settings.fieldOptions')}
                      onBlur={(e) => {
                        const arr = e.target.value
                          .split(',')
                          .map((o) => o.trim())
                          .filter(Boolean);
                        if (arr.join(',') !== parseOptions(f.options).join(',')) {
                          onPatch(f.id, { options: arr });
                        }
                      }}
                    />
                  ) : (
                    <span className="cf-options-empty" aria-hidden />
                  )}
                  {!canArchive ? (
                    <span aria-hidden />
                  ) : confirmId === f.id ? (
                    <span className="cell-actions confirm" data-testid="cf-archive-confirm">
                      <span className="confirm-label">{t('settings.propList.confirmArchive')}</span>
                      <button
                        type="button"
                        className="icon-btn danger"
                        onClick={() => onArchive(f.id)}
                        disabled={busy}
                        data-testid="cf-archive-yes"
                      >
                        {t('common.yes')}
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => setConfirmId(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setConfirmId(null);
                        }}
                        disabled={busy}
                      >
                        {t('common.no')}
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm btn-icon"
                      onClick={() => setConfirmId(f.id)}
                      disabled={busy}
                      title={t('settings.propList.archive')}
                      aria-label={`${t('settings.propList.archive')}: ${f.label}`}
                      data-testid="cf-archive"
                    >
                      <ArchiveIcon />
                    </button>
                  )}
                </div>
                <div className="cf-meta">
                  <label className="cf-meta-field">
                    <span className="cf-meta-label">{t('settings.fieldGroup')}</span>
                    <input
                      key={`group:${f.group_name ?? ''}`}
                      className="input"
                      type="text"
                      defaultValue={f.group_name ?? ''}
                      placeholder={t('settings.fieldGroupHint')}
                      aria-label={`${t('settings.fieldGroup')}: ${f.label}`}
                      list={groupListId(f.entity)}
                      maxLength={80}
                      data-testid="cf-group"
                      onBlur={(e) => {
                        const v = e.target.value.trim();
                        if (v !== (f.group_name ?? '')) onPatch(f.id, { group: v });
                      }}
                    />
                  </label>
                  <label className="cf-meta-field cf-desc">
                    <span className="cf-meta-label">{t('settings.fieldDescription')}</span>
                    <input
                      key={`description:${f.description ?? ''}`}
                      className="input"
                      type="text"
                      defaultValue={f.description ?? ''}
                      placeholder={t('settings.fieldDescriptionHint')}
                      aria-label={`${t('settings.fieldDescription')}: ${f.label}`}
                      maxLength={500}
                      data-testid="cf-description"
                      onBlur={(e) => {
                        const v = e.target.value.trim();
                        if (v !== (f.description ?? '')) onPatch(f.id, { description: v });
                      }}
                    />
                  </label>
                  {uniqueAllowed(f) && (
                    <label
                      className="ui-check cf-unique"
                      title={canEditUnique ? t('settings.fieldUniqueHelp') : t('settings.fieldUniqueAdmin')}
                    >
                      <input
                        type="checkbox"
                        checked={!!f.is_unique}
                        disabled={!canEditUnique || busy}
                        onChange={(e) => onPatch(f.id, { isUnique: e.target.checked })}
                        data-testid="cf-unique"
                      />
                      <span>{t('settings.fieldUnique')}</span>
                    </label>
                  )}
                  {usage && (
                    <span className="cf-usage" title={t('settings.propList.recordsHelp')} data-testid="cf-usage" data-count={usage[f.id] ?? 0}>
                      {t('settings.propList.usage', { count: usage[f.id] ?? 0 })}
                    </span>
                  )}
                </div>
                </div>
              ))}
            </div>
          );
        })
      )}

      {canArchive && ownArchived.length > 0 && (
        <div className="cf-archived" data-testid="cf-archived">
          <button
            type="button"
            className="btn btn-ghost btn-sm cf-archived-toggle"
            aria-expanded={showArchived}
            aria-controls="cf-archived-list"
            onClick={() => setShowArchived((v) => !v)}
            data-testid="cf-archived-toggle"
          >
            <span aria-hidden className="cf-archived-caret">{showArchived ? '▾' : '▸'}</span>
            {t('settings.propList.archived', { count: ownArchived.length })}
          </button>
          {showArchived && (
            <div id="cf-archived-list" className="cf-archived-list">
              <p className="muted cf-archived-help">{t('settings.propList.archivedHelp')}</p>
              {ownArchived.map((a) => (
                <div className="cf-archived-row" key={a.id} data-testid="cf-archived-item" data-field={a.name}>
                  <span className="cf-archived-label">{a.label}</span>
                  <span className="mono cf-name" title={a.name}>
                    {a.name}
                  </span>
                  <span className="badge">{typeLabel(a.type)}</span>
                  <span className="muted cf-archived-meta">
                    {ENTITIES.length > 1 ? `${entityLabel(a.entity)} · ` : ''}
                    {t('settings.propList.archivedOn', { date: new Date(a.archivedAt.includes('T') ? a.archivedAt : `${a.archivedAt.replace(' ', 'T')}Z`) })}
                    {a.purgeAt ? (
                      <span data-testid="cf-archived-purge" data-purge-at={a.purgeAt}>
                        {` · ${t('settings.propList.purgesOn', { date: new Date(a.purgeAt) })}`}
                      </span>
                    ) : null}
                  </span>
                  {confirmPurgeId === a.id ? (
                    <span className="cell-actions confirm">
                      <span className="confirm-label">{t('settings.propList.confirmPurge')}</span>
                      <button type="button" className="icon-btn danger" onClick={() => onPurge(a.id)} disabled={busy} data-testid="cf-purge-yes">
                        {t('common.yes')}
                      </button>
                      <button type="button" className="icon-btn" onClick={() => setConfirmPurgeId(null)} disabled={busy}>
                        {t('common.no')}
                      </button>
                    </span>
                  ) : (
                    <span className="cf-archived-actions">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => onRestore(a.id)} disabled={busy} data-testid="cf-restore">
                        {t('settings.propList.restore')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-danger btn-sm"
                        onClick={() => setConfirmPurgeId(a.id)}
                        disabled={busy}
                        data-testid="cf-purge"
                      >
                        {t('settings.propList.purge')}
                      </button>
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ArchiveIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <rect x="1.75" y="2.5" width="12.5" height="3.25" />
      <path d="M2.75 5.75v7.75h10.5V5.75M6.25 8.5h3.5" />
    </svg>
  );
}
