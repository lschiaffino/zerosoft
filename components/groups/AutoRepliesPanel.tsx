'use client';

import { useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { AUTO_TEXT_MAX, defaultHours, isoToDayInput, dayToIso, type AutoReplySettings, type AwayMode, type HoursDay } from '@/lib/wa-auto-reply-rules';
import { Modal, api, useErrorText } from './dialog-kit';

/** Una línea con sus mensajes automáticos (app/api/groups/auto-replies). */
export interface AutoReplyLine {
  id: string;
  name: string;
  phone: string;
  status: string;
  canManage: boolean;
  settings: AutoReplySettings;
  active: boolean;
}

/** Lunes primero, como el horario del widget de Chat. */
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const MODES: AwayMode[] = ['always', 'outside', 'dates'];

function browserZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * Lines › Ajustes › Respuestas rápidas: los mensajes automáticos de cada línea, como en WhatsApp Business (bienvenida y
 * ausencia; lib/groups-auto-replies.ts). Quien administra la línea los cambia; el resto ve cómo están. `inbox`: la
 * misma pantalla en los Ajustes de Inbox, por número de WhatsApp de la persona (lib/inbox/wa-auto-replies.ts).
 */
export default function AutoRepliesPanel({ inbox = false }: { inbox?: boolean }) {
  const endpoint = inbox ? '/api/inbox/auto-replies' : '/api/groups/auto-replies';
  const t = useTranslations('inboxWa.autoReplies');
  const errText = useErrorText();
  const [lines, setLines] = useState<AutoReplyLine[] | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<AutoReplyLine | null>(null);

  async function load() {
    setError('');
    const res = await api<{ lines: AutoReplyLine[] }>(endpoint);
    if (!res.data) return setError(errText(res.error));
    setLines(res.data.lines);
  }
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function summary(l: AutoReplyLine): string {
    const s = l.settings;
    const parts: string[] = [];
    if (s.greetingOn) parts.push(t('greetingOn'));
    if (s.awayOn) parts.push(t(`awayOn_${s.awayMode}`));
    return parts.length ? parts.join(' · ') : t('off');
  }

  const body = (
    <>
      {error ? (
        <p className="ui-error" role="alert">
          {error}{' '}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()}>
            {t('retry')}
          </button>
        </p>
      ) : lines === null ? (
        <p className="ui-help" aria-busy="true">
          {t('loading')}
        </p>
      ) : lines.length === 0 ? (
        <p className="ui-help">{t(inbox ? 'noNumbers' : 'noLines')}</p>
      ) : (
        <ul className="gr-mini-list gr-auto-list">
          {lines.map((l) => (
            <li key={l.id} data-testid="auto-reply-line" data-line={l.id}>
              <span className="gr-auto-line">
                <strong className="gr-auto-name">{l.name || t('unnamed')}</strong>
                {l.phone && <span className="ui-help gr-mono">…{l.phone.slice(-4)}</span>}
                <span className="ui-help gr-auto-state" data-on={l.active || undefined} data-testid="auto-reply-state">
                  {summary(l)}
                </span>
              </span>
              {l.canManage && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(l)} data-testid="auto-reply-edit" aria-label={t('editFor', { line: l.name || t('unnamed') })}>
                  {t('edit')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <AutoReplyDialog
          endpoint={endpoint}
          inbox={inbox}
          line={editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setLines((list) => (list ?? []).map((x) => (x.id === saved.id ? saved : x)));
            setEditing(null);
          }}
        />
      )}
    </>
  );

  // En Inbox, una sección más de sus Ajustes (como Respuestas rápidas o Carpetas).
  if (inbox)
    return (
      <section className="ib-section" id="auto-replies" aria-labelledby="ib-auto-h" data-testid="auto-replies" data-setting="inbox-auto-replies">
        <h2 className="ib-h2" id="ib-auto-h">
          {t('title')}
        </h2>
        <p className="ib-help">{t('introInbox')}</p>
        {body}
      </section>
    );
  return (
    <section className="ui-section" aria-labelledby="gr-auto-h" data-testid="auto-replies" data-setting="lines-auto-replies">
      <div className="ui-section-body">
        <div className="ui-section-head">
          <h2 className="ui-section-title" id="gr-auto-h">
            {t('title')}
          </h2>
        </div>
        <p className="ui-help">{t('intro')}</p>
        {body}
      </div>
    </section>
  );
}

function AutoReplyDialog({
  endpoint,
  inbox,
  line,
  onClose,
  onSaved,
}: {
  endpoint: string;
  inbox: boolean;
  line: AutoReplyLine;
  onClose: () => void;
  onSaved: (l: AutoReplyLine) => void;
}) {
  const t = useTranslations('inboxWa.autoReplies');
  const tc = useTranslations('groups.common');
  const errText = useErrorText();
  const uid = useId();
  const s0 = line.settings;
  // Una línea que nunca se configuró toma la zona del navegador.
  const [zone] = useState(() => (line.active || s0.greetingText || s0.awayText ? s0.timezone : browserZone()));
  const [greetingOn, setGreetingOn] = useState(s0.greetingOn);
  const [greetingText, setGreetingText] = useState(s0.greetingText);
  const [awayOn, setAwayOn] = useState(s0.awayOn);
  const [awayText, setAwayText] = useState(s0.awayText);
  const [mode, setMode] = useState<AwayMode>(s0.awayMode);
  const [hours, setHours] = useState<HoursDay[]>(s0.hours.length === 7 ? s0.hours : defaultHours());
  const [from, setFrom] = useState(isoToDayInput(s0.from));
  const [until, setUntil] = useState(isoToDayInput(s0.until, true));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const missingGreeting = greetingOn && !greetingText.trim();
  const missingAway = awayOn && !awayText.trim();
  const noDays = awayOn && mode === 'outside' && !hours.some((d) => d.on);
  const noDates = awayOn && mode === 'dates' && !from && !until;
  const badRange = Boolean(from && until && until < from);
  const invalid = missingGreeting || missingAway || noDays || noDates || badRange;

  function setDay(i: number, patch: Partial<HoursDay>) {
    setHours((h) => h.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  }

  async function submit() {
    if (invalid) return;
    setBusy(true);
    setError('');
    const body = {
      numberId: line.id,
      greetingOn,
      greetingText,
      awayOn,
      awayText,
      awayMode: mode,
      hours,
      timezone: zone,
      from: from ? dayToIso(from) : null,
      until: until ? dayToIso(until, true) : null,
    };
    const res = await api<{ settings: AutoReplySettings; active: boolean }>(endpoint, { method: 'PUT', body });
    setBusy(false);
    if (!res.data) return setError(errText(res.error));
    onSaved({ ...line, settings: res.data.settings, active: res.data.active });
  }

  return (
    <Modal
      open
      wide
      title={t('dialogTitle', { line: line.name || t('unnamed') })}
      onClose={onClose}
      onSubmit={() => void submit()}
      busy={busy}
      foot={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {tc('cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={invalid} aria-busy={busy || undefined} data-testid="auto-reply-save">
            {tc('save')}
          </button>
        </>
      }
    >
      <div className="ui-fields gr-auto-form">
        <fieldset className="gr-auto-block">
          <legend className="label">{t('greetingTitle')}</legend>
          <label className="ui-switch">
            <input type="checkbox" role="switch" checked={greetingOn} onChange={(e) => setGreetingOn(e.target.checked)} data-testid="auto-greeting-on" />
            {t('greetingToggle')}
          </label>
          <span className="ui-help">{t('greetingHelp')}</span>
          {greetingOn && (
            <label className="ui-field">
              <span className="label">{t('message')}</span>
              <textarea
                className="textarea"
                rows={3}
                value={greetingText}
                maxLength={AUTO_TEXT_MAX}
                onChange={(e) => setGreetingText(e.target.value)}
                placeholder={t('greetingPlaceholder')}
                data-testid="auto-greeting-text"
                aria-invalid={missingGreeting || undefined}
              />
            </label>
          )}
        </fieldset>

        <fieldset className="gr-auto-block">
          <legend className="label">{t('awayTitle')}</legend>
          <label className="ui-switch">
            <input type="checkbox" role="switch" checked={awayOn} onChange={(e) => setAwayOn(e.target.checked)} data-testid="auto-away-on" />
            {t('awayToggle')}
          </label>
          <span className="ui-help">{t('awayHelp')}</span>
          {awayOn && (
            <>
              <label className="ui-field">
                <span className="label">{t('message')}</span>
                <textarea
                  className="textarea"
                  rows={3}
                  value={awayText}
                  maxLength={AUTO_TEXT_MAX}
                  onChange={(e) => setAwayText(e.target.value)}
                  placeholder={t('awayPlaceholder')}
                  data-testid="auto-away-text"
                  aria-invalid={missingAway || undefined}
                />
              </label>
              <div className="ui-field" role="radiogroup" aria-labelledby={`${uid}-when`}>
                <span className="label" id={`${uid}-when`}>
                  {t('when')}
                </span>
                {MODES.map((m) => (
                  <label key={m} className="gr-check-label">
                    <input type="radio" name={`${uid}-mode`} value={m} checked={mode === m} onChange={() => setMode(m)} data-testid={`auto-away-mode-${m}`} />
                    {t(`mode_${m}`)}
                  </label>
                ))}
              </div>
              {mode === 'outside' && (
                <div className="ui-field">
                  <span className="label">{t('hours')}</span>
                  <div className="gr-auto-days" role="list">
                    {DAY_ORDER.map((i) => {
                      const d = hours[i];
                      const day = t(`days.${DAY_KEYS[i]}`);
                      return (
                        <div key={i} className="gr-auto-day" role="listitem" data-off={!d.on || undefined}>
                          <label className="gr-check-label">
                            <input type="checkbox" checked={d.on} onChange={(e) => setDay(i, { on: e.target.checked })} />
                            {day}
                          </label>
                          <input type="time" className="input" aria-label={t('from', { day })} value={d.start} disabled={!d.on} onChange={(e) => setDay(i, { start: e.target.value || d.start })} />
                          <span aria-hidden="true">–</span>
                          <input type="time" className="input" aria-label={t('to', { day })} value={d.end} disabled={!d.on} onChange={(e) => setDay(i, { end: e.target.value || d.end })} />
                        </div>
                      );
                    })}
                  </div>
                  <span className="ui-help">{t('zone', { zone })}</span>
                  {noDays && (
                    <span className="ui-error" role="alert">
                      {t('noDays')}
                    </span>
                  )}
                </div>
              )}
              {mode === 'dates' && (
                <div className="gr-auto-dates">
                  <label className="ui-field">
                    <span className="label">{t('firstDay')}</span>
                    <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} data-testid="auto-away-from" />
                  </label>
                  <label className="ui-field">
                    <span className="label">{t('lastDay')}</span>
                    <input type="date" className="input" value={until} min={from || undefined} onChange={(e) => setUntil(e.target.value)} data-testid="auto-away-until" />
                  </label>
                  {badRange && (
                    <span className="ui-error" role="alert">
                      {t('badRange')}
                    </span>
                  )}
                </div>
              )}
            </>
          )}
        </fieldset>
        <p className="ui-help">{t(inbox ? 'rulesInbox' : 'rules')}</p>
        {error && (
          <p className="ui-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
