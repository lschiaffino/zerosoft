'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';

export interface BulkEditField {
  /** Clave de lib/crm-bulk-fields.ts o `custom:<name>`. */
  key: string;
  label: string;
  /** multiselect: lista de opciones (reemplaza la selección del registro). */
  /** datetime: se elige en la hora local del navegador y se manda como instante ISO en UTC. */
  type: 'select' | 'multiselect' | 'text' | 'number' | 'date' | 'datetime';
  options?: Array<{ value: string; label: string }>;
  /** Se puede vaciar (opción "Vacío" en selects; input vacío en el resto). */
  nullable?: boolean;
}

interface BulkEditControlsProps {
  /** p. ej. /api/crm/contacts/bulk */
  endpoint: string;
  ids: string[];
  /** "Todos los que coinciden": la query del listado (el server la vuelve a evaluar); manda en vez de `ids`. */
  matching?: string;
  fields: BulkEditField[];
  disabled?: boolean;
  /** Se llama al terminar bien (la tabla limpia la selección). */
  onDone?: (notice: string) => void;
}

function initialValue(field: BulkEditField | undefined): string {
  if (!field || field.type !== 'select' || field.nullable) return '';
  return field.options?.[0]?.value ?? '';
}

/** datetime-local (hora local del navegador) → instante ISO en UTC; null si no es una fecha. */
function localToIso(v: string): string | null {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Bulk bar: elegir una propiedad (owner incluido) y un valor, y aplicarlo a los seleccionados. */

export default function BulkEditControls({ endpoint, ids, matching, fields, disabled, onDone }: BulkEditControlsProps) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [fieldKey, setFieldKey] = useState(fields[0]?.key ?? '');
  const field = fields.find((f) => f.key === fieldKey);
  const [value, setValue] = useState(() => initialValue(fields[0]));
  const [multi, setMulti] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  if (!fields.length || !field) return null;

  const canApply = field.nullable || (field.type === 'multiselect' ? multi.length > 0 : value !== '');

  async function apply() {
    if (!field || !canApply) return;
    // Fecha (o fecha y hora) a medio escribir: el campo dice '' y eso borraría el valor en todos los elegidos.
    const iso = field.type === 'datetime' && value !== '' ? localToIso(value) : null;
    if ((field.type === 'date' || field.type === 'datetime') && (inputRef.current?.validity.badInput || (field.type === 'datetime' && value !== '' && iso === null))) {
      setError(t('errors.invalid_input'));
      return;
    }
    setBusy(true);
    setError(null);
    const payload: string | number | string[] | null =
      field.type === 'multiselect'
        ? multi.length > 0
          ? multi
          : null
        : value === ''
          ? null
          : field.type === 'number'
            ? Number(value)
            : field.type === 'datetime'
              ? iso
              : value;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'set_property', ...(matching !== undefined ? { matching: { query: matching } } : { ids }), field: field.key, value: payload }),
    }).catch(() => null);
    setBusy(false);
    const data = (await res?.json().catch(() => null)) as { error?: string; count?: number; failed?: number; blocked?: number; noAccess?: number } | null;
    if (!res?.ok) {
      setError(data?.error && t.has(`errors.${data.error}`) ? t(`errors.${data.error}` as 'errors.generic') : t('errors.generic'));
      return;
    }
    const count = data?.count ?? 0;
    const failed = data?.failed ?? 0;
    const blocked = data?.blocked ?? 0;
    const base = failed ? t('bulkEdit.partial', { count, failed }) : t('bulkEdit.done', { count });
    // Deals: etapa, aprobación o reglas del pipeline; contactos y empresas: reglas del lifecycle.
    const blockedKey = endpoint.includes('/deals/') ? 'stageRules.bulkBlocked' : 'pipelineRules.lifecycleBulkBlocked';
    // Los que la persona ve pero no puede editar (CRM › Ajustes › Acceso) quedan como estaban.
    const noAccess = data?.noAccess ?? 0;
    const parts = [base, blocked ? t(blockedKey, { count: blocked }) : '', noAccess ? t('recordAccess.bulkSkipped', { count: noAccess }) : ''];
    onDone?.(parts.filter(Boolean).join(' '));
    router.refresh();
  }

  return (
    <>
      <select
        className="filter-select"
        data-testid="bulk-edit-field"
        value={fieldKey}
        onChange={(e) => {
          const next = fields.find((f) => f.key === e.target.value);
          setFieldKey(e.target.value);
          setValue(initialValue(next));
          setMulti([]);
          setError(null);
        }}
        aria-label={t('bulkEdit.property')}
        disabled={disabled || busy}
      >
        {fields.map((f) => (
          <option key={f.key} value={f.key}>
            {f.label}
          </option>
        ))}
      </select>
      {field.type === 'multiselect' ? (
        <details className="bulk-multi">
          <summary className="filter-select" aria-label={t('bulkEdit.value')}>
            {multi.length > 0 ? multi.join(', ') : t('bulkEdit.empty')}
          </summary>
          <div className="bulk-multi-menu">
            {(field.options ?? []).map((o) => (
              <label key={o.value} className="column-toggle-row">
                <input
                  type="checkbox"
                  checked={multi.includes(o.value)}
                  disabled={disabled || busy}
                  onChange={(e) =>
                    setMulti((prev) => (e.target.checked ? [...prev, o.value] : prev.filter((x) => x !== o.value)))
                  }
                />
                <span>{o.label}</span>
              </label>
            ))}
          </div>
        </details>
      ) : field.type === 'select' ? (
        <select
          className="filter-select"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-label={t('bulkEdit.value')}
          disabled={disabled || busy}
          data-testid="bulk-edit-value"
        >
          {field.nullable && <option value="">{t('bulkEdit.empty')}</option>}
          {(field.options ?? []).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          ref={inputRef}
          className="bulk-input"
          type={field.type === 'datetime' ? 'datetime-local' : field.type}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={field.nullable ? t('bulkEdit.empty') : t('bulkEdit.value')}
          aria-label={t('bulkEdit.value')}
          disabled={disabled || busy}
          maxLength={field.type === 'text' ? 500 : undefined}
        />
      )}
      <button type="button" className="bulk-btn" disabled={disabled || busy || !canApply} onClick={apply} data-testid="bulk-edit-apply">
        {t('bulkEdit.apply')}
      </button>
      {error && (
        <span className="bulk-count bulk-error" role="alert">
          {error}
        </span>
      )}
    </>
  );
}
