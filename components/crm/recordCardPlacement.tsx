import { Fragment, type ReactNode } from 'react';
import type { RecordCustomTab, RecordLayout } from '@/lib/crm-record-layout-shared';
import { placedCustomCards } from '@/lib/crm-record-layout-shared';
import type { ClientCondition } from '@/lib/crm-property-conditions-shared';
import type { RecordReportCardData } from '@/lib/crm-record-report-cards';
import type { CustomTabPanel } from './RecordShell';
import RecordCard from './RecordCard';
import PropertiesPanel, { type PropField } from './PropertiesPanel';
import RecordReportCard from './RecordReportCard';
import RecordAppCard from './RecordAppCard';

/** Tarjetas de la ficha por id del catálogo (lib/crm-record-layout-shared.ts); una entrada puede dibujar varias. */
export type RecordCardNodes = Partial<Record<string, ReactNode>>;

/** Las tarjetas de una columna en el orden de la vista; las que no existen en esta ficha se saltean. */
export function placeRecordCards(ids: readonly string[], cards: RecordCardNodes): ReactNode {
  return ids.map((id) => (cards[id] == null ? null : <Fragment key={id}>{cards[id]}</Fragment>));
}

/**
 * Pestañas propias de la vista, con sus tarjetas en orden (las del Resumen y
 * las de la columna derecha que esta ficha tiene). Una pestaña sin ninguna
 * tarjeta que dibujar muestra `emptyLabel`.
 */
export function customTabPanels(tabs: readonly RecordCustomTab[], cards: RecordCardNodes, emptyLabel: string): CustomTabPanel[] {
  return tabs.map((tab) => {
    const shown = tab.cards.filter((id) => cards[id] != null);
    return {
      id: tab.id,
      name: tab.name,
      content: shown.length ? (
        placeRecordCards(shown, cards)
      ) : (
        <p className="muted rec-tab-empty" data-testid="record-custom-tab-empty">
          {emptyLabel}
        </p>
      ),
    };
  });
}

/**
 * Tarjetas armadas por el admin que la vista muestra:
 * - de propiedades: las elegidas que la persona puede ver (`fieldByKey` ya
 *   viene sin las ocultas por permisos), editables en línea como "Acerca de";
 *   sin ninguna visible, un vacío calmo;
 * - de reporte: el reporte propio filtrado al registro (`reports`, de
 *   lib/crm-record-report-cards.ts);
 * - de app: lo que sirve la app del workspace para este registro, que la
 *   tarjeta pide al abrirse (`record`: objeto e id; lib/crm-app-cards.ts).
 */
export function customCardNodes(
  layout: Pick<RecordLayout, 'customCards' | 'left' | 'right' | 'customTabs'>,
  opts: {
    /** Prefijo del estado plegado (`company`, `deal`...). */
    prefix: string;
    endpoint: string;
    fieldByKey: ReadonlyMap<string, PropField>;
    custom: Record<string, unknown>;
    conditions?: ClientCondition[];
    reports?: Record<string, RecordReportCardData>;
    locale: string;
    baseCurrency: string;
    emptyLabel: string;
    /** Objeto (`deals`, `obj:<id>`...) e id del registro abierto: las tarjetas de app los mandan a la app. */
    record?: { entity: string; id: string };
  },
): RecordCardNodes {
  const out: RecordCardNodes = {};
  for (const card of placedCustomCards(layout)) {
    if (card.type === 'properties') {
      const fields = card.properties.map((k) => opts.fieldByKey.get(k)).filter((f): f is PropField => !!f);
      out[card.id] = (
        <RecordCard id={`${opts.prefix}.${card.id}`} label={card.name} testId={`record-custom-card-${card.id}`} className="rec-custom-card">
          {fields.length ? (
            <PropertiesPanel endpoint={opts.endpoint} fields={fields} custom={opts.custom} conditions={opts.conditions} />
          ) : (
            <p className="muted rec-report-note" data-testid="record-custom-card-empty">
              {opts.emptyLabel}
            </p>
          )}
        </RecordCard>
      );
    } else if (card.type === 'app') {
      if (!opts.record) continue;
      out[card.id] = (
        <RecordCard id={`${opts.prefix}.${card.id}`} label={card.name} testId={`record-custom-card-${card.id}`} className="rec-custom-card">
          <RecordAppCard entity={opts.record.entity} recordId={opts.record.id} cardId={card.id} />
        </RecordCard>
      );
    } else if (opts.reports) {
      out[card.id] = (
        <RecordCard id={`${opts.prefix}.${card.id}`} label={card.name} testId={`record-custom-card-${card.id}`} className="rec-custom-card">
          <RecordReportCard data={opts.reports[card.id]} locale={opts.locale} baseCurrency={opts.baseCurrency} />
        </RecordCard>
      );
    }
  }
  return out;
}
