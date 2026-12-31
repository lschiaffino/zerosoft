'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { COMMON_CURRENCIES } from '@/lib/crm-constants';
import {
  builtinField,
  builtinLabelKey,
  formConditions,
  type CreateFormEntity,
  type ResolvedCreateField,
} from '@/lib/crm-create-form-shared';
import { CUSTOM_PREFIX } from './formPayload';
import { conditionState } from '@/lib/crm-property-conditions-shared';
import { useCrmOptions } from './CrmViewer';
import { defaultCloseDate, localToday, type StageKind } from '@/lib/crm-deal-close';

export interface CreateFormOption {
  value: string;
  label: string;
}

/** Datos que piden algunas propiedades (empresa, contacto, owner, moneda, personas). */
export interface CreateFormContext {
  companies?: CreateFormOption[];
  /** null = cargando. */
  contacts?: CreateFormOption[] | null;
  people?: CreateFormOption[];
  me?: string;
  baseCurrency?: string;
  /** Empresa ya elegida (detalle de empresa): el select queda fijo. */
  fixedCompanyId?: string;
  /** Empresa preseleccionada que se puede cambiar (?companyId=). */
  defaultCompanyId?: string;
  /**
   * Deals: tipo de la etapa elegida. Con él, la fecha de cierre arranca con
   * el último día del mes (abierta) o con hoy (ganada o perdida), como HubSpot.
   */
  dealStageKind?: StageKind;
}

/** Lo que devuelve GET /api/crm/create-form. */
export interface CreateFormData {
  fields: ResolvedCreateField[];
  people: CreateFormOption[];
  me: string;
  baseCurrency: string;
  canEdit: boolean;
}

/** Carga el formulario de alta del objeto para quien lo abre. null mientras carga o si falla. */
export function useCreateForm(entity: CreateFormEntity): CreateFormData | null {
  const [data, setData] = useState<CreateFormData | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/crm/create-form?entity=${entity}`)
      .then((r) => (r.ok ? (r.json() as Promise<CreateFormData>) : null))
      .then((d) => {
        if (!cancelled && d) setData(d);
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [entity]);
  return data;
}

/** Etiqueta de una propiedad del formulario (propia traducida o personalizada). */
export function useFieldLabel(entity: CreateFormEntity): (key: string, custom?: { label: string }) => string {
  const t = useTranslations('crm');
  return (key, custom) => custom?.label ?? (t.has(builtinLabelKey(entity, key)) ? t(builtinLabelKey(entity, key)) : key);
}

/** Resumen de "Más campos": las primeras etiquetas. */
export function useMoreHint(entity: CreateFormEntity, more: ReadonlyArray<ResolvedCreateField>): string {
  const label = useFieldLabel(entity);
  const names = more.slice(0, 5).map((f) => label(f.key, f.custom));
  return more.length > 5 ? `${names.join(', ')}…` : names.join(', ');
}

/**
 * Mensaje de obligatorias vacías: "Completá: Monto, Plan". `labels` trae las
 * etiquetas de las personalizadas que manda la ruta.
 */
export function useMissingMessage(entity: CreateFormEntity) {
  const t = useTranslations('crm');
  const label = useFieldLabel(entity);
  return (keys: string[], fields: ReadonlyArray<ResolvedCreateField> = [], labels: Record<string, string> = {}) =>
    t('createForm.missing', {
      fields: keys
        .map((k) => labels[k] ?? label(k, fields.find((f) => f.key === k)?.custom))
        .join(', '),
    });
}

/** Lee el error de la ruta de alta: obligatorias que faltan (o null si es otro error). */
export function missingFromResponse(data: unknown): { fields: string[]; labels: Record<string, string> } | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as { error?: unknown; fields?: unknown; labels?: unknown };
  if (d.error !== 'missing_required' || !Array.isArray(d.fields)) return null;
  const labels = d.labels && typeof d.labels === 'object' ? (d.labels as Record<string, string>) : {};
  return { fields: d.fields.filter((f): f is string => typeof f === 'string'), labels };
}

interface CreateFormFieldsProps {
  entity: CreateFormEntity;
  fields: ReadonlyArray<ResolvedCreateField>;
  /** quick: modal de alta rápida (qm-field); full: formularios de página (ui-field). */
  variant: 'quick' | 'full';
  idPrefix: string;
  ctx?: CreateFormContext;
}

/**
 * Valores de las controladoras de reglas condicionales en el formulario que
 * contiene a `anchor` (el alta usa inputs sin estado: se leen del form en
 * cada cambio). Las de casillas múltiples dan la lista; una sin valor, null.
 */
function useControllerValues(anchor: React.RefObject<HTMLElement | null>, controllers: string[]): Record<string, unknown> {
  const [values, setValues] = useState<Record<string, unknown>>({});
  const key = controllers.join('|');
  const readRef = useRef<() => void>(() => {});
  useEffect(() => {
    const form = anchor.current?.closest('form');
    if (!key || !form) return;
    const names = key.split('|');
    const read = () => {
      const fd = new FormData(form);
      const next: Record<string, unknown> = {};
      for (const n of names) {
        const all = fd.getAll(CUSTOM_PREFIX + n).filter((v): v is string => typeof v === 'string' && v !== '');
        next[n] = all.length ? all : null;
      }
      setValues((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    readRef.current = read;
    const onReset = () => setTimeout(read, 0);
    read();
    form.addEventListener('change', read);
    form.addEventListener('input', read);
    form.addEventListener('reset', onReset);
    return () => {
      readRef.current = () => {};
      form.removeEventListener('change', read);
      form.removeEventListener('input', read);
      form.removeEventListener('reset', onReset);
    };
  }, [anchor, key]);
  // Una controladora que se oculta (es dependiente de otra) deja de estar en el form sin evento: se vuelve a leer.
  useEffect(() => {
    readRef.current();
  });
  return values;
}

/**
 * Las propiedades configuradas del formulario de alta (Ajustes › Datos ›
 * Formulario de alta), en orden. Cada input lleva `name` = la clave (o
 * `custom.<name>`); createFormBody (formPayload.ts) arma el body.
 *
 * Lógica condicional: una personalizada con reglas (`custom.show`) aparece
 * solo cuando su controladora tiene uno de los valores, en vivo, y ofrece
 * las opciones que la regla permite. Oculta no se envía ni se exige.
 */
export default function CreateFormFields({ entity, fields, variant, idPrefix, ctx = {} }: CreateFormFieldsProps) {
  const t = useTranslations('crm');
  const crmOpts = useCrmOptions();
  const label = useFieldLabel(entity);
  const quick = variant === 'quick';
  const cls = (kind: 'input' | 'select' | 'textarea') => (quick ? undefined : kind);
  const conditions = useMemo(() => formConditions(fields), [fields]);
  const controllers = useMemo(() => [...new Set(conditions.map((c) => c.controller))], [conditions]);
  const anchor = useRef<HTMLSpanElement>(null);
  const controllerValues = useControllerValues(anchor, controllers);
  const condState = useMemo(() => (conditions.length ? conditionState(conditions, controllerValues) : null), [conditions, controllerValues]);
  // Fecha de cierre propuesta: se calcula en el navegador (su reloj y su zona), después de montar, así el HTML del servidor no difiere.
  const stageKind = entity === 'deals' ? ctx.dealStageKind : undefined;
  const [closeDefault, setCloseDefault] = useState('');
  useEffect(() => {
    setCloseDefault(stageKind ? defaultCloseDate(stageKind, localToday()) : '');
  }, [stageKind]);

  const field = (f: ResolvedCreateField) => {
    const id = `${idPrefix}-${f.key.replace(/[^A-Za-z0-9_-]/g, '-')}`;
    const text = label(f.key, f.custom);
    const req = f.required;
    const reqProps = req ? { required: true, 'aria-required': true as const } : {};
    const caption = (
      <>
        {text}
        {f.custom?.type === 'currency' && f.custom.options[0] && <span className="muted"> ({f.custom.options[0]})</span>}
        {req && (
          <span className="crm-req" aria-hidden="true">
            {' '}
            *
          </span>
        )}
      </>
    );
    const wrap = (control: ReactNode, opts: { help?: string } = {}) =>
      quick ? (
        <label key={f.key} className="qm-field" htmlFor={id} data-testid={`create-field-${f.key}`}>
          <span>{caption}</span>
          {control}
          {opts.help && <span className="ui-help">{opts.help}</span>}
        </label>
      ) : (
        <div key={f.key} className="ui-field" data-testid={`create-field-${f.key}`}>
          <label className="label" htmlFor={id}>
            {caption}
          </label>
          {control}
          {opts.help && <p className="ui-help">{opts.help}</p>}
        </div>
      );
    const select = (options: CreateFormOption[], opts: { defaultValue?: string; empty?: string | null; disabled?: boolean } = {}) => (
      <select
        id={id}
        name={f.custom ? CUSTOM_PREFIX + f.custom.name : f.key}
        className={cls('select')}
        defaultValue={opts.defaultValue ?? ''}
        disabled={opts.disabled}
        {...reqProps}
      >
        {opts.empty !== null && <option value="">{opts.empty ?? '—'}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );

    if (f.custom) {
      const st = condState?.get(f.custom.name);
      if (st && !st.visible) return null;
      // Regla con opciones limitadas: solo esas.
      const c = st?.options ? { ...f.custom, options: f.custom.options.filter((o) => st.options!.includes(o)) } : f.custom;
      const name = CUSTOM_PREFIX + c.name;
      const help = c.description || undefined;
      if (c.type === 'boolean') {
        return (
          <label key={f.key} className={quick ? 'qm-check' : 'ui-check ui-field-check'} htmlFor={id} data-testid={`create-field-${f.key}`}>
            <input id={id} name={name} type="checkbox" value="true" />
            <span>{c.label}</span>
          </label>
        );
      }
      if (c.type === 'multiselect') {
        return (
          <fieldset key={f.key} className={`${quick ? 'qm-field' : 'ui-field'} crm-cf-multi`} data-testid={`create-field-${f.key}`}>
            <legend className={quick ? undefined : 'label'}>{caption}</legend>
            {c.options.map((opt, i) => (
              <label key={opt} className="ui-check" htmlFor={`${id}-${i}`}>
                <input id={`${id}-${i}`} name={name} type="checkbox" value={opt} />
                <span>{opt}</span>
              </label>
            ))}
          </fieldset>
        );
      }
      if (c.type === 'select') return wrap(select(c.options.map((o) => ({ value: o, label: o }))), { help });
      if (c.type === 'user') return wrap(select(ctx.people ?? []), { help });
      if (c.type === 'textarea') return wrap(<textarea id={id} name={name} className={cls('textarea')} rows={3} maxLength={5000} {...reqProps} />, { help });
      const type =
        c.type === 'number' || c.type === 'currency'
          ? 'number'
          : c.type === 'date'
            ? 'date'
            : c.type === 'datetime'
              ? 'datetime-local'
              : c.type === 'url'
              ? 'url'
              : c.type === 'phone'
                ? 'tel'
                : 'text';
      return wrap(
        <input
          id={id}
          name={name}
          className={cls('input')}
          type={type}
          step={type === 'number' ? 'any' : undefined}
          inputMode={c.type === 'url' ? 'url' : undefined}
          placeholder={c.type === 'url' ? 'https://' : undefined}
          maxLength={type === 'text' || type === 'url' || type === 'tel' ? 500 : undefined}
          {...reqProps}
        />,
        { help },
      );
    }

    const def = builtinField(entity, f.key);
    if (!def) return null;
    switch (def.input) {
      case 'select': {
        // Lifecycle, lead status, deal type, prioridad y origen: las opciones activas del workspace (Ajustes › Datos › Opciones).
        const optionProp =
          def.enumKey === 'lifecycle' ||
          def.enumKey === 'leadStatus' ||
          def.enumKey === 'dealType' ||
          def.enumKey === 'priority' ||
          def.enumKey === 'source'
            ? def.enumKey
            : null;
        return wrap(
          select(
            optionProp
              ? crmOpts.choices(optionProp)
              : (def.options ?? []).map((v) => ({ value: v, label: t(`enums.${def.enumKey}.${v}`) })),
            def.defaultValue ? { defaultValue: def.defaultValue, empty: null } : {},
          ),
        );
      }
      case 'company':
        return wrap(
          select(ctx.companies ?? [], {
            defaultValue: ctx.fixedCompanyId ?? ctx.defaultCompanyId,
            empty: t('contacts.form.noCompany'),
            disabled: !!ctx.fixedCompanyId,
          }),
        );
      case 'contact':
        return wrap(
          select(ctx.contacts ?? [], {
            empty: ctx.contacts === null ? t('record.loading') : t('record.form.noContact'),
          }),
        );
      case 'owner':
        return wrap(select(ctx.people ?? [], { defaultValue: ctx.me, empty: null }));
      case 'currency': {
        const base = (ctx.baseCurrency || 'USD').toUpperCase();
        const codes = COMMON_CURRENCIES.includes(base as (typeof COMMON_CURRENCIES)[number])
          ? [...COMMON_CURRENCIES]
          : [base, ...COMMON_CURRENCIES];
        return wrap(select(codes.map((c) => ({ value: c, label: c })), { defaultValue: base, empty: null }));
      }
      case 'textarea':
        return wrap(<textarea id={id} name={f.key} className={cls('textarea')} rows={3} maxLength={5000} {...reqProps} />);
      default: {
        const type = def.input === 'tel' ? 'tel' : def.input === 'url' ? 'url' : def.input === 'number' ? 'number' : def.input === 'date' ? 'date' : 'text';
        const isClose = entity === 'deals' && f.key === 'closeDate' && !!closeDefault;
        return wrap(
          <input
            // La propuesta cambia con el tipo de etapa: el input se vuelve a montar con la nueva.
            key={isClose ? `close-${closeDefault}` : undefined}
            defaultValue={isClose ? closeDefault : undefined}
            id={id}
            name={f.key}
            className={cls('input')}
            type={type}
            min={type === 'number' ? 0 : undefined}
            step={type === 'number' ? (f.key === 'employees' ? 1 : 'any') : undefined}
            inputMode={type === 'url' ? 'url' : type === 'number' ? 'decimal' : undefined}
            placeholder={type === 'url' ? 'https://' : undefined}
            maxLength={type === 'text' || type === 'url' || type === 'tel' ? 500 : undefined}
            {...reqProps}
          />,
        );
      }
    }
  };

  return (
    <>
      {conditions.length > 0 && <span ref={anchor} hidden />}
      {fields.map(field)}
    </>
  );
}
