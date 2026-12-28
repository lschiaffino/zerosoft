'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import {
  accessRuleOf,
  createRuleOf,
  editRuleOf,
  OBJECT_RULE_KINDS,
  pipelineRulesOf,
  type ObjectRuleKind,
  type PipelineAccessRule,
  type RuleObject,
  type StageEditRule,
  type StageEditors,
  type StageRule,
  type StageRuleMode,
} from '@/lib/crm-pipeline-rules';

interface RulesPipeline {
  id: string;
  name: string;
  /** El pipeline de leads o el lifecycle (lib/crm-object-rules.ts); sin esto, un pipeline de deals. */
  object?: RuleObject;
  skip_rule?: string | null;
  back_rule?: string | null;
  create_rule?: string | null;
  edit_rule?: string | null;
  /** Quién ve el pipeline de deals: '' (todos) o JSON {people, teams}. */
  access_rule?: string | null;
  /** Solo deals: la fecha de cierre pasa a hoy al ganar o perder (lib/crm-deal-close.ts). 0 = apagado. */
  close_date_auto?: number | null;
  /** Solo deals: al reabrir un deal se borra su fecha de cierre. 1 = prendido (por defecto apagado). */
  close_date_clear_on_reopen?: number | null;
  stages: Array<{ id: string; name: string; is_won: number; is_lost: number }>;
}

interface PipelineRulesPanelProps {
  pipelines: RulesPipeline[];
  /** El pipeline de leads y el lifecycle, con las mismas reglas (id 'object:lead' y 'object:lifecycle'). */
  objects?: RulesPipeline[];
  /** Personas del workspace, para "quién edita deals en estas etapas". */
  people?: Array<{ id: string; label: string }>;
  /** Equipos de venta, para "quién ve este pipeline" y "quién edita en estas etapas" (solo los recibe un admin). */
  teams?: Array<{ id: string; name: string }>;
  canEdit: boolean;
}

type RuleKind = 'skip' | 'back' | 'create';
type Rules = Record<RuleKind, StageRule>;

/** Crear "en todas las etapas" es lo mismo que sin regla: solo apagada o elegidas. */
const MODES: Record<RuleKind, StageRuleMode[]> = { skip: ['off', 'all', 'some'], back: ['off', 'all', 'some'], create: ['off', 'some'] };
const FIELD: Record<RuleKind, string> = { skip: 'skipRule', back: 'backRule', create: 'createRule' };
const DEAL_KINDS: readonly ObjectRuleKind[] = ['skip', 'back', 'create', 'edit'];

const EMPTY_EDIT_RULE: StageEditRule = { stageIds: [], people: [], teams: [], byStage: {} };

const rulesOf = (p: RulesPipeline): Rules => ({ ...pipelineRulesOf(p), create: createRuleOf(p) });

/**
 * Reglas de pipeline (como Pipeline rules de HubSpot): no saltear etapas y no
 * volver atrás, en todas las etapas o en las elegidas, crear solo en las
 * etapas elegidas y limitar quién edita en ellas. Para cada pipeline de deals,
 * el pipeline de leads y el lifecycle (este, solo saltear y volver atrás). Se
 * guardan al cambiar.
 */
export default function PipelineRulesPanel({ pipelines: dealPipelines, objects = [], people = [], teams = [], canEdit }: PipelineRulesPanelProps) {
  const t = useTranslations('crm');
  const router = useRouter();
  const pipelines = [...dealPipelines, ...objects];
  const [pipelineId, setPipelineId] = useState(pipelines[0]?.id ?? '');
  const [rules, setRules] = useState<Record<string, Rules>>(() => Object.fromEntries(pipelines.map((p) => [p.id, rulesOf(p)])));
  const [editRules, setEditRules] = useState<Record<string, StageEditRule>>(() =>
    Object.fromEntries(pipelines.map((p) => [p.id, editRuleOf(p) ?? EMPTY_EDIT_RULE])),
  );
  const [accessRules, setAccessRules] = useState<Record<string, PipelineAccessRule | null>>(() =>
    Object.fromEntries(dealPipelines.map((p) => [p.id, accessRuleOf(p)])),
  );
  const [closeAuto, setCloseAuto] = useState<Record<string, boolean>>(() => Object.fromEntries(dealPipelines.map((p) => [p.id, p.close_date_auto !== 0])));
  const [clearOnReopen, setClearOnReopen] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(dealPipelines.map((p) => [p.id, p.close_date_clear_on_reopen === 1])),
  );
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pipeline = pipelines.find((p) => p.id === pipelineId);
  if (!pipeline) return null;
  const current = rules[pipeline.id] ?? rulesOf(pipeline);
  const openStages = pipeline.stages.filter((s) => !s.is_won && !s.is_lost);
  const kinds = pipeline.object ? OBJECT_RULE_KINDS[pipeline.object] : DEAL_KINDS;
  /** Textos: los de deals, o los propios del pipeline de leads o el lifecycle. */
  const text = (key: string) => t((pipeline.object ? `pipelineRules.${pipeline.object}.${key}` : `pipelineRules.${key}`) as 'pipelineRules.skip');

  async function save(kind: RuleKind | 'edit' | 'access', rule: StageRule | StageEditRule | PipelineAccessRule | null) {
    if (!pipeline || busy) return;
    const before = rules[pipeline.id];
    const beforeEdit = editRules[pipeline.id];
    const beforeAccess = accessRules[pipeline.id] ?? null;
    if (kind === 'edit') setEditRules((prev) => ({ ...prev, [pipeline.id]: rule as StageEditRule }));
    else if (kind === 'access') setAccessRules((prev) => ({ ...prev, [pipeline.id]: rule as PipelineAccessRule | null }));
    else setRules((prev) => ({ ...prev, [pipeline.id]: { ...(prev[pipeline.id] ?? rulesOf(pipeline)), [kind]: rule as StageRule } }));
    setError(null);
    setBusy(true);
    const field = kind === 'edit' ? 'editRule' : kind === 'access' ? 'accessRule' : FIELD[kind];
    const res = await fetch(pipeline.object ? '/api/crm/stage-rules' : `/api/crm/pipelines/${pipeline.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(pipeline.object ? { object: pipeline.object, [field]: rule } : { [field]: rule }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setRules((prev) => ({ ...prev, [pipeline.id]: before }));
      setEditRules((prev) => ({ ...prev, [pipeline.id]: beforeEdit }));
      setAccessRules((prev) => ({ ...prev, [pipeline.id]: beforeAccess }));
      setError(t('errors.generic'));
      return;
    }
    setSaved(true);
    if (savedTimer.current) clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => setSaved(false), 2000);
    router.refresh();
  }

  /** Fecha de cierre automática y borrarla al reabrir: se guardan al cambiar, como las reglas. */
  async function saveCloseDate(kind: 'auto' | 'reopen', on: boolean) {
    if (!pipeline || busy) return;
    const set = kind === 'auto' ? setCloseAuto : setClearOnReopen;
    set((prev) => ({ ...prev, [pipeline.id]: on }));
    setError(null);
    setBusy(true);
    const res = await fetch(`/api/crm/pipelines/${pipeline.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(kind === 'auto' ? { closeDateAuto: on } : { closeDateClearOnReopen: on }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      set((prev) => ({ ...prev, [pipeline.id]: !on }));
      setError(t('errors.generic'));
      return;
    }
    setSaved(true);
    if (savedTimer.current) clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => setSaved(false), 2000);
    router.refresh();
  }

  /** Como en HubSpot: al ganar o perder un deal, su fecha de cierre pasa a hoy. Prendido por defecto. */
  function closeDateBlock() {
    const label = t('pipelineRules.closeDate');
    return (
      <fieldset className="stage-rules pl-rule" data-testid="pipeline-rule-close-date">
        <legend className="prop-label">{label}</legend>
        <p className="ui-help">{t('pipelineRules.closeDateHint')}</p>
        <label className="ui-check">
          <input
            type="checkbox"
            checked={closeAuto[pipeline!.id] ?? true}
            disabled={!canEdit || busy}
            data-testid="pipeline-rule-close-date-toggle"
            onChange={(e) => void saveCloseDate('auto', e.target.checked)}
          />{' '}
          {t('pipelineRules.closeDateToggle')}
        </label>
        <label className="ui-check">
          <input
            type="checkbox"
            checked={clearOnReopen[pipeline!.id] ?? false}
            disabled={!canEdit || busy}
            data-testid="pipeline-rule-close-date-reopen-toggle"
            onChange={(e) => void saveCloseDate('reopen', e.target.checked)}
          />{' '}
          {t('pipelineRules.closeDateReopenToggle')}
        </label>
      </fieldset>
    );
  }

  function ruleBlock(kind: RuleKind) {
    const rule = current[kind];
    const label = text(kind);
    // Saltear y volver atrás miran las etapas abiertas; crear, cualquiera (también ganado o perdido).
    const choices = kind === 'create' ? pipeline!.stages : openStages;
    return (
      <fieldset className="stage-rules pl-rule" data-testid={`pipeline-rule-${kind}`}>
        <legend className="prop-label">{label}</legend>
        <p className="ui-help">{text(`${kind}Hint`)}</p>
        <select
          className="filter-select"
          value={rule.mode}
          aria-label={label}
          disabled={!canEdit || busy}
          data-testid={`pipeline-rule-${kind}-mode`}
          onChange={(e) => {
            const mode = e.target.value as StageRuleMode;
            void save(kind, { mode, stageIds: mode === 'some' ? rule.stageIds : [] });
          }}
        >
          {MODES[kind].map((m) => (
            <option key={m} value={m}>
              {t(kind === 'create' && m === 'off' ? 'pipelineRules.mode.anyStage' : `pipelineRules.mode.${m}`)}
            </option>
          ))}
        </select>
        {rule.mode === 'some' &&
          (choices.length ? (
            <>
              <div className="stage-rules-grid" role="group" aria-label={`${label}: ${t('pipelineRules.stages')}`}>
                {choices.map((s) => (
                  <label key={s.id} className="ui-check">
                    <input
                      type="checkbox"
                      checked={rule.stageIds.includes(s.id)}
                      disabled={!canEdit || busy}
                      data-testid={`pipeline-rule-${kind}-stage`}
                      data-stage-id={s.id}
                      onChange={(e) =>
                        void save(kind, {
                          mode: 'some',
                          stageIds: e.target.checked ? [...rule.stageIds, s.id] : rule.stageIds.filter((x) => x !== s.id),
                        })
                      }
                    />{' '}
                    {s.name}
                  </label>
                ))}
              </div>
              {!rule.stageIds.some((id) => choices.some((s) => s.id === id)) && (
                <p className="ui-help" data-testid={`pipeline-rule-${kind}-pick`}>
                  {kind === 'create' ? text('pickCreateStages') : t('pipelineRules.pickStages')}
                </p>
              )}
            </>
          ) : (
            <p className="ui-help">{t(kind === 'create' ? 'pipelineRules.noStages' : 'pipelineRules.noOpenStages')}</p>
          ))}
      </fieldset>
    );
  }

  /**
   * Quién ve el pipeline (como el acceso a pipelines de HubSpot): todos, o
   * las personas y los equipos de venta elegidos. Owners y admins siempre.
   */
  function accessBlock() {
    const rule = accessRules[pipeline!.id] ?? null;
    const label = t('pipelineRules.access');
    const toggle = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id));
    return (
      <fieldset className="stage-rules pl-rule" data-testid="pipeline-rule-access">
        <legend className="prop-label">{label}</legend>
        <p className="ui-help">{t('pipelineRules.accessHint')}</p>
        <select
          className="filter-select"
          value={rule ? 'some' : 'everyone'}
          aria-label={label}
          disabled={!canEdit || busy}
          data-testid="pipeline-rule-access-mode"
          onChange={(e) => void save('access', e.target.value === 'some' ? { people: [], teams: [] } : null)}
        >
          <option value="everyone">{t('pipelineRules.accessMode.everyone')}</option>
          <option value="some">{t('pipelineRules.accessMode.some')}</option>
        </select>
        {rule && (
          <>
            <p className="prop-label">{t('pipelineRules.accessPeople')}</p>
            <div className="stage-rules-grid" role="group" aria-label={t('pipelineRules.accessPeople')}>
              {people.map((p) => (
                <label key={p.id} className="ui-check">
                  <input
                    type="checkbox"
                    checked={rule.people.includes(p.id)}
                    disabled={!canEdit || busy}
                    data-testid="pipeline-rule-access-person"
                    data-person-id={p.id}
                    onChange={(e) => void save('access', { ...rule, people: toggle(rule.people, p.id, e.target.checked) })}
                  />{' '}
                  {p.label}
                </label>
              ))}
            </div>
            {canEdit && (
              <>
                <p className="prop-label">{t('pipelineRules.accessTeams')}</p>
                {teams.length ? (
                  <div className="stage-rules-grid" role="group" aria-label={t('pipelineRules.accessTeams')}>
                    {teams.map((team) => (
                      <label key={team.id} className="ui-check">
                        <input
                          type="checkbox"
                          checked={rule.teams.includes(team.id)}
                          disabled={busy}
                          data-testid="pipeline-rule-access-team"
                          data-team-id={team.id}
                          onChange={(e) => void save('access', { ...rule, teams: toggle(rule.teams, team.id, e.target.checked) })}
                        />{' '}
                        {team.name}
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="ui-help" data-testid="pipeline-rule-access-no-teams">{t('pipelineRules.accessNoTeams')}</p>
                )}
              </>
            )}
            {rule.people.length === 0 && rule.teams.length === 0 && (
              <p className="ui-help" data-testid="pipeline-rule-access-admins-only">{t('pipelineRules.accessAdminsOnly')}</p>
            )}
          </>
        )}
      </fieldset>
    );
  }

  /** Quién edita en las etapas elegidas: listas de casillas (etapas, personas y equipos de venta). */
  function editBlock() {
    const rule: StageEditRule = editRules[pipeline!.id] ?? EMPTY_EDIT_RULE;
    const label = text('edit');
    const toggle = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id));
    // Las etapas elegidas en el orden del pipeline.
    const chosen = pipeline!.stages.filter((s) => rule.stageIds.includes(s.id));

    /** Personas y equipos de una lista: la común (sin `stageId`) o la propia de una etapa. */
    function editorsBlock(editors: StageEditors, onChange: (next: StageEditors) => void, stageId?: string) {
      const suffix = stageId ? '-stage' : '';
      // En la lista propia de una etapa, los títulos hablan de esa etapa.
      const peopleLabel = stageId ? t('pipelineRules.editStagePeople') : text('editPeople');
      const teamsLabel = stageId ? t('pipelineRules.editStageTeams') : text('editTeams');
      return (
        <>
          <p className="prop-label">{peopleLabel}</p>
          <div className="stage-rules-grid" role="group" aria-label={stageId ? `${peopleLabel} (${pipeline!.stages.find((x) => x.id === stageId)?.name ?? ''})` : peopleLabel}>
            {people.map((p) => (
              <label key={p.id} className="ui-check">
                <input
                  type="checkbox"
                  checked={editors.people.includes(p.id)}
                  disabled={!canEdit || busy}
                  data-testid={`pipeline-rule-edit${suffix}-person`}
                  data-person-id={p.id}
                  data-stage-id={stageId}
                  onChange={(e) => onChange({ ...editors, people: toggle(editors.people, p.id, e.target.checked) })}
                />{' '}
                {p.label}
              </label>
            ))}
          </div>
          {/* Como en HubSpot ("Specific users and teams"): los miembros de los equipos elegidos editan igual que las personas. */}
          {canEdit && (
            <>
              <p className="prop-label">{teamsLabel}</p>
              {teams.length ? (
                <div className="stage-rules-grid" role="group" aria-label={stageId ? `${teamsLabel} (${pipeline!.stages.find((x) => x.id === stageId)?.name ?? ''})` : teamsLabel}>
                  {teams.map((team) => (
                    <label key={team.id} className="ui-check">
                      <input
                        type="checkbox"
                        checked={editors.teams.includes(team.id)}
                        disabled={busy}
                        data-testid={`pipeline-rule-edit${suffix}-team`}
                        data-team-id={team.id}
                        data-stage-id={stageId}
                        onChange={(e) => onChange({ ...editors, teams: toggle(editors.teams, team.id, e.target.checked) })}
                      />{' '}
                      {team.name}
                    </label>
                  ))}
                </div>
              ) : (
                !stageId && <p className="ui-help" data-testid="pipeline-rule-edit-no-teams">{t('pipelineRules.accessNoTeams')}</p>
              )}
            </>
          )}
          {editors.people.length === 0 && editors.teams.length === 0 && (
            <p className="ui-help" data-testid={`pipeline-rule-edit${suffix}-admins-only`} data-stage-id={stageId}>
              {text('editAdminsOnly')}
            </p>
          )}
        </>
      );
    }

    /** Prende o apaga la lista propia de una etapa; al prenderla arranca con la común. */
    const setOwn = (stageId: string, on: boolean) => {
      const byStage = { ...rule.byStage };
      if (on) byStage[stageId] = { people: [...rule.people], teams: [...rule.teams] };
      else delete byStage[stageId];
      void save('edit', { ...rule, byStage });
    };

    return (
      <fieldset className="stage-rules pl-rule" data-testid="pipeline-rule-edit">
        <legend className="prop-label">{label}</legend>
        <p className="ui-help">{text('editHint')}</p>
        <div className="stage-rules-grid" role="group" aria-label={`${label}: ${t('pipelineRules.stages')}`}>
          {pipeline!.stages.map((s) => (
            <label key={s.id} className="ui-check">
              <input
                type="checkbox"
                checked={rule.stageIds.includes(s.id)}
                disabled={!canEdit || busy}
                data-testid="pipeline-rule-edit-stage"
                data-stage-id={s.id}
                onChange={(e) => {
                  // Sin la etapa, tampoco su lista propia.
                  const byStage = { ...rule.byStage };
                  if (!e.target.checked) delete byStage[s.id];
                  void save('edit', { ...rule, stageIds: toggle(rule.stageIds, s.id, e.target.checked), byStage });
                }}
              />{' '}
              {s.name}
            </label>
          ))}
        </div>
        {rule.stageIds.length > 0 && editorsBlock(rule, (next) => void save('edit', { ...rule, ...next }))}
        {/* Como en HubSpot, donde quién edita se elige etapa por etapa: una etapa puede tener su propia lista. */}
        {chosen.length > 1 && (
          <div className="stage-rules-own-list" data-testid="pipeline-rule-edit-by-stage">
            <p className="prop-label">{t('pipelineRules.editByStage')}</p>
            <p className="ui-help">{t('pipelineRules.editByStageHint')}</p>
            {chosen.map((s) => {
              const own = rule.byStage[s.id];
              return (
                <div key={s.id} className="stage-rules-own">
                  <label className="ui-check">
                    <input
                      type="checkbox"
                      checked={!!own}
                      disabled={!canEdit || busy}
                      data-testid="pipeline-rule-edit-own"
                      data-stage-id={s.id}
                      onChange={(e) => setOwn(s.id, e.target.checked)}
                    />{' '}
                    {t('pipelineRules.editOwn', { stage: s.name })}
                  </label>
                  {own && (
                    <div className="stage-rules-own-body">
                      {editorsBlock(own, (next) => void save('edit', { ...rule, byStage: { ...rule.byStage, [s.id]: next } }), s.id)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </fieldset>
    );
  }

  return (
    <div className="pl-rules" data-testid="pipeline-rules">
      <div className="pl-toolbar">
        {/* Siempre a la vista (como en HubSpot): queda claro a qué pipeline aplican las reglas. */}
        <select
          className="filter-select"
          value={pipelineId}
          aria-label={t('pipelineRules.pipeline')}
          data-testid="pipeline-rules-pipeline"
          onChange={(e) => {
            setPipelineId(e.target.value);
            setError(null);
          }}
        >
          {objects.length > 0 ? (
            <>
              <optgroup label={t('pipelineRules.dealPipelines')}>
                {dealPipelines.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label={t('pipelineRules.otherPipelines')}>
                {objects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            </>
          ) : (
            dealPipelines.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))
          )}
        </select>
        {saved && <span className="saved-note" role="status">{t('common.saved')}</span>}
      </div>
      {pipeline.object && <p className="ui-help" data-testid="pipeline-rules-object-desc">{text('desc')}</p>}
      {!pipeline.object && accessBlock()}
      {kinds.includes('skip') && ruleBlock('skip')}
      {kinds.includes('back') && ruleBlock('back')}
      {kinds.includes('create') && ruleBlock('create')}
      {kinds.includes('edit') && editBlock()}
      {!pipeline.object && closeDateBlock()}
      {error && <p className="form-error" role="alert">{error}</p>}
      {!canEdit && <p className="muted">{t('pipelineRules.readOnly')}</p>}
    </div>
  );
}
