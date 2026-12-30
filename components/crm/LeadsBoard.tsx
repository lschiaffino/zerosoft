'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { useCrmLive } from './useCrmLive';
import LeadCardFields, { type CardLead } from './LeadCardFields';
import type { CardCustomDef } from './DealCardFields';
import { DEFAULT_LEAD_CARD_PROPERTIES } from '@/lib/crm-layouts-shared';
import { RULE_ERRORS } from '@/lib/crm-pipeline-rules';
import { useLeadPreview } from './LeadsPreview';
import QuickModal from '@/components/app/QuickModal';
import { BoardUndoToast, useBoardUndo, type BoardUndo } from './BoardUndoToast';
import { restoreBoardItem, undoableBoardMove } from '@/lib/crm-board-undo';

export interface BoardLead extends CardLead {
  id: string;
  name: string;
  /** Orden guardado en la columna (crm_leads.position): "Deshacer" lo repone. */
  position: number;
  converted: boolean;
}

export interface BoardColumn {
  id: string;
  name: string;
  kind: 'open' | 'qualified' | 'disqualified';
  count: number;
  leads: BoardLead[];
}

/**
 * Board de leads por etapa. Arrastrar una card a otra columna cambia la
 * etapa (la columna entera es zona de soltar); con teclado, el select
 * "Mover a" de cada card hace lo mismo. Llevarla a una etapa de descalificado
 * pide el motivo antes (como el botón Descalificar y como HubSpot); cancelar
 * deja la card donde estaba. Entre dos etapas abiertas, un toast "Deshacer"
 * (o ⌘Z) la vuelve a su lugar, como en el board de deals.
 */
export default function LeadsBoard({
  columns: initial,
  cardKeys = DEFAULT_LEAD_CARD_PROPERTIES,
  cardCustomDefs = [],
  locale,
  timeZone,
}: {
  columns: BoardColumn[];
  /** Propiedades de la tarjeta (Ajustes › Ventas › Tarjetas del board), ya sin las ocultas para quien mira. */
  cardKeys?: readonly string[];
  cardCustomDefs?: readonly CardCustomDef[];
  locale: string;
  /** Zona de quien mira, para las fechas con hora de las tarjetas. */
  timeZone?: string;
}) {
  const t = useTranslations('crm');
  const openPreview = useLeadPreview();
  const router = useRouter();
  const [columns, setColumns] = useState(initial);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Card que se está por descalificar: espera el motivo del diálogo. */
  const [disqualify, setDisqualify] = useState<{ leadId: string; stageId: string } | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const { undo, setUndo } = useBoardUndo(runUndo);

  useEffect(() => setColumns(initial), [initial]);

  // En vivo: un compañero movió o cambió un lead que esta persona ve. Mientras arrastra, se espera.
  const leadIds = useMemo(() => initial.flatMap((c) => c.leads.map((l) => l.id)), [initial]);
  useCrmLive({ list: 'leads', ids: leadIds }, undefined, { enabled: !dragId });

  /** Mover desde la card: a descalificado primero pide el motivo. */
  function requestMove(leadId: string, stageId: string) {
    const from = columns.find((c) => c.leads.some((l) => l.id === leadId));
    const to = columns.find((c) => c.id === stageId);
    if (!from || !to || from.id === stageId) return;
    if (to.kind === 'disqualified' && from.kind !== 'disqualified') {
      setReason('');
      setError(null);
      setDisqualify({ leadId, stageId });
      return;
    }
    void move(leadId, stageId);
  }

  async function confirmDisqualify() {
    if (!disqualify || busy) return;
    setBusy(true);
    const ok = await move(disqualify.leadId, disqualify.stageId, reason.trim());
    setBusy(false);
    if (ok) setDisqualify(null);
  }

  /**
   * `reason`: motivo al descalificar. Al salir de descalificado se borra, como al reabrir.
   * `back`: el "Deshacer" de un movimiento; la card vuelve a esa posición y no se ofrece deshacer de nuevo.
   */
  async function move(leadId: string, stageId: string, reason?: string, back?: { index: number; position: number }): Promise<boolean> {
    const from = columns.find((c) => c.leads.some((l) => l.id === leadId));
    const to = columns.find((c) => c.id === stageId);
    // Al deshacer, la pantalla puede ir atrasada (un refresh anterior que llegó tarde): la etapa y la posición se
    // guardan igual, sin el movimiento optimista.
    if (!to || (!back && (!from || from.id === stageId))) return false;
    const lead = from?.leads.find((l) => l.id === leadId);
    const fromIndex = from && lead ? from.leads.indexOf(lead) : 0;
    const prev = columns;
    setUndo(null);
    // Optimista: la card pasa arriba de la columna nueva (al deshacer, a donde estaba).
    if (from && from.id !== stageId) {
      setColumns((cols) =>
        restoreBoardItem(cols, (c) => c.leads, (c, leads, delta) => ({ ...c, leads, count: c.count + delta }), leadId, stageId, back?.index ?? 0, back ? { position: back.position } : undefined),
      );
    }
    setError(null);
    const body: { stageId: string; disqualifyReason?: string; position?: number } = { stageId };
    if (to.kind === 'disqualified' && reason !== undefined) body.disqualifyReason = reason;
    else if (from?.kind === 'disqualified' && to.kind !== 'disqualified') body.disqualifyReason = '';
    if (back) body.position = back.position;
    const res = await fetch(`/api/crm/leads/${leadId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (!res?.ok) {
      setColumns(prev);
      // Reglas del pipeline de leads (no saltear, no volver atrás, quién edita): su texto en crm.errors.
      const code = ((await res?.json().catch(() => null)) as { error?: string } | null)?.error;
      setError(code && RULE_ERRORS.has(code) ? t(`errors.${code}` as 'errors.generic') : t('errors.generic'));
      return false;
    }
    if (!back && from && lead && undoableBoardMove(from.kind, to.kind)) {
      setUndo({
        itemId: leadId,
        label: t('deals.keyboard.moved', { deal: lead.name, stage: to.name }),
        fromStageId: from.id,
        fromIndex,
        fromPosition: lead.position,
        at: Date.now(),
      });
    }
    router.refresh();
    return true;
  }

  function runUndo(u: BoardUndo) {
    setUndo(null);
    void move(u.itemId, u.fromStageId, undefined, { index: u.fromIndex, position: u.fromPosition });
  }

  return (
    <>
      {/* En táctil o angosto no se arrastra entre columnas: la ayuda nombra el select "Mover a" de la card. */}
      <p className="ui-help leads-hint leads-hint-drag" data-testid="leads-board-hint-drag">
        {t('leads.dragHint')}
      </p>
      <p className="ui-help leads-hint leads-hint-touch" data-testid="leads-board-hint-touch">
        {t('leads.touchHint')}
      </p>
      {error && (
        <p className="ui-error" role="alert" data-testid="leads-board-error">
          {error}
        </p>
      )}
      <div className="kb-board" data-testid="leads-board">
        {columns.map((col) => (
          <div
            role="group"
            key={col.id}
            className={`kb-col lead-col kind-${col.kind}`}
            aria-label={col.name}
            data-stage={col.id}
            data-kind={col.kind}
            data-testid="leads-board-col"
            onDragOver={(e) => {
              if (!dragId) return;
              e.preventDefault();
              setOverId(col.id);
            }}
            onDragLeave={() => setOverId((v) => (v === col.id ? null : v))}
            onDrop={(e) => {
              e.preventDefault();
              const id = dragId ?? e.dataTransfer.getData('text/plain');
              setDragId(null);
              setOverId(null);
              if (id) requestMove(id, col.id);
            }}
          >
            <header className="kb-col-head">
              <h2 className="kb-col-name">{col.name}</h2>
              <span className="kb-col-stats">{col.count}</span>
            </header>
            {col.leads.length === 0 ? (
              <p className={`muted kb-empty kb-cards${overId === col.id ? ' drop-target' : ''}`}>{t('leads.boardEmpty')}</p>
            ) : (
              <ul className={`kb-cards${overId === col.id ? ' drop-target' : ''}`} role="list">
                {col.leads.map((l) => (
                  <li
                    key={l.id}
                    className={`kb-card${dragId === l.id ? ' dragging' : ''}`}
                    draggable
                    onDragStart={(e) => {
                      setDragId(l.id);
                      e.dataTransfer.setData('text/plain', l.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setOverId(null);
                    }}
                    data-testid="lead-card"
                    onClick={(e) => {
                      // El select "Mover a" y los links de la card hacen lo suyo.
                      if (!openPreview || dragId || (e.target as HTMLElement).closest('a, select, button')) return;
                      openPreview(l.id);
                    }}
                  >
                    {/* Como el board de deals: el nombre va a la ficha y un clic en el resto de la card abre la vista previa. */}
                    <Link href={`/app/crm/leads/${l.id}`} className="kb-card-name" data-testid="lead-card-name" onClick={(e) => e.stopPropagation()}>
                      {l.name}
                    </Link>
                    <LeadCardFields
                      lead={l}
                      keys={cardKeys}
                      customDefs={cardCustomDefs}
                      locale={locale}
                      timeZone={timeZone}
                      footExtra={
                        <select
                          className="filter-select kb-move"
                          aria-label={`${t('leads.moveTo')}: ${l.name}`}
                          value={col.id}
                          onChange={(e) => requestMove(l.id, e.target.value)}
                        >
                          {columns.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      <BoardUndoToast undo={undo} onUndo={runUndo} onDismiss={() => setUndo(null)} />
      <QuickModal
        open={disqualify !== null}
        onClose={() => setDisqualify(null)}
        title={t('leads.disqualify.title')}
        centered
        onSubmit={confirmDisqualify}
        submitLabel={t('leads.disqualify.submit')}
        cancelLabel={t('common.cancel')}
        busy={busy}
        error={disqualify ? error : null}
      >
        <label className="qm-field">
          <span>{t('leads.disqualify.reason')}</span>
          <input data-autofocus data-testid="leads-board-disqualify-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        </label>
      </QuickModal>
    </>
  );
}
