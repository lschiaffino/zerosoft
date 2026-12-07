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

interface StageOption {
  id: string;
  name: string;
  is_won: 0 | 1;
  is_lost: 0 | 1;
}

interface InlineStageCellProps {
  dealId: string;
  stageId: string;
  stages: StageOption[];
  className?: string;
}

export default function InlineStageCell({ dealId, stageId, stages, className = '' }: InlineStageCellProps) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [req, setReq] = useState<{ body: { stageId: string; lostReason?: string }; requirements: StageRequirements; won?: boolean } | null>(null);
  const [approval, setApproval] = useState<ApprovalInfo | null>(null);
  /** Lo que la API no dejó hacer (p. ej. las reglas del pipeline). */
  const [error, setError] = useState<string | null>(null);
  const current = stages.find((s) => s.id === stageId);

  async function save(nextId: string) {
    if (nextId === stageId || busy) return;
    setBusy(true);
    setError(null);
    const body: { stageId: string; lostReason?: string } = { stageId: nextId };
    const target = stages.find((s) => s.id === nextId);
    if (target?.is_lost) body.lostReason = '';
    // Se pregunta antes qué pide la etapa: ganado abre su diálogo (fecha de
    // cierre de hoy y lo que falte); el resto, el de propiedades si falta algo.
    const check = await checkStageMove(dealId, nextId);
    if (check?.approval) {
      setBusy(false);
      setEditing(false);
      setApproval(check.approval);
      return;
    }
    if (target?.is_won) {
      setBusy(false);
      setEditing(false);
      setReq({ body, requirements: wonRequirements(check ?? { stage: target.name, missing: [] }), won: true });
      return;
    }
    if (check && (check.missing.length || check.adminRequired)) {
      setBusy(false);
      setEditing(false);
      setReq({ body, requirements: check });
      return;
    }
    const res = await fetch(`/api/crm/deals/${dealId}/move`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null);
    setBusy(false);
    setEditing(false);
    if (res && res.ok) {
      router.refresh();
      return;
    }
    const needsApproval = await readApproval(res);
    if (needsApproval) {
      setApproval(needsApproval);
      return;
    }
    const requirements = await readRequirements(res);
    if (requirements) {
      setReq({ body, requirements });
      return;
    }
    const code = res ? ((await res.json().catch(() => null)) as { error?: string } | null)?.error : undefined;
    setError(code === 'pipeline_rule_skip' || code === 'pipeline_rule_backward' || code === 'stage_locked' ? t(`errors.${code}`) : t('errors.generic'));
  }

  const dialog = req && (
    <StageRequirementsDialog
      dealId={dealId}
      request={req.body}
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
      }}
    />
  );

  if (editing) {
    return (
      <select
        className={`cell-inline-input${busy ? ' row-busy' : ''}`}
        value={stageId}
        autoFocus
        disabled={busy}
        onChange={(e) => {
          void save(e.target.value);
        }}
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setEditing(false);
        }}
      >
        {stages.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    );
  }

  return (
    <>
      <button
        type="button"
        className={`cell-inline ${className}`}
        title={t('common.edit')}
        onClick={() => setEditing(true)}
      >
        {current?.name ?? '—'}
      </button>
      {error && (
        <span className="ui-error cell-inline-error" role="alert" data-testid="inline-stage-error">
          {error}
        </span>
      )}
      {dialog}
      {approval && <ApprovalDialog dealId={dealId} info={approval} onClose={() => setApproval(null)} />}
    </>
  );
}
