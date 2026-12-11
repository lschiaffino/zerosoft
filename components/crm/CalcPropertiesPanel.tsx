'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { fieldCurrency, fieldSlug } from '@/lib/crm-custom-fields';
import {
  BUILTIN_CALC_PROPS,
  CALC_OPS,
  DEAL_FILTERS,
  ROLLUP_AGGS,
  ROLLUP_TARGETS,
  customRefName,
  isComputedField,
  parseCalcSpec,
  propKind,
  type CalcEntity,
  type CalcOp,
  type CalcOperand,
  type CalcSpec,
  type DealFilter,
  type RollupAgg,
  type ValueKind,
} from '@/lib/crm-calc-shared';
import type { CrmCustomFieldRow } from '@/lib/schema/types';
import { RemoveIcon } from './RowTools';
import { useSyncedState } from './useSyncedState';

type FieldRow = Pick<CrmCustomFieldRow, 'id' | 'entity' | 'name' | 'label' | 'type' | 'options' | 'calc' | 'description' | 'group_name'>;

interface Props {
  /** Propiedades propias de contactos, empresas y deals que la persona ve (comunes y calculadas). */
  fields: FieldRow[];
  entities: Array<{ value: CalcEntity; label: string }>;
  canEdit: boolean;
  baseCurrency: string;
}

const CONST = '__const';
const CURRENCIES = ['USD', 'EUR', 'GBP', 'ARS', 'BRL', 'MXN', 'CLP', 'COP', 'PEN', 'UYU', 'CAD', 'AUD', 'JPY'];

interface Draft {
  label: string;
  description: string;
  kind: 'calc' | 'rollup';
  op: CalcOp;
  a: string;
  aValue: string;
  b: string;
  bValue: string;
  target: CalcEntity;
  agg: RollupAgg;
  prop: string;
  deals: DealFilter;
  format: 'number' | 'currency';
  currency: string;
}

function emptyDraft(entity: CalcEntity, baseCurrency: string): Draft {
  return {
    label: '',
    description: '',
    kind: 'calc',
    op: 'add',
    a: '',
    aValue: '',
    b: '',
    bValue: '',
    target: ROLLUP_TARGETS[entity][0],
    agg: 'count',
    prop: '',
    deals: 'all',
    format: 'number',
    currency: baseCurrency,
  };
}

function operandKey(o: CalcOperand): { key: string; value: string } {
  return 'value' in o ? { key: CONST, value: String(o.value) } : { key: o.prop, value: '' };
}

/**
 * Ajustes › Datos › Propiedades calculadas (HubSpot "calculation" y "rollup
 * properties"): por objeto, propiedades de solo lectura cuyo valor sale de una
 * fórmula sobre el registro o de sus registros asociados. Owner y admins las
 * crean, editan y borran; el resto las ve.
 */
export default function CalcPropertiesPanel({ fields, entities, canEdit, baseCurrency }: Props) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [rows, setRows] = useSyncedState<FieldRow[]>(fields);
  const [entity, setEntity] = useState<CalcEntity>(entities[0]?.value ?? 'companies');
  /** 'new', el id de la propiedad que se edita, o null. */
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(entity, baseCurrency));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const computed = rows.filter((f) => f.entity === entity && isComputedField(f));
  const defsOf = (e: CalcEntity) => rows.filter((f) => f.entity === e && f.id !== (editing !== 'new' ? editing : ''));

  /** Propiedades que entran en una fórmula de `e`, con su etiqueta. */
  function propChoices(e: CalcEntity, kind: ValueKind | 'any', allow: 'plain' | 'plain-or-calc'): Array<{ value: string; label: string }> {
    const defs = defsOf(e);
    const out: Array<{ value: string; label: string }> = [];
    for (const key of Object.keys(BUILTIN_CALC_PROPS[e])) {
      const k = propKind(e, key, defs, allow);
      if (k && (kind === 'any' || k === kind)) out.push({ value: key, label: t(`calcProps.builtin.${e}.${key}`) });
    }
    for (const d of defs) {
      const ref = `custom:${d.name}`;
      const k = propKind(e, ref, defs, allow);
      if (k && (kind === 'any' || k === kind)) out.push({ value: ref, label: d.label });
    }
    return out;
  }

  function propLabel(e: CalcEntity, prop: string): string {
    const name = customRefName(prop);
    if (name === null) return t.has(`calcProps.builtin.${e}.${prop}`) ? t(`calcProps.builtin.${e}.${prop}`) : prop;
    return rows.find((f) => f.entity === e && f.name === name)?.label ?? name;
  }

  function operandText(e: CalcEntity, o: CalcOperand): string {
    return 'value' in o ? new Intl.NumberFormat().format(o.value) : propLabel(e, o.prop);
  }

  function targetText(spec: Extract<CalcSpec, { kind: 'rollup' }>): string {
    if (spec.target === 'deals' && spec.deals && spec.deals !== 'all') return t(`calcProps.dealsOf.${spec.deals}`);
    return t(`calcProps.targetsOf.${spec.target}`);
  }

  function summary(e: CalcEntity, f: FieldRow): string {
    const spec = parseCalcSpec(f.calc);
    if (!spec) return t('calcProps.broken');
    if (spec.kind === 'calc') return t(`calcProps.summary.${spec.op}`, { a: operandText(e, spec.a), b: operandText(e, spec.b) });
    if (spec.agg === 'count') return t('calcProps.summary.count', { target: targetText(spec) });
    return t(`calcProps.summary.${spec.agg}Of`, { prop: propLabel(spec.target, spec.prop ?? ''), target: targetText(spec) });
  }

  function errorText(code: string | undefined): string {
    if (code && t.has(`calcProps.errors.${code}`)) return t(`calcProps.errors.${code}`);
    return code && t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic');
  }

  function open(id: string | 'new') {
    setError(null);
    setConfirmId(null);
    if (id === 'new') {
      setDraft(emptyDraft(entity, baseCurrency));
    } else {
      const f = rows.find((x) => x.id === id);
      const spec = f ? parseCalcSpec(f.calc) : null;
      if (!f || !spec) return;
      const base = emptyDraft(entity, baseCurrency);
      const format = f.type === 'currency' ? 'currency' : 'number';
      const currency = f.type === 'currency' ? fieldCurrency(f) : baseCurrency;
      if (spec.kind === 'calc') {
        const a = operandKey(spec.a);
        const b = operandKey(spec.b);
        setDraft({ ...base, label: f.label, description: f.description ?? '', kind: 'calc', op: spec.op, a: a.key, aValue: a.value, b: b.key, bValue: b.value, format, currency });
      } else {
        setDraft({
          ...base,
          label: f.label,
          description: f.description ?? '',
          kind: 'rollup',
          target: spec.target,
          agg: spec.agg,
          prop: spec.prop ?? '',
          deals: spec.deals ?? 'all',
          format,
          currency,
        });
      }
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

  /** La fórmula del borrador, o null si falta algo. */
  function draftSpec(): CalcSpec | null {
    if (draft.kind === 'calc') {
      const operand = (key: string, value: string): CalcOperand | null => {
        if (key === CONST) {
          const n = Number(value.replace(',', '.'));
          return value.trim() && Number.isFinite(n) ? { value: n } : null;
        }
        return key ? { prop: key } : null;
      };
      const a = operand(draft.a, draft.aValue);
      const b = operand(draft.b, draft.bValue);
      if (!a || !b || ('value' in a && 'value' in b)) return null;
      return { kind: 'calc', op: draft.op, a, b };
    }
    if (draft.agg !== 'count' && !draft.prop) return null;
    return {
      kind: 'rollup',
      target: draft.target,
      agg: draft.agg,
      ...(draft.agg !== 'count' ? { prop: draft.prop } : {}),
      ...(draft.target === 'deals' && draft.deals !== 'all' ? { deals: draft.deals } : {}),
    };
  }

  /** ¿Da una fecha? (mínimo o máximo de una fecha en un rollup). */
  function draftIsDate(): boolean {
    if (draft.kind !== 'rollup' || draft.agg === 'count' || !draft.prop) return false;
    return propKind(draft.target, draft.prop, defsOf(draft.target), 'plain-or-calc') === 'date';
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const spec = draftSpec();
    if (busy || !editing || !spec || !draft.label.trim()) return;
    setBusy(true);
    setError(null);
    const format = draftIsDate() ? {} : { format: draft.format, currency: draft.currency };
    let res: Response | null;
    if (editing === 'new') {
      // Nombre interno desde la etiqueta, sin chocar con otra propiedad del objeto.
      const taken = new Set(rows.filter((f) => f.entity === entity).map((f) => f.name));
      const base = fieldSlug(draft.label) || 'calc';
      let name = base;
      for (let n = 2; taken.has(name); n++) name = `${base.slice(0, 58)}_${n}`;
      res = await fetch('/api/crm/custom-fields', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          entity,
          name,
          label: draft.label.trim(),
          type: 'number',
          description: draft.description.trim(),
          position: rows.filter((f) => f.entity === entity).length,
          calc: spec,
          ...format,
        }),
      }).catch(() => null);
    } else {
      res = await fetch(`/api/crm/custom-fields/${editing}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ label: draft.label.trim(), description: draft.description.trim(), calc: spec, ...format }),
      }).catch(() => null);
    }
    const data = res ? ((await res.json().catch(() => null)) as (FieldRow & { error?: string }) | null) : null;
    setBusy(false);
    if (!res?.ok || !data) {
      setError(errorText(data?.error));
      return;
    }
    setRows((cur) => (editing === 'new' ? [...cur, data] : cur.map((f) => (f.id === data.id ? data : f))));
    setEditing(null);
    flashSaved();
    router.refresh();
  }

  async function remove(id: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/crm/custom-fields/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => null);
    setBusy(false);
    setConfirmId(null);
    if (!res?.ok) {
      setError(t('errors.generic'));
      return;
    }
    setRows((cur) => cur.filter((f) => f.id !== id));
    if (editing === id) setEditing(null);
    flashSaved();
    router.refresh();
  }

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const operandKind: ValueKind = draft.op === 'days' ? 'date' : 'number';
  const operandChoices = propChoices(entity, operandKind, 'plain');
  const rollupChoices =
    draft.agg === 'count' ? [] : propChoices(draft.target, draft.agg === 'min' || draft.agg === 'max' ? 'any' : 'number', 'plain-or-calc');
  const spec = draftSpec();
  const isDate = draftIsDate();

  function operandField(which: 'a' | 'b') {
    const key = which === 'a' ? draft.a : draft.b;
    const value = which === 'a' ? draft.aValue : draft.bValue;
    const id = `calc-${which}`;
    return (
      <div className="ui-field calc-operand">
        <label className="label" htmlFor={id}>
          {which === 'a' ? t('calcProps.first') : t('calcProps.second')}
        </label>
        <div className="calc-operand-row">
          <select
            id={id}
            className="filter-select"
            value={key}
            data-testid={id}
            onChange={(e) => set(which, e.target.value)}
          >
            <option value="">{t('calcProps.pickProperty')}</option>
            {operandChoices.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
            {draft.op !== 'days' && <option value={CONST}>{t('calcProps.constant')}</option>}
          </select>
          {key === CONST && (
            <input
              className="input calc-const"
              type="number"
              inputMode="decimal"
              step="any"
              value={value}
              aria-label={t('calcProps.constantValue')}
              data-testid={`${id}-value`}
              onChange={(e) => set(which === 'a' ? 'aValue' : 'bValue', e.target.value)}
            />
          )}
        </div>
      </div>
    );
  }

  const editor = (
    <form
      className="prop-cond-editor calc-editor"
      onSubmit={submit}
      data-testid="calc-editor"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className="ui-field">
        <label className="label" htmlFor="calc-label">
          {t('calcProps.label')}
        </label>
        <input
          id="calc-label"
          className="input"
          type="text"
          maxLength={200}
          value={draft.label}
          autoFocus
          data-testid="calc-label"
          onChange={(e) => set('label', e.target.value)}
        />
      </div>
      <fieldset className="ui-field prop-cond-choices" data-testid="calc-kind">
        <legend className="label">{t('calcProps.kind')}</legend>
        {(['calc', 'rollup'] as const).map((k) => (
          <label key={k} className="ui-check">
            <input
              type="radio"
              name="calc-kind"
              value={k}
              checked={draft.kind === k}
              data-testid={`calc-kind-${k}`}
              onChange={() => set('kind', k)}
            />
            <span>{t(`calcProps.kinds.${k}`)}</span>
          </label>
        ))}
        <p className="ui-help">{t(`calcProps.kindHelp.${draft.kind}`)}</p>
      </fieldset>
      {draft.kind === 'calc' ? (
        <>
          <div className="ui-field">
            <label className="label" htmlFor="calc-op">
              {t('calcProps.operation')}
            </label>
            <select
              id="calc-op"
              className="filter-select"
              value={draft.op}
              data-testid="calc-op"
              onChange={(e) => {
                const op = e.target.value as CalcOp;
                // Cambiar entre números y fechas vacía los operandos que ya no entran.
                setDraft((d) => ((op === 'days') !== (d.op === 'days') ? { ...d, op, a: '', b: '', aValue: '', bValue: '' } : { ...d, op }));
              }}
            >
              {CALC_OPS.map((op) => (
                <option key={op} value={op}>
                  {t(`calcProps.ops.${op}`)}
                </option>
              ))}
            </select>
          </div>
          {operandField('a')}
          {operandField('b')}
          {operandChoices.length === 0 && <p className="ui-help">{t(draft.op === 'days' ? 'calcProps.noDates' : 'calcProps.noNumbers')}</p>}
        </>
      ) : (
        <>
          <div className="ui-field">
            <label className="label" htmlFor="calc-target">
              {t('calcProps.target')}
            </label>
            <select
              id="calc-target"
              className="filter-select"
              value={draft.target}
              data-testid="calc-target"
              onChange={(e) => setDraft((d) => ({ ...d, target: e.target.value as CalcEntity, prop: '', deals: 'all' }))}
            >
              {ROLLUP_TARGETS[entity].map((x) => (
                <option key={x} value={x}>
                  {t(`settings.entities.${x}`)}
                </option>
              ))}
            </select>
          </div>
          {draft.target === 'deals' && (
            <div className="ui-field">
              <label className="label" htmlFor="calc-deals">
                {t('calcProps.dealsFilter')}
              </label>
              <select id="calc-deals" className="filter-select" value={draft.deals} data-testid="calc-deals" onChange={(e) => set('deals', e.target.value as DealFilter)}>
                {DEAL_FILTERS.map((x) => (
                  <option key={x} value={x}>
                    {t(`calcProps.dealFilters.${x}`)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="ui-field">
            <label className="label" htmlFor="calc-agg">
              {t('calcProps.aggregation')}
            </label>
            <select
              id="calc-agg"
              className="filter-select"
              value={draft.agg}
              data-testid="calc-agg"
              onChange={(e) => setDraft((d) => ({ ...d, agg: e.target.value as RollupAgg, prop: '' }))}
            >
              {ROLLUP_AGGS.map((x) => (
                <option key={x} value={x}>
                  {t(`calcProps.aggs.${x}`)}
                </option>
              ))}
            </select>
          </div>
          {draft.agg !== 'count' && (
            <div className="ui-field">
              <label className="label" htmlFor="calc-prop">
                {t('calcProps.property')}
              </label>
              <select id="calc-prop" className="filter-select" value={draft.prop} data-testid="calc-prop" onChange={(e) => set('prop', e.target.value)}>
                <option value="">{t('calcProps.pickProperty')}</option>
                {rollupChoices.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </>
      )}
      {!isDate && (
        <div className="ui-field">
          <label className="label" htmlFor="calc-format">
            {t('calcProps.format')}
          </label>
          <div className="calc-operand-row">
            <select
              id="calc-format"
              className="filter-select"
              value={draft.format}
              data-testid="calc-format"
              onChange={(e) => set('format', e.target.value as 'number' | 'currency')}
            >
              <option value="number">{t('settings.types.number')}</option>
              <option value="currency">{t('settings.types.currency')}</option>
            </select>
            {draft.format === 'currency' && (
              <select
                className="filter-select calc-currency"
                value={draft.currency}
                aria-label={t('settings.fieldCurrency')}
                data-testid="calc-currency"
                onChange={(e) => set('currency', e.target.value)}
              >
                {[...new Set([draft.currency, baseCurrency, ...CURRENCIES])].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      )}
      <div className="ui-field">
        <label className="label" htmlFor="calc-description">
          {t('settings.fieldDescription')}
        </label>
        <input
          id="calc-description"
          className="input"
          type="text"
          maxLength={500}
          value={draft.description}
          placeholder={t('settings.fieldDescriptionHint')}
          onChange={(e) => set('description', e.target.value)}
        />
      </div>
      {spec && (
        <p className="ui-help calc-preview" data-testid="calc-preview">
          {summary(entity, { id: '', entity, name: '', label: '', type: 'number', options: '[]', calc: JSON.stringify(spec) })}
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="submit" className="btn btn-solid btn-small" disabled={busy || !spec || !draft.label.trim()} data-testid="calc-save">
          {busy ? t('common.saving') : t('calcProps.save')}
        </button>
        <button type="button" className="btn btn-ghost btn-small" onClick={close}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  );

  return (
    <div className="prop-cond" data-testid="calc-props-panel">
      <div className="prop-cond-toolbar">
        <select
          className="filter-select"
          value={entity}
          aria-label={t('calcProps.object')}
          data-testid="calc-entity"
          onChange={(e) => {
            setEntity(e.target.value as CalcEntity);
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
        {canEdit && editing !== 'new' && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => open('new')} data-testid="calc-new">
            {t('calcProps.new')}
          </button>
        )}
        {saved && (
          <span className="saved-note" role="status">
            {t('common.saved')}
          </span>
        )}
      </div>
      {editing === 'new' && editor}
      {computed.length === 0 ? (
        editing !== 'new' && <p className="muted prop-cond-empty">{t('calcProps.empty')}</p>
      ) : (
        <ul className="field-perms-list prop-cond-list">
          {computed.map((f) => (
            <li key={f.id} className="field-perms-row prop-cond-row" data-testid="calc-row" data-field={f.name}>
              <div className="field-perms-head">
                <span className="prop-cond-text">
                  <strong>{f.label}</strong>
                  <span className="muted calc-summary"> {summary(entity, f)}</span>
                </span>
                {canEdit &&
                  (confirmId === f.id ? (
                    <span className="cell-actions confirm">
                      <span className="confirm-label">{t('calcProps.confirmDelete')}</span>
                      <button type="button" className="icon-btn danger" onClick={() => void remove(f.id)} disabled={busy} data-testid="calc-confirm-delete">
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
                        onClick={() => (editing === f.id ? close() : open(f.id))}
                        aria-expanded={editing === f.id}
                        data-testid="calc-edit"
                      >
                        {editing === f.id ? t('common.cancel') : t('common.edit')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-danger btn-sm btn-icon"
                        onClick={() => setConfirmId(f.id)}
                        title={t('calcProps.delete')}
                        aria-label={`${t('calcProps.delete')}: ${f.label}`}
                        data-testid="calc-delete"
                      >
                        <RemoveIcon />
                      </button>
                    </span>
                  ))}
              </div>
              {editing === f.id && editor}
            </li>
          ))}
        </ul>
      )}
      {!editing && error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
