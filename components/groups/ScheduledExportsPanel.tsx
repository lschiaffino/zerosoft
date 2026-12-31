'use client';

import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { api, Modal, useErrorText } from './dialog-kit';
import { useToast } from './toast';
import { EXPORT_FREQS, EXPORT_KINDS, MAX_DAY_OF_MONTH, type ExportApp, type ExportFreq, type ExportKind, type ExportScheduleDto } from '@/lib/chat-exports-shared';

interface Person {
  id: string;
  name: string;
}

interface Draft {
  id: string | null;
  kind: ExportKind;
  freq: ExportFreq;
  time: string;
  weekday: number;
  dayOfMonth: number;
  recipients: string[];
}

const API: Record<ExportApp, string> = { lines: '/api/groups/exports', inbox: '/api/inbox/exports' };

/** La descarga en el momento de lo mismo que sale por mail. */
function downloadHref(app: ExportApp, kind: ExportKind): string {
  if (app === 'inbox') return kind === 'messages' ? '/api/inbox/export?type=messages&days=7' : '/api/inbox/export?type=chats';
  return `/api/groups/export?type=${kind}`;
}

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * Exportaciones programadas (lib/chat-exports.ts): un CSV por mail cada día, semana o mes, y la descarga en el
 * momento. La usan Ajustes de Lines (pestaña Exportaciones, admins; chats, tickets o tareas a los admins que se elijan)
 * y Ajustes de Inbox (los chats o los mensajes de la persona, a su propio mail).
 */
export default function ScheduledExportsPanel({ app }: { app: ExportApp }) {
  const t = useTranslations('groups.wa.exports');
  const errText = useErrorText();
  const locale = useLocale();
  const [toast, showToast] = useToast();
  const [items, setItems] = useState<ExportScheduleDto[] | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [loadError, setLoadError] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ExportScheduleDto | null>(null);
  const ids = useId();
  const kinds = EXPORT_KINDS[app];

  const load = useCallback(async () => {
    setLoadError('');
    const res = await api<{ exports: ExportScheduleDto[]; people: Person[] }>(API[app]);
    if (!res.data) return setLoadError(errText(res.error) || t('error'));
    setItems(res.data.exports);
    setPeople(res.data.people ?? []);
  }, [app, errText, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const when = useMemo(() => {
    const f = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
    return (iso: string | null) => (iso ? f.format(new Date(iso)) : '');
  }, [locale]);
  const weekdays = useMemo(() => {
    const f = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
    // 7 de enero de 2024 fue domingo (0).
    return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2024, 0, 7 + i))));
  }, [locale]);
  const nameOf = useCallback((id: string) => people.find((p) => p.id === id)?.name ?? '', [people]);

  function summary(e: Pick<ExportScheduleDto, 'freq' | 'time' | 'weekday' | 'dayOfMonth'>): string {
    if (e.freq === 'weekly') return t('summary.weekly', { weekday: weekdays[e.weekday] ?? '', time: e.time });
    if (e.freq === 'monthly') return t('summary.monthly', { day: e.dayOfMonth, time: e.time });
    return t('summary.daily', { time: e.time });
  }

  function openNew() {
    setFormError('');
    setDraft({ id: null, kind: kinds[0], freq: 'weekly', time: '09:00', weekday: 1, dayOfMonth: 1, recipients: people.length ? [people[0].id] : [] });
  }

  function openEdit(e: ExportScheduleDto) {
    setFormError('');
    // Solo quienes todavía pueden recibirla: alguien que dejó de ser admin no vuelve a la lista al guardar.
    setDraft({ id: e.id, kind: e.kind, freq: e.freq, time: e.time, weekday: e.weekday, dayOfMonth: e.dayOfMonth, recipients: e.recipients.filter((id) => people.some((p) => p.id === id)) });
  }

  async function save() {
    if (!draft || busy) return;
    if (app === 'lines' && draft.recipients.length === 0) return setFormError(errText('export_no_recipients'));
    setBusy('save');
    const body = { ...draft, id: draft.id ?? undefined, timezone: browserTimeZone() };
    const res = await api<{ export: ExportScheduleDto }>(API[app], { method: draft.id ? 'PATCH' : 'POST', body });
    setBusy(null);
    if (!res.data) return setFormError(errText(res.error));
    const saved = res.data.export;
    setItems((list) => (draft.id ? (list ?? []).map((x) => (x.id === saved.id ? saved : x)) : [...(list ?? []), saved]));
    setDraft(null);
    showToast(t('saved'));
  }

  async function sendNow(e: ExportScheduleDto) {
    if (busy) return;
    setBusy(`send:${e.id}`);
    const res = await api<{ export: ExportScheduleDto }>(API[app], { method: 'POST', body: { id: e.id, action: 'send' } });
    setBusy(null);
    if (!res.data) return showToast(errText(res.error), true);
    const saved = res.data.export;
    setItems((list) => (list ?? []).map((x) => (x.id === saved.id ? saved : x)));
    showToast(saved.lastStatus === 'sent' ? t('sent') : t(`last.${saved.lastStatus || 'failed'}`, { when: when(saved.lastRunAt) }), saved.lastStatus !== 'sent');
  }

  async function remove() {
    const e = confirmDelete;
    if (!e || busy) return;
    setBusy(`delete:${e.id}`);
    const res = await api(`${API[app]}?id=${encodeURIComponent(e.id)}`, { method: 'DELETE' });
    setBusy(null);
    if (!res.data) return showToast(errText(res.error), true);
    setItems((list) => (list ?? []).filter((x) => x.id !== e.id));
    setConfirmDelete(null);
    showToast(t('deleted'));
  }

  const lastLine = (e: ExportScheduleDto) => {
    if (!e.lastRunAt || !e.lastStatus) return '';
    if (e.lastStatus === 'sent') return t('last.sent', { when: when(e.lastRunAt), n: e.lastRows });
    return t(`last.${e.lastStatus}`, { when: when(e.lastRunAt) });
  };

  let list;
  if (loadError)
    list = (
      <>
        <p className="ui-error" role="alert">
          {loadError}
        </p>
        <button type="button" className="btn btn-secondary btn-sm gr-internal-retry" onClick={() => void load()}>
          {t('retry')}
        </button>
      </>
    );
  else if (!items)
    list = (
      <p className="ui-help" role="status" aria-busy="true" data-testid="exports-loading">
        {t('loading')}
      </p>
    );
  else if (items.length === 0)
    list = (
      <p className="ui-help" data-testid="exports-empty">
        {t('empty')}
      </p>
    );
  else
    list = (
      <ul className="gr-mini-list gr-exports-list" aria-labelledby={`${ids}-title`}>
        {items.map((e) => (
          <li key={e.id} data-testid="export-row" data-kind={e.kind} data-freq={e.freq} data-status={e.lastStatus || 'none'}>
            <span className="gr-exports-what">
              <span className="gr-exports-name">
                {t(`kind.${e.kind}`)} · {summary(e)}
              </span>
              <span className="ui-help">
                {app === 'lines' && e.recipients.length > 0 && t('to', { names: e.recipients.map((id) => nameOf(id) || t('formerAdmin')).join(', ') })}
                {app === 'inbox' && t('toMe')}
              </span>
              {e.nextRunAt && <span className="ui-help">{t('next', { when: when(e.nextRunAt) })}</span>}
              {lastLine(e) && (
                <span className={e.lastStatus === 'sent' ? 'ui-help' : 'ui-help gr-exports-bad'} data-testid="export-last">
                  {lastLine(e)}
                </span>
              )}
            </span>
            <span className="gr-exports-actions">
              <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => void sendNow(e)} data-testid="export-send">
                {busy === `send:${e.id}` ? t('sending') : t('send')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => openEdit(e)} data-testid="export-edit">
                {t('edit')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => setConfirmDelete(e)} data-testid="export-delete">
                {t('delete')}
              </button>
            </span>
          </li>
        ))}
      </ul>
    );

  return (
    <div className="ui-fields gr-exports" data-testid="exports-panel">
      <section className="gr-detail-section" aria-labelledby={`${ids}-title`}>
        <div className="gr-exports-head">
          <h2 className="gr-detail-title" id={`${ids}-title`}>
            {t('title')}
          </h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={openNew} disabled={!items} data-testid="exports-new">
            {t('new')}
          </button>
        </div>
        <p className="ui-help">{app === 'lines' ? t('introLines') : t('introInbox')}</p>
        {list}
      </section>

      <section className="gr-detail-section" aria-labelledby={`${ids}-download`}>
        <h2 className="gr-detail-title" id={`${ids}-download`}>
          {t('download')}
        </h2>
        <p className="ui-help">{app === 'lines' ? t('downloadHelpLines') : t('downloadHelpInbox')}</p>
        <div className="gr-exports-downloads">
          {kinds.map((k) => (
            <a key={k} className="btn btn-secondary btn-sm" href={downloadHref(app, k)} data-testid="export-download" data-kind={k}>
              {k === 'messages' && app === 'inbox' ? t('downloadMessages') : t('downloadKind', { what: t(`kind.${k}`) })}
            </a>
          ))}
        </div>
      </section>

      <Modal
        open={!!draft}
        title={draft?.id ? t('editTitle') : t('newTitle')}
        onClose={() => setDraft(null)}
        onSubmit={() => void save()}
        busy={busy === 'save'}
        foot={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setDraft(null)} disabled={busy === 'save'}>
              {t('cancel')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy === 'save'} data-testid="export-save">
              {t('save')}
            </button>
          </>
        }
      >
        {draft && (
          <div className="ui-fields" data-testid="export-form">
            <label className="ui-field">
              <span className="label">{t('what')}</span>
              <select className="select" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as ExportKind })} data-testid="export-kind">
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {app === 'inbox' && k === 'messages' ? t('kindMessagesPeriod') : t(`kind.${k}`)}
                  </option>
                ))}
              </select>
            </label>
            <div className="gr-exports-when">
              <label className="ui-field">
                <span className="label">{t('often')}</span>
                <select className="select" value={draft.freq} onChange={(e) => setDraft({ ...draft, freq: e.target.value as ExportFreq })} data-testid="export-freq">
                  {EXPORT_FREQS.map((f) => (
                    <option key={f} value={f}>
                      {t(`freq.${f}`)}
                    </option>
                  ))}
                </select>
              </label>
              {draft.freq === 'weekly' && (
                <label className="ui-field">
                  <span className="label">{t('weekday')}</span>
                  <select className="select" value={draft.weekday} onChange={(e) => setDraft({ ...draft, weekday: Number(e.target.value) })} data-testid="export-weekday">
                    {weekdays.map((w, i) => (
                      <option key={i} value={i}>
                        {w}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {draft.freq === 'monthly' && (
                <label className="ui-field">
                  <span className="label">{t('day')}</span>
                  <select className="select" value={draft.dayOfMonth} onChange={(e) => setDraft({ ...draft, dayOfMonth: Number(e.target.value) })} data-testid="export-day">
                    {Array.from({ length: MAX_DAY_OF_MONTH }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="ui-field">
                <span className="label">{t('time')}</span>
                <input className="input" type="time" required value={draft.time} onChange={(e) => setDraft({ ...draft, time: e.target.value })} data-testid="export-time" />
              </label>
            </div>
            <p className="ui-help">{t('timezone', { tz: browserTimeZone() })}</p>
            {app === 'lines' ? (
              <fieldset className="ui-field gr-exports-people">
                <legend className="label">{t('recipients')}</legend>
                {people.map((p) => (
                  <label key={p.id} className="gr-check-label">
                    <input
                      type="checkbox"
                      className="ui-check"
                      checked={draft.recipients.includes(p.id)}
                      onChange={(e) =>
                        setDraft({ ...draft, recipients: e.target.checked ? [...draft.recipients, p.id] : draft.recipients.filter((x) => x !== p.id) })
                      }
                      data-testid="export-recipient"
                    />
                    {p.name}
                  </label>
                ))}
                <p className="ui-help">{t('recipientsHelp')}</p>
              </fieldset>
            ) : (
              <p className="ui-help">{t('inboxTo')}</p>
            )}
            {formError && (
              <p className="ui-error" role="alert" data-testid="export-form-error">
                {formError}
              </p>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={!!confirmDelete}
        title={t('deleteTitle')}
        onClose={() => setConfirmDelete(null)}
        onSubmit={() => void remove()}
        busy={!!busy}
        foot={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirmDelete(null)} disabled={!!busy}>
              {t('cancel')}
            </button>
            <button type="submit" className="btn btn-danger" disabled={!!busy} data-testid="export-delete-confirm">
              {t('delete')}
            </button>
          </>
        }
      >
        <p className="ui-help">{t('deleteBody')}</p>
      </Modal>
      {toast}
    </div>
  );
}
