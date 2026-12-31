/**
 * CRM: límites de asociaciones por par de objetos (como en HubSpot, Ajustes › Objetos › Asociaciones): "cada deal
 * con hasta 1 empresa". Cada límite va en una dirección: el de deal → empresa cuenta las empresas de un deal; el de
 * empresa → deal, los deals de una empresa. Los objetos propios entran como `obj:<id>` (la misma clave que sus
 * propiedades): "cada vehículo con hasta 1 contacto", "cada contacto con hasta 3 vehículos" o entre dos objetos
 * propios (también el mismo). Sin dependencias de servidor: lo usa el panel de Ajustes.
 */

export const ASSOC_LIMIT_OBJECTS = ['contact', 'company', 'deal', 'ticket', 'lead'] as const;
export type AssocLimitObject = (typeof ASSOC_LIMIT_OBJECTS)[number];

/** Una punta de un límite: un objeto de fábrica o un objeto propio (`obj:<id>`). */
export type AssocLimitSide = AssocLimitObject | `obj:${string}`;

/** Los pares de fábrica que tienen asociaciones entre sí, en las dos direcciones (desde → hacia). */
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

/** Los objetos de fábrica con los que se asocia un registro de objeto propio (lib/crm-objects.ts). */
export const CUSTOM_LINKED_OBJECTS: readonly AssocLimitObject[] = ['contact', 'company', 'deal', 'lead', 'ticket'];

/** El tope más alto que se puede poner (más que eso es lo mismo que sin límite). */
export const ASSOC_LIMIT_MAX = 1000;

export interface AssocLimit {
  from: AssocLimitSide;
  to: AssocLimitSide;
  max: number;
}

const CUSTOM_SIDE = /^obj:[A-Za-z0-9-]{1,64}$/;

export function isCustomSide(side: string): side is `obj:${string}` {
  return CUSTOM_SIDE.test(side);
}

/** El id del objeto propio de una punta `obj:<id>`. */
export function customSideId(side: `obj:${string}`): string {
  return side.slice(4);
}

/**
 * Todos los pares con límite posible, en el orden del panel: los de fábrica; después, por cada objeto de fábrica,
 * los objetos propios que se le asocian; después, por cada objeto propio, los de fábrica y los objetos propios
 * (incluido él mismo, porque un registro se asocia con otros de su objeto).
 */
export function assocLimitPairs(objectIds: readonly string[]): Array<readonly [AssocLimitSide, AssocLimitSide]> {
  const custom = objectIds.map((id) => `obj:${id}` as const);
  const pairs: Array<readonly [AssocLimitSide, AssocLimitSide]> = [...ASSOC_LIMIT_PAIRS];
  for (const base of CUSTOM_LINKED_OBJECTS) for (const o of custom) pairs.push([base, o]);
  for (const o of custom) {
    for (const base of CUSTOM_LINKED_OBJECTS) pairs.push([o, base]);
    for (const p of custom) pairs.push([o, p]);
  }
  return pairs;
}

/**
 * ¿Tiene asociaciones entre sí este par? Los de fábrica, según ASSOC_LIMIT_PAIRS; con un objeto propio, si el
 * objeto está entre `objectIds` (los del workspace) y la otra punta es un objeto con el que se asocia.
 */
export function isAssocLimitPair(from: string, to: string, objectIds: readonly string[] = []): boolean {
  if (ASSOC_LIMIT_PAIRS.some(([f, t]) => f === from && t === to)) return true;
  const known = (s: string) => isCustomSide(s) && objectIds.includes(customSideId(s));
  const base = (s: string) => (CUSTOM_LINKED_OBJECTS as readonly string[]).includes(s);
  if (known(from)) return base(to) || known(to);
  return base(from) && known(to);
}
