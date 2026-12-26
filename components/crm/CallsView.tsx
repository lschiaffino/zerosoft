'use client';

import { Fragment, useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import { Link, useRouter } from '@/i18n/navigation';
import { announceQueued, isQueuedResponse } from '@/lib/offline-queue';
import { isDefaultOutcome } from '@/lib/crm-calls';
import EditColumns, { useTableColumns, type ColumnDef } from './EditColumns';
import BulkEditControls, { type BulkEditField } from './BulkEditControls';
import ExportViewButton from './ExportViewButton';
import CrmIcon from './CrmIcon';
import {
  CALL_CHANNEL_FILTERS,
  CALL_DIRECTIONS,
  CALL_RANGES,
  callQuery,
  type CallDirection,
  type CallFilter,
  type CallSort,
} from '@/lib/crm-calls-index-shared';

export interface CallRow {
  id: string;
  subject: string;
  /** De un chat de Lines que quien mira no ve: `subject` es el marcador. */
  chatPrivate?: boolean;
  /** Fecha y hora, ya formateadas en la zona de quien mira. */
  start: string;
  durationMin?: number;
  direction: CallDirection | '';
  /** Canal del filtro al que pertenece ('phone' para teléfono y navegador). */
  channel: string;
  outcome: string;
  /** Resultados que se pueden elegir para esta llamada (los de su canal), en orden. */
  outcomes: string[];
  /** Registro principal (contacto, si no empresa, si no deal). */
  record: { href: string; name: string } | null;
  recordExtra?: string;
  companyName?: string;
  dealName?: string;
  created?: string;
  ownerName: string;
  /** Llamada desde el navegador con grabación: el audio (por el server, con la visibilidad del CRM). */
  recordingUrl?: string;
}

type Option = { value: string; label: string };

interface CallsViewProps {
  title: string;
  filter: CallFilter;
  rows: CallRow[];
  members: Option[];
  /** Resultados del filtro (los del canal elegido; con todos los canales, la unión). */
  outcomes: string[];
  pager?: ReactNode;
  /** Pestañas de vistas (ViewTabs). */
  tabs?: ReactNode;
  /** Params a conservar en los links: la vista activa y "la URL manda". */
  keep?: Record<string, string>;
  /** Estado de la vista activa: sus columnas (`cols`, `freeze`). */
  state?: Record<string, string>;
  /** Exportar la vista y las elegidas (admins o el permiso de exportar del CRM). */
  canExport?: boolean;
  /** `?call=<id>` (Cmd+K): la lista muestra solo esa llamada (`found`: si quien mira la ve). */
  focus?: { found: boolean };
}

const PATH = '/app/crm/calls';

/** Id de la fila del reproductor de una llamada (aria-controls del botón). */
const playerId = (id: string) => `call-player-${id}`;

/**
 * Llamadas como el índice de llamadas de HubSpot: las del equipo (las que
 * quien mira puede ver) en una tabla con pestañas de vistas, filtros por
 * fecha, responsable, resultado, dirección y canal, búsqueda, orden y
 * columnas. El resultado se cambia en la fila; el título abre el registro.
 */
export default function CallsView({ title, filter, rows, members, outcomes, pager, tabs, keep = {}, state = {}, canExport = false, focus }: CallsViewProps) {
  const t = useTranslations('crm');
  const tc = useTranslations('crm.callsIndex');
  const router = useRouter();

  const [search, setSearch] = useState(filter.q ?? '');
  useEffect(() => setSearch(filter.q ?? ''), [filter.q]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  // Resultado elegido mientras se guarda: el select lo muestra ya, sin esperar al refresh.
  const [pendingOutcome, setPendingOutcome] = useState<Record<string, string>>({});
  // Selección y acciones en masa (como Reuniones).
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // La grabación que se escucha (una por vez); la de `?call=` ya abierta.
  const [playing, setPlaying] = useState<string | null>(() => (focus && rows[0]?.recordingUrl ? rows[0].id : null));
  useEffect(() => {
    setPlaying((p) => (p && rows.some((r) => r.id === p && r.recordingUrl) ? p : null));
  }, [rows]);
  // Lo elegido que ya no está en la página (otro filtro, otra página) deja de estarlo.
  useEffect(() => {
    setSelected((prev) => {
      const next = new Set([...prev].filter((id) => rows.some((r) => r.id === id)));
      return next.size === prev.size ? prev : next;
    });
  }, [rows]);
  useEffect(() => {
    setPendingOutcome((p) => {
      const left = Object.fromEntries(Object.entries(p).filter(([id, v]) => rows.some((r) => r.id === id && r.outcome !== v)));
      return Object.keys(left).length === Object.keys(p).length ? p : left;
    });
  }, [rows]);

  const href = (extra: Partial<Record<string, string | undefined>>) => ({ pathname: PATH, query: callQuery(filter, { ...keep, ...extra }) });
  const go = (extra: Partial<Record<string, string | undefined>>) => {
    const qs = new URLSearchParams(callQuery(filter, { ...keep, ...extra })).toString();
    router.push(`${PATH}${qs ? `?${qs}` : ''}`);
  };

  // Filtros fuera de la fecha: el vacío de una pestaña de fechas sin filtros dice "no hay llamadas hoy".
  const narrowed = !!(filter.owner || filter.outcome || filter.direction || filter.q || filter.channel !== 'phone');
  const hasFilters = narrowed || filter.range !== 'all';
  const clearAll = { owner: undefined, outcome: undefined, direction: undefined, q: undefined, channel: undefined, range: undefined, page: undefined };
  const outcomeLabel = (o: string) => (isDefaultOutcome(o) ? t(`calls.outcomes.${o}`) : o);

  async function setRowOutcome(id: string, value: string) {
    setBusyId(id);
    setRowError(null);
    setPendingOutcome((p) => ({ ...p, [id]: value }));
    const url = `/api/crm/activities/${id}`;
    const res = await fetch(url, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome: value }),
    }).catch(() => null);
    setBusyId(null);
    if (isQueuedResponse(res)) announceQueued(url);
    else if (!res?.ok) {
      setRowError(t('errors.generic'));
      setPendingOutcome((p) => {
        const next = { ...p };
        delete next[id];
        return next;
      });
    }
    router.refresh();
  }

  const outcomeSelect = (row: CallRow, testId: string) => {
    const value = pendingOutcome[row.id] ?? row.outcome;
    // Un resultado que ya no está en la lista del workspace se sigue mostrando tal cual.
    const options = value && !row.outcomes.includes(value) ? [...row.outcomes, value] : row.outcomes;
    return (
      <select
        className="select mtg-outcome-select"
        value={value}
        aria-busy={busyId === row.id || undefined}
        onChange={(e) => void setRowOutcome(row.id, e.target.value)}
        aria-label={tc('outcomeLabel')}
        data-testid={testId}
      >
        <option value="">{tc('outcomeNone')}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {outcomeLabel(o)}
          </option>
        ))}
      </select>
    );
  };

  const bulkFields: BulkEditField[] = [
    { key: 'outcome', label: tc('table.outcome'), type: 'select', options: outcomes.map((o) => ({ value: o, label: outcomeLabel(o) })), nullable: true },
    { key: 'ownerId', label: tc('table.owner'), type: 'select', options: members, nullable: true },
  ];

  async function bulkDelete() {
    setBulkBusy(true);
    setBulkNotice(null);
    const res = await fetch('/api/crm/calls/bulk', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'delete', ids: [...selected] }),
    }).catch(() => null);
    setBulkBusy(false);
    setConfirmingDelete(false);
    const data = (await res?.json().catch(() => null)) as { count?: number; failed?: number } | null;
    if (!res?.ok) {
      setRowError(t('errors.generic'));
      return;
    }
    const count = data?.count ?? 0;
    const failed = data?.failed ?? 0;
    setSelected(new Set());
    setBulkNotice(failed ? t('bulkEdit.partial', { count, failed }) : t('bulkEdit.done', { count }));
    router.refresh();
  }

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const sortHead = (column: 'start' | 'subject' | 'duration', label: string, card?: string) => {
    const dir: 'ascending' | 'descending' | undefined =
      filter.sort === column ? 'ascending' : filter.sort === `-${column}` ? 'descending' : undefined;
    // La fecha y la duración empiezan de mayor a menor; el título, de la A a la Z.
    const first: CallSort = column === 'subject' ? 'subject' : (`-${column}` as CallSort);
    const flipped: CallSort = (first.startsWith('-') ? first.slice(1) : `-${first}`) as CallSort;
    const nextSort: CallSort = filter.sort === first ? flipped : first;
    return (
      <th aria-sort={dir} data-card={card}>
        <Link href={href({ sort: nextSort === '-start' ? undefined : nextSort, page: undefined })} className="th-sort" data-testid={`call-sort-${column}`}>
          {label}
          {dir && (
            <span aria-hidden className="th-sort-mark">
              {dir === 'ascending' ? '↑' : '↓'}
            </span>
          )}
        </Link>
      </th>
    );
  };

  const empty = <span className="cell-empty">—</span>;

  const playButton = (row: CallRow) => {
    if (!row.recordingUrl) return null;
    const open = playing === row.id;
    const label = open ? tc('recordingClose') : tc('recordingPlay');
    return (
      <button
        type="button"
        className="row-expand-btn call-play-btn"
        aria-expanded={open}
        aria-controls={open ? playerId(row.id) : undefined}
        aria-label={label}
        title={label}
        onClick={() => setPlaying(open ? null : row.id)}
        onKeyDown={(e) => {
          // Esc sobre el botón también cierra el reproductor.
          if (e.key === 'Escape' && open) {
            e.preventDefault();
            e.stopPropagation();
            setPlaying(null);
          }
        }}
        data-testid="call-play"
      >
        <CrmIcon name={open ? 'x' : 'play'} size={12} />
      </button>
    );
  };

  /** Esc dentro del reproductor lo cierra y devuelve el foco a su botón. */
  function closePlayer(e: KeyboardEvent<HTMLTableRowElement>, id: string) {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    setPlaying(null);
    document.querySelector<HTMLElement>(`tr[data-call-id="${CSS.escape(id)}"] [data-testid="call-play"]`)?.focus();
  }

  // Columnas como en HubSpot: el título siempre primero; el resto se elige, se ordena y la vista las guarda.
  const columnDefs: ColumnDef[] = [
    { id: 'subject', label: tc('table.title') },
    { id: 'start', label: tc('table.start') },
    { id: 'duration', label: tc('table.duration') },
    { id: 'direction', label: tc('table.direction') },
    { id: 'outcome', label: tc('table.outcome') },
    { id: 'record', label: tc('table.record') },
    { id: 'owner', label: tc('table.owner') },
    { id: 'channel', label: tc('table.channel'), defaultVisible: false },
    { id: 'company', label: tc('table.company'), defaultVisible: false },
    { id: 'deal', label: tc('table.deal'), defaultVisible: false },
    { id: 'created', label: tc('table.created'), defaultVisible: false },
  ];
  const cols = useTableColumns({
    entity: 'calls',
    columns: columnDefs,
    storageKey: 'zs-calls-columns',
    first: 'subject',
    viewCols: state.cols,
    viewFreeze: state.freeze === '1' ? true : undefined,
  });

  const channelLabel = (c: string) => tc(`channel.${(CALL_CHANNEL_FILTERS as readonly string[]).includes(c) ? (c as 'phone') : 'phone'}`);

  function headCell(id: string): ReactNode {
    if (id === 'subject') return sortHead('subject', tc('table.title'), 'main');
    if (id === 'start') return sortHead('start', tc('table.start'));
    if (id === 'duration') return sortHead('duration', tc('table.duration'));
    return <th>{columnDefs.find((c) => c.id === id)?.label}</th>;
  }

  function bodyCell(id: string, row: CallRow): ReactNode {
    switch (id) {
      case 'subject':
        return (
          <td data-card="main" className="mtg-cell-title">
            <span className="call-title-line">
              {playButton(row)}
              {row.record ? (
                <Link href={row.record.href} className={`mtg-title${row.chatPrivate ? ' crm-private-task' : ''}`} data-testid="call-open">
                  {row.subject || t('common.none')}
                </Link>
              ) : (
                <span className={`mtg-title${row.chatPrivate ? ' crm-private-task' : ''}`}>{row.subject || t('common.none')}</span>
              )}
            </span>
          </td>
        );
      case 'start':
        return (
          <td className="cell-date mtg-cell-start">
            <span className="mtg-start">{row.start}</span>
          </td>
        );
      case 'duration':
        return <td className="cell-date">{row.durationMin ? tc('duration', { min: row.durationMin }) : empty}</td>;
      case 'direction':
        return <td>{row.direction ? <span className="muted">{tc(`direction.${row.direction}`)}</span> : empty}</td>;
      case 'outcome':
        return (
          <td data-card="status" className="mtg-cell-outcome">
            {outcomeSelect(row, 'call-outcome')}
          </td>
        );
      case 'record':
        return (
          <td>
            {row.record ? (
              <span className="mtg-record">
                <Link href={row.record.href} className="cell-email muted">
                  {row.record.name}
                </Link>
                {row.recordExtra && !cols.visible.has('company') && !cols.visible.has('deal') && (
                  <span className="muted mtg-record-extra">{row.recordExtra}</span>
                )}
              </span>
            ) : (
              empty
            )}
          </td>
        );
      case 'owner':
        return <td>{row.ownerName ? <span className="muted">{row.ownerName}</span> : empty}</td>;
      case 'channel':
        return (
          <td>
            <span className="muted">{channelLabel(row.channel)}</span>
          </td>
        );
      case 'company':
        return <td>{row.companyName ? <span className="muted">{row.companyName}</span> : empty}</td>;
      case 'deal':
        return <td>{row.dealName ? <span className="muted">{row.dealName}</span> : empty}</td>;
      case 'created':
        return <td className="cell-date">{row.created ? <span className="muted">{row.created}</span> : empty}</td>;
      default:
        return <td>{empty}</td>;
    }
  }

  const list =
    rows.length === 0 ? (
      <EmptyState
        title={narrowed ? tc('emptyFiltered') : tc(`empty.${filter.range}`)}
        body={narrowed ? tc('emptyFilteredBody') : tc('emptyBody')}
        action={
          hasFilters ? (
            <Link href={href(clearAll)} className="btn btn-secondary" data-testid="calls-empty-clear">
              {t('common.clear')}
            </Link>
          ) : (
            <Link href="/app/crm/contacts" className="btn btn-secondary">
              {tc('goContacts')}
            </Link>
          )
        }
      />
    ) : (
      <div className="table-wrap">
        <table className={`table crm-table crm-cards mtg-table${cols.freeze ? ' is-frozen' : ''}`} data-testid="calls-table">
          <thead>
            <tr>
              <th className="cell-check" data-card="check">
                <input
                  type="checkbox"
                  className="row-check"
                  checked={allSelected}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))}
                  aria-label={t('common.all')}
                  data-testid="call-select-all"
                />
              </th>
              {cols.order.map((id) => (
                <Fragment key={id}>{headCell(id)}</Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Fragment key={row.id}>
                <tr
                  className={`mtg-row${playing === row.id ? ' is-expanded' : ''}${busyId === row.id || (bulkBusy && selected.has(row.id)) ? ' row-busy' : ''}${selected.has(row.id) ? ' is-selected' : ''}`}
                  data-testid="call-row"
                  data-call-id={row.id}
                  data-chat-private={row.chatPrivate ? 'true' : undefined}
                >
                  <td className="cell-check" data-card="check">
                    <input
                      type="checkbox"
                      className="row-check"
                      checked={selected.has(row.id)}
                      onChange={() => toggle(row.id)}
                      // Sin el título en el nombre: es texto libre.
                      aria-label={tc('selectCall')}
                      data-testid="call-select"
                    />
                  </td>
                  {cols.order.map((id) => (
                    <Fragment key={id}>{bodyCell(id, row)}</Fragment>
                  ))}
                  {!cols.visible.has('outcome') && (
                    // Teléfono: el resultado va siempre en la tarjeta, aunque la tabla no lo muestre.
                    <td data-card="status" className="mtg-cell-outcome mtg-cell-card">
                      {outcomeSelect(row, 'call-outcome-card')}
                    </td>
                  )}
                  {/* Teléfono: una línea con lo que en la tabla son columnas. */}
                  <td className="mtg-cell-card" data-card="line">
                    <span className="mtg-card-meta">
                      {[
                        row.start,
                        row.durationMin ? tc('duration', { min: row.durationMin }) : '',
                        row.direction ? tc(`direction.${row.direction}`) : '',
                        row.record?.name ?? '',
                        row.ownerName,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </td>
                </tr>
                {playing === row.id && row.recordingUrl && (
                  <tr className="row-expansion call-player-row" onKeyDown={(e) => closePlayer(e, row.id)}>
                    <td colSpan={cols.order.length + 1} className="row-expansion-cell">
                      <div className="row-exp call-player" id={playerId(row.id)} role="region" aria-label={tc('recordingRegion')} data-testid="call-player">
                        {/* Arranca al abrirse: el click en Escuchar es el gesto que lo permite. */}
                        <audio controls autoPlay preload="none" src={row.recordingUrl} data-testid="call-player-audio">
                          <track kind="captions" />
                        </audio>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    );

  return (
    <>
      <PageHeader title={title} />

      {tabs && (
        <div className="mtg-ranges" data-testid="call-views">
          {tabs}
        </div>
      )}

      <div className="task-toolbar mtg-toolbar" data-testid="call-toolbar">
        <form
          className="task-search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            go({ q: search.trim() || undefined, page: undefined });
          }}
        >
          <input
            className="input"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tc('searchPlaceholder')}
            aria-label={tc('searchPlaceholder')}
            maxLength={200}
            data-testid="call-search"
          />
        </form>
        <div className="task-filters">
          <select
            className="select filter-select"
            value={filter.range}
            onChange={(e) => go({ range: e.target.value === 'all' ? undefined : e.target.value, page: undefined })}
            aria-label={tc('filterRange')}
            data-testid="call-filter-range"
          >
            {CALL_RANGES.map((r) => (
              <option key={r} value={r}>
                {tc(`range.${r}`)}
              </option>
            ))}
          </select>
          <select
            className="select filter-select"
            value={filter.owner ?? ''}
            onChange={(e) => go({ owner: e.target.value || undefined, page: undefined })}
            aria-label={tc('filterOwner')}
            data-testid="call-filter-owner"
          >
            <option value="">{tc('filterOwner')}</option>
            <option value="me">{tc('ownerMe')}</option>
            <option value="unassigned">{tc('ownerUnassigned')}</option>
            {members.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
          <select
            className="select filter-select"
            value={filter.outcome ?? ''}
            onChange={(e) => go({ outcome: e.target.value || undefined, page: undefined })}
            aria-label={tc('filterOutcome')}
            data-testid="call-filter-outcome"
          >
            <option value="">{tc('filterOutcome')}</option>
            <option value="none">{tc('outcomeNone')}</option>
            {(filter.outcome && filter.outcome !== 'none' && !outcomes.includes(filter.outcome) ? [...outcomes, filter.outcome] : outcomes).map((o) => (
              <option key={o} value={o}>
                {outcomeLabel(o)}
              </option>
            ))}
          </select>
          <select
            className="select filter-select"
            value={filter.direction ?? ''}
            onChange={(e) => go({ direction: e.target.value || undefined, page: undefined })}
            aria-label={tc('filterDirection')}
            data-testid="call-filter-direction"
          >
            <option value="">{tc('filterDirection')}</option>
            {CALL_DIRECTIONS.map((d) => (
              <option key={d} value={d}>
                {tc(`direction.${d}`)}
              </option>
            ))}
          </select>
          <select
            className="select filter-select"
            value={filter.channel}
            // Otro canal tiene otros resultados: el filtro de resultado se va.
            onChange={(e) => go({ channel: e.target.value === 'phone' ? undefined : e.target.value, outcome: undefined, page: undefined })}
            aria-label={tc('filterChannel')}
            data-testid="call-filter-channel"
          >
            {CALL_CHANNEL_FILTERS.map((c) => (
              <option key={c} value={c}>
                {tc(`channel.${c}`)}
              </option>
            ))}
          </select>
          {hasFilters && (
            <Link href={href(clearAll)} className="btn btn-ghost btn-sm" data-testid="call-filters-clear">
              {t('common.clear')}
            </Link>
          )}
        </div>
        <span className="mtg-list-tools">
          <EditColumns columns={columnDefs} first="subject" order={cols.order} freeze={cols.freeze} onApply={cols.apply} onReset={cols.reset} />
          {canExport && <ExportViewButton entity="calls" />}
        </span>
      </div>

      {focus && (
        <p className="muted call-focus-note" role="status" data-testid="call-focus">
          {focus.found ? tc('focusOne') : tc('focusMissing')}{' '}
          <Link href={href({})} className="link-btn" data-testid="call-focus-clear">
            {tc('focusShowAll')}
          </Link>
        </p>
      )}

      {rowError && (
        <p className="form-error" role="alert" data-testid="call-error">
          {rowError}
        </p>
      )}

      {list}
      {pager}

      {selected.size > 0 && (
        <div className="bulk-bar" role="toolbar" aria-label={tc('bulkLabel')} data-testid="call-bulk-bar">
          <span className="bulk-count">{tc('bulkSelected', { count: selected.size })}</span>
          <BulkEditControls
            endpoint="/api/crm/calls/bulk"
            ids={[...selected]}
            fields={bulkFields}
            disabled={bulkBusy}
            onDone={(notice) => {
              setSelected(new Set());
              setBulkNotice(notice);
            }}
          />
          {canExport && (
            <a
              className="bulk-btn"
              href={`/api/crm/calls/export?${new URLSearchParams({ ids: [...selected].join(',') }).toString()}`}
              download
              data-testid="call-bulk-export"
            >
              {tc('bulkExport')}
            </a>
          )}
          {confirmingDelete ? (
            <>
              <span className="bulk-count">{tc('bulkConfirmDelete', { count: selected.size })}</span>
              <button type="button" className="bulk-btn danger" disabled={bulkBusy} onClick={() => void bulkDelete()} data-testid="call-bulk-delete-confirm">
                {t('common.yes')}
              </button>
              <button type="button" className="bulk-btn" disabled={bulkBusy} onClick={() => setConfirmingDelete(false)}>
                {t('common.no')}
              </button>
            </>
          ) : (
            <button type="button" className="bulk-btn danger" disabled={bulkBusy} onClick={() => setConfirmingDelete(true)} data-testid="call-bulk-delete">
              {t('contacts.bulk.delete')}
            </button>
          )}
          <button
            type="button"
            className="bulk-btn"
            disabled={bulkBusy}
            onClick={() => {
              setSelected(new Set());
              setConfirmingDelete(false);
            }}
          >
            {t('contacts.bulk.clear')}
          </button>
        </div>
      )}

      {bulkNotice && selected.size === 0 && (
        <p className="muted bulk-notice" role="status" data-testid="call-bulk-notice">
          {bulkNotice}
        </p>
      )}
    </>
  );
}
