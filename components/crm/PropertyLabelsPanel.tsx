'use client';

import { useState } from 'react';
import { useSyncedState } from './useSyncedState';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { LABEL_ENTITIES, LABEL_PROPERTIES, MAX_PROPERTY_LABEL, type LabelEntity, type PropertyLabel } from '@/lib/crm-property-labels-shared';

/**
 * Ajustes › Datos › Nombres de las propiedades de fábrica, como "Edit property"
 * de HubSpot: cada propiedad de contactos, empresas y deals puede tener un
 * nombre propio (Enter o salir del campo guarda, Esc vuelve, vacío vuelve al de
 * siempre). El nombre nuevo se ve en fichas, tablas, filtros, formularios y
 * tarjetas. Solo owner y admins editan; el resto lo ve.
 */
export function PropertyLabelsPanel({
  initial,
  defaults,
  canEdit,
}: {
  initial: PropertyLabel[];
  /** Nombre de siempre de cada propiedad, por objeto (lo arma el servidor, sin los nombres propios). */
  defaults: Record<LabelEntity, Record<string, string>>;
  canEdit: boolean;
}) {
  const t = useTranslations('crm');
  const router = useRouter();
  // Otro admin cambia un nombre: la página se recarga sola (en vivo) y el campo toma el nuevo.
  const [labels, setLabels] = useSyncedState(initial);
  // La fila que se está guardando: las demás siguen editables (Tab a la siguiente no pierde el foco).
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = (entity: LabelEntity, property: string) => labels.find((l) => l.entity === entity && l.property === property)?.label ?? '';

  async function save(entity: LabelEntity, property: string, label: string): Promise<boolean> {
    setBusy(`${entity}.${property}`);
    setError(null);
    const res = await fetch('/api/crm/property-labels', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entity, property, label }),
    }).catch(() => null);
    setBusy(null);
    const data = (await res?.json().catch(() => null)) as { labels?: PropertyLabel[] } | null;
    if (!res?.ok || !data?.labels) {
      setError(t('errors.generic'));
      return false;
    }
    setLabels(data.labels);
    // Fichas, tablas y filtros toman el nombre nuevo.
    router.refresh();
    return true;
  }

  return (
    <div className="prop-options" data-testid="property-labels">
      {LABEL_ENTITIES.map((entity) => (
        <section key={entity} className="prop-options-group" data-testid={`property-labels-${entity}`} aria-labelledby={`prop-labels-${entity}`}>
          <h3 className="prop-options-title" id={`prop-labels-${entity}`}>
            {t(`propertyLabels.entities.${entity}`)}
          </h3>
          <ol className="prop-options-list">
            {Object.keys(LABEL_PROPERTIES[entity]).map((property) => {
              const fallback = defaults[entity]?.[property] ?? property;
              const value = current(entity, property);
              return (
                <li key={property} className="prop-options-row prop-labels-row" data-testid={`label-${entity}-${property}`}>
                  <span className="prop-labels-default muted">{fallback}</span>
                  <input
                    key={`${property}:${value}`}
                    className="input"
                    defaultValue={value}
                    placeholder={fallback}
                    aria-label={t('propertyLabels.nameOf', { name: fallback })}
                    maxLength={MAX_PROPERTY_LABEL}
                    disabled={!canEdit || busy === `${entity}.${property}`}
                    onBlur={(e) => {
                      const input = e.target;
                      const v = input.value.trim();
                      if (v === value) return;
                      void save(entity, property, v).then((ok) => {
                        if (!ok) input.value = value;
                      });
                    }}
                    onKeyDown={(e) => {
                      const el = e.target as HTMLInputElement;
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        el.blur();
                      }
                      if (e.key === 'Escape') {
                        el.value = value;
                        el.blur();
                      }
                    }}
                  />
                </li>
              );
            })}
          </ol>
        </section>
      ))}
      {!canEdit && <p className="ui-help">{t('common.adminOnly')}</p>}
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
