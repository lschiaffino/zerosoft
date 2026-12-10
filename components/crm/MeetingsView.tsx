'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import QuickModal, { useKeyShortcut } from '@/components/app/QuickModal';
import { Link, useRouter } from '@/i18n/navigation';
import { announceQueued, isQueuedResponse } from '@/lib/offline-queue';
import CrmIcon from './CrmIcon';
import ContactPicker, { type PickedContact } from './ContactPicker';
import {
  MEETING_OUTCOMES,
  MEETING_RANGES,
  meetingQuery,
  type MeetingFilter,
  type MeetingOutcome,
  type MeetingSort,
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
  durationMin?: number;
  /** Ya terminó. */
  past: boolean;
  outcome: MeetingOutcome | '';
  /** Registro principal (contacto, si no empresa, si no deal). */
  record: { href: string; name: string } | null;
  /** La empresa o el deal que acompañan al registro principal. */
  recordExtra?: string;
  ownerName: string;
}

export interface MeetingWeekDay {
  day: string;
  weekday: string;
  dayNum: string;
  longLabel: string;
  isToday: boolean;
  items: MeetingRow[];
}

type Option = { value: string; label: string };

interface MeetingsViewProps {
  title: string;
  filter: MeetingFilter;
  rows: MeetingRow[];
  total: number;
  members: Option[];
  week: {
    days: MeetingWeekDay[];
    label: string;
    monday: string;
    prev: string;
    next: string;
    isCurrent: boolean;
    truncated?: number;
  } | null;
  pager?: ReactNode;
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

export default function MeetingsView({ title, filter, rows, total, members, week, pager }: MeetingsViewProps) {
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
    const query = meetingQuery(filter, extra);
    return { pathname: PATH, query };
  };
  const go = (extra: Partial<Record<string, string | undefined>>) => {
    const qs = new URLSearchParams(meetingQuery(filter, extra)).toString();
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
      <span className={`mtg-title${row.chatPrivate ? ' crm-private-task' : ''}`}>{row.subject || t('common.none')}</span>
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
          <table className="table crm-table crm-cards mtg-table" data-testid="meetings-table">
            <thead>
              <tr>
                {sortHead('subject', tm('table.title'), 'main')}
                {sortHead('start', tm('table.start'))}
                <th>{tm('table.outcome')}</th>
                <th>{tm('table.record')}</th>
                <th>{tm('table.owner')}</th>
                <th className="cell-actions-head">
                  <span className="sr-only">{t('common.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  className={`mtg-row${row.past ? ' is-past' : ''}${busyId === row.id ? ' row-busy' : ''}`}
                  data-testid="meeting-row"
                  data-meeting-id={row.id}
                  data-chat-private={row.chatPrivate ? 'true' : undefined}
                >
                  <td data-card="main" className="mtg-cell-title">
                    {titleCell(row)}
                  </td>
                  <td className="cell-date mtg-cell-start">
                    <span className="mtg-start">{row.start}</span>
                    {row.durationMin ? <span className="muted mtg-duration">{tm('duration', { min: row.durationMin })}</span> : null}
                  </td>
                  <td data-card="status" className="mtg-cell-outcome">
                    {outcomeSelect(row, 'meeting-outcome')}
                  </td>
                  <td>
                    {row.record ? (
                      <span className="mtg-record">
                        <Link href={row.record.href} className="cell-email muted">
                          {row.record.name}
                        </Link>
                        {row.recordExtra && <span className="muted mtg-record-extra">{row.recordExtra}</span>}
                      </span>
                    ) : (
                      empty
                    )}
                  </td>
                  <td>{row.ownerName ? <span className="muted">{row.ownerName}</span> : empty}</td>
                  <td className="cell-actions" data-card="state">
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

  // ---------- Semana ----------
  const calendar = week && (
    <section className="mtg-week" aria-label={week.label} data-testid="meetings-week">
      <div className="mtg-week-nav">
        <h2 className="mtg-week-label" data-testid="meetings-week-label">
          {week.label}
        </h2>
        <span className="mtg-week-count muted">{tm('week.count', { count: total })}</span>
        <span className="mtg-week-buttons">
          <Link href={href({ week: week.prev })} className="btn btn-secondary btn-sm btn-icon" aria-label={tm('week.prev')} title={tm('week.prev')} data-testid="meetings-week-prev">
            <span className="mtg-chevron mtg-chevron-left" aria-hidden>
              <CrmIcon name="chevronRight" />
            </span>
          </Link>
          <Link
            href={href({ week: undefined })}
            className="btn btn-secondary btn-sm"
            aria-current={week.isCurrent ? 'date' : undefined}
            data-testid="meetings-week-current"
          >
            {tm('week.current')}
          </Link>
          <Link href={href({ week: week.next })} className="btn btn-secondary btn-sm btn-icon" aria-label={tm('week.next')} title={tm('week.next')} data-testid="meetings-week-next">
            <CrmIcon name="chevronRight" />
          </Link>
        </span>
      </div>
      {week.truncated && (
        <p className="muted mtg-week-truncated" role="status">
          {tm('week.truncated', { count: week.truncated })}
        </p>
      )}
      <ol className="mtg-week-grid">
        {week.days.map((d) => (
          <li
            key={d.day}
            className={`mtg-day${d.isToday ? ' is-today' : ''}${d.items.length ? '' : ' is-empty'}`}
            data-testid="meetings-day"
            data-day={d.day}
            aria-label={d.longLabel}
          >
            <h3 className="mtg-day-head" aria-hidden>
              <span className="mtg-day-weekday">{d.weekday}</span>
              <span className="mtg-day-num">{d.dayNum}</span>
            </h3>
            {d.items.length === 0 ? (
              <p className="mtg-day-none muted">{tm('week.none')}</p>
            ) : (
              <ul className="mtg-day-list">
                {d.items.map((row) => (
                  <li
                    key={row.id}
                    className={`mtg-event${row.past ? ' is-past' : ''}${row.outcome === 'canceled' ? ' is-canceled' : ''}`}
                    data-testid="meeting-event"
                    data-meeting-id={row.id}
                    data-outcome={row.outcome || undefined}
                  >
                    <span className="mtg-event-time">{row.time}</span>
                    {titleCell(row)}
                    {(row.record || row.ownerName) && (
                      <span className="mtg-event-meta muted">
                        {[row.record?.name ?? '', row.ownerName].filter(Boolean).join(' · ')}
                      </span>
                    )}
                    {row.outcome && <span className="mtg-event-outcome">{outcomeLabel(row.outcome)}</span>}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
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

      {filter.view === 'list' && (
        <nav className="ui-tabs mtg-ranges" aria-label={tm('rangesLabel')} data-testid="meeting-ranges">
          {MEETING_RANGES.map((r) => (
            <Link
              key={r}
              href={href({ range: r === 'upcoming' ? undefined : r, sort: undefined, page: undefined })}
              className="ui-tab"
              aria-current={filter.range === r ? 'page' : undefined}
              data-testid={`meeting-range-${r}`}
            >
              {tm(`range.${r}`)}
            </Link>
          ))}
        </nav>
      )}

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
        <nav className="seg-toggle mtg-view-toggle" aria-label={tm('view.label')}>
          <Link
            href={href({ view: undefined, week: undefined, page: undefined })}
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
