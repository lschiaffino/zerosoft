/**
 * CRM — seguir un registro para recibir sus avisos (como "Follow" en HubSpot).
 * Server-only.
 *
 * Quién sigue un contacto, empresa, deal o lead:
 * - su owner, por defecto (sin owner cuenta el dueño del workspace, igual que
 *   en la ficha y en la visibilidad), salvo que haya dejado de seguirlo;
 * - cualquier persona del workspace que tocó "Seguir" en la ficha o en la
 *   acción masiva de la tabla.
 * Una fila por persona y registro guarda lo que eligió ('follow' o
 * 'unfollow'); sin fila vale la regla del owner.
 *
 * Avisos (in-app, en la campana y la bandeja): notas, llamadas, correos y
 * reuniones registrados, tareas creadas, comentarios en una actividad y
 * cambios de etapa de un deal o un lead. Nunca a quien hizo el cambio, nunca
 * dos veces por lo mismo (si alguien sigue el contacto y el deal de la misma
 * nota recibe un aviso; si además lo mencionaron, solo el de la mención) y
 * nunca a quien hoy no puede ver lo que pasó: tiene que tener el CRM en el
 * workspace y ver el registro y la actividad con su alcance (owner, equipo,
 * chats de Lines). El aviso dice quién, qué tipo de actividad y en qué
 * registro (o a qué etapa pasó): no trae el texto de la actividad ni valores
 * de propiedades, así que no filtra campos ocultos ni teléfonos de un chat.
 */
import { getDb, type CrmActivityRow, type Db } from './db';
import { createCrmNotification } from './crm-notify-prefs';
import { localized, type NotificationCopyKey } from './notification-copy';
import { canSeeDeal, canSeeOwnedRow, canSeeRecord, ownerScopeFor, type OwnerScope } from './crm-visibility';
import { personSeesActivity, type MentionablePerson } from './crm-mention-notify';
import type { TeamRole } from './teams';
import { FOLLOW_ENTITIES, FOLLOW_MAX_IDS, followingSql, isFollowEntity, recordHref, type FollowEntity, type RecordRef } from './crm-follows-shared';

export { FOLLOW_ENTITIES, FOLLOW_MAX_IDS, followingSql, isFollowEntity, recordHref, type FollowEntity, type RecordRef };

const TABLE: Record<FollowEntity, 'crm_contacts' | 'crm_companies' | 'crm_deals' | 'crm_leads'> = {
  contact: 'crm_contacts',
  company: 'crm_companies',
  deal: 'crm_deals',
  lead: 'crm_leads',
};

/** De `ids`, los que existen en el workspace y la persona ve (alcance por owner o equipo). Sin repetidos. */
export async function visibleFollowIds(
  workspaceId: string,
  entity: FollowEntity,
  ids: string[],
  scope: OwnerScope | undefined,
  db: Db = getDb(),
): Promise<string[]> {
  const unique = [...new Set(ids)].slice(0, FOLLOW_MAX_IDS);
  if (!unique.length) return [];
  const ok = new Set<string>();
  // De a tandas: SQLite tiene un tope de parámetros por sentencia.
  for (let i = 0; i < unique.length; i += 200) {
    const chunk = unique.slice(i, i + 200);
    const rows = (await db
      .prepare(`SELECT id, owner_id${entity === 'deal' ? ', pipeline_id' : ''} FROM ${TABLE[entity]} WHERE user_id = ? AND id IN (${chunk.map(() => '?').join(',')})`)
      .all(workspaceId, ...chunk)) as Array<{ id: string; owner_id: string | null; pipeline_id?: string }>;
    for (const r of rows) {
      // Owner y, en un deal, su pipeline (los limitados a otros no se ven).
      if (canSeeDeal(scope, r, workspaceId)) ok.add(r.id);
    }
  }
  return unique.filter((id) => ok.has(id));
}

/** ¿La persona sigue el registro? */
export async function isFollowing(workspaceId: string, personId: string, ref: RecordRef, db: Db = getDb()): Promise<boolean> {
  const f = followingSql('r', ref.entity, personId);
  const row = await db
    .prepare(`SELECT 1 AS ok FROM ${TABLE[ref.entity]} r WHERE r.id = ? AND r.user_id = ? AND ${f.sql}`)
    .get(ref.id, workspaceId, ...f.args);
  return !!row;
}

/**
 * Seguir (o dejar de seguir) registros. Los ids tienen que venir ya filtrados
 * por lo que la persona ve (visibleFollowIds). Devuelve cuántos quedaron así.
 */
export async function setFollow(
  workspaceId: string,
  personId: string,
  entity: FollowEntity,
  ids: string[],
  follow: boolean,
  db: Db = getDb(),
): Promise<number> {
  const unique = [...new Set(ids)];
  const state = follow ? 'follow' : 'unfollow';
  for (const id of unique) {
    await db
      .prepare(
        `INSERT INTO crm_record_follows (user_id, person_id, entity, record_id, state) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id, entity, record_id, person_id) DO UPDATE SET state = excluded.state, created_at = datetime('now')`,
      )
      .run(workspaceId, personId, entity, id, state);
  }
  return unique.length;
}

/**
 * Quiénes siguen alguno de los registros: persona → los registros que sigue
 * de esa lista (en el orden de `refs`). Cada persona aparece una sola vez.
 */
export async function followersOf(workspaceId: string, refs: RecordRef[], db: Db = getDb()): Promise<Map<string, RecordRef[]>> {
  const out = new Map<string, RecordRef[]>();
  const add = (person: string, ref: RecordRef) => {
    const list = out.get(person) ?? [];
    if (!list.some((r) => r.entity === ref.entity && r.id === ref.id)) list.push(ref);
    out.set(person, list);
  };
  for (const ref of refs) {
    if (!isFollowEntity(ref.entity) || !ref.id) continue;
    const rec = (await db.prepare(`SELECT owner_id FROM ${TABLE[ref.entity]} WHERE id = ? AND user_id = ?`).get(ref.id, workspaceId)) as
      | { owner_id: string | null }
      | undefined;
    if (!rec) continue;
    const rows = (await db
      .prepare('SELECT person_id, state FROM crm_record_follows WHERE user_id = ? AND entity = ? AND record_id = ?')
      .all(workspaceId, ref.entity, ref.id)) as Array<{ person_id: string; state: string }>;
    const owner = rec.owner_id ?? workspaceId;
    if (!rows.some((r) => r.person_id === owner && r.state === 'unfollow')) add(owner, ref);
    for (const r of rows) if (r.state === 'follow') add(r.person_id, ref);
  }
  return out;
}

/** Nombre visible del registro (el que la persona ya ve en su ficha). */
export async function recordName(workspaceId: string, ref: RecordRef, db: Db = getDb()): Promise<string> {
  if (ref.entity === 'contact') {
    const r = (await db
      .prepare('SELECT first_name, last_name, email FROM crm_contacts WHERE id = ? AND user_id = ?')
      .get(ref.id, workspaceId)) as { first_name: string; last_name: string; email: string } | undefined;
    return r ? `${r.first_name} ${r.last_name}`.trim() || r.email : '';
  }
  const r = (await db.prepare(`SELECT name FROM ${TABLE[ref.entity]} WHERE id = ? AND user_id = ?`).get(ref.id, workspaceId)) as
    | { name: string }
    | undefined;
  return r?.name ?? '';
}

/** Registros a los que apunta una actividad, del más específico al más general (deal, lead, contacto, empresa). */
export function activityRecords(a: Pick<CrmActivityRow, 'contact_id' | 'company_id' | 'deal_id'> & { lead_id?: string | null }): RecordRef[] {
  const out: RecordRef[] = [];
  if (a.deal_id) out.push({ entity: 'deal', id: a.deal_id });
  if (a.lead_id) out.push({ entity: 'lead', id: a.lead_id });
  if (a.contact_id) out.push({ entity: 'contact', id: a.contact_id });
  if (a.company_id) out.push({ entity: 'company', id: a.company_id });
  return out;
}

/** Qué pasó, para el texto del aviso. */
export type FollowEvent =
  | { kind: 'activity'; activity: FollowActivity }
  | { kind: 'comment'; activity: FollowActivity; commentId: string }
  | { kind: 'stage'; record: RecordRef; stageName: string };

export type FollowActivity = Pick<CrmActivityRow, 'id' | 'type' | 'subject' | 'body' | 'contact_id' | 'company_id' | 'deal_id'> &
  Partial<Pick<CrmActivityRow, 'lead_id' | 'object_record_id' | 'body_format'>>;

const ACTIVITY_COPY: Record<string, NotificationCopyKey> = {
  note: 'crmFollowNote',
  call: 'crmFollowCall',
  email: 'crmFollowEmail',
  meeting: 'crmFollowMeeting',
  task: 'crmFollowTask',
};

/** Clave del texto del aviso según el evento (puro). */
export function followCopyKey(event: FollowEvent): NotificationCopyKey {
  if (event.kind === 'stage') return 'crmFollowStage';
  if (event.kind === 'comment') return 'crmFollowComment';
  return ACTIVITY_COPY[event.activity.type] ?? 'crmFollowActivity';
}

export interface NotifyFollowersOpts {
  workspaceId: string;
  actor: { id: string; name: string | null; email: string };
  event: FollowEvent;
  /** Personas que ya recibieron un aviso por esto (las mencionadas): no reciben otro. */
  exclude?: readonly string[];
  locale?: string;
  db?: Db;
}

/**
 * Avisa a quienes siguen los registros del evento. Devuelve a quiénes se
 * avisó. Best effort: quien llama lo envuelve en catch y nunca corta el
 * guardado por un aviso.
 */
export async function notifyFollowers(opts: NotifyFollowersOpts): Promise<string[]> {
  const { workspaceId, actor, event } = opts;
  const db = opts.db ?? getDb();
  const refs = event.kind === 'stage' ? [event.record] : activityRecords(event.activity);
  if (!refs.length) return [];
  const followers = await followersOf(workspaceId, refs, db);
  const skip = new Set([actor.id, ...(opts.exclude ?? [])]);
  const actorName = actor.name?.trim() || actor.email;
  const { personCanUseApp } = await import('./workspace-apps');
  const notified: string[] = [];
  for (const [personId, followed] of followers) {
    if (skip.has(personId)) continue;
    // Tiene que tener el CRM hoy en el workspace (miembro, con la app, dos pasos si se exige).
    const access = await personCanUseApp(workspaceId, personId, 'crm', db).catch(() => null);
    if (!access) continue;
    const role: TeamRole = access.role;
    const record = followed[0];
    if (event.kind === 'stage') {
      const scope = await ownerScopeFor({ workspaceId, personId, role }, db);
      const sees =
        record.entity === 'lead'
          ? await canSeeOwnedRow(workspaceId, 'crm_leads', record.id, scope, db)
          : await canSeeRecord(workspaceId, TABLE[record.entity] as 'crm_contacts' | 'crm_companies' | 'crm_deals', record.id, scope, db);
      if (!sees) continue;
    } else {
      const person: MentionablePerson = { id: personId, name: null, email: '', role };
      if (!(await personSeesActivity(workspaceId, event.activity, person, opts.locale))) continue;
    }
    const name = await recordName(workspaceId, record, db);
    const title = localized(followCopyKey(event), {
      actor: actorName,
      record: name,
      ...(event.kind === 'stage' ? { stage: event.stageName } : {}),
    });
    const href = event.kind !== 'stage' && event.activity.type === 'task' ? `/app/crm/tasks/${event.activity.id}` : recordHref(record);
    const meta = { actorId: actor.id, actorName, record: name, entity: record.entity, recordId: record.id, following: true };
    const created =
      event.kind === 'stage'
        ? await createCrmNotification('follow', { userId: personId, type: 'crm_follow', title, href, sourceType: `crm_${record.entity}`, sourceId: record.id, meta })
        : await createCrmNotification('follow', {
            userId: personId,
            type: 'crm_follow',
            title,
            href,
            sourceType: event.kind === 'comment' ? 'crm_activity_comment' : 'crm_activity',
            sourceId: event.kind === 'comment' ? event.commentId : event.activity.id,
            meta,
          }, { unlessUnread: true });
    if (created) notified.push(personId);
  }
  return notified;
}
