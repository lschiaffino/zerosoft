/**
 * Feature flags de una persona (la pestaña Feature flags de PostHog): el
 * valor que /decide le daría hoy a cada flag del proyecto, con sus
 * propiedades guardadas y las cohortes en las que está. Server-only.
 */
import { getDb } from '../db';
import { evaluateFlag } from './flags-core';
import { listFlags } from './records';
import type { FlagDto, PersonRow } from './types';

export interface PersonFlag {
  id: string;
  key: string;
  name: string;
  active: boolean;
  /** false (apagado para la persona), true, o la clave de la variante. */
  value: boolean | string;
}

/** Valor de cada flag para un distinct_id: primero los que le dan algo, después por clave. Pura. */
export function personFlagValues(
  flags: ReadonlyArray<Pick<FlagDto, 'id' | 'key' | 'name' | 'active' | 'rollout' | 'variants' | 'conditions' | 'groups'>>,
  distinctId: string,
  props: Record<string, unknown>,
  cohorts: ReadonlySet<string>,
): PersonFlag[] {
  return flags
    .map((f) => ({ id: f.id, key: f.key, name: f.name, active: f.active, value: evaluateFlag(f, distinctId, props, cohorts) }))
    .sort((a, b) => Number(b.value !== false) - Number(a.value !== false) || a.key.localeCompare(b.key));
}

/**
 * distinct_id con el que se evalúa: el del último evento de la persona (el
 * que su app manda hoy), o el primero que tenga. El rollout por porcentaje
 * depende de él, como en /decide.
 */
export async function currentDistinctId(projectId: string, person: Pick<PersonRow, 'distinctIds'>): Promise<string | null> {
  const ids = person.distinctIds.slice(0, 20);
  if (!ids.length) return null;
  const row = (await getDb()
    .prepare(`SELECT distinct_id FROM analytics_events WHERE project_id = ? AND distinct_id IN (${ids.map(() => '?').join(',')}) ORDER BY ts DESC, id DESC LIMIT 1`)
    .get(projectId, ...ids)) as { distinct_id: string } | undefined;
  return row?.distinct_id ?? ids[0];
}

/** Flags del proyecto (hasta 500, los de listFlags) evaluados para la persona. */
export async function personFlags(
  projectId: string,
  person: Pick<PersonRow, 'distinctIds' | 'properties'>,
  cohortIds: ReadonlySet<string>,
): Promise<{ distinctId: string | null; flags: PersonFlag[] }> {
  const [flags, distinctId] = await Promise.all([listFlags(projectId), currentDistinctId(projectId, person)]);
  if (!distinctId) return { distinctId: null, flags: [] };
  return { distinctId, flags: personFlagValues(flags, distinctId, person.properties, cohortIds) };
}
