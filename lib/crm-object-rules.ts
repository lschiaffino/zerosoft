/**
 * CRM — reglas de etapas del pipeline de leads y del lifecycle (como las
 * Pipeline rules de HubSpot), guardadas en crm_object_stage_rules con el mismo
 * formato que las de los pipelines de deals (lib/crm-pipeline-rules.ts).
 *
 * - Leads: no saltear etapas, no volver atrás, crear solo en ciertas etapas y
 *   limitar quién edita leads en ciertas etapas.
 * - Lifecycle de contactos y empresas: no saltear etapas y no volver atrás.
 *
 * Quién las cumple, como en los deals: las personas sin rol de admin desde la
 * app (ficha, board, tabla, edición en masa, playbooks, propuestas de la IA).
 * Owners y admins, workflows, la API pública, las importaciones y el
 * lifecycle automático no. Server-only.
 */
import { getDb, type Db } from './db';
import {
  createRuleOf,
  creatableStageIds,
  editRuleOf,
  leadRuleViolation,
  lifecycleRuleViolation,
  pipelineRulesOf,
  serializeEditRule,
  serializeStageRule,
  stageLockedFor,
  type LeadRuleViolation,
  type LifecycleRuleViolation,
  type PipelineRules,
  type RuleObject,
  type StageEditRule,
  type StageEditRuleInput,
  type StageRule,
} from './crm-pipeline-rules';
import { isWorkspacePerson, workspaceSalesTeamIds } from './crm-refs';
import { salesTeamIdsOf } from './crm-visibility';

export interface ObjectRulesRow {
  skip_rule: string;
  back_rule: string;
  create_rule: string;
  edit_rule: string;
}

const EMPTY: ObjectRulesRow = { skip_rule: '', back_rule: '', create_rule: '', edit_rule: '' };

export async function getObjectRules(ws: string, object: RuleObject, db: Db = getDb()): Promise<ObjectRulesRow> {
  const row = (await db
    .prepare('SELECT skip_rule, back_rule, create_rule, edit_rule FROM crm_object_stage_rules WHERE user_id = ? AND object = ?')
    .get(ws, object)) as ObjectRulesRow | undefined;
  return row ?? EMPTY;
}

/** Etapas válidas de cada objeto: las del pipeline de leads, o los valores de lifecycle del workspace (archivados incluidos). */
async function stageIdsOf(ws: string, object: RuleObject, db: Db): Promise<Set<string>> {
  if (object === 'lead') {
    const { ensureLeadStages } = await import('./crm-leads');
    return new Set((await ensureLeadStages(ws, {}, db)).map((s) => s.id));
  }
  const { listOptionSets } = await import('./crm-property-options');
  return new Set((await listOptionSets(ws, db)).lifecycle.map((o) => o.value));
}

export interface ObjectRulesPatch {
  skip?: StageRule;
  back?: StageRule;
  create?: StageRule;
  edit?: StageEditRuleInput;
}

/**
 * Cambia las reglas de un objeto (solo admins: lo chequea la ruta). Etapas
 * que no son del objeto y personas de afuera del workspace se descartan. El
 * lifecycle no guarda crear ni editar.
 */
export async function setObjectRules(ws: string, object: RuleObject, patch: ObjectRulesPatch, db: Db = getDb()): Promise<ObjectRulesRow> {
  const own = await stageIdsOf(ws, object, db);
  const next: ObjectRulesRow = { ...(await getObjectRules(ws, object, db)) };
  for (const [key, col] of [['skip', 'skip_rule'], ['back', 'back_rule'], ['create', 'create_rule']] as const) {
    const rule = patch[key];
    if (!rule || (key === 'create' && object === 'lifecycle')) continue;
    // Crear "en todas las etapas" es lo mismo que sin regla.
    const mode = key === 'create' && rule.mode === 'all' ? 'off' : rule.mode;
    next[col] = serializeStageRule({ mode, stageIds: rule.stageIds.filter((sid) => own.has(sid)) });
  }
  if (patch.edit && object === 'lead') {
    const people: string[] = [];
    for (const pid of patch.edit.people.slice(0, 200)) if (await isWorkspacePerson(ws, pid, db)) people.push(pid);
    const teams = await workspaceSalesTeamIds(ws, patch.edit.teams ?? [], db);
    next.edit_rule = serializeEditRule({ stageIds: patch.edit.stageIds.filter((sid) => own.has(sid)), people, teams });
  }
  await db
    .prepare(
      `INSERT INTO crm_object_stage_rules (user_id, object, skip_rule, back_rule, create_rule, edit_rule, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT (user_id, object) DO UPDATE SET skip_rule = excluded.skip_rule, back_rule = excluded.back_rule,
         create_rule = excluded.create_rule, edit_rule = excluded.edit_rule, updated_at = excluded.updated_at`,
    )
    .run(ws, object, next.skip_rule, next.back_rule, next.create_rule, next.edit_rule);
  return next;
}

/** Reglas de salto y retroceso de un objeto. */
export async function objectMoveRules(ws: string, object: RuleObject, db: Db = getDb()): Promise<PipelineRules> {
  return pipelineRulesOf(await getObjectRules(ws, object, db));
}

// ---------- Leads ----------

async function leadStages(ws: string, db: Db): Promise<Array<{ id: string; kind: string }>> {
  return (await db.prepare('SELECT id, kind FROM crm_lead_stages WHERE user_id = ? ORDER BY position ASC, name ASC').all(ws)) as Array<{
    id: string;
    kind: string;
  }>;
}

/** ¿`personId` (sin rol de admin) no puede editar leads en `stageId` (o llevar uno a esa etapa)? */
export async function leadStageLocked(ws: string, stageId: string | null | undefined, personId: string, db: Db = getDb()): Promise<boolean> {
  if (!stageId) return false;
  const rule = editRuleOf(await getObjectRules(ws, 'lead', db));
  return stageLockedFor(rule, stageId, personId, await editorTeams(ws, rule, personId, db));
}

/** Equipos de venta de la persona, solo si la regla nombra equipos y ella no figura como persona. */
export async function editorTeams(ws: string, rule: StageEditRule | null, personId: string, db: Db = getDb()): Promise<string[]> {
  if (!rule?.teams.length || rule.people.includes(personId)) return [];
  return salesTeamIdsOf(ws, personId, db);
}

export type LeadMoveBlock = LeadRuleViolation | 'lead_stage_locked';

/**
 * Qué impide a `personId` (sin rol de admin) tocar un lead que está en
 * `fromStageId` y, si cambia de etapa, llevarlo a `toStageId`. null = nada.
 */
export async function leadChangeBlock(
  ws: string,
  fromStageId: string | null | undefined,
  toStageId: string | null | undefined,
  personId: string,
  db: Db = getDb(),
): Promise<LeadMoveBlock | null> {
  const row = await getObjectRules(ws, 'lead', db);
  const edit = editRuleOf(row);
  const teams = await editorTeams(ws, edit, personId, db);
  if (stageLockedFor(edit, fromStageId, personId, teams)) return 'lead_stage_locked';
  if (!toStageId || toStageId === fromStageId) return null;
  if (stageLockedFor(edit, toStageId, personId, teams)) return 'lead_stage_locked';
  return leadRuleViolation(await leadStages(ws, db), fromStageId, toStageId, pipelineRulesOf(row));
}

/** Etapas donde los miembros crean leads, o null si en cualquiera. */
export async function leadCreatableStageIds(ws: string, db: Db = getDb()): Promise<Set<string> | null> {
  const rule = createRuleOf(await getObjectRules(ws, 'lead', db));
  if (rule.mode === 'off') return null;
  return creatableStageIds(await leadStages(ws, db), rule);
}

// ---------- Lifecycle ----------

const LIFECYCLE_TABLE = { contact: 'crm_contacts', company: 'crm_companies' } as const;

/**
 * Qué regla rompe pasar el lifecycle de un contacto o una empresa a `to`
 * (null si ninguna, si el registro no existe o si no hay reglas).
 */
export async function lifecycleChangeBlock(
  ws: string,
  entity: 'contact' | 'company',
  id: string,
  to: string,
  db: Db = getDb(),
): Promise<LifecycleRuleViolation | null> {
  const rules = await objectMoveRules(ws, 'lifecycle', db);
  if (rules.skip.mode === 'off' && rules.back.mode === 'off') return null;
  const row = (await db.prepare(`SELECT lifecycle_stage FROM ${LIFECYCLE_TABLE[entity]} WHERE id = ? AND user_id = ?`).get(id, ws)) as
    | { lifecycle_stage: string | null }
    | undefined;
  if (!row) return null;
  const { listOptionSets } = await import('./crm-property-options');
  return lifecycleRuleViolation((await listOptionSets(ws, db)).lifecycle, row.lifecycle_stage, to, rules);
}

/** De `ids`, los que pueden pasar su lifecycle a `to` (para la edición en masa). */
export async function lifecycleAllowedIds(ws: string, entity: 'contact' | 'company', ids: string[], to: string, db: Db = getDb()): Promise<string[]> {
  const out: string[] = [];
  for (const id of ids) if (!(await lifecycleChangeBlock(ws, entity, id, to, db))) out.push(id);
  return out;
}
