import { Fragment, type ReactNode } from 'react';

/** Tarjetas de la ficha por id del catálogo (lib/crm-record-layout-shared.ts); una entrada puede dibujar varias. */
export type RecordCardNodes = Partial<Record<string, ReactNode>>;

/** Las tarjetas de una columna en el orden de la vista; las que no existen en esta ficha se saltean. */
export function placeRecordCards(ids: readonly string[], cards: RecordCardNodes): ReactNode {
  return ids.map((id) => (cards[id] == null ? null : <Fragment key={id}>{cards[id]}</Fragment>));
}
