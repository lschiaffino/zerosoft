'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import QuickModal from '@/components/app/QuickModal';
import { creatableStages } from './formPayload';
import { RULE_ERRORS } from '@/lib/crm-pipeline-rules';

interface Stage {
  id: string;
  name: string;
  /** Leads: open, qualified o disqualified; tickets: open o closed. */
  kind: string;
}

interface Pipeline {
  id: string;
  name: string;
  stages: Array<{ id: string; name: string; is_won: number; is_lost: number }>;
  /** "Crear solo en estas etapas" del pipeline para quien mira (null: en cualquiera). */
  createStageIds?: string[] | null;
}

/** PATCH del lead: null si salió bien; si no, el código de error (o 'generic'). */
async function patchLead(id: string, body: Record<string, unknown>, base = '/api/crm/leads'): Promise<string | null> {
  const res = await fetch(`${base}/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (res?.ok) return null;
  return ((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? 'generic';
}

/** Texto de un error del lead: las reglas del pipeline de leads tienen el suyo en crm.errors. */
function useLeadError() {
  const t = useTranslations('crm');
  return (code: string) => (RULE_ERRORS.has(code) ? t(`errors.${code}` as 'errors.generic') : t('errors.generic'));
}

/**
 * Camino de etapas del lead (como el de HubSpot): un clic mueve el lead a esa
 * etapa. Con reglas del pipeline de leads (personas sin rol de admin):
 * `allowed` son las etapas a las que puede ir (las otras quedan atenuadas) y
 * `locked` dice que la persona no edita leads en la etapa actual.
 */
export function LeadStagePath({
  leadId,
  stages,
  current,
  allowed = null,
  locked = false,
  endpoint = '/api/crm/leads',
  label,
}: {
  leadId: string;
  stages: Stage[];
  current: string;
  allowed?: string[] | null;
  locked?: boolean;
  /** Ruta del registro (los tickets usan /api/crm/tickets). */
  endpoint?: string;
  /** Nombre accesible del camino (por defecto, el de leads). */
  label?: string;
}) {
  const t = useTranslations('crm');
  const errorText = useLeadError();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="lead-path-wrap">
      <ol className="lead-path" aria-label={label ?? t('leads.stagePath')}>
        {stages.map((s) => {
          const blocked = s.id !== current && (locked || (allowed !== null && !allowed.includes(s.id)));
          return (
            <li key={s.id}>
              <button
                type="button"
                className={`lead-path-step kind-${s.kind}${s.id === current ? ' current' : ''}`}
                aria-current={s.id === current ? 'step' : undefined}
                disabled={busy !== null || s.id === current || blocked}
                title={blocked && !locked ? t('pipelineRules.notAllowed') : undefined}
                data-testid="lead-path-step"
                data-stage-id={s.id}
                onClick={async () => {
                  setBusy(s.id);
                  setError(null);
                  const code = await patchLead(leadId, { stageId: s.id }, endpoint);
                  setBusy(null);
                  if (!code) router.refresh();
                  else setError(errorText(code));
                }}
              >
                {s.name}
              </button>
            </li>
          );
        })}
      </ol>
      {locked && (
        <p className="ui-help" data-testid="lead-stage-locked">
          {t('errors.lead_stage_locked')}
        </p>
      )}
      {error && (
        <p className="ui-error" role="alert" data-testid="lead-path-error">
          {error}
        </p>
      )}
    </div>
  );
}

interface LeadActionsProps {
  leadId: string;
  leadName: string;
  dealId: string | null;
  /** Ya se convirtió en un deal que la persona no ve: no hay acciones. */
  dealPrivate?: boolean;
  stageKind: 'open' | 'qualified' | 'disqualified';
  disqualifiedStageId: string | null;
  firstOpenStageId: string | null;
  pipelines: Pipeline[];
  currency: string;
  /** Después de descalificar o reabrir (la vista previa vuelve a leer el lead). */
  onChanged?: () => void;
}

/** Convertir en deal, descalificar (con motivo) y reabrir. */
export default function LeadActions({
  leadId,
  leadName,
  dealId,
  dealPrivate,
  stageKind,
  disqualifiedStageId,
  firstOpenStageId,
  pipelines,
  currency,
  onChanged,
}: LeadActionsProps) {
  const t = useTranslations('crm');
  const errorText = useLeadError();
  const router = useRouter();
  const [dialog, setDialog] = useState<'convert' | 'disqualify' | null>(null);
  const [pipelineId, setPipelineId] = useState(pipelines[0]?.id ?? '');
  const pipeline = pipelines.find((p) => p.id === pipelineId);
  // Las abiertas donde el pipeline deja crear deals (lib/crm-pipeline-rules.ts).
  const openStages = creatableStages(pipeline);
  const [stageId, setStageId] = useState(openStages[0]?.id ?? '');
  const [dealName, setDealName] = useState(leadName);
  const [amount, setAmount] = useState('');
  const [closeDate, setCloseDate] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function close() {
    setDialog(null);
    setError(null);
  }

  async function convert() {
    if (!pipelineId || busy) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/crm/leads/${leadId}/convert`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        pipelineId,
        stageId: stageId || undefined,
        dealName: dealName.trim() || undefined,
        amount: amount ? Number(amount) : undefined,
        currency,
        closeDate: closeDate || null,
      }),
    }).catch(() => null);
    setBusy(false);
    if (res?.status === 201) {
      const { dealId: created } = (await res.json()) as { dealId: string };
      close();
      router.push(`/app/crm/deals/${created}`);
      router.refresh();
      return;
    }
    const code = res ? ((await res.json().catch(() => null)) as { error?: string } | null)?.error : null;
    setError(code && t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic'));
  }

  async function disqualify() {
    if (!disqualifiedStageId || busy) return;
    setBusy(true);
    const code = await patchLead(leadId, { stageId: disqualifiedStageId, disqualifyReason: reason.trim() });
    setBusy(false);
    if (!code) {
      close();
      onChanged?.();
      router.refresh();
    } else setError(errorText(code));
  }

  async function reopen() {
    if (!firstOpenStageId) return;
    const code = await patchLead(leadId, { stageId: firstOpenStageId, disqualifyReason: '' });
    if (!code) {
      setError(null);
      onChanged?.();
      router.refresh();
    } else setError(errorText(code));
  }

  if (dealPrivate) return null;
  if (dealId) {
    return (
      <Link href={`/app/crm/deals/${dealId}`} className="btn btn-secondary btn-sm" data-testid="lead-view-deal">
        {t('leads.convert.viewDeal')}
      </Link>
    );
  }

  return (
    <>
      {stageKind === 'disqualified' ? (
        firstOpenStageId && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={reopen} data-testid="lead-reopen">
            {t('leads.reopen')}
          </button>
        )
      ) : (
        disqualifiedStageId && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDialog('disqualify')} data-testid="lead-disqualify">
            {t('leads.disqualify.cta')}
          </button>
        )
      )}
      {/* Un lead descalificado se reabre antes de convertirlo en deal. */}
      {stageKind !== 'disqualified' && (
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setDialog('convert')} data-testid="lead-convert">
          {t('leads.convert.cta')}
        </button>
      )}
      {error && !dialog && (
        <p className="ui-error" role="alert" data-testid="lead-actions-error">
          {error}
        </p>
      )}

      <QuickModal
        open={dialog === 'convert'}
        onClose={close}
        title={t('leads.convert.title')}
        centered
        onSubmit={convert}
        submitLabel={busy ? t('leads.convert.busy') : t('leads.convert.submit')}
        cancelLabel={t('common.cancel')}
        submitDisabled={!pipelineId}
        busy={busy}
        error={error}
      >
        {pipelines.length === 0 ? (
          // Sin pipelines no hay a dónde convertir: en vez de selects vacíos, el camino para crear uno.
          <div className="lead-convert-empty" data-testid="lead-convert-no-pipeline">
            <p className="ui-help">{t('leads.convert.noPipeline')}</p>
            <Link href="/app/crm/settings" className="btn btn-secondary btn-sm" data-testid="lead-convert-create-pipeline">
              {t('record.empty.noPipelineCta')}
            </Link>
          </div>
        ) : (
          <>
            <label className="qm-field">
              <span>{t('leads.convert.dealName')}</span>
              <input data-autofocus value={dealName} onChange={(e) => setDealName(e.target.value)} maxLength={500} />
            </label>
            <div className="qm-row">
              <label className="qm-field">
                <span>{t('leads.convert.pipeline')}</span>
                <select
                  value={pipelineId}
                  onChange={(e) => {
                    setPipelineId(e.target.value);
                    const p = pipelines.find((x) => x.id === e.target.value);
                    setStageId(creatableStages(p)[0]?.id ?? '');
                  }}
                >
                  {pipelines.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="qm-field">
                <span>{t('leads.convert.stage')}</span>
                <select value={stageId} onChange={(e) => setStageId(e.target.value)}>
                  {openStages.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="qm-row">
              <label className="qm-field">
                <span>
                  {t('leads.convert.amount')} ({currency})
                </span>
                <input type="number" min={0} step="any" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </label>
              <label className="qm-field">
                <span>{t('leads.convert.closeDate')}</span>
                <input type="date" value={closeDate} onChange={(e) => setCloseDate(e.target.value)} />
              </label>
            </div>
          </>
        )}
      </QuickModal>

      <QuickModal
        open={dialog === 'disqualify'}
        onClose={close}
        title={t('leads.disqualify.title')}
        centered
        onSubmit={disqualify}
        submitLabel={t('leads.disqualify.submit')}
        cancelLabel={t('common.cancel')}
        busy={busy}
        error={error}
      >
        <label className="qm-field">
          <span>{t('leads.disqualify.reason')}</span>
          <input data-autofocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        </label>
      </QuickModal>
    </>
  );
}
