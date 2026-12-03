'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ACTION_PREFIX, MAX_FILTER_VALUES, MULTI_VALUE_OPS, PROPERTY_OPS, RANGE_OPS, SCALAR_VALUE_OPS, filterValues, valueForOp, type PropertyFilter, type PropertyOp } from '@/lib/analytics/types';

import { api } from './client';

export interface ProjectMeta {
  actions?: Array<{ id: string; name: string }>;
  events: string[];
  eventProperties: string[];
  personProperties: string[];
}

const EMPTY: ProjectMeta = { events: [], eventProperties: [], personProperties: [] };
const cache = new Map<string, ProjectMeta>();

/** Eventos y propiedades vistos en el proyecto (para sugerir en los campos). */
export function useProjectMeta(projectId: string): ProjectMeta {
  const [meta, setMeta] = useState<ProjectMeta>(cache.get(projectId) ?? EMPTY);
  useEffect(() => {
    let alive = true;
    api<ProjectMeta>(`/api/analytics/properties?project=${encodeURIComponent(projectId)}`)
      .then((m) => {
        cache.set(projectId, m);
        if (alive) setMeta(m);
      })
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, [projectId]);
  return meta;
}

const COMMON_EVENTS = ['$pageview', '$autocapture', '$identify'];

/** Campo de evento con sugerencias ('*' = cualquier evento). */
export function EventInput({
  value,
  onChange,
  meta,
  label,
  allowAny = true,
}: {
  value: string;
  onChange: (v: string) => void;
  meta: ProjectMeta;
  label: string;
  allowAny?: boolean;
}) {
  const id = useId();
  const options = [...new Set([...(allowAny ? ['*'] : []), ...COMMON_EVENTS, ...meta.events])];
  const actions = meta.actions ?? [];
  // Las acciones se ven por su nombre y se guardan por id. Se escribe el nombre con @ delante.
  const isAction = value.startsWith(ACTION_PREFIX);
  const actionName = isAction ? actions.find((a) => a.id === value.slice(ACTION_PREFIX.length))?.name : null;
  const shown = isAction ? `@${actionName ?? value.slice(ACTION_PREFIX.length)}` : value;
  return (
    <>
      <input
        className="input an-event-input"
        aria-label={label}
        list={`${id}-events`}
        value={shown}
        onChange={(e) => {
          const text = e.target.value;
          const match = text.startsWith('@') ? actions.find((a) => `@${a.name}` === text) : null;
          onChange(match ? `${ACTION_PREFIX}${match.id}` : text);
        }}
        maxLength={200}
        spellCheck={false}
      />
      <datalist id={`${id}-events`}>
        {actions.map((a) => (
          <option key={a.id} value={`@${a.name}`} />
        ))}
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </>
  );
}

type FilterValue = PropertyFilter['value'];

const notNumber = (v: unknown) => v !== undefined && v !== null && String(v).trim() !== '' && !Number.isFinite(Number(v));

/** Campo del valor de un filtro: uno de texto, dos números para entre y no entre, nada para los de presencia. */
export function FilterValueInput({ op, value, onChange }: { op: PropertyOp; value: FilterValue; onChange: (v: FilterValue) => void }) {
  const t = useTranslations('analytics.filters');
  if (RANGE_OPS.includes(op)) {
    const pair = Array.isArray(value) && value.length === 2 ? value : ['', ''];
    const setAt = (i: 0 | 1, v: string) => onChange(i === 0 ? [v, pair[1]] : [pair[0], v]);
    return (
      <span className="an-filter-range" data-testid="an-filter-range">
        <input
          className="input an-filter-value"
          aria-label={t('min')}
          placeholder={t('min')}
          inputMode="decimal"
          value={String(pair[0])}
          aria-invalid={notNumber(pair[0]) || undefined}
          onChange={(e) => setAt(0, e.target.value)}
          maxLength={40}
        />
        <span className="an-filter-range-sep" aria-hidden="true">
          {t('and')}
        </span>
        <input
          className="input an-filter-value"
          aria-label={t('max')}
          placeholder={t('max')}
          inputMode="decimal"
          value={String(pair[1])}
          aria-invalid={notNumber(pair[1]) || undefined}
          onChange={(e) => setAt(1, e.target.value)}
          maxLength={40}
        />
      </span>
    );
  }
  if (MULTI_VALUE_OPS.includes(op)) return <MultiValueInput value={value} onChange={onChange} />;
  if (!SCALAR_VALUE_OPS.includes(op)) return null;
  const numeric = op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte';
  return (
    <input
      className="input an-filter-value"
      aria-label={t('value')}
      placeholder={t('value')}
      inputMode={numeric ? 'decimal' : undefined}
      aria-invalid={(numeric && notNumber(value)) || undefined}
      value={value === undefined || value === null || Array.isArray(value) ? '' : String(value)}
      onChange={(e) => onChange(e.target.value)}
      maxLength={500}
    />
  );
}

/**
 * Varios valores para igual y distinto: los confirmados como fichas y un campo
 * para el siguiente. Enter (o pegar varias líneas) suma el valor; Backspace con
 * el campo vacío quita el último. Lo que se está escribiendo ya filtra.
 */
function MultiValueInput({ value, onChange }: { value: FilterValue; onChange: (v: FilterValue) => void }) {
  const t = useTranslations('analytics.filters');
  const input = useRef<HTMLInputElement>(null);
  const all = filterValues(value);
  // Un valor suelto se edita en el campo; una lista queda como fichas.
  const [draft, setDraft] = useState(() => (Array.isArray(value) ? '' : (all[0] ?? '')));
  const draftIsLast = draft !== '' && all[all.length - 1] === draft;
  const committed = draftIsLast ? all.slice(0, -1) : all;
  // Si el valor cambia desde afuera (otro filtro ocupa este lugar, se cargó otro insight), el campo lo sigue.
  const expected = Array.isArray(value) ? (draftIsLast ? draft : '') : (all[0] ?? '');
  useEffect(() => {
    if (expected !== draft) setDraft(expected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expected]);
  const full = committed.length >= MAX_FILTER_VALUES;
  const emit = (list: string[], next: string) => {
    setDraft(next);
    // Sin fichas queda un valor suelto, como un filtro de un solo valor; con fichas, la lista (y lo que se escribe al final).
    onChange(list.length ? [...list, ...(next ? [next] : [])].slice(0, MAX_FILTER_VALUES) : next);
  };
  const commit = (extra: string[]) => {
    const list = [...committed];
    for (const v of extra.map((x) => x.trim())) if (v && !list.includes(v)) list.push(v);
    emit(list, '');
  };
  return (
    <span className="an-filter-values" data-testid="an-filter-values">
      {committed.length > 0 && (
        <span className="an-chips" role="group" aria-label={t('values')}>
          {committed.map((v) => (
            <button
              key={v}
              type="button"
              className="an-chip"
              title={v}
              aria-label={t('removeValue', { value: v })}
              onClick={() => {
                emit(
                  committed.filter((x) => x !== v),
                  draft,
                );
                input.current?.focus();
              }}
            >
              <span className="an-chip-text">{v}</span>
              <span aria-hidden="true">×</span>
            </button>
          ))}
        </span>
      )}
      <input
        ref={input}
        className="input an-filter-value"
        aria-label={committed.length ? t('anotherValue') : t('value')}
        placeholder={committed.length ? t('anotherValue') : t('value')}
        title={t('valuesHint')}
        value={draft}
        disabled={full}
        maxLength={500}
        onChange={(e) => emit(committed, e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && draft.trim()) {
            e.preventDefault();
            commit([draft]);
          } else if (e.key === 'Backspace' && draft === '' && committed.length) {
            e.preventDefault();
            emit(committed.slice(0, -1), '');
          }
        }}
        onPaste={(e) => {
          const text = e.clipboardData.getData('text');
          if (!/[\r\n]/.test(text)) return;
          e.preventDefault();
          commit([...(draft ? [draft] : []), ...text.split(/\r?\n/)]);
        }}
      />
    </span>
  );
}

/** Lista de filtros de propiedades (evento o persona). */
export function FilterList({
  filters,
  onChange,
  meta,
  types = ['event', 'person'],
}: {
  filters: PropertyFilter[];
  onChange: (f: PropertyFilter[]) => void;
  meta: ProjectMeta;
  types?: Array<'event' | 'person'>;
}) {
  const t = useTranslations('analytics.filters');
  const id = useId();
  const set = (i: number, patch: Partial<PropertyFilter>) => onChange(filters.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  return (
    <div className="an-filters">
      {filters.map((f, i) => (
        <div key={i} className="an-filter" role="group" aria-label={t('filterN', { n: i + 1 })}>
          {types.length > 1 && (
            <select className="select an-filter-type" aria-label={t('type')} value={f.type} onChange={(e) => set(i, { type: e.target.value as 'event' | 'person' })}>
              {types.map((ty) => (
                <option key={ty} value={ty}>
                  {t(`types.${ty}`)}
                </option>
              ))}
            </select>
          )}
          <input
            className="input an-filter-key"
            aria-label={t('property')}
            placeholder={t('property')}
            list={`${id}-${f.type}`}
            value={f.key}
            onChange={(e) => set(i, { key: e.target.value })}
            maxLength={200}
            spellCheck={false}
          />
          <select
            className="select an-filter-op"
            aria-label={t('operator')}
            value={f.op}
            onChange={(e) => {
              const op = e.target.value as PropertyOp;
              set(i, { op, value: valueForOp(op, f.value, f.op) });
            }}
          >
            {PROPERTY_OPS.map((op) => (
              <option key={op} value={op}>
                {t(`ops.${op}`)}
              </option>
            ))}
          </select>
          <FilterValueInput op={f.op} value={f.value} onChange={(value) => set(i, { value })} />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(filters.filter((_, j) => j !== i))} aria-label={t('remove')}>
            ×
          </button>
        </div>
      ))}
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([...filters, { key: '', op: 'eq', value: '', type: types[0] }])}>
        + {t('add')}
      </button>
      <datalist id={`${id}-event`}>
        {['$pathname', '$current_url', '$host', '$referring_domain', 'utm_source', 'utm_medium', 'utm_campaign', '$browser', '$os', '$device_type', '$geoip_country_code', ...meta.eventProperties]
          .filter((v, i, a) => a.indexOf(v) === i)
          .map((k) => (
            <option key={k} value={k} />
          ))}
      </datalist>
      <datalist id={`${id}-person`}>
        {meta.personProperties.map((k) => (
          <option key={k} value={k} />
        ))}
      </datalist>
    </div>
  );
}

/** Filtros completos (sin clave vacía) para mandar al servidor. */
export function cleanFilters(filters: PropertyFilter[]): PropertyFilter[] {
  return filters.filter((f) => f.key.trim()).map((f) => ({ ...f, key: f.key.trim() }));
}
