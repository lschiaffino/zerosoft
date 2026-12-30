'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { useTicketPreview } from './TicketsPreview';
import { ownerInitials } from './DealCardFields';
import { useCrmLive } from './useCrmLive';
import { BoardUndoToast, useBoardUndo, type BoardUndo } from './BoardUndoToast';
import { restoreBoardItem, undoableBoardMove } from '@/lib/crm-board-undo';

export interface BoardTicket {
  id: string;
  name: string;
  /** Orden guardado en la columna (crm_tickets.position): "Deshacer" lo repone. */
  position: number;
  priority: string;
  /** Contacto o empresa (o "Registro privado"), ya resuelto. */
  who: string;
  owner: string;
}

export interface TicketBoardColumn {
  id: string;
  name: string;
  kind: 'open' | 'closed';
  count: number;
  tickets: BoardTicket[];
}

/**
 * Tablero de tickets por etapa, como el de leads: arrastrar una tarjeta a
 * otra columna cambia la etapa (la columna entera es zona de soltar); con
 * teclado o en el teléfono, el select "Mover a" de cada tarjeta hace lo mismo.
 * Entre dos etapas abiertas, un toast "Deshacer" (o ⌘Z) la vuelve a su lugar.
 */
export default function TicketsBoard({ columns: initial }: { columns: TicketBoardColumn[] }) {
  const t = useTranslations('crm');
  const openPreview = useTicketPreview();
  const router = useRouter();
  const [columns, setColumns] = useState(initial);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setColumns(initial), [initial]);

  // En vivo: un compañero movió o cambió un ticket que esta persona ve. Mientras arrastra, se espera.
  const ticketIds = useMemo(() => initial.flatMap((c) => c.tickets.map((x) => x.id)), [initial]);
  useCrmLive({ list: 'tickets', ids: ticketIds }, undefined, { enabled: !dragId });

  const { undo, setUndo } = useBoardUndo(runUndo);

  /** `back`: el "Deshacer" de un movimiento; la tarjeta vuelve a esa posición y no se ofrece deshacer de nuevo. */
  async function move(ticketId: string, stageId: string, back?: { index: number; position: number }): Promise<void> {
    const from = columns.find((c) => c.tickets.some((x) => x.id === ticketId));
    const to = columns.find((c) => c.id === stageId);
    // Al deshacer, la pantalla puede ir atrasada (un refresh anterior que llegó tarde): la etapa y la posición se
    // guardan igual, sin el movimiento optimista.
    if (!to || (!back && (!from || from.id === stageId))) return;
    const ticket = from?.tickets.find((x) => x.id === ticketId);
    const fromIndex = from && ticket ? from.tickets.indexOf(ticket) : 0;
    const prev = columns;
    setUndo(null);
    // Optimista: la tarjeta pasa arriba de la columna nueva (al deshacer, a donde estaba).
    if (from && from.id !== stageId) {
      setColumns((cols) =>
        restoreBoardItem(cols, (c) => c.tickets, (c, tickets, delta) => ({ ...c, tickets, count: c.count + delta }), ticketId, stageId, back?.index ?? 0, back ? { position: back.position } : undefined),
      );
    }
    setError(null);
    const res = await fetch(`/api/crm/tickets/${ticketId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(back ? { stageId, position: back.position } : { stageId }),
    }).catch(() => null);
    if (!res?.ok) {
      setColumns(prev);
      // Sin permiso para editar ese ticket (Ajustes del CRM › Acceso) lo dice; lo demás, el error genérico.
      const code = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined;
      setError(code === 'edit_not_allowed' ? t('errors.edit_not_allowed') : t('errors.generic'));
      return;
    }
    if (!back && from && ticket && undoableBoardMove(from.kind, to.kind)) {
      setUndo({
        itemId: ticketId,
        label: t('deals.keyboard.moved', { deal: ticket.name, stage: to.name }),
        fromStageId: from.id,
        fromIndex,
        fromPosition: ticket.position,
        at: Date.now(),
      });
    }
    router.refresh();
  }

  function runUndo(u: BoardUndo) {
    setUndo(null);
    void move(u.itemId, u.fromStageId, { index: u.fromIndex, position: u.fromPosition });
  }

  return (
    <>
      <p className="ui-help leads-hint leads-hint-drag">{t('tickets.dragHint')}</p>
      <p className="ui-help leads-hint leads-hint-touch">{t('tickets.touchHint')}</p>
      {error && (
        <p className="ui-error" role="alert" data-testid="tickets-board-error">
          {error}
        </p>
      )}
      <div className="kb-board" data-testid="tickets-board">
        {columns.map((col) => (
          <div
            role="group"
            key={col.id}
            className={`kb-col lead-col ticket-col kind-${col.kind}`}
            aria-label={col.name}
            data-stage={col.id}
            data-kind={col.kind}
            data-testid="tickets-board-col"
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
              if (id) void move(id, col.id);
            }}
          >
            <header className="kb-col-head">
              <h2 className="kb-col-name">{col.name}</h2>
              <span className="kb-col-stats" data-testid="tickets-board-count">
                {col.count}
              </span>
            </header>
            {col.tickets.length === 0 ? (
              <p className={`muted kb-empty kb-cards${overId === col.id ? ' drop-target' : ''}`}>{t('tickets.boardEmpty')}</p>
            ) : (
              <ul className={`kb-cards${overId === col.id ? ' drop-target' : ''}`} role="list">
                {col.tickets.map((x) => (
                  <li
                    key={x.id}
                    className={`kb-card${dragId === x.id ? ' dragging' : ''}`}
                    draggable
                    onDragStart={(e) => {
                      setDragId(x.id);
                      e.dataTransfer.setData('text/plain', x.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setOverId(null);
                    }}
                    data-testid="ticket-card"
                    onClick={(e) => {
                      // El select "Mover a" y los links de la tarjeta hacen lo suyo.
                      if (!openPreview || dragId || (e.target as HTMLElement).closest('a, select, button')) return;
                      openPreview(x.id);
                    }}
                  >
                    <Link href={`/app/crm/tickets/${x.id}`} className="kb-card-name" data-testid="ticket-card-name" onClick={(e) => e.stopPropagation()}>
                      {x.name}
                    </Link>
                    {x.who && <span className="kb-card-meta">{x.who}</span>}
                    {x.priority && (
                      <dl className="kb-card-props">
                        <div className="kb-card-prop">
                          <dt>{t('tickets.form.priority')}</dt>
                          <dd data-testid="ticket-card-priority">{t(`tickets.priority.${x.priority}` as 'tickets.priority.low')}</dd>
                        </div>
                      </dl>
                    )}
                    <span className="kb-card-foot">
                      <select
                        className="filter-select kb-move"
                        aria-label={`${t('tickets.moveTo')}: ${x.name}`}
                        value={col.id}
                        onChange={(e) => void move(x.id, e.target.value)}
                        data-testid="ticket-card-move"
                      >
                        {columns.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      {x.owner && (
                        <span className="kb-card-owner" title={t('deals.cardOwner', { name: x.owner })} role="img" aria-label={t('deals.cardOwner', { name: x.owner })}>
                          {ownerInitials(x.owner)}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      <BoardUndoToast undo={undo} onUndo={runUndo} onDismiss={() => setUndo(null)} />
    </>
  );
}
