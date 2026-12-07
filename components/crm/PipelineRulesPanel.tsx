'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { createRuleOf, pipelineRulesOf, type StageRule, type StageRuleMode } from '@/lib/crm-pipeline-rules';

interface RulesPipeline {
  id: string;
  name: string;
  skip_rule?: string | null;
  back_rule?: string | null;
  create_rule?: string | null;
  stages: Array<{ id: string; name: string; is_won: number; is_lost: number }>;
}

interface PipelineRulesPanelProps {
  pipelines: RulesPipeline[];
  canEdit: boolean;
}

type RuleKind = 'skip' | 'back' | 'create';
type Rules = Record<RuleKind, StageRule>;

/** Crear "en todas las etapas" es lo mismo que sin regla: solo apagada o elegidas. */
const MODES: Record<RuleKind, StageRuleMode[]> = { skip: ['off', 'all', 'some'], back: ['off', 'all', 'some'], create: ['off', 'some'] };
const FIELD: Record<RuleKind, string> = { skip: 'skipRule', back: 'backRule', create: 'createRule' };

const rulesOf = (p: RulesPipeline): Rules => ({ ...pipelineRulesOf(p), create: createRuleOf(p) });

/**
 * Reglas de pipeline (como Pipeline rules de HubSpot): no saltear etapas y no
 * volver atrás, en todas las etapas o en las elegidas, y crear deals solo en
 * las etapas elegidas. Se guardan al cambiar.
 */
export default function PipelineRulesPanel({ pipelines, canEdit }: PipelineRulesPanelProps) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [pipelineId, setPipelineId] = useState(pipelines[0]?.id ?? '');
  const [rules, setRules] = useState<Record<string, Rules>>(() => Object.fromEntries(pipelines.map((p) => [p.id, rulesOf(p)])));
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pipeline = pipelines.find((p) => p.id === pipelineId);
  if (!pipeline) return null;
  const current = rules[pipeline.id] ?? rulesOf(pipeline);
  const openStages = pipeline.stages.filter((s) => !s.is_won && !s.is_lost);

  async function save(kind: RuleKind, rule: StageRule) {
    if (!pipeline || busy) return;
    const before = rules[pipeline.id];
    setRules((prev) => ({ ...prev, [pipeline.id]: { ...(prev[pipeline.id] ?? rulesOf(pipeline)), [kind]: rule } }));
    setError(null);
    setBusy(true);
    const res = await fetch(`/api/crm/pipelines/${pipeline.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ [FIELD[kind]]: rule }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setRules((prev) => ({ ...prev, [pipeline.id]: before }));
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
    const label = t(`pipelineRules.${kind}`);
    // Saltear y volver atrás miran las etapas abiertas; crear, cualquiera (también ganado o perdido).
    const choices = kind === 'create' ? pipeline!.stages : openStages;
    return (
      <fieldset className="stage-rules pl-rule" data-testid={`pipeline-rule-${kind}`}>
        <legend className="prop-label">{label}</legend>
        <p className="ui-help">{t(`pipelineRules.${kind}Hint`)}</p>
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
                  {t(kind === 'create' ? 'pipelineRules.pickCreateStages' : 'pipelineRules.pickStages')}
                </p>
              )}
            </>
          ) : (
            <p className="ui-help">{t(kind === 'create' ? 'pipelineRules.noStages' : 'pipelineRules.noOpenStages')}</p>
          ))}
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
          {pipelines.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        {saved && <span className="saved-note" role="status">{t('common.saved')}</span>}
      </div>
      {ruleBlock('skip')}
      {ruleBlock('back')}
      {ruleBlock('create')}
      {error && <p className="form-error" role="alert">{error}</p>}
      {!canEdit && <p className="muted">{t('pipelineRules.readOnly')}</p>}
    </div>
  );
}
