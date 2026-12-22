'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import ApprovalDialog, { readApproval, type ApprovalInfo } from './ApprovalDialog';
import StageRequirementsDialog, {
  checkStageMove,
  readRequirements,
  todayIso,
  wonRequirements,
  type StageRequirements,
} from './StageRequirementsDialog';
import { allowedTargets, hasPipelineRules, stageLockedFor, type PipelineRules, type StageEditRule } from '@/lib/crm-pipeline-rules';

const KNOWN_ERRORS = new Set(['missing_lost_reason', 'invalid_stage', 'not_found', 'pipeline_rule_skip', 'pipeline_rule_backward', 'stage_locked', 'generic']);
const LOST_REASON_KEYS = ['price', 'timing', 'competitor', 'no budget', 'went silent', 'other'] as const;

export interface StageOption {
  id: string;
  name: string;
  is_won: 0 | 1;
  is_lost: 0 | 1;
}

interface DealStagePanelProps {
  dealId: string;
  stages: StageOption[];
  currentStageId: string;
  /** Vista previa: un select de etapa (no entra la barra de progreso en el panel angosto). */
  variant?: 'progress' | 'select';
  /** Después de mover (la vista previa vuelve a leer el deal). */
  onMoved?: () => void;
  /**
   * Reglas del pipeline que cumple quien mira (null para owners y admins): las
   * etapas a las que no puede mover el deal salen deshabilitadas. El server
   * las vuelve a mirar igual.
   */
  rules?: PipelineRules | null;
  /**
   * "Limitar quién edita deals en estas etapas" para quien mira (null para
   * owners y admins) y su id: con el deal en una etapa cerrada para esa
   * persona no se mueve; las etapas cerradas para ella salen deshabilitadas.
   */
  editRule?: StageEditRule | null;
  me?: string;
  /** Ve el deal pero no lo puede editar (CRM › Ajustes › Acceso): la etapa no se mueve. */
  readOnly?: boolean;
}

/** Select de stage del pipeline del deal → POST /move (lost pide motivo, won confirma). */
export default function DealStagePanel({ dealId, stages, currentStageId, variant = 'progress', onMoved, rules = null, editRule = null, me = '', readOnly = false }: DealStagePanelProps) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [pending, setPending] = useState<StageOption | null>(null);
  const [reasonKey, setReasonKey] = useState('');
  const [reasonText, setReasonText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [req, setReq] = useState<{ stageId: string; lostReason?: string; requirements: StageRequirements; won?: boolean } | null>(null);
  const [approval, setApproval] = useState<ApprovalInfo | null>(null);

  async function move(stageId: string, lostReason?: string) {
    setBusy(true);
    setError(null);
    // Primero se pregunta qué pide la etapa: si falta algo, el diálogo se abre sin un 422 de por medio.
    const check = await checkStageMove(dealId, stageId);
    if (check?.approval) {
      setBusy(false);
      setPending(null);
      setApproval(check.approval);
      return;
    }
    if (check && (check.missing.length || check.adminRequired)) {
      setBusy(false);
      setPending(null);
      setReq({ stageId, ...(lostReason !== undefined ? { lostReason } : {}), requirements: check });
      return;
    }
    const res = await fetch(`/api/crm/deals/${dealId}/move`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        stageId,
        ...(lostReason !== undefined ? { lostReason } : {}),
      }),
    }).catch(() => null);
    setBusy(false);
    if (res && res.ok) {
      setPending(null);
      router.refresh();
      onMoved?.();
      return;
    }
    const needsApproval = await readApproval(res);
    if (needsApproval) {
      setPending(null);
      setApproval(needsApproval);
      return;
    }
    const requirements = await readRequirements(res);
    if (requirements) {
      setPending(null);
      setReq({ stageId, ...(lostReason !== undefined ? { lostReason } : {}), requirements });
      return;
    }
    const body = res ? ((await res.json().catch(() => null)) as { error?: string } | null) : null;
    const code = body?.error ?? 'generic';
    setError(t(KNOWN_ERRORS.has(code) ? `errors.${code}` : 'errors.generic'));
  }

  function onSelect(stageId: string) {
    const stage = stages.find((s) => s.id === stageId);
    if (!stage || stageId === currentStageId) return;
    setError(null);
    if (stage.is_lost) {
      setReasonKey('');
      setReasonText('');
      setPending(stage);
      return;
    }
    if (stage.is_won) {
      void openWon(stage);
      return;
    }
    void move(stageId);
  }

  /** Ganado: un solo diálogo con la fecha de cierre (hoy) y lo que pida la etapa. */
  async function openWon(stage: StageOption) {
    setBusy(true);
    const check = await checkStageMove(dealId, stage.id);
    setBusy(false);
    setPending(null);
    if (check?.approval) {
      setApproval(check.approval);
      return;
    }
    setReq({ stageId: stage.id, requirements: wonRequirements(check ?? { stage: stage.name, missing: [] }), won: true });
  }

  function confirmLost() {
    if (!pending) return;
    const reason = reasonText.trim() || reasonKey;
    if (!reason) {
      setError(t('errors.missing_lost_reason'));
      return;
    }
    const label = reasonText.trim() || t(`deals.lostDialog.reasons.${reasonKey}`);
    void move(pending.id, label);
  }

  const openStages = stages.filter((s) => !s.is_won && !s.is_lost);
  const wonStage = stages.find((s) => s.is_won);
  const lostStage = stages.find((s) => s.is_lost);
  const currentIdx = openStages.findIndex((s) => s.id === currentStageId);
  const allowed = rules && hasPipelineRules(rules) ? allowedTargets(stages, currentStageId, rules) : null;
  const currentLocked = readOnly || stageLockedFor(editRule, currentStageId, me);
  const blocked = (id: string) => currentLocked || stageLockedFor(editRule, id, me) || (allowed ? !allowed.has(id) : false);
  const closedWon = wonStage?.id === currentStageId;
  const closedLost = lostStage?.id === currentStageId;

  return (
    <div className="deal-stage">
      {variant === 'select' ? (
        <select
          className="select deal-stage-select"
          value={pending?.id ?? currentStageId}
          disabled={busy || currentLocked}
          aria-label={t('deals.form.stage')}
          data-testid="preview-stage"
          onChange={(e) => onSelect(e.target.value)}
        >
          {stages.map((s) => (
            <option key={s.id} value={s.id} disabled={blocked(s.id)}>
              {s.name}
            </option>
          ))}
        </select>
      ) : (
      <div className="stage-row-wrap">
        <ol className={`stage-progress${closedLost ? ' is-lost' : ''}`} aria-label={t('deals.form.stage')}>
          {openStages.map((s, i) => {
            const state =
              s.id === currentStageId ? 'current' : closedWon || i < currentIdx ? 'done' : 'todo';
            return (
              <li key={s.id} className="stage-step" data-state={state}>
                <button
                  type="button"
                  className="stage-step-btn"
                  aria-current={s.id === currentStageId ? 'step' : undefined}
                  disabled={busy || blocked(s.id)}
                  onClick={() => onSelect(s.id)}
                  title={blocked(s.id) ? `${s.name}: ${t('pipelineRules.notAllowed')}` : s.name}
                  data-blocked={blocked(s.id) || undefined}
                  data-stage-id={s.id}
                >
                  <span className="stage-seg" aria-hidden="true" />
                  <span className="stage-name">{s.name}</span>
                </button>
              </li>
            );
          })}
        </ol>
        <div className="stage-close">
          {wonStage && (
            <button
              type="button"
              className={`btn btn-sm ${closedWon ? 'btn-primary' : 'btn-secondary'}`}
              aria-pressed={closedWon}
              disabled={busy || closedWon || blocked(wonStage.id)}
              onClick={() => onSelect(wonStage.id)}
            >
              {t('deals.won')}
            </button>
          )}
          {lostStage && (
            <button
              type="button"
              className={`btn btn-sm btn-danger ${closedLost ? 'btn-primary' : 'btn-secondary'}`}
              aria-pressed={closedLost}
              disabled={busy || closedLost || blocked(lostStage.id)}
              onClick={() => onSelect(lostStage.id)}
            >
              {t('deals.lost')}
            </button>
          )}
        </div>
      </div>
      )}
      {currentLocked && (
        <p className="ui-help" data-testid="deal-stage-locked">
          {readOnly ? t('recordAccess.readOnlyNote') : t('pipelineRules.locked')}
        </p>
      )}
      {pending?.is_lost ? (
        <div
          className="stage-confirm"
          role="group"
          aria-label={t('deals.lostDialog.title')}
          onKeyDown={(e) => {
            // Esc cancela el motivo de pérdida (y no cierra la vista previa que lo contiene).
            if (e.key === 'Escape') {
              e.preventDefault();
              setPending(null);
            }
          }}
        >
          <p className="ui-help">{t('deals.lostDialog.sub')}</p>
          <div className="ui-fields-2">
            <select
              className="select"
              value={reasonKey}
              onChange={(e) => setReasonKey(e.target.value)}
              aria-label={t('deals.lostDialog.lostReason')}
            >
              <option value="">{t('deals.lostDialog.reasonPlaceholder')}</option>
              {LOST_REASON_KEYS.map((k) => (
                <option key={k} value={k}>
                  {t(`deals.lostDialog.reasons.${k}`)}
                </option>
              ))}
            </select>
            <input
              className="input"
              value={reasonText}
              onChange={(e) => setReasonText(e.target.value)}
              placeholder={t('deals.lostDialog.lostReason')}
              aria-label={t('deals.lostDialog.lostReason')}
              maxLength={500}
            />
          </div>
          <div className="stage-confirm-actions">
            <button type="button" className="btn btn-primary btn-danger btn-sm" aria-busy={busy || undefined} disabled={busy} onClick={confirmLost}>
              {t('deals.lostDialog.confirm')}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPending(null)}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      ) : null}
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
      {approval && <ApprovalDialog dealId={dealId} info={approval} onClose={() => setApproval(null)} />}
      {req && (
        <StageRequirementsDialog
          dealId={dealId}
          request={{ stageId: req.stageId, ...(req.lostReason !== undefined ? { lostReason: req.lostReason } : {}) }}
          requirements={req.requirements}
          {...(req.won
            ? {
                title: t('deals.wonDialog.title'),
                sub: t('deals.wonDialog.sub'),
                submitLabel: t('deals.wonDialog.confirm'),
                initialValues: { closeDate: todayIso() },
              }
            : {})}
          onCancel={() => setReq(null)}
          onDone={() => {
            setReq(null);
            router.refresh();
            onMoved?.();
          }}
        />
      )}
    </div>
  );
}
