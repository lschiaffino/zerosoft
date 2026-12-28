'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import {
  CONTROLLER_TYPES,
  LIMITABLE_TYPES,
  controllerChoices,
  type PropertyCondition,
} from '@/lib/crm-property-conditions-shared';
import { RemoveIcon } from './RowTools';
import { useSyncedState } from './useSyncedState';

export interface ConditionField {
  entity: string;
  name: string;
  label: string;
  type: string;
  options: string[];
}

interface Props {
  fields: ConditionField[];
  initial: PropertyCondition[];
  entities: Array<{ value: string; label: string }>;
  canEdit: boolean;
}

interface Draft {
  controller: string;
  values: string[];
  dependent: string;
  options: string[];
}

const EMPTY: Draft = { controller: '', values: [], dependent: '', options: [] };

/**
 * Ajustes › Datos › Lógica condicional (HubSpot "conditional property
 * logic"): por objeto, reglas "cuando X tiene alguno de estos valores,
 * mostrar Y" (y, si Y tiene opciones, cuáles ofrece). Owner y admins crean,
 * editan y borran; el resto las ve.
 */
export default function PropertyConditionsPanel({ fields, initial, entities, canEdit }: Props) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [rules, setRules] = useSyncedState<PropertyCondition[]>(initial);
  const [entity, setEntity] = useState(entities[0]?.value ?? 'contacts');
  /** 'new', el id de la regla que se edita, o null. */
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const entityFields = fields.filter((f) => f.entity === entity);
  const controllers = entityFields.filter((f) => CONTROLLER_TYPES.has(f.type));
  const byName = (name: string) => entityFields.find((f) => f.name === name);
  const entityRules = rules.filter((r) => r.entity === entity);

  function valueLabel(field: ConditionField | undefined, v: string): string {
    if (field?.type === 'boolean') return v === 'true' ? t('propConditions.valueYes') : t('propConditions.valueNo');
    return v;
  }

  function errorText(code: string | undefined): string {
    if (code && t.has(`propConditions.errors.${code}`)) return t(`propConditions.errors.${code}`);
    return code && t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic');
  }

  function open(id: string | 'new') {
    setError(null);
    setConfirmId(null);
    if (id === 'new') {
      setDraft({ ...EMPTY, controller: controllers[0]?.name ?? '' });
    } else {
      const r = rules.find((x) => x.id === id);
      if (!r) return;
      setDraft({ controller: r.controller, values: r.values, dependent: r.dependent, options: r.options ?? [] });
    }
    setEditing(id);
  }

  function close() {
    setEditing(null);
    setError(null);
  }

  function flashSaved() {
    setSaved(true);
    setTimeout(() => setSaved(false), 1600);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !editing) return;
    setBusy(true);
    setError(null);
    const body = {
      entity,
      controller: draft.controller,
      values: draft.values,
      dependent: draft.dependent,
      options: draft.options.length ? draft.options : null,
      ...(editing !== 'new' ? { id: editing } : {}),
    };
    const res = await fetch('/api/crm/property-conditions', {
      method: editing === 'new' ? 'POST' : 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null);
    const data = res ? ((await res.json().catch(() => null)) as (PropertyCondition & { error?: string }) | null) : null;
    setBusy(false);
    if (!res?.ok || !data) {
      setError(errorText(data?.error));
      return;
    }
    setRules((cur) => (editing === 'new' ? [...cur, data] : cur.map((r) => (r.id === data.id ? data : r))));
    setEditing(null);
    flashSaved();
    router.refresh();
  }

  async function remove(id: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/crm/property-conditions?id=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => null);
    setBusy(false);
    setConfirmId(null);
    if (!res?.ok) {
      setError(t('errors.generic'));
      return;
    }
    setRules((cur) => cur.filter((r) => r.id !== id));
    if (editing === id) setEditing(null);
    flashSaved();
    router.refresh();
  }

  function toggle(list: string[], v: string, on: boolean): string[] {
    return on ? [...new Set([...list, v])] : list.filter((x) => x !== v);
  }

  const controllerField = byName(draft.controller);
  const dependentField = byName(draft.dependent);
  const choices = controllerField ? controllerChoices(controllerField) : [];
  const canSave = !!controllerField && !!dependentField && draft.values.some((v) => choices.includes(v));

  const editor = (
    <form
      className="prop-cond-editor"
      onSubmit={submit}
      data-testid="prop-cond-editor"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className="ui-field">
        <label className="label" htmlFor="prop-cond-controller">
          {t('propConditions.controller')}
        </label>
        <select
          id="prop-cond-controller"
          className="filter-select"
          value={draft.controller}
          data-testid="prop-cond-controller"
          autoFocus
          onChange={(e) =>
            setDraft((d) => ({ ...d, controller: e.target.value, values: [], dependent: d.dependent === e.target.value ? '' : d.dependent }))
          }
        >
          {controllers.map((f) => (
            <option key={f.name} value={f.name}>
              {f.label}
            </option>
          ))}
        </select>
      </div>
      {controllerField && (
        <fieldset className="ui-field prop-cond-choices" data-testid="prop-cond-values">
          <legend className="label">{t('propConditions.values')}</legend>
          {choices.length === 0 && <p className="ui-help">{t('propConditions.noValues')}</p>}
          {choices.map((v) => (
            <label key={v} className="ui-check">
              <input
                type="checkbox"
                checked={draft.values.includes(v)}
                onChange={(e) => setDraft((d) => ({ ...d, values: toggle(d.values, v, e.target.checked) }))}
              />
              <span>{valueLabel(controllerField, v)}</span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="ui-field">
        <label className="label" htmlFor="prop-cond-dependent">
          {t('propConditions.dependent')}
        </label>
        <select
          id="prop-cond-dependent"
          className="filter-select"
          value={draft.dependent}
          data-testid="prop-cond-dependent"
          onChange={(e) => setDraft((d) => ({ ...d, dependent: e.target.value, options: [] }))}
        >
          <option value="">{t('propConditions.pickDependent')}</option>
          {entityFields
            .filter((f) => f.name !== draft.controller)
            .map((f) => (
              <option key={f.name} value={f.name}>
                {f.label}
              </option>
            ))}
        </select>
      </div>
      {dependentField && LIMITABLE_TYPES.has(dependentField.type) && dependentField.options.length > 0 && (
        <fieldset className="ui-field prop-cond-choices" data-testid="prop-cond-options">
          <legend className="label">{t('propConditions.options')}</legend>
          <p className="ui-help">{t('propConditions.optionsHint')}</p>
          {dependentField.options.map((o) => (
            <label key={o} className="ui-check">
              <input
                type="checkbox"
                checked={draft.options.includes(o)}
                onChange={(e) => setDraft((d) => ({ ...d, options: toggle(d.options, o, e.target.checked) }))}
              />
              <span>{o}</span>
            </label>
          ))}
        </fieldset>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="submit" className="btn btn-solid btn-small" disabled={busy || !canSave} data-testid="prop-cond-save">
          {busy ? t('common.saving') : t('propConditions.save')}
        </button>
        <button type="button" className="btn btn-ghost btn-small" onClick={close}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  );

  return (
    <div className="prop-cond" data-testid="prop-conditions-panel">
      <div className="prop-cond-toolbar">
        {entities.length > 1 && (
          <select
            className="filter-select"
            value={entity}
            aria-label={t('propConditions.object')}
            data-testid="prop-cond-entity"
            onChange={(e) => {
              setEntity(e.target.value);
              setEditing(null);
              setConfirmId(null);
              setError(null);
            }}
          >
            {entities.map((en) => (
              <option key={en.value} value={en.value}>
                {en.label}
              </option>
            ))}
          </select>
        )}
        {canEdit && editing !== 'new' && controllers.length > 0 && entityFields.length > 1 && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => open('new')} data-testid="prop-cond-new">
            {t('propConditions.new')}
          </button>
        )}
        {saved && (
          <span className="saved-note" role="status">
            {t('common.saved')}
          </span>
        )}
      </div>
      {canEdit && controllers.length === 0 && <p className="ui-help">{t('propConditions.noControllers')}</p>}
      {editing === 'new' && editor}
      {entityRules.length === 0 ? (
        editing !== 'new' && <p className="muted prop-cond-empty">{t('propConditions.empty')}</p>
      ) : (
        <ul className="field-perms-list prop-cond-list">
          {entityRules.map((r) => {
            const c = byName(r.controller);
            const d = byName(r.dependent);
            const values = r.values.map((v) => valueLabel(c, v)).join(', ');
            return (
              <li key={r.id} className="field-perms-row prop-cond-row" data-testid="prop-cond-row" data-dependent={r.dependent}>
                <div className="field-perms-head">
                  <span className="prop-cond-text">
                    {t.rich('propConditions.summary', {
                      controller: c?.label ?? r.controller,
                      values,
                      dependent: d?.label ?? r.dependent,
                      b: (chunks) => <strong>{chunks}</strong>,
                    })}
                    {r.options && (
                      <span className="muted prop-cond-opts"> {t('propConditions.summaryOptions', { options: r.options.join(', ') })}</span>
                    )}
                  </span>
                  {canEdit &&
                    (confirmId === r.id ? (
                      <span className="cell-actions confirm">
                        <span className="confirm-label">{t('propConditions.confirmDelete')}</span>
                        <button type="button" className="icon-btn danger" onClick={() => void remove(r.id)} disabled={busy} data-testid="prop-cond-confirm-delete">
                          {t('common.yes')}
                        </button>
                        <button type="button" className="icon-btn" onClick={() => setConfirmId(null)} disabled={busy}>
                          {t('common.no')}
                        </button>
                      </span>
                    ) : (
                      <span className="prop-cond-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => (editing === r.id ? close() : open(r.id))}
                          aria-expanded={editing === r.id}
                          data-testid="prop-cond-edit"
                        >
                          {editing === r.id ? t('common.cancel') : t('common.edit')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-danger btn-sm btn-icon"
                          onClick={() => setConfirmId(r.id)}
                          title={t('propConditions.delete')}
                          aria-label={t('propConditions.delete')}
                          data-testid="prop-cond-delete"
                        >
                          <RemoveIcon />
                        </button>
                      </span>
                    ))}
                </div>
                {editing === r.id && editor}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
