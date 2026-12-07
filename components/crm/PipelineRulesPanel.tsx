'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import {
  createRuleOf,
  editRuleOf,
  OBJECT_RULE_KINDS,
  pipelineRulesOf,
  type ObjectRuleKind,
  type RuleObject,
  type StageEditRule,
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
  stages: Array<{ id: string; name: string; is_won: number; is_lost: number }>;
}

interface PipelineRulesPanelProps {
  pipelines: RulesPipeline[];
  /** El pipeline de leads y el lifecycle, con las mismas reglas (id 'object:lead' y 'object:lifecycle'). */
  objects?: RulesPipeline[];
  /** Personas del workspace, para "quién edita deals en estas etapas". */
  people?: Array<{ id: string; label: string }>;
  canEdit: boolean;
}

type RuleKind = 'skip' | 'back' | 'create';
type Rules = Record<RuleKind, StageRule>;

/** Crear "en todas las etapas" es lo mismo que sin regla: solo apagada o elegidas. */
const MODES: Record<RuleKind, StageRuleMode[]> = { skip: ['off', 'all', 'some'], back: ['off', 'all', 'some'], create: ['off', 'some'] };
const FIELD: Record<RuleKind, string> = { skip: 'skipRule', back: 'backRule', create: 'createRule' };
const DEAL_KINDS: readonly ObjectRuleKind[] = ['skip', 'back', 'create', 'edit'];

const rulesOf = (p: RulesPipeline): Rules => ({ ...pipelineRulesOf(p), create: createRuleOf(p) });

/**
 * Reglas de pipeline (como Pipeline rules de HubSpot): no saltear etapas y no
 * volver atrás, en todas las etapas o en las elegidas, crear solo en las
 * etapas elegidas y limitar quién edita en ellas. Para cada pipeline de deals,
 * el pipeline de leads y el lifecycle (este, solo saltear y volver atrás). Se
 * guardan al cambiar.
 */
export default function PipelineRulesPanel({ pipelines: dealPipelines, objects = [], people = [], canEdit }: PipelineRulesPanelProps) {
  const t = useTranslations('crm');
  const router = useRouter();
  const pipelines = [...dealPipelines, ...objects];
  const [pipelineId, setPipelineId] = useState(pipelines[0]?.id ?? '');
  const [rules, setRules] = useState<Record<string, Rules>>(() => Object.fromEntries(pipelines.map((p) => [p.id, rulesOf(p)])));
  const [editRules, setEditRules] = useState<Record<string, StageEditRule>>(() =>
    Object.fromEntries(pipelines.map((p) => [p.id, editRuleOf(p) ?? { stageIds: [], people: [] }])),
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

  async function save(kind: RuleKind | 'edit', rule: StageRule | StageEditRule) {
    if (!pipeline || busy) return;
    const before = rules[pipeline.id];
    const beforeEdit = editRules[pipeline.id];
    if (kind === 'edit') setEditRules((prev) => ({ ...prev, [pipeline.id]: rule as StageEditRule }));
    else setRules((prev) => ({ ...prev, [pipeline.id]: { ...(prev[pipeline.id] ?? rulesOf(pipeline)), [kind]: rule as StageRule } }));
    setError(null);
    setBusy(true);
    const field = kind === 'edit' ? 'editRule' : FIELD[kind];
    const res = await fetch(pipeline.object ? '/api/crm/stage-rules' : `/api/crm/pipelines/${pipeline.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(pipeline.object ? { object: pipeline.object, [field]: rule } : { [field]: rule }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setRules((prev) => ({ ...prev, [pipeline.id]: before }));
      setEditRules((prev) => ({ ...prev, [pipeline.id]: beforeEdit }));
      setError(t('errors.generic'));
      return;
    }
    setSaved(true);
    if (savedTimer.current) clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => setSaved(false), 2000);
    router.refresh();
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

  /** Quién edita en las etapas elegidas: dos listas de casillas (etapas y personas). */
  function editBlock() {
    const rule = editRules[pipeline!.id] ?? { stageIds: [], people: [] };
    const label = text('edit');
    const toggle = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id));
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
                onChange={(e) => void save('edit', { ...rule, stageIds: toggle(rule.stageIds, s.id, e.target.checked) })}
              />{' '}
              {s.name}
            </label>
          ))}
        </div>
        {rule.stageIds.length > 0 && (
          <>
            <p className="prop-label">{text('editPeople')}</p>
            <div className="stage-rules-grid" role="group" aria-label={text('editPeople')}>
              {people.map((p) => (
                <label key={p.id} className="ui-check">
                  <input
                    type="checkbox"
                    checked={rule.people.includes(p.id)}
                    disabled={!canEdit || busy}
                    data-testid="pipeline-rule-edit-person"
                    data-person-id={p.id}
                    onChange={(e) => void save('edit', { ...rule, people: toggle(rule.people, p.id, e.target.checked) })}
                  />{' '}
                  {p.label}
                </label>
              ))}
            </div>
            {rule.people.length === 0 && <p className="ui-help">{text('editAdminsOnly')}</p>}
          </>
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
      {kinds.includes('skip') && ruleBlock('skip')}
      {kinds.includes('back') && ruleBlock('back')}
      {kinds.includes('create') && ruleBlock('create')}
      {kinds.includes('edit') && editBlock()}
      {error && <p className="form-error" role="alert">{error}</p>}
      {!canEdit && <p className="muted">{t('pipelineRules.readOnly')}</p>}
    </div>
  );
}
