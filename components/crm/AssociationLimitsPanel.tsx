'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useSyncedState } from './useSyncedState';
import {
  ASSOC_LIMIT_MAX,
  ASSOC_LIMIT_OBJECTS,
  ASSOC_LIMIT_PAIRS,
  CUSTOM_LINKED_OBJECTS,
  type AssocLimit,
  type AssocLimitObject,
  type AssocLimitSide,
} from '@/lib/crm-assoc-limits-shared';

/** Un objeto propio del workspace (el singular ya viene en minúscula de mitad de frase). */
interface LimitObject {
  id: string;
  plural: string;
  singular: string;
}

/** Una fila del panel: el par, lo que se ve al lado del campo y el nombre entero del campo. */
interface LimitRow {
  from: AssocLimitSide;
  to: AssocLimitSide;
  short: string;
  label: string;
}

/**
 * Límites de asociaciones por par de objetos (Ajustes › Datos), como en HubSpot: "cada deal con hasta 1 empresa".
 * Una fila por dirección, agrupadas por el objeto que tiene el límite; vacío = sin límite. Plegado por defecto: lo
 * usa poca gente. Solo owner y admins los cambian; al asociar, la ficha, la vista previa y la API los respetan. Los
 * objetos propios suman sus filas en cada objeto de fábrica ("Vehículos" en cada contacto) y un grupo propio.
 */
export default function AssociationLimitsPanel({
  initial,
  canEdit,
  objects = [],
}: {
  initial: AssocLimit[];
  canEdit: boolean;
  objects?: LimitObject[];
}) {
  const t = useTranslations('crm');
  const [limits, setLimits] = useSyncedState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const valueOf = (from: AssocLimitSide, to: AssocLimitSide) => limits.find((l) => l.from === from && l.to === to)?.max ?? null;

  async function save(from: AssocLimitSide, to: AssocLimitSide, max: number | null) {
    const key = `${from}:${to}`;
    setBusy(key);
    setError(null);
    setSaved(null);
    const res = await fetch('/api/crm/association-limits', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ from, to, max: max ?? 0 }),
    }).catch(() => null);
    setBusy(null);
    if (!res?.ok) {
      const code = res ? ((await res.json().catch(() => null)) as { error?: string } | null)?.error : null;
      setError(code && t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic'));
      return false;
    }
    setLimits(((await res.json()) as { rows: AssocLimit[] }).rows);
    setSaved(key);
    return true;
  }

  /** Lo tipeado: entero entre 1 y el tope, o vacío (sin límite). undefined = no vale. */
  function parse(raw: string): number | null | undefined {
    const v = raw.trim();
    if (!v) return null;
    const n = Number(v);
    return Number.isInteger(n) && n >= 1 && n <= ASSOC_LIMIT_MAX ? n : undefined;
  }

  const per = (objectsLabel: string, record: string) => t('assocLimits.customPer', { objects: objectsLabel, record });
  const custom = (o: LimitObject): AssocLimitSide => `obj:${o.id}`;
  const groups: Array<{ key: string; title: string; rows: LimitRow[] }> = [
    ...ASSOC_LIMIT_OBJECTS.map((from: AssocLimitObject) => ({
      key: from,
      title: t(`assocLimits.groups.${from}`),
      rows: [
        ...ASSOC_LIMIT_PAIRS.filter(([f]) => f === from).map(([, to]) => ({
          from,
          to,
          short: t(`assocLimits.objects.${to}`),
          label: t(`assocLimits.pairs.${from}.${to}`),
        })),
        ...(CUSTOM_LINKED_OBJECTS.includes(from)
          ? objects.map((o) => ({ from, to: custom(o), short: o.plural, label: per(o.plural, t(`assocLimits.singular.${from}`)) }))
          : []),
      ],
    })),
    ...objects.map((o) => ({
      key: custom(o),
      title: t('assocLimits.groupCustom', { object: o.singular }),
      rows: [
        ...CUSTOM_LINKED_OBJECTS.map((to) => ({
          from: custom(o),
          to,
          short: t(`assocLimits.objects.${to}`),
          label: per(t(`assocLimits.objects.${to}`), o.singular),
        })),
        ...objects.map((p) => ({ from: custom(o), to: custom(p), short: p.plural, label: per(p.plural, o.singular) })),
      ],
    })),
  ];

  return (
    <details className="assoc-limits" data-testid="assoc-limits">
      <summary className="assoc-limits-summary">
        <span>{t('assocLimits.show')}</span>
        <span className="muted num" data-testid="assoc-limits-count">
          {t('assocLimits.count', { count: limits.length })}
        </span>
      </summary>
      <div className="assoc-limits-body">
        <p className="ui-help">{t('assocLimits.help')}</p>
        {groups.map((group) => {
          if (!group.rows.length) return null;
          return (
            <section key={group.key} className="assoc-limits-group" data-testid={`assoc-limits-${group.key}`}>
              <h3 className="assoc-labels-title">{group.title}</h3>
              <ul className="assoc-limits-list">
                {group.rows.map(({ from, to, short, label }) => {
                  const key = `${from}:${to}`;
                  const current = valueOf(from, to);
                  return (
                    <li key={key} className="assoc-limits-row" data-testid="assoc-limits-row" data-pair={key}>
                      {/* Bajo "En cada deal" basta "Empresas"; el campo se nombra con el par entero ("Empresas por deal"). */}
                      <span className="assoc-limits-label" aria-hidden="true">
                        {short}
                      </span>
                      <input
                        // Sin controlar: un valor nuevo (propio o de otro admin) vuelve a armar el campo.
                        key={`${key}:${current ?? ''}`}
                        aria-label={label}
                        className="input assoc-limits-input num"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={ASSOC_LIMIT_MAX}
                        step={1}
                        defaultValue={current ?? ''}
                        placeholder={t('assocLimits.none')}
                        disabled={!canEdit || busy === key}
                        aria-describedby={saved === key ? `assoc-limit-saved-${key}` : undefined}
                        data-testid="assoc-limits-input"
                        onBlur={(e) => {
                          const next = parse(e.target.value);
                          if (next === undefined) {
                            setError(t('assocLimits.invalid', { max: ASSOC_LIMIT_MAX }));
                            e.target.value = current === null ? '' : String(current);
                            return;
                          }
                          if (next !== current) void save(from, to, next);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            e.currentTarget.blur();
                          }
                          if (e.key === 'Escape') {
                            e.currentTarget.value = current === null ? '' : String(current);
                            e.currentTarget.blur();
                          }
                        }}
                      />
                      {saved === key && (
                        <span id={`assoc-limit-saved-${key}`} className="muted assoc-limits-saved" role="status">
                          {t('assocLimits.saved')}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        {!canEdit && <p className="ui-help">{t('common.adminOnly')}</p>}
        {error && (
          <p className="ui-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </details>
  );
}
