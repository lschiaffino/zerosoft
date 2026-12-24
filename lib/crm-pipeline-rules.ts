/**
 * CRM — reglas de pipeline de deals, como las de HubSpot (Pipeline rules):
 * - "no saltear etapas": un deal no puede pasar por encima de una etapa
 *   elegida (o de ninguna, con 'all') al avanzar;
 * - "no volver atrás": una vez que el deal llegó a una etapa elegida, no puede
 *   volver a una anterior;
 * - "crear solo en estas etapas": los deals nuevos entran solo en las etapas
 *   elegidas (createRuleOf / canCreateInStage).
 * Como en HubSpot, mover a una etapa cerrada (ganado o perdido) siempre se
 * puede, y un deal cerrado se puede reabrir en cualquier etapa. Las etapas
 * cerradas del medio no cuentan como salteadas.
 *
 * Quién las cumple: las personas sin rol de admin, al mover desde la app (el
 * board, la ficha, la tabla, la vista previa, el asistente) y en la edición en
 * masa. Owners y admins, los workflows, la API, las importaciones y los
 * presupuestos aceptados no las cumplen (HubSpot exime a super admins,
 * workflows y API). Puro: sirve en el cliente y en el servidor.
 */

export type StageRuleMode = 'off' | 'all' | 'some';

export interface StageRule {
  mode: StageRuleMode;
  /** Solo con mode 'some': ids de las etapas elegidas. */
  stageIds: string[];
}

export const OFF_RULE: StageRule = { mode: 'off', stageIds: [] };

/** Valor guardado en crm_pipelines.skip_rule / back_rule → regla. Tolera basura. */
export function parseStageRule(raw: string | null | undefined): StageRule {
  if (!raw) return OFF_RULE;
  if (raw === 'all') return { mode: 'all', stageIds: [] };
  try {
    const ids = JSON.parse(raw) as unknown;
    if (!Array.isArray(ids)) return OFF_RULE;
    const clean = [...new Set(ids.filter((x): x is string => typeof x === 'string' && x.length > 0))];
    return clean.length ? { mode: 'some', stageIds: clean } : OFF_RULE;
  } catch {
    return OFF_RULE;
  }
}

/** Regla → valor guardado. 'some' sin etapas es lo mismo que sin regla. */
export function serializeStageRule(rule: StageRule): string {
  if (rule.mode === 'all') return 'all';
  if (rule.mode === 'some') {
    const ids = [...new Set(rule.stageIds.filter(Boolean))];
    return ids.length ? JSON.stringify(ids) : '';
  }
  return '';
}

export interface PipelineRules {
  skip: StageRule;
  back: StageRule;
}

export function pipelineRulesOf(p: { skip_rule?: string | null; back_rule?: string | null } | null | undefined): PipelineRules {
  return { skip: parseStageRule(p?.skip_rule), back: parseStageRule(p?.back_rule) };
}

export function hasPipelineRules(rules: PipelineRules): boolean {
  return rules.skip.mode !== 'off' || rules.back.mode !== 'off';
}

export interface RuleStage {
  id: string;
  is_won?: number | boolean | null;
  is_lost?: number | boolean | null;
}

export type PipelineRuleViolation = 'pipeline_rule_skip' | 'pipeline_rule_backward';

const closed = (s: RuleStage) => Boolean(s.is_won) || Boolean(s.is_lost);
const covers = (rule: StageRule, stageId: string) =>
  rule.mode === 'all' || (rule.mode === 'some' && rule.stageIds.includes(stageId));

/**
 * Qué regla rompe mover un deal de `fromId` a `toId`, o null si se puede.
 * `stages` en el orden del pipeline. Etapas que no están en `stages` (un deal
 * sin etapa, una etapa borrada) no se bloquean.
 */
export function pipelineRuleViolation(
  stages: RuleStage[],
  fromId: string | null | undefined,
  toId: string,
  rules: PipelineRules,
): PipelineRuleViolation | null {
  if (!fromId || fromId === toId || !hasPipelineRules(rules)) return null;
  const from = stages.findIndex((s) => s.id === fromId);
  const to = stages.findIndex((s) => s.id === toId);
  if (from < 0 || to < 0) return null;
  // Cerrar siempre se puede; un deal cerrado se reabre donde sea.
  if (closed(stages[to]) || closed(stages[from])) return null;
  if (to > from) {
    // Avanza: las etapas abiertas del medio son las que saltea.
    const skipped = stages.slice(from + 1, to).filter((s) => !closed(s));
    if (skipped.some((s) => covers(rules.skip, s.id))) return 'pipeline_rule_skip';
    return null;
  }
  // Vuelve: no puede quedar antes de una etapa elegida a la que ya llegó (la actual incluida).
  const passed = stages.slice(to + 1, from + 1).filter((s) => !closed(s));
  if (passed.some((s) => covers(rules.back, s.id))) return 'pipeline_rule_backward';
  return null;
}

/**
 * "Limitar la creación de deals a etapas elegidas" (como en HubSpot): guardada
 * en crm_pipelines.create_rule con el mismo formato ('' = cualquier etapa, o
 * JSON de ids). 'all' no tiene sentido acá y cuenta como sin regla.
 */
export function createRuleOf(p: { create_rule?: string | null } | null | undefined): StageRule {
  const rule = parseStageRule(p?.create_rule);
  return rule.mode === 'some' ? rule : OFF_RULE;
}

/**
 * Etapas del pipeline donde se puede crear un deal, o null si en todas. Solo
 * cuentan las elegidas que siguen en el pipeline: si ya no queda ninguna (las
 * borraron), la regla no deja al pipeline sin dónde crear y vale como apagada.
 */
export function creatableStageIds(stages: Array<{ id: string }>, rule: StageRule): Set<string> | null {
  if (rule.mode !== 'some') return null;
  const ids = stages.filter((s) => rule.stageIds.includes(s.id)).map((s) => s.id);
  return ids.length ? new Set(ids) : null;
}

/**
 * Para la UI: ids de las etapas donde quien mira puede crear deals en este
 * pipeline, o null si en todas (owners y admins no cumplen la regla).
 */
export function createStageIdsFor(
  p: { create_rule?: string | null; stages: Array<{ id: string }> },
  admin: boolean,
): string[] | null {
  if (admin) return null;
  const ids = creatableStageIds(p.stages, createRuleOf(p));
  return ids ? p.stages.filter((s) => ids.has(s.id)).map((s) => s.id) : null;
}

/** ¿Se puede crear un deal en `stageId`? Mismo criterio que creatableStageIds. */
export function canCreateInStage(stages: Array<{ id: string }>, rule: StageRule, stageId: string): boolean {
  const allowed = creatableStageIds(stages, rule);
  return !allowed || allowed.has(stageId);
}

/**
 * "Limitar quién edita deals en estas etapas" (como "Control editing access"
 * de HubSpot): en las etapas elegidas, solo las personas y los miembros de
 * los equipos de venta elegidos (y owners y admins, que no cumplen las
 * reglas) editan, mueven o borran los deals; los demás los ven. Guardada en
 * crm_pipelines.edit_rule como JSON {stageIds, people, teams, byStage}; '' =
 * sin regla. Sin etapas elegidas no hay regla; sin personas ni equipos, solo
 * owners y admins (el "Only super admins" de HubSpot). La lista común vale
 * para todas las etapas elegidas, salvo las que tienen su propia lista en
 * byStage (HubSpot la arma etapa por etapa).
 */
export interface StageEditors {
  people: string[];
  /** Equipos de venta (crm_sales_teams): sus miembros editan como las personas elegidas. */
  teams: string[];
}

export interface StageEditRule extends StageEditors {
  stageIds: string[];
  /** Etapas elegidas con su propia lista de quién edita (reemplaza a la común en esa etapa). */
  byStage: Record<string, StageEditors>;
}

const cleanIds = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 64))] : [];

/** Las listas propias de las etapas elegidas (las de otras etapas se descartan). */
function cleanByStage(v: unknown, stageIds: readonly string[]): Record<string, StageEditors> {
  const out: Record<string, StageEditors> = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const sid of stageIds) {
    const entry = (v as Record<string, unknown>)[sid] as { people?: unknown; teams?: unknown } | undefined;
    if (entry && typeof entry === 'object') out[sid] = { people: cleanIds(entry.people), teams: cleanIds(entry.teams) };
  }
  return out;
}

export function editRuleOf(p: { edit_rule?: string | null } | null | undefined): StageEditRule | null {
  if (!p?.edit_rule) return null;
  try {
    const raw = JSON.parse(p.edit_rule) as { stageIds?: unknown; people?: unknown; teams?: unknown; byStage?: unknown } | null;
    const stageIds = cleanIds(raw?.stageIds);
    return stageIds.length
      ? { stageIds, people: cleanIds(raw?.people), teams: cleanIds(raw?.teams), byStage: cleanByStage(raw?.byStage, stageIds) }
      : null;
  } catch {
    return null;
  }
}

/** Lo que se guarda: equipos y listas por etapa son opcionales. */
export type StageEditRuleInput = { stageIds: string[]; people: string[]; teams?: string[]; byStage?: Record<string, { people: string[]; teams?: string[] }> };

export function serializeEditRule(rule: StageEditRuleInput | null): string {
  const stageIds = cleanIds(rule?.stageIds);
  if (!stageIds.length) return '';
  const people = cleanIds(rule?.people);
  const teams = cleanIds(rule?.teams);
  const byStage = cleanByStage(rule?.byStage, stageIds);
  // Sin equipos ni listas por etapa se guarda como antes de que existieran ({stageIds, people}).
  return JSON.stringify({
    stageIds,
    people,
    ...(teams.length ? { teams } : {}),
    ...(Object.keys(byStage).length ? { byStage } : {}),
  });
}

/** Quién edita en una etapa elegida: su lista propia o la común. */
export function editorsFor(rule: StageEditRule, stageId: string): StageEditors {
  return rule.byStage[stageId] ?? rule;
}

/** ¿La regla nombra equipos en alguna lista? (Si no, no hace falta buscar los de la persona.) */
export function editRuleNamesTeams(rule: StageEditRule | null): boolean {
  return !!rule && (rule.teams.length > 0 || Object.values(rule.byStage).some((e) => e.teams.length > 0));
}

/** ¿La persona (con sus equipos de venta) está entre quienes editan en `stageId`? */
export function editsInStage(rule: StageEditRule, stageId: string, personId: string, teamIds: readonly string[] = []): boolean {
  const e = editorsFor(rule, stageId);
  return e.people.includes(personId) || e.teams.some((t) => teamIds.includes(t));
}

/**
 * ¿`personId` (sin rol de admin), miembro de los equipos `teamIds`, no puede
 * editar deals que están en `stageId` (o entrar a ella)?
 */
export function stageLockedFor(
  rule: StageEditRule | null,
  stageId: string | null | undefined,
  personId: string,
  teamIds: readonly string[] = [],
): boolean {
  if (!rule || !stageId || !rule.stageIds.includes(stageId)) return false;
  return !editsInStage(rule, stageId, personId, teamIds);
}

/**
 * La regla vista por una persona, para mandarla al cliente: ya resuelta,
 * solo con las etapas donde ella no edita. Las listas de personas y equipos
 * no viajan.
 */
export function editRuleForViewer(rule: StageEditRule | null, personId: string, teamIds: readonly string[]): StageEditRule | null {
  if (!rule) return null;
  const stageIds = rule.stageIds.filter((sid) => stageLockedFor(rule, sid, personId, teamIds));
  return stageIds.length ? { stageIds, people: [], teams: [], byStage: {} } : null;
}

/** Etapas a las que la persona puede mover el deal desde `fromId` (para atenuar las otras en la UI). */
export function allowedTargets(stages: RuleStage[], fromId: string | null | undefined, rules: PipelineRules): Set<string> {
  return new Set(stages.filter((s) => !pipelineRuleViolation(stages, fromId, s.id, rules)).map((s) => s.id));
}

/** Códigos de error de las reglas de etapas (deals, leads y lifecycle), con su texto en crm.errors. */
export const RULE_ERRORS: ReadonlySet<string> = new Set([
  'pipeline_rule_skip',
  'pipeline_rule_backward',
  'pipeline_rule_create',
  'stage_locked',
  'lead_rule_skip',
  'lead_rule_backward',
  'lead_rule_create',
  'lead_stage_locked',
  'lifecycle_rule_skip',
  'lifecycle_rule_backward',
]);

// ---------- Pipeline de leads y lifecycle ----------

/**
 * Las mismas reglas para el pipeline de leads y para el lifecycle de
 * contactos y empresas (lib/crm-object-rules.ts guarda una fila por objeto con
 * el mismo formato que crm_pipelines). Lo que cambia es qué cuenta como etapa:
 * - leads: calificado y descalificado son las etapas cerradas (como ganado y
 *   perdido): siempre se puede llegar a ellas y desde ellas se reabre donde sea;
 * - lifecycle: las opciones activas del workspace, en su orden. No hay
 *   cerradas. Vaciar el lifecycle cuenta como volver al principio (si no, la
 *   regla de no volver atrás se esquivaría vaciando y eligiendo otra), y
 *   ponerlo desde vacío no saltea nada (como al crear un contacto).
 */
export type RuleObject = 'lead' | 'lifecycle';
export const RULE_OBJECTS: readonly RuleObject[] = ['lead', 'lifecycle'];

export type ObjectRuleKind = 'skip' | 'back' | 'create' | 'edit';

/** Qué reglas tiene cada objeto: crear y editar no tienen sentido en el lifecycle (es una propiedad, no un registro que vive en una etapa). */
export const OBJECT_RULE_KINDS: Record<RuleObject, readonly ObjectRuleKind[]> = {
  lead: ['skip', 'back', 'create', 'edit'],
  lifecycle: ['skip', 'back'],
};

export function leadRuleStages(stages: Array<{ id: string; kind: string }>): RuleStage[] {
  return stages.map((s) => ({ id: s.id, is_won: s.kind === 'qualified', is_lost: s.kind === 'disqualified' }));
}

export type LeadRuleViolation = 'lead_rule_skip' | 'lead_rule_backward';

/** Qué regla rompe mover un lead de `fromId` a `toId` (etapas en el orden del pipeline de leads). */
export function leadRuleViolation(
  stages: Array<{ id: string; kind: string }>,
  fromId: string | null | undefined,
  toId: string,
  rules: PipelineRules,
): LeadRuleViolation | null {
  const v = pipelineRuleViolation(leadRuleStages(stages), fromId, toId, rules);
  return v === 'pipeline_rule_skip' ? 'lead_rule_skip' : v === 'pipeline_rule_backward' ? 'lead_rule_backward' : null;
}

/** Etapas del pipeline de leads a las que la persona puede mover el lead desde `fromId`. */
export function allowedLeadTargets(stages: Array<{ id: string; kind: string }>, fromId: string | null | undefined, rules: PipelineRules): Set<string> {
  return new Set(stages.filter((s) => !leadRuleViolation(stages, fromId, s.id, rules)).map((s) => s.id));
}

export type LifecycleRuleViolation = 'lifecycle_rule_skip' | 'lifecycle_rule_backward';

/**
 * Qué regla rompe cambiar el lifecycle de `from` a `to` ('' = vacío).
 * `options` en el orden del workspace; las archivadas no cuentan (nadie puede
 * elegirlas, así que no se saltean).
 */
export function lifecycleRuleViolation(
  options: Array<{ value: string; archived?: boolean }>,
  from: string | null | undefined,
  to: string,
  rules: PipelineRules,
): LifecycleRuleViolation | null {
  if (!from || from === to || !hasPipelineRules(rules)) return null;
  // Vacío = una etapa virtual antes de la primera.
  const stages: RuleStage[] = [{ id: '' }, ...options.filter((o) => !o.archived && o.value).map((o) => ({ id: o.value }))];
  const v = pipelineRuleViolation(stages, from, to, rules);
  return v === 'pipeline_rule_skip' ? 'lifecycle_rule_skip' : v === 'pipeline_rule_backward' ? 'lifecycle_rule_backward' : null;
}

// ---------- Quién ve el pipeline ----------

/**
 * "Limitar el pipeline a algunas personas o equipos" (como el acceso a
 * pipelines de HubSpot): sin regla lo ve todo el workspace; con regla, solo
 * las personas elegidas y los miembros de los equipos de venta elegidos
 * (crm_sales_teams). Owners y admins siempre lo ven. Quien no tiene acceso no
 * ve el pipeline ni sus deals en ningún lado (lib/crm-visibility.ts lo suma al
 * alcance) y no crea ni mueve deals ahí. Guardada en crm_pipelines.access_rule
 * como JSON {people, teams}; '' = todos. Una regla sin personas ni equipos
 * deja el pipeline solo para owners y admins.
 */
export interface PipelineAccessRule {
  people: string[];
  teams: string[];
}

export function accessRuleOf(p: { access_rule?: string | null } | null | undefined): PipelineAccessRule | null {
  if (!p?.access_rule) return null;
  try {
    const raw = JSON.parse(p.access_rule) as { people?: unknown; teams?: unknown } | null;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    return { people: cleanIds(raw.people), teams: cleanIds(raw.teams) };
  } catch {
    return null;
  }
}

/** null = todos lo ven (''). */
export function serializeAccessRule(rule: PipelineAccessRule | null): string {
  if (!rule) return '';
  return JSON.stringify({ people: cleanIds(rule.people), teams: cleanIds(rule.teams) });
}

/** ¿Ve el pipeline una persona sin rol de admin, con sus equipos de venta? */
export function canAccessPipeline(rule: PipelineAccessRule | null, personId: string, teamIds: readonly string[]): boolean {
  if (!rule) return true;
  return rule.people.includes(personId) || rule.teams.some((t) => teamIds.includes(t));
}
