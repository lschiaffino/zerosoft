/**
 * CRM: límites de asociaciones por par de objetos (como en HubSpot, Ajustes › Objetos › Asociaciones): "cada deal
 * con hasta 1 empresa". Cada límite va en una dirección: el de deal → empresa cuenta las empresas de un deal; el de
 * empresa → deal, los deals de una empresa. Sin dependencias de servidor: lo usa el panel de Ajustes.
 */

export const ASSOC_LIMIT_OBJECTS = ['contact', 'company', 'deal', 'ticket', 'lead'] as const;
export type AssocLimitObject = (typeof ASSOC_LIMIT_OBJECTS)[number];

/** Los pares que tienen asociaciones entre sí, en las dos direcciones (desde → hacia). */
export const ASSOC_LIMIT_PAIRS: ReadonlyArray<readonly [AssocLimitObject, AssocLimitObject]> = [
  ['contact', 'company'],
  ['contact', 'deal'],
  ['contact', 'ticket'],
  ['contact', 'lead'],
  ['company', 'contact'],
  ['company', 'deal'],
  ['company', 'ticket'],
  ['company', 'lead'],
  ['deal', 'contact'],
  ['deal', 'company'],
  ['ticket', 'contact'],
  ['ticket', 'company'],
  ['lead', 'contact'],
  ['lead', 'company'],
];

/** El tope más alto que se puede poner (más que eso es lo mismo que sin límite). */
export const ASSOC_LIMIT_MAX = 1000;

export interface AssocLimit {
  from: AssocLimitObject;
  to: AssocLimitObject;
  max: number;
}

export function isAssocLimitPair(from: string, to: string): boolean {
  return ASSOC_LIMIT_PAIRS.some(([f, t]) => f === from && t === to);
}
