/**
 * CRM — seguir registros: lo puro (tipos, rutas y la condición SQL "registros
 * que sigo" que usan los filtros). Lo que toca la base y los avisos está en
 * lib/crm-follows.ts.
 */
export const FOLLOW_ENTITIES = ['contact', 'company', 'deal', 'lead'] as const;
export type FollowEntity = (typeof FOLLOW_ENTITIES)[number];

export interface RecordRef {
  entity: FollowEntity;
  id: string;
}

/** Tope de registros por pedido (la acción masiva de la tabla). */
export const FOLLOW_MAX_IDS = 1000;

const PATH: Record<FollowEntity, string> = { contact: 'contacts', company: 'companies', deal: 'deals', lead: 'leads' };

export function isFollowEntity(v: unknown): v is FollowEntity {
  return typeof v === 'string' && (FOLLOW_ENTITIES as readonly string[]).includes(v);
}

/** Path de la ficha del registro en la app. */
export function recordHref(ref: RecordRef): string {
  return `/app/crm/${PATH[ref.entity]}/${ref.id}`;
}

/**
 * Condición SQL "quien mira sigue este registro" sobre la tabla del registro
 * (`alias`): lo que eligió, o si no eligió nada, que sea su owner. Los dos
 * `?` son el id de quien mira. `entity` sale de FOLLOW_ENTITIES, nunca del
 * pedido.
 */
export function followingSql(alias: string, entity: FollowEntity, viewerId: string): { sql: string; args: string[] } {
  if (!isFollowEntity(entity)) throw new Error('invalid_entity');
  return {
    sql: `COALESCE(
      (SELECT xfw.state FROM crm_record_follows xfw
        WHERE xfw.user_id = ${alias}.user_id AND xfw.entity = '${entity}' AND xfw.record_id = ${alias}.id AND xfw.person_id = ?),
      CASE WHEN COALESCE(${alias}.owner_id, ${alias}.user_id) = ? THEN 'follow' ELSE 'none' END
    ) = 'follow'`,
    args: [viewerId, viewerId],
  };
}
