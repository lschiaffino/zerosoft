import { Fragment, type ReactNode } from 'react';
import type { RecordCustomTab } from '@/lib/crm-record-layout-shared';
import type { CustomTabPanel } from './RecordShell';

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
