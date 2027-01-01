'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import LocalDate from '@/components/ui/LocalDate';
import EditColumns, { useTableColumns, type ColumnDef } from './EditColumns';
import ExportViewButton from './ExportViewButton';
import PrivateRecord from './PrivateRecord';
import { TicketNameLink } from './TicketsPreview';
import type { CustomCell, CustomColumn } from './customFieldViews';
import { RecordSelectionProvider, SelectAllHead, SelectableRow } from './RecordSelection';
import TicketSlaStatus from './TicketSlaStatus';
import type { SlaGoalState } from '@/lib/crm-ticket-sla-shared';

/** Un asociado del ticket: con link, o "Registro privado" si quien mira no lo ve. */
export type TicketRef = { href: string; label: string } | { private: true } | null;

export interface TicketTableRow {
  id: string;
  name: string;
  /** La empresa debajo del nombre cuando la fila muestra el contacto. */
  sub?: string;
  pipelineName: string;
  stageName: string;
  stageKind: string;
  priority: string;
  priorityLabel: string;
  /** El contacto, o la empresa si no tiene contacto (la columna de siempre). */
  who: TicketRef;
  company: TicketRef;
  deal: TicketRef;
  source: string;
  owner: string;
  lastActivity: string | null;
  created: string;
  closed: string | null;
  /** La meta de SLA que más urge (vencida o por vencer primero), con su texto; null sin SLA. */
  sla?: { state: SlaGoalState; label: string } | null;
  custom: Record<string, CustomCell>;
}

interface Props {
  rows: TicketTableRow[];
  locale: string;
  /** Propiedades propias que la persona ve (las ocultas no tienen columna). */
  customColumns: CustomColumn[];
  /** Columnas de la vista activa o de la URL (`cols`, `freeze`). */
  viewCols?: string;
  viewFreeze?: boolean;
  /** "Exportar la vista" (admins o el permiso de exportar del CRM): el archivo sale con estas columnas. */
  canExport?: boolean;
  /** Listas estáticas de tickets que la persona ve: con alguna, las filas se eligen para Agregar a lista. */
  lists?: Array<{ id: string; name: string }>;
  /** Cuántos tickets muestra la tabla en todas sus páginas ("Elegir los N de esta vista"). */
  total?: number;
}

/**
 * Tabla de tickets con columnas elegibles, como el índice de HubSpot: el
 * nombre siempre primero; el resto se elige, se ordena y la vista guardada lo
 * recuerda (useTableColumns, igual que Reuniones). Las filas se eligen con una
 * casilla para agregarlas a una lista estática.
 */
export default function TicketsTable({ rows, locale, customColumns, viewCols, viewFreeze, canExport, lists = [], total }: Props) {
  const t = useTranslations('crm');
  const columnDefs: ColumnDef[] = [
    { id: 'name', label: t('tickets.columns.name') },
    { id: 'pipeline', label: t('tickets.columns.pipeline'), defaultVisible: false },
    { id: 'stage', label: t('tickets.columns.stage') },
    { id: 'priority', label: t('tickets.columns.priority') },
    { id: 'contact', label: t('tickets.columns.contact') },
    { id: 'company', label: t('tickets.form.company'), defaultVisible: false },
    { id: 'deal', label: t('tickets.form.deal'), defaultVisible: false },
    { id: 'source', label: t('tickets.form.source'), defaultVisible: false },
    { id: 'owner', label: t('tickets.columns.owner') },
    { id: 'lastActivity', label: t('tickets.columns.lastActivity') },
    { id: 'created', label: t('tickets.columns.created') },
    { id: 'closed', label: t('tickets.columns.closed'), defaultVisible: false },
    { id: 'sla', label: t('ticketSla.column'), defaultVisible: false },
    ...customColumns.map((c) => ({ id: c.id, label: c.label, defaultVisible: false })),
  ];
  const cols = useTableColumns({ entity: 'tickets', columns: columnDefs, storageKey: 'zs-tickets-columns', first: 'name', viewCols, viewFreeze });
  const labels = new Map(columnDefs.map((c) => [c.id, c.label]));
  const numeric = new Set(['lastActivity', 'created', 'closed', ...customColumns.filter((c) => c.numeric).map((c) => c.id)]);
  const empty = <span className="cell-empty">—</span>;

  const ref = (r: TicketRef) => {
    if (!r) return empty;
    if ('private' in r) return <PrivateRecord label={t('common.privateRecord')} />;
    return (
      <Link href={r.href} className="lead-ref">
        {r.label}
      </Link>
    );
  };
  const date = (v: string | null) => (v ? <LocalDate value={v} locale={locale} kind="date" /> : empty);

  function body(id: string, r: TicketTableRow): ReactNode {
    switch (id) {
      case 'name':
        return (
          <>
            <TicketNameLink id={r.id} name={r.name} />
            {r.sub && <span className="muted cell-sub">{r.sub}</span>}
          </>
        );
      case 'stage':
        return (
          <span className={`badge ticket-kind-${r.stageKind || 'open'}`} data-testid="ticket-stage-badge">
            {r.stageName || '—'}
          </span>
        );
      case 'pipeline':
        return r.pipelineName || empty;
      case 'priority':
        return r.priority ? (
          <span className={`ticket-priority priority-${r.priority}`} data-testid="ticket-priority">
            {r.priorityLabel}
          </span>
        ) : (
          empty
        );
      case 'contact':
        return ref(r.who);
      case 'company':
        return ref(r.company);
      case 'deal':
        return ref(r.deal);
      case 'source':
        return r.source || empty;
      case 'owner':
        return r.owner || empty;
      case 'lastActivity':
        return date(r.lastActivity);
      case 'created':
        return date(r.created);
      case 'closed':
        return date(r.closed);
      case 'sla':
        return r.sla ? (
          <span data-testid="ticket-row-sla" data-sla={r.sla.state.status}>
            <TicketSlaStatus state={r.sla.state} locale={locale} label={r.sla.label} dueLabel={t('ticketSla.due')} />
          </span>
        ) : (
          empty
        );
      default: {
        const cell = r.custom[id];
        if (!cell?.text) return empty;
        return cell.href ? (
          <a href={cell.href} className="lead-ref" target="_blank" rel="noreferrer">
            {cell.text}
          </a>
        ) : (
          cell.text
        );
      }
    }
  }

  return (
    <RecordSelectionProvider entity="tickets" rowIds={rows.map((r) => r.id)} lists={lists} total={total}>
      <div className="tickets-table-tools">
        <EditColumns columns={columnDefs} first="name" order={cols.order} freeze={cols.freeze} onApply={cols.apply} onReset={cols.reset} />
        {canExport && <ExportViewButton entity="tickets" columns={cols.order} />}
      </div>
      <div className="table-wrap table-stack">
        <table className={`table crm-table${cols.freeze ? ' is-frozen' : ''}`} data-testid="tickets-table">
          <caption className="sr-only">{t('tickets.title')}</caption>
          <thead>
            <tr>
              <SelectAllHead />
              {cols.order.map((id) => (
                <th key={id} scope="col" className={numeric.has(id) ? 'num cell-date' : undefined} data-col={id}>
                  {labels.get(id)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <SelectableRow key={r.id} id={r.id} label={r.name} testId="ticket-row">
                {cols.order.map((id) => (
                  <td
                    key={id}
                    className={[id === 'name' ? '' : 'muted', numeric.has(id) ? 'num cell-date' : ''].filter(Boolean).join(' ') || undefined}
                    data-label={id === 'name' ? undefined : labels.get(id)}
                    data-col={id}
                  >
                    {body(id, r)}
                  </td>
                ))}
              </SelectableRow>
            ))}
          </tbody>
        </table>
      </div>
    </RecordSelectionProvider>
  );
}
