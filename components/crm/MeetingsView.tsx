'use client';

import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import QuickModal, { useKeyShortcut } from '@/components/app/QuickModal';
import { Link, useRouter } from '@/i18n/navigation';
import { announceQueued, isQueuedResponse } from '@/lib/offline-queue';
import CrmIcon from './CrmIcon';
import ContactPicker, { type PickedContact } from './ContactPicker';
import EditColumns, { useTableColumns, type ColumnDef } from './EditColumns';
import BulkEditControls, { type BulkEditField } from './BulkEditControls';
import ExportViewButton from './ExportViewButton';
import {
  MEETING_MONTH_DAY_ITEMS,
  MEETING_OUTCOMES,
  MEETING_RANGES,
  MEETING_SPANS,
  meetingQuery,
  type MeetingFilter,
  type MeetingOutcome,
  type MeetingSort,
  type MeetingSpan,
} from '@/lib/crm-meetings-shared';

export interface MeetingRow {
  id: string;
  subject: string;
  /** De un chat de Lines que quien mira no ve: `subject` es el marcador. */
  chatPrivate?: boolean;
  /** Fecha y hora de inicio, ya formateadas en la zona de quien mira. */
  start: string;
  /** Solo la hora: de inicio a fin si tiene duración ("9:00 – 9:30 AM"), si no la de inicio. */
  time: string;
  /** La hora de inicio sola, corta (el mes del calendario). */
  startTime: string;
  durationMin?: number;
  /** Ya terminó. */
  past: boolean;
  outcome: MeetingOutcome | '';
  /** Registro principal (contacto, si no empresa, si no deal). */
  record: { href: string; name: string } | null;
  /** La empresa o el deal que acompañan al registro principal. */
  recordExtra?: string;
  /** Columnas aparte (Editar columnas): empresa y deal asociados, y cuándo se registró. */
  companyName?: string;
  dealName?: string;
  created?: string;
  ownerName: string;
  /** Para editarla: el responsable y el inicio en ISO (UTC). */
  ownerId?: string;
  startIso: string;
}

export interface MeetingWeekDay {
  day: string;
  weekday: string;
  dayNum: string;
  longLabel: string;
  isToday: boolean;
  /** Mes del calendario: el día es de otro mes (las semanas de los bordes). */
  outside?: boolean;
  items: MeetingRow[];
}

type QueryPatch = Partial<Record<string, string | undefined>>;

export interface MeetingCalendar {
  span: MeetingSpan;
  days: MeetingWeekDay[];
  label: string;
  prev: QueryPatch;
  next: QueryPatch;
  /** Hoy, esta semana o este mes. */
  current: QueryPatch;
  /** Pasar a día, semana o mes mirando el mismo día. */
  spans: Record<MeetingSpan, QueryPatch>;
  isCurrent: boolean;
  truncated?: number;
}

type Option = { value: string; label: string };

interface MeetingsViewProps {
  title: string;
  filter: MeetingFilter;
  rows: MeetingRow[];
  total: number;
  members: Option[];
  calendar: MeetingCalendar | null;
  pager?: ReactNode;
  /** Pestañas de vistas (ViewTabs), en la lista. */
  tabs?: ReactNode;
  /** Params a conservar en los links: la vista activa y "la URL manda". */
  keep?: Record<string, string>;
  /** Estado de la vista activa: sus columnas (`cols`, `freeze`). */
  state?: Record<string, string>;
  /** Exportar la vista (admins, como el resto de los exports del CRM). */
  canExport?: boolean;
  /** La reunión de `?meeting=` (la abre Cmd+K): se abre para editar. */
  focus?: MeetingRow | null;
}

const PATH = '/app/crm/meetings';

/** datetime-local (hora local del navegador) → 'YYYY-MM-DD HH:MM' UTC (formato de la DB). */
function localToUtc(local: string): string | null {
  if (!local) return null;
  const d = new Date(local);
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** La próxima media hora en hora local, como valor de datetime-local. */
function nextHalfHour(): string {
  const d = new Date();
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** ISO (UTC) → valor de datetime-local en la hora del navegador. */
function isoToLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function MeetingsView({
  title,
  filter,
  rows,
  total,
  members,
  calendar: cal,
  pager,
  tabs,
  keep = {},
  state = {},
  canExport = false,
  focus = null,
}: MeetingsViewProps) {
  const t = useTranslations('crm');
  const tm = useTranslations('crm.meetingsIndex');
  const tl = useTranslations('crm.timeline');
  const router = useRouter();

  const [search, setSearch] = useState(filter.q ?? '');
  useEffect(() => setSearch(filter.q ?? ''), [filter.q]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  // Resultado elegido mientras se guarda: el select lo muestra ya, sin esperar al refresh.
  const [pendingOutcome, setPendingOutcome] = useState<Record<string, string>>({});
  // Selección y acciones en masa (como Tareas).
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Lo elegido que ya no está en la página (otro filtro, otra página) deja de estarlo.
  useEffect(() => {
    setSelected((prev) => {
      const next = new Set([...prev].filter((id) => rows.some((r) => r.id === id)));
      return next.size === prev.size ? prev : next;
    });
  }, [rows]);

  // Registrar reunión
  const [composing, setComposing] = useState(false);
  const [subject, setSubject] = useState('');
  const [startAt, setStartAt] = useState('');
  const [duration, setDuration] = useState('30');
  const [contact, setContact] = useState<PickedContact | null>(null);
  const [ownerId, setOwnerId] = useState('');
  const [outcome, setOutcome] = useState('');
  const [composerBusy, setComposerBusy] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);

  function openComposer() {
    setStartAt((v) => v || nextHalfHour());
    setComposerError(null);
    setComposing(true);
  }
  useKeyShortcut('c', openComposer, !composing && !confirmId);

  const href = (extra: Partial<Record<string, string | undefined>>) => {
    const query = meetingQuery(filter, { ...keep, ...extra });
    return { pathname: PATH, query };
  };
  const go = (extra: Partial<Record<string, string | undefined>>) => {
    const qs = new URLSearchParams(meetingQuery(filter, { ...keep, ...extra })).toString();
    router.push(`${PATH}${qs ? `?${qs}` : ''}`);
  };

  const hasFilters = !!(filter.owner || filter.outcome || filter.q);
  const outcomeLabel = (o: MeetingOutcome) => tl(`meetingOutcomes.${o}`);

  async function setRowOutcome(id: string, value: string) {
    setBusyId(id);
    setRowError(null);
    setPendingOutcome((p) => ({ ...p, [id]: value }));
    const res = await fetch(`/api/crm/activities/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome: value }),
    }).catch(() => null);
    setBusyId(null);
    if (isQueuedResponse(res)) announceQueued(`/api/crm/activities/${id}`);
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

  // Cuando llega la fila nueva del server, lo pendiente ya no hace falta.
  useEffect(() => {
    setPendingOutcome((p) => {
      const left = Object.fromEntries(Object.entries(p).filter(([id, v]) => rows.some((r) => r.id === id && r.outcome !== v)));
      return Object.keys(left).length === Object.keys(p).length ? p : left;
    });
  }, [rows]);

  async function remove(id: string) {
    setBusyId(id);
    const res = await fetch(`/api/crm/activities/${id}`, { method: 'DELETE' }).catch(() => null);
    setBusyId(null);
    setConfirmId(null);
    if (!res?.ok && !isQueuedResponse(res)) setRowError(t('errors.generic'));
    router.refresh();
  }

  async function submit() {
    setComposerError(null);
    if (!subject.trim()) {
      setComposerError(t('errors.missing_name'));
      return;
    }
    const dueAt = localToUtc(startAt);
    if (!dueAt) {
      setComposerError(tm('form.missingStart'));
      return;
    }
    const minutes = Number(duration);
    setComposerBusy(true);
    const res = await fetch('/api/crm/activities', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'meeting',
        subject: subject.trim(),
        dueAt,
        ...(Number.isFinite(minutes) && minutes > 0 ? { durationMin: Math.round(minutes) } : {}),
        ...(contact ? { contactId: contact.id } : {}),
        ...(ownerId ? { ownerId } : {}),
        ...(outcome ? { outcome } : {}),
      }),
    }).catch(() => null);
    setComposerBusy(false);
    const queued = isQueuedResponse(res);
    if (queued) announceQueued('/api/crm/activities');
    if (res && (res.status === 201 || queued)) {
      setSubject('');
      setStartAt('');
      setDuration('30');
      setContact(null);
      setOwnerId('');
      setOutcome('');
      setComposing(false);
      router.refresh();
      return;
    }
    setComposerError(t('errors.generic'));
  }

  // Editar una reunión (renombrarla aunque no tenga registro asociado, moverla, su resultado y responsable).
  const [editing, setEditing] = useState<MeetingRow | null>(null);
  const [editSubject, setEditSubject] = useState('');
  const [editStart, setEditStart] = useState('');
  const [editDuration, setEditDuration] = useState('');
  const [editOutcome, setEditOutcome] = useState('');
  const [editOwner, setEditOwner] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  function openEdit(row: MeetingRow) {
    setEditing(row);
    setEditSubject(row.chatPrivate ? '' : row.subject);
    setEditStart(isoToLocal(row.startIso));
    setEditDuration(row.durationMin ? String(row.durationMin) : '');
    setEditOutcome(row.outcome);
    setEditOwner(row.ownerId ?? '');
    setEditError(null);
  }

  // La de `?meeting=` (Cmd+K) se abre sola, una vez por reunión.
  const [openedFocus, setOpenedFocus] = useState<string | null>(null);
  useEffect(() => {
    // Sin `?meeting=`, la misma reunión puede volver a abrirse desde Cmd+K.
    if (!focus) setOpenedFocus(null);
    else if (focus.id !== openedFocus) {
      setOpenedFocus(focus.id);
      openEdit(focus);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.id]);

  function closeEdit() {
    setEditing(null);
    // Sin `?meeting=`: volver atrás o recargar no la abre de nuevo.
    if (focus) {
      const q = new URLSearchParams(window.location.search);
      q.delete('meeting');
      const qs = q.toString();
      router.replace(`${PATH}${qs ? `?${qs}` : ''}`, { scroll: false });
    }
  }

  async function saveEdit() {
    if (!editing) return;
    setEditError(null);
    if (!editing.chatPrivate && !editSubject.trim()) {
      setEditError(t('errors.missing_name'));
      return;
    }
    const dueAt = localToUtc(editStart);
    if (!dueAt) {
      setEditError(tm('form.missingStart'));
      return;
    }
    const minutes = Number(editDuration);
    const url = `/api/crm/activities/${editing.id}`;
    setEditBusy(true);
    const res = await fetch(url, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        // Un chat de Lines que quien mira no ve: el título no se toca (el server lo rechazaría).
        ...(editing.chatPrivate ? {} : { subject: editSubject.trim() }),
        dueAt,
        durationMin: editDuration.trim() && Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : null,
        outcome: editOutcome,
        ownerId: editOwner || null,
      }),
    }).catch(() => null);
    setEditBusy(false);
    const queued = isQueuedResponse(res);
    if (queued) announceQueued(url);
    if (res?.ok || queued) {
      closeEdit();
      router.refresh();
      return;
    }
    setEditError(t('errors.generic'));
  }

  const outcomeSelect = (row: MeetingRow, testId: string) => (
    <select
      className="select mtg-outcome-select"
      value={pendingOutcome[row.id] ?? row.outcome}
      aria-busy={busyId === row.id || undefined}
      onChange={(e) => setRowOutcome(row.id, e.target.value)}
      aria-label={tm('outcomeLabel')}
      data-testid={testId}
    >
      <option value="">{tm('outcomeNone')}</option>
      {MEETING_OUTCOMES.map((o) => (
        <option key={o} value={o}>
          {outcomeLabel(o)}
        </option>
      ))}
    </select>
  );

  const titleCell = (row: MeetingRow) =>
    row.record ? (
      <Link href={row.record.href} className={`mtg-title${row.chatPrivate ? ' crm-private-task' : ''}`} data-testid="meeting-open">
        {row.subject || t('common.none')}
      </Link>
    ) : (
      // Sin registro asociado no hay a dónde ir: el título abre la reunión para editarla.
      <button
        type="button"
        className={`mtg-title mtg-title-btn${row.chatPrivate ? ' crm-private-task' : ''}`}
        onClick={() => openEdit(row)}
        data-testid="meeting-edit-open"
      >
        {row.subject || t('common.none')}
      </button>
    );

  // ---------- Lista ----------
  const sortHead = (column: 'start' | 'subject', label: string, card?: string) => {
    const dir: 'ascending' | 'descending' | undefined =
      filter.sort === column ? 'ascending' : filter.sort === `-${column}` ? 'descending' : undefined;
    const nextSort: MeetingSort = filter.sort === column ? (`-${column}` as MeetingSort) : column;
    return (
      <th aria-sort={dir} data-card={card}>
        <Link href={href({ sort: nextSort, page: undefined })} className="th-sort" data-testid={`meeting-sort-${column}`}>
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

  // Columnas como en HubSpot: el título siempre primero; el resto se elige, se ordena y la vista las guarda.
  const columnDefs: ColumnDef[] = [
    { id: 'subject', label: tm('table.title') },
    { id: 'start', label: tm('table.start') },
    { id: 'duration', label: tm('table.duration'), defaultVisible: false },
    { id: 'outcome', label: tm('table.outcome') },
    { id: 'record', label: tm('table.record') },
    { id: 'company', label: tm('table.company'), defaultVisible: false },
    { id: 'deal', label: tm('table.deal'), defaultVisible: false },
    { id: 'owner', label: tm('table.owner') },
    { id: 'created', label: tm('table.created'), defaultVisible: false },
  ];
  const cols = useTableColumns({
    entity: 'meetings',
    columns: columnDefs,
    storageKey: 'zs-meetings-columns',
    first: 'subject',
    viewCols: state.cols,
    viewFreeze: state.freeze === '1' ? true : undefined,
  });

  const bulkFields: BulkEditField[] = [
    { key: 'outcome', label: tm('table.outcome'), type: 'select', options: MEETING_OUTCOMES.map((o) => ({ value: o, label: outcomeLabel(o) })), nullable: true },
    { key: 'ownerId', label: tm('table.owner'), type: 'select', options: members, nullable: true },
  ];

  async function bulkDelete() {
    setBulkBusy(true);
    setBulkNotice(null);
    const res = await fetch('/api/crm/meetings/bulk', {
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

  function headCell(id: string): ReactNode {
    if (id === 'subject') return sortHead('subject', tm('table.title'), 'main');
    if (id === 'start') return sortHead('start', tm('table.start'));
    return <th>{columnDefs.find((c) => c.id === id)?.label}</th>;
  }

  function bodyCell(id: string, row: MeetingRow): ReactNode {
    switch (id) {
      case 'subject':
        return (
          <td data-card="main" className="mtg-cell-title">
            {titleCell(row)}
          </td>
        );
      case 'start':
        return (
          <td className="cell-date mtg-cell-start">
            <span className="mtg-start">{row.start}</span>
            {row.durationMin && !cols.visible.has('duration') ? <span className="muted mtg-duration">{tm('duration', { min: row.durationMin })}</span> : null}
          </td>
        );
      case 'duration':
        return <td className="cell-date">{row.durationMin ? tm('duration', { min: row.durationMin }) : empty}</td>;
      case 'outcome':
        return (
          <td data-card="status" className="mtg-cell-outcome">
            {outcomeSelect(row, 'meeting-outcome')}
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
      case 'company':
        return <td>{row.companyName ? <span className="muted">{row.companyName}</span> : empty}</td>;
      case 'deal':
        return <td>{row.dealName ? <span className="muted">{row.dealName}</span> : empty}</td>;
      case 'owner':
        return <td>{row.ownerName ? <span className="muted">{row.ownerName}</span> : empty}</td>;
      case 'created':
        return <td className="cell-date">{row.created ? <span className="muted">{row.created}</span> : empty}</td>;
      default:
        return <td>{empty}</td>;
    }
  }

  const list =
    rows.length === 0 ? (
      <EmptyState
        title={hasFilters ? tm('emptyFiltered') : tm(`empty.${filter.range}`)}
        body={hasFilters ? tm('emptyFilteredBody') : tm('emptyBody')}
        action={
          hasFilters ? (
            <Link href={href({ owner: undefined, outcome: undefined, q: undefined })} className="btn btn-secondary">
              {t('common.clear')}
            </Link>
          ) : (
            <button type="button" className="btn btn-primary" onClick={openComposer}>
              {tm('logMeeting')}
            </button>
          )
        }
      />
    ) : (
      <>
        <div className="table-wrap">
          <table className={`table crm-table crm-cards mtg-table${cols.freeze ? ' is-frozen' : ''}`} data-testid="meetings-table">
            <thead>
              <tr>
                <th className="cell-check" data-card="check">
                  <input
                    type="checkbox"
                    className="row-check"
                    checked={allSelected}
                    onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))}
                    aria-label={t('common.all')}
                    data-testid="meeting-select-all"
                  />
                </th>
                {cols.order.map((id) => (
                  <Fragment key={id}>{headCell(id)}</Fragment>
                ))}
                <th className="cell-actions-head">
                  <span className="sr-only">{t('common.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  className={`mtg-row${row.past ? ' is-past' : ''}${busyId === row.id || (bulkBusy && selected.has(row.id)) ? ' row-busy' : ''}${selected.has(row.id) ? ' is-selected' : ''}`}
                  data-testid="meeting-row"
                  data-meeting-id={row.id}
                  data-chat-private={row.chatPrivate ? 'true' : undefined}
                >
                  <td className="cell-check" data-card="check">
                    <input
                      type="checkbox"
                      className="row-check"
                      checked={selected.has(row.id)}
                      onChange={() =>
                        setSelected((prev) => {
                          const next = new Set(prev);
                          if (next.has(row.id)) next.delete(row.id);
                          else next.add(row.id);
                          return next;
                        })
                      }
                      // Sin el título en el nombre: es texto libre.
                      aria-label={tm('selectMeeting')}
                      data-testid="meeting-select"
                    />
                  </td>
                  {cols.order.map((id) => (
                    <Fragment key={id}>{bodyCell(id, row)}</Fragment>
                  ))}
                  {!cols.visible.has('outcome') && (
                    // Teléfono: el resultado va siempre en la tarjeta, aunque la tabla no lo muestre.
                    <td data-card="status" className="mtg-cell-outcome mtg-cell-card">
                      {outcomeSelect(row, 'meeting-outcome-card')}
                    </td>
                  )}
                  <td className="cell-actions" data-card="state">
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon btn-sm"
                      aria-label={tm('editMeeting')}
                      title={tm('editMeeting')}
                      onClick={() => openEdit(row)}
                      data-testid="meeting-edit"
                    >
                      <CrmIcon name="edit" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon btn-sm row-delete"
                      aria-label={t('common.delete')}
                      title={t('common.delete')}
                      onClick={() => setConfirmId(row.id)}
                      data-testid="meeting-delete"
                    >
                      <CrmIcon name="x" />
                    </button>
                  </td>
                  {/* Teléfono: una línea con lo que en la tabla son columnas. */}
                  <td className="mtg-cell-card" data-card="line">
                    <span className="mtg-card-meta">
                      {[
                        row.start,
                        row.durationMin ? tm('duration', { min: row.durationMin }) : '',
                        row.record?.name ?? '',
                        row.ownerName,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {pager}
      </>
    );

  // ---------- Calendario: día, semana y mes ----------
  const eventClass = (row: MeetingRow, extra = '') =>
    `mtg-event${extra}${row.past ? ' is-past' : ''}${row.outcome === 'canceled' ? ' is-canceled' : ''}`;
  const eventMeta = (row: MeetingRow) =>
    (row.record || row.ownerName) && (
      <span className="mtg-event-meta muted">{[row.record?.name ?? '', row.ownerName].filter(Boolean).join(' · ')}</span>
    );
  const dayHref = (day: string) => href({ span: 'day', day, week: undefined, month: undefined });

  const weekGrid = cal?.span === 'week' && (
    <ol className="mtg-week-grid" data-testid="meetings-week">
      {cal.days.map((d) => (
        <li
          key={d.day}
          className={`mtg-day${d.isToday ? ' is-today' : ''}${d.items.length ? '' : ' is-empty'}`}
          data-testid="meetings-day"
          data-day={d.day}
          aria-label={d.longLabel}
        >
          <h3 className="mtg-day-head">
            <Link href={dayHref(d.day)} className="mtg-day-link" aria-label={d.longLabel} data-testid="meetings-day-open">
              <span className="mtg-day-weekday">{d.weekday}</span>
              <span className="mtg-day-num">{d.dayNum}</span>
            </Link>
          </h3>
          {d.items.length === 0 ? (
            <p className="mtg-day-none muted">{tm('week.none')}</p>
          ) : (
            <ul className="mtg-day-list">
              {d.items.map((row) => (
                <li key={row.id} className={eventClass(row)} data-testid="meeting-event" data-meeting-id={row.id} data-outcome={row.outcome || undefined}>
                  <span className="mtg-event-time">{row.time}</span>
                  {titleCell(row)}
                  {eventMeta(row)}
                  {row.outcome && <span className="mtg-event-outcome">{outcomeLabel(row.outcome)}</span>}
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );

  const agendaDay = cal?.span === 'day' ? cal.days[0] : undefined;
  const dayAgenda = cal?.span === 'day' && (
    <div className={`mtg-agenda${agendaDay?.isToday ? ' is-today' : ''}`} data-testid="meetings-dayview" data-day={agendaDay?.day}>
      {!agendaDay || agendaDay.items.length === 0 ? (
        <p className="mtg-agenda-none muted" data-testid="meetings-day-empty">
          {tm('calendar.dayNone')}
        </p>
      ) : (
        <ol className="mtg-agenda-list">
          {agendaDay.items.map((row) => (
            <li
              key={row.id}
              className={eventClass(row, ' mtg-agenda-item')}
              data-testid="meeting-event"
              data-meeting-id={row.id}
              data-outcome={row.outcome || undefined}
            >
              <span className="mtg-agenda-time">
                <span className="mtg-event-time">{row.time}</span>
                {row.durationMin ? <span className="muted mtg-duration">{tm('duration', { min: row.durationMin })}</span> : null}
              </span>
              <span className="mtg-agenda-main">
                {titleCell(row)}
                {eventMeta(row)}
              </span>
              <span className="mtg-agenda-outcome">{outcomeSelect(row, 'meeting-outcome')}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );

  const monthGrid = cal?.span === 'month' && (
    <div className="mtg-month" data-testid="meetings-month">
      <div className="mtg-month-weekdays" aria-hidden>
        {cal.days.slice(0, 7).map((d) => (
          <span key={d.day}>{d.weekday}</span>
        ))}
      </div>
      <ol className="mtg-month-grid">
        {cal.days.map((d) => {
          const shown = d.items.slice(0, MEETING_MONTH_DAY_ITEMS);
          const more = d.items.length - shown.length;
          return (
            <li
              key={d.day}
              className={`mtg-mday${d.isToday ? ' is-today' : ''}${d.outside ? ' is-outside' : ''}${d.items.length ? ' has-items' : ''}`}
              data-testid="meetings-month-day"
              data-day={d.day}
              data-count={d.items.length}
            >
              <Link
                href={dayHref(d.day)}
                className="mtg-mday-num"
                aria-label={d.items.length ? `${d.longLabel}, ${tm('week.count', { count: d.items.length })}` : d.longLabel}
                aria-current={d.isToday ? 'date' : undefined}
                data-testid="meetings-day-open"
              >
                <span aria-hidden>{d.dayNum}</span>
                {d.items.length > 0 && (
                  <span className="mtg-mday-count" aria-hidden>
                    {d.items.length}
                  </span>
                )}
              </Link>
              {shown.length > 0 && (
                <ul className="mtg-mday-list">
                  {shown.map((row) => (
                    <li
                      key={row.id}
                      className={eventClass(row, ' mtg-mevent')}
                      data-testid="meeting-event"
                      data-meeting-id={row.id}
                      data-outcome={row.outcome || undefined}
                      title={`${row.time} ${row.subject}`}
                    >
                      <span className="mtg-event-time">{row.startTime}</span>
                      {titleCell(row)}
                    </li>
                  ))}
                </ul>
              )}
              {more > 0 && (
                <Link href={dayHref(d.day)} className="mtg-mday-more" data-testid="meetings-month-more">
                  {tm('calendar.more', { count: more })}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );

  const calendar = cal && (
    <section className={`mtg-week mtg-cal mtg-cal-${cal.span}`} aria-label={cal.label} data-testid="meetings-calendar" data-span={cal.span}>
      <div className="mtg-week-nav">
        <h2 className="mtg-week-label" data-testid="meetings-cal-label">
          {cal.label}
        </h2>
        <span className="mtg-week-count muted">{tm('week.count', { count: total })}</span>
        <span className="mtg-week-buttons">
          <nav className="seg-toggle mtg-span-toggle" aria-label={tm('calendar.spanLabel')}>
            {MEETING_SPANS.map((s) => (
              <Link
                key={s}
                href={href(cal.spans[s])}
                className="seg-toggle-item"
                aria-current={cal.span === s ? 'page' : undefined}
                data-testid={`meetings-span-${s}`}
              >
                {tm(`calendar.span.${s}`)}
              </Link>
            ))}
          </nav>
          <Link
            href={href(cal.prev)}
            className="btn btn-secondary btn-sm btn-icon"
            aria-label={tm(`calendar.prev.${cal.span}`)}
            title={tm(`calendar.prev.${cal.span}`)}
            data-testid="meetings-cal-prev"
          >
            <span className="mtg-chevron mtg-chevron-left" aria-hidden>
              <CrmIcon name="chevronRight" />
            </span>
          </Link>
          <Link href={href(cal.current)} className="btn btn-secondary btn-sm mtg-cal-current" aria-current={cal.isCurrent ? 'date' : undefined} data-testid="meetings-cal-current">
            {tm(`calendar.current.${cal.span}`)}
          </Link>
          <Link
            href={href(cal.next)}
            className="btn btn-secondary btn-sm btn-icon"
            aria-label={tm(`calendar.next.${cal.span}`)}
            title={tm(`calendar.next.${cal.span}`)}
            data-testid="meetings-cal-next"
          >
            <CrmIcon name="chevronRight" />
          </Link>
        </span>
      </div>
      {cal.truncated && (
        <p className="muted mtg-week-truncated" role="status">
          {tm('calendar.truncated', { count: cal.truncated })}
        </p>
      )}
      {weekGrid}
      {dayAgenda}
      {monthGrid}
    </section>
  );

  return (
    <>
      <PageHeader
        title={title}
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={openComposer} data-testid="meeting-log">
            {tm('logMeeting')}
            <kbd className="kbd" aria-hidden>
              C
            </kbd>
          </button>
        }
      />

      {/* Pestañas de vistas: las de fechas (Próximas, Hoy...) y las guardadas. */}
      {filter.view === 'list' && tabs && <div className="mtg-ranges" data-testid="meeting-ranges">{tabs}</div>}

      <div className="task-toolbar mtg-toolbar" data-testid="meeting-toolbar">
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
            placeholder={tm('searchPlaceholder')}
            aria-label={tm('searchPlaceholder')}
            maxLength={200}
            data-testid="meeting-search"
          />
        </form>
        <div className="task-filters">
          {filter.view === 'list' && (
            <select
              className="select filter-select"
              value={filter.range}
              onChange={(e) => go({ range: e.target.value === 'upcoming' ? undefined : e.target.value, sort: undefined, page: undefined })}
              aria-label={tm('filterRange')}
              data-testid="meeting-filter-range"
            >
              {MEETING_RANGES.map((r) => (
                <option key={r} value={r}>
                  {tm(`range.${r}`)}
                </option>
              ))}
            </select>
          )}
          <select
            className="select filter-select"
            value={filter.owner ?? ''}
            onChange={(e) => go({ owner: e.target.value || undefined, page: undefined })}
            aria-label={tm('filterOwner')}
            data-testid="meeting-filter-owner"
          >
            <option value="">{tm('filterOwner')}</option>
            <option value="me">{tm('ownerMe')}</option>
            <option value="unassigned">{tm('ownerUnassigned')}</option>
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
            aria-label={tm('filterOutcome')}
            data-testid="meeting-filter-outcome"
          >
            <option value="">{tm('filterOutcome')}</option>
            <option value="none">{tm('outcomeNone')}</option>
            {MEETING_OUTCOMES.map((o) => (
              <option key={o} value={o}>
                {outcomeLabel(o)}
              </option>
            ))}
          </select>
          {hasFilters && (
            <Link href={href({ owner: undefined, outcome: undefined, q: undefined, page: undefined })} className="btn btn-ghost btn-sm" data-testid="meeting-filters-clear">
              {t('common.clear')}
            </Link>
          )}
        </div>
        {filter.view === 'list' && (
          <span className="mtg-list-tools">
            <EditColumns columns={columnDefs} first="subject" order={cols.order} freeze={cols.freeze} onApply={cols.apply} onReset={cols.reset} />
            {canExport && <ExportViewButton entity="meetings" />}
          </span>
        )}
        <nav className="seg-toggle mtg-view-toggle" aria-label={tm('view.label')}>
          <Link
            href={href({ view: undefined, span: undefined, week: undefined, day: undefined, month: undefined, page: undefined })}
            className="seg-toggle-item"
            aria-current={filter.view === 'list' ? 'page' : undefined}
            data-testid="meeting-view-list"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1" />
            </svg>
            <span>{tm('view.list')}</span>
          </Link>
          <Link
            href={href({ view: 'calendar', page: undefined })}
            className="seg-toggle-item"
            aria-current={filter.view === 'calendar' ? 'page' : undefined}
            data-testid="meeting-view-calendar"
          >
            <CrmIcon name="calendar" />
            <span>{tm('view.calendar')}</span>
          </Link>
        </nav>
      </div>

      {rowError && (
        <p className="form-error" role="alert" data-testid="meeting-error">
          {rowError}
        </p>
      )}

      {filter.view === 'calendar' ? calendar : list}

      {filter.view === 'list' && selected.size > 0 && (
        <div className="bulk-bar" role="toolbar" aria-label={tm('bulkLabel')} data-testid="meeting-bulk-bar">
          <span className="bulk-count">{tm('bulkSelected', { count: selected.size })}</span>
          <BulkEditControls
            endpoint="/api/crm/meetings/bulk"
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
              href={`/api/crm/meetings/export?${new URLSearchParams({ ids: [...selected].join(',') }).toString()}`}
              download
              data-testid="meeting-bulk-export"
            >
              {tm('bulkExport')}
            </a>
          )}
          {confirmingDelete ? (
            <>
              <span className="bulk-count">{tm('bulkConfirmDelete', { count: selected.size })}</span>
              <button type="button" className="bulk-btn danger" disabled={bulkBusy} onClick={() => void bulkDelete()} data-testid="meeting-bulk-delete-confirm">
                {t('common.yes')}
              </button>
              <button type="button" className="bulk-btn" disabled={bulkBusy} onClick={() => setConfirmingDelete(false)}>
                {t('common.no')}
              </button>
            </>
          ) : (
            <button type="button" className="bulk-btn danger" disabled={bulkBusy} onClick={() => setConfirmingDelete(true)} data-testid="meeting-bulk-delete">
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
        <p className="muted bulk-notice" role="status" data-testid="meeting-bulk-notice">
          {bulkNotice}
        </p>
      )}

      <QuickModal
        open={composing}
        onClose={() => setComposing(false)}
        crumb={`CRM › ${tm('logMeeting')}`}
        onSubmit={() => void submit()}
        submitLabel={composerBusy ? t('common.creating') : t('common.create')}
        cancelLabel={t('common.cancel')}
        submitDisabled={!subject.trim()}
        busy={composerBusy}
        error={composerError}
        hint={t('quick.hint')}
      >
        <input
          data-autofocus
          className="qm-title"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder={tm('form.subject')}
          aria-label={tm('form.subject')}
          maxLength={200}
          data-testid="meeting-form-subject"
        />
        <div className="qm-row">
          <label className="qm-field">
            <span>{tm('form.start')}</span>
            <input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} data-testid="meeting-form-start" />
          </label>
          <label className="qm-field">
            <span>{tm('form.duration')}</span>
            <input
              type="number"
              min={0}
              max={1440}
              step={5}
              inputMode="numeric"
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              data-testid="meeting-form-duration"
            />
          </label>
          <label className="qm-field">
            <span>{tm('form.outcome')}</span>
            <select value={outcome} onChange={(e) => setOutcome(e.target.value)} data-testid="meeting-form-outcome">
              <option value="">{tm('outcomeNone')}</option>
              {MEETING_OUTCOMES.map((o) => (
                <option key={o} value={o}>
                  {outcomeLabel(o)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="qm-row">
          <div className="qm-field mtg-form-contact">
            <ContactPicker value={contact} onChange={setContact} label={tm('form.contact')} id="meeting-form-contact" />
          </div>
          <label className="qm-field">
            <span>{tm('form.owner')}</span>
            <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} data-testid="meeting-form-owner">
              <option value="">—</option>
              {members.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </QuickModal>

      <QuickModal
        open={!!editing}
        onClose={closeEdit}
        crumb={`CRM › ${tm('editMeeting')}`}
        onSubmit={() => void saveEdit()}
        submitLabel={editBusy ? t('common.saving') : t('common.save')}
        cancelLabel={t('common.cancel')}
        submitDisabled={!editing?.chatPrivate && !editSubject.trim()}
        busy={editBusy}
        error={editError}
        hint={t('quick.hintSave')}
      >
        {editing?.chatPrivate ? (
          <p className="qm-title crm-private-task" data-testid="meeting-edit-subject-private">
            {editing.subject}
          </p>
        ) : (
          <input
            data-autofocus
            className="qm-title"
            value={editSubject}
            onChange={(e) => setEditSubject(e.target.value)}
            placeholder={tm('form.subject')}
            aria-label={tm('form.subject')}
            maxLength={200}
            data-testid="meeting-edit-subject"
          />
        )}
        <div className="qm-row">
          <label className="qm-field">
            <span>{tm('form.start')}</span>
            <input type="datetime-local" value={editStart} onChange={(e) => setEditStart(e.target.value)} data-testid="meeting-edit-start" />
          </label>
          <label className="qm-field">
            <span>{tm('form.duration')}</span>
            <input
              type="number"
              min={0}
              max={1440}
              step={5}
              inputMode="numeric"
              value={editDuration}
              onChange={(e) => setEditDuration(e.target.value)}
              data-testid="meeting-edit-duration"
            />
          </label>
          <label className="qm-field">
            <span>{tm('form.outcome')}</span>
            <select value={editOutcome} onChange={(e) => setEditOutcome(e.target.value)} data-testid="meeting-edit-outcome">
              <option value="">{tm('outcomeNone')}</option>
              {MEETING_OUTCOMES.map((o) => (
                <option key={o} value={o}>
                  {outcomeLabel(o)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="qm-row">
          <label className="qm-field">
            <span>{tm('form.owner')}</span>
            <select value={editOwner} onChange={(e) => setEditOwner(e.target.value)} data-testid="meeting-edit-owner">
              <option value="">—</option>
              {members.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          {editing?.record && (
            <div className="qm-field">
              <span>{tm('table.record')}</span>
              <Link href={editing.record.href} className="mtg-edit-record" data-testid="meeting-edit-record">
                {editing.record.name}
              </Link>
            </div>
          )}
        </div>
      </QuickModal>

      <ConfirmDialog
        open={!!confirmId}
        title={tm('deleteTitle')}
        body={tm('deleteBody')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        danger
        busy={!!confirmId && busyId === confirmId}
        onConfirm={() => confirmId && void remove(confirmId)}
        onCancel={() => setConfirmId(null)}
      />
    </>
  );
}
