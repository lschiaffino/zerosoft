'use client';

import LocalText from '@/components/ui/LocalText';
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { relDate } from '@/lib/utils';
import { REQUEST_SOURCES, sessionIsOpen, type RequestSource } from '@/lib/track-triage-shared';
import type { CustomerRequestDto, CustomerOption } from '@/lib/track-customers';
import { CustomerPicker, RequestRow } from './RequestRow';
import type { AgentSessionDto } from '@/lib/track-agents';
import { OptionList, Popover, StatusDot } from '../InlineEditors';
import { useShortDuration } from '../IssueRowProps';
import TrackIcon from '../TrackIcon';
import type { StatusTime } from '@/lib/track-status-time';
import { MarkdownView } from '../MarkdownView';
import SlaChip from './SlaChip';
import { aiErrorKey, call, useIssueInsights } from './api';
import { reloadIssueCrew, useIssueCrewTasks } from '../IssueCrew';
import { isActive as crewActive } from '@/lib/crew/types';

// ---------- Resumen con IA ----------

function SummaryBlock({ issueId, locale, hideEmpty = false, runSignal = 0 }: { issueId: string; locale: string; hideEmpty?: boolean; runSignal?: number }) {
  const t = useTranslations('trackTriage');
  const { data, patch } = useIssueInsights(issueId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // "Summarize" desde el menú "+" del issue (la sección vacía no se muestra).
  const ran = useRef(runSignal);
  useEffect(() => {
    if (runSignal === ran.current || !data) return;
    ran.current = runSignal;
    void (async () => {
      setBusy(true);
      setError(null);
      const res = await call<{ summary: string; generatedAt: string }>(`/api/track/issues/${issueId}/ai/summary`, { method: 'POST' });
      setBusy(false);
      if (res.ok) patch((p) => ({ ...p, summary: res.data }));
      else setError(t(aiErrorKey(res.error, 'ai.summaryError')));
    })();
  }, [runSignal, data, issueId, patch, t]);
  if (!data) return null;
  const { summary, generatedAt } = data.summary;
  if (hideEmpty && !summary && !busy && !error) return null;

  const run = async () => {
    setBusy(true);
    setError(null);
    const res = await call<{ summary: string; generatedAt: string }>(`/api/track/issues/${issueId}/ai/summary`, { method: 'POST' });
    setBusy(false);
    if (res.ok) patch((p) => ({ ...p, summary: res.data }));
    else setError(t(aiErrorKey(res.error, 'ai.summaryError')));
  };

  return (
    <section className="track-detail-section track-ai-summary" aria-label={t('ai.summary')} data-testid="track-ai-summary">
      <div className="track-x-head">
        <h2 className="track-section-title">{t('ai.summary')}</h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void run()} disabled={busy} aria-busy={busy} data-testid="track-ai-summarize">
          {busy ? t('ai.summarizing') : summary ? t('ai.resummarize') : t('ai.summarize')}
        </button>
      </div>
      {summary ? (
        <>
          <p className="track-ai-summary-text" data-testid="track-ai-summary-text">
            {summary}
          </p>
          {generatedAt && <p className="ui-help"><LocalText>{t('ai.summaryAt', { when: relDate(generatedAt, locale) })}</LocalText></p>}
        </>
      ) : (
        !error && <p className="ui-help">{t('ai.summaryEmpty')}</p>
      )}
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function AddRequestForm({ issueId, onDone, onCancel }: { issueId: string; onDone: (r: CustomerRequestDto) => void; onCancel: () => void }) {
  const t = useTranslations('trackTriage.customers');
  const [picked, setPicked] = useState<CustomerOption | null>(null);
  const [typed, setTyped] = useState('');
  const [important, setImportant] = useState(false);
  const [body, setBody] = useState('');
  const [source, setSource] = useState<RequestSource>('manual');
  const [sourceUrl, setSourceUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const free = typed.trim();
    if (!picked && !free) {
      setError(t('missingCustomer'));
      return;
    }
    setBusy(true);
    setError(null);
    const isEmail = /@/.test(free);
    const res = await call<CustomerRequestDto>(`/api/track/issues/${issueId}/customer-requests`, {
      method: 'POST',
      json: {
        companyId: picked?.kind === 'company' ? picked.id : undefined,
        contactId: picked?.kind === 'contact' ? picked.id : undefined,
        customerName: !picked && !isEmail ? free : undefined,
        customerEmail: !picked && isEmail ? free : undefined,
        important,
        body,
        source: picked && source === 'manual' ? 'crm' : source,
        sourceUrl: sourceUrl.trim() || undefined,
      },
    });
    setBusy(false);
    if (res.ok) onDone(res.data);
    else setError(res.error === 'invalid_email' ? t('invalidEmail') : res.error === 'invalid_url' ? t('invalidUrl') : t('error'));
  };

  return (
    <form
      className="track-request-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onCancel();
        }
      }}
      data-testid="track-request-form"
    >
      <CustomerPicker
        value={picked}
        autoFocus
        onPick={(o, text) => {
          setPicked(o);
          setTyped(text);
        }}
      />
      <p className="ui-help">{t('orName')}</p>
      <label className="sr-only" htmlFor={`rq-body-${issueId}`}>
        {t('quote')}
      </label>
      <textarea
        id={`rq-body-${issueId}`}
        className="textarea"
        rows={3}
        maxLength={5000}
        placeholder={t('quotePlaceholder')}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        data-testid="track-request-body"
      />
      <div className="track-request-form-row">
        <label className="ui-check">
          <input type="checkbox" checked={important} onChange={(e) => setImportant(e.target.checked)} data-testid="track-request-important-input" />
          {t('important')}
        </label>
        {/* Origen del pedido: menú con flechas (sin <select>). */}
        <span className="track-request-source">
          <Popover ariaLabel={`${t('source')}: ${t(`sources.${source}`)}`} className="track-qc-chip" width={200} trigger={<span>{t(`sources.${source}`)}</span>}>
            {(close) => (
              <OptionList
                value={source}
                options={REQUEST_SOURCES.map((s) => ({ value: s, label: t(`sources.${s}`) }))}
                onSelect={(v) => {
                  close();
                  setSource(v as RequestSource);
                }}
              />
            )}
          </Popover>
        </span>
        <input
          className="input track-request-url"
          type="url"
          inputMode="url"
          placeholder={t('sourceUrlPlaceholder')}
          aria-label={t('sourceUrl')}
          value={sourceUrl}
          maxLength={1000}
          onChange={(e) => setSourceUrl(e.target.value)}
        />
      </div>
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
      <div className="track-inline-form-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          {t('cancel')}
        </button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy} data-testid="track-request-save">
          {t('save')}
        </button>
      </div>
    </form>
  );
}

/** Conversación de Chat de un pedido (el link que deja Chat › Track). */
const CHAT_HREF = /^\/app\/chat\/inbox\/[A-Za-z0-9_-]+$/;
function chatConversations(rows: CustomerRequestDto[]): number {
  return new Set(rows.filter((r) => r.source === 'chat' && CHAT_HREF.test(r.sourceUrl)).map((r) => r.sourceUrl)).size;
}

/**
 * Responder a todos (como los tracker tickets de Intercom): un mensaje del
 * equipo a cada conversación de Chat vinculada al issue. Con el issue
 * terminado, el aviso invita a contarles a los clientes que ya está.
 */
function ChatReply({ issueId, count, done }: { issueId: string; count: number; done: boolean }) {
  const t = useTranslations('trackTriage.customers');
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [result, setResult] = useState<{ sent: number; skipped: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const close = () => {
    setOpen(false);
    setError(false);
    requestAnimationFrame(() => buttonRef.current?.focus());
  };
  const send = async () => {
    const text = body.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(false);
    const res = await call<{ sent: number; skipped: number }>(`/api/track/issues/${issueId}/customer-requests/reply`, { method: 'POST', json: { body: text } });
    setBusy(false);
    if (!res.ok) {
      setError(true);
      return;
    }
    setResult(res.data);
    setOpen(false);
    requestAnimationFrame(() => buttonRef.current?.focus());
  };

  return (
    <div className="track-chat-reply" data-testid="track-chat-reply" data-done={done ? 'true' : undefined}>
      {!open && (
        <div className="track-chat-reply-bar">
          {done && <p className="ui-help track-chat-reply-hint">{t('replyDoneHint', { count })}</p>}
          <button
            ref={buttonRef}
            type="button"
            className={done ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm'}
            onClick={() => {
              setBody((b) => b || t('replyDefault'));
              setResult(null);
              setOpen(true);
            }}
            data-testid="track-chat-reply-open"
          >
            {t('replyAll', { count })}
          </button>
        </div>
      )}
      {result && !open && (
        <p className="ui-help" role="status" data-testid="track-chat-reply-result">
          {t('replySent', { count: result.sent })}
          {result.skipped > 0 && <> {t('replySkipped', { count: result.skipped })}</>}
        </p>
      )}
      {open && (
        <form
          className="track-request-form"
          aria-label={t('replyTitle')}
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              close();
            } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void send();
            }
          }}
          data-testid="track-chat-reply-form"
        >
          <label className="label" htmlFor={`chat-reply-${issueId}`}>
            {t('replyTitle')}
          </label>
          <textarea
            id={`chat-reply-${issueId}`}
            className="textarea"
            rows={4}
            maxLength={5000}
            autoFocus
            value={body}
            onChange={(e) => setBody(e.target.value)}
            data-testid="track-chat-reply-body"
          />
          <p className="ui-help">{t('replyHelp')}</p>
          {error && (
            <p className="ui-error" role="alert">
              {t('replyError')}
            </p>
          )}
          <div className="track-inline-form-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={close}>
              {t('cancel')}
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !body.trim()} aria-busy={busy} data-testid="track-chat-reply-send">
              {t('replySend')}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function RequestsBlock({
  issueId,
  locale,
  hideEmpty = false,
  addSignal = 0,
  issueDone = false,
}: {
  issueId: string;
  locale: string;
  hideEmpty?: boolean;
  addSignal?: number;
  issueDone?: boolean;
}) {
  const t = useTranslations('trackTriage.customers');
  const { data, patch, error } = useIssueInsights(issueId);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    if (addSignal > 0) setAdding(true);
  }, [addSignal]);
  if (error && !data) return null;
  if (!data) return null;
  const rows = data.requests;
  if (hideEmpty && rows.length === 0 && !adding) return null;
  // Sin email (visitantes de Chat anónimos) el email llega vacío: cuenta por nombre, no como un solo cliente.
  const count = new Set(rows.map((r) => r.companyId || r.contactId || r.email || r.customer || r.id)).size;
  const chats = chatConversations(rows);

  return (
    <section className="track-detail-section track-requests" aria-label={t('title')} data-testid="track-requests">
      <div className="track-x-head">
        <h2 className="track-section-title">
          {t('title')}
          {rows.length > 0 && (
            <span className="ui-tab-count" data-testid="track-requests-count">
              {count}
            </span>
          )}
        </h2>
        {!adding && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(true)} data-testid="track-request-add">
            <span aria-hidden>+</span> {t('add')}
          </button>
        )}
      </div>
      {rows.length === 0 && !adding && <p className="ui-help">{t('empty')}</p>}
      {rows.length > 0 && (
        <ul className="track-request-list">
          {rows.map((r) => (
            <RequestRow
              key={r.id}
              r={r}
              locale={locale}
              onChange={(next) =>
                patch((p) => ({ ...p, requests: next ? p.requests.map((x) => (x.id === r.id ? next : x)) : p.requests.filter((x) => x.id !== r.id) }))
              }
            />
          ))}
        </ul>
      )}
      {chats > 0 && !adding && <ChatReply issueId={issueId} count={chats} done={issueDone} />}
      {adding && (
        <AddRequestForm
          issueId={issueId}
          onCancel={() => setAdding(false)}
          onDone={(r) => {
            setAdding(false);
            patch((p) => ({ ...p, requests: [...p.requests, r] }));
          }}
        />
      )}
    </section>
  );
}

// ---------- Agentes ----------

function SessionView({ s, locale, onChange }: { s: AgentSessionDto; locale: string; onChange: () => void }) {
  const t = useTranslations('trackTriage.agents');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const open = s.state !== 'stopped';

  const send = async () => {
    if (!reply.trim()) return;
    setBusy(true);
    setError(false);
    const res = await call(`/api/track/agent-sessions/${s.id}`, { method: 'POST', json: { body: reply.trim() } });
    setBusy(false);
    if (res.ok) {
      setReply('');
      onChange();
    } else setError(true);
  };
  const stop = async () => {
    setBusy(true);
    await call(`/api/track/agent-sessions/${s.id}`, { method: 'DELETE' });
    setBusy(false);
    onChange();
  };

  return (
    <div className="track-agent-session" data-testid="track-agent-session" data-state={s.state}>
      <div className="track-agent-head">
        <span className="track-agent-name">{s.agentName}</span>
        <span className={`track-agent-state is-${s.state}`} data-testid="track-agent-state">
          {t(`states.${s.state}`)}
        </span>
        {s.externalUrl && (
          <a href={s.externalUrl} target="_blank" rel="noreferrer" className="track-request-meta">
            {t('openExternal')}
          </a>
        )}
        {sessionIsOpen(s.state) && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void stop()} disabled={busy} data-testid="track-agent-stop">
            {t('stop')}
          </button>
        )}
      </div>
      <ol className="track-agent-activities">
        {s.activities.map((a) => (
          <li key={a.id} className={`track-agent-activity is-${a.type}`} data-testid="track-agent-activity" data-type={a.type}>
            <span className="track-agent-activity-type">{a.type === 'prompt' ? a.userName ?? t('types.prompt') : t(`types.${a.type}`)}</span>
            <div className="track-agent-activity-body">
              {a.type === 'response' || a.type === 'prompt' ? <MarkdownView source={a.body} /> : <p>{a.body}</p>}
            </div>
            <time className="track-request-meta" dateTime={a.createdAt}>
              <LocalText>{relDate(a.createdAt, locale)}</LocalText>
            </time>
          </li>
        ))}
        {s.activities.length === 0 && <li className="ui-help">{t('starting')}</li>}
      </ol>
      {open && (
        <form
          className="track-agent-reply"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label className="sr-only" htmlFor={`reply-${s.id}`}>
            {t('reply')}
          </label>
          <input
            id={`reply-${s.id}`}
            className="input"
            value={reply}
            maxLength={4000}
            onChange={(e) => setReply(e.target.value)}
            placeholder={s.state === 'awaiting_input' ? t('answerPlaceholder') : t('replyPlaceholder')}
            data-testid="track-agent-reply"
          />
          <button type="submit" className="btn btn-sm" disabled={busy || !reply.trim()} data-testid="track-agent-send">
            {t('send')}
          </button>
        </form>
      )}
      {error && (
        <p className="ui-error" role="alert">
          {t('error')}
        </p>
      )}
    </div>
  );
}

function AgentBlock({ issueId, locale, onIssueChange }: { issueId: string; locale: string; onIssueChange?: () => void }) {
  const t = useTranslations('trackTriage.agents');
  const { data, reload } = useIssueInsights(issueId);
  const [showOld, setShowOld] = useState(false);
  const sessions = data?.sessions ?? [];
  const current = sessions.find((s) => sessionIsOpen(s.state)) ?? null;
  const head = sessions[0] ?? null;
  const working = Boolean(head && (head.state === 'pending' || head.state === 'active'));
  const key = head ? `${head.id}:${head.state}:${head.activities.length}` : '';
  const seen = useRef<string | null>(null);
  const changed = useRef(onIssueChange);
  changed.current = onIssueChange;

  // Mientras el agente trabaja, se refresca hasta que responde.
  useEffect(() => {
    if (!working) return;
    const id = setInterval(() => {
      // Con la pestaña oculta no se consulta (al volver, el próximo intervalo la pone al día).
      if (document.visibilityState === 'visible') void reload();
    }, 2000);
    return () => clearInterval(id);
  }, [working, reload]);

  // Cuando la sesión avanza (respondió, preguntó o falló), el issue puede haber cambiado de estado.
  useEffect(() => {
    if (!data) return;
    if (seen.current !== null && seen.current !== key && !working) changed.current?.();
    seen.current = key;
  }, [data, key, working]);

  if (!data || sessions.length === 0) return null;
  const latest = current ?? sessions[0];
  const older = sessions.filter((s) => s.id !== latest.id);

  return (
    <section className="track-detail-section" aria-label={t('session')} data-testid="track-agent-block">
      <h2 className="track-section-title">{t('session')}</h2>
      <SessionView s={latest} locale={locale} onChange={() => void reload().then(() => onIssueChange?.())} />
      {older.length > 0 && (
        <>
          <button type="button" className="btn btn-ghost btn-sm" aria-expanded={showOld} onClick={() => setShowOld((v) => !v)}>
            {t('history', { count: older.length })}
          </button>
          {showOld && older.map((s) => <SessionView key={s.id} s={s} locale={locale} onChange={() => void reload()} />)}
        </>
      )}
    </section>
  );
}

/** Bloques de la columna principal del issue: resumen IA, pedidos de clientes y sesión del agente. */
export function IssueMainExtras({
  issueId,
  locale,
  onIssueChange,
  hideEmpty = false,
  summarizeSignal = 0,
  requestSignal = 0,
  issueDone = false,
}: {
  issueId: string;
  locale: string;
  /** Issue terminado: el bloque de pedidos invita a avisar en los chats vinculados. */
  issueDone?: boolean;
  onIssueChange?: () => void;
  /** Página del issue como Linear: sin resumen ni pedidos no se muestran (se agregan desde "+"). */
  hideEmpty?: boolean;
  summarizeSignal?: number;
  requestSignal?: number;
}) {
  return (
    <>
      <SummaryBlock issueId={issueId} locale={locale} hideEmpty={hideEmpty} runSignal={summarizeSignal} />
      <RequestsBlock issueId={issueId} locale={locale} hideEmpty={hideEmpty} addSignal={requestSignal} issueDone={issueDone} />
      <AgentBlock issueId={issueId} locale={locale} onIssueChange={onIssueChange} />
    </>
  );
}

/**
 * Rótulo de una propiedad del panel: el ícono a la vista, como las demás
 * propiedades del issue (estado, prioridad…), y el nombre para lectores de
 * pantalla y en el tooltip.
 */
function PropLabel({ icon, label }: { icon: 'clock' | 'flag' | 'user'; label: string }) {
  return (
    <dt className="track-x-prop-label" title={label}>
      <span className="track-prop-icon" aria-hidden>
        <TrackIcon name={icon} size={14} />
      </span>
      <span className="sr-only">{label}</span>
    </dt>
  );
}

/** Propiedades del panel lateral: SLA y agente (delegate). */
/**
 * Time in status (como Linear): el status actual y desde hace cuánto; al
 * abrirlo, el total de tiempo en cada status por el que pasó el issue.
 */
function StatusTimeProp({ data }: { data: StatusTime }) {
  const t = useTranslations('track.statusTime');
  const short = useShortDuration();
  const [open, setOpen] = useState(false);
  const now = data.totals.find((x) => x.key === data.currentKey) ?? null;
  return (
    <div className="track-x-prop track-status-time">
      <PropLabel icon="clock" label={t('label')} />
      <dd>
        <button
          type="button"
          className="track-status-time-btn"
          aria-expanded={open}
          aria-controls="track-status-time-list"
          onClick={() => setOpen((o) => !o)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && open) {
              e.stopPropagation();
              setOpen(false);
            }
          }}
          data-testid="track-issue-status-time"
        >
          <LocalText className="track-status-time-now">{t('inStatusFor', { status: now?.name ?? t('deleted'), time: short(data.currentMs) })}</LocalText>
          <TrackIcon name="chevronDown" size={10} />
        </button>
        {open && (
          <ul className="track-status-time-list" id="track-status-time-list" aria-label={t('breakdown')} data-testid="track-issue-status-time-list">
            {data.totals.map((x) => (
              <li key={x.key} className={x.key === data.currentKey ? 'is-current' : undefined} data-testid="track-issue-status-time-row">
                <StatusDot color={x.color} category={(x.category as Parameters<typeof StatusDot>[0]['category']) ?? null} />
                <span className="track-status-time-name">{x.name ?? t('deleted')}</span>
                <LocalText className="track-status-time-ms">{short(x.ms)}</LocalText>
              </li>
            ))}
          </ul>
        )}
      </dd>
    </div>
  );
}

/** Repos de Crew de quien mira (sus cuentas de GitHub en Fleet), si este servidor puede correr agentes. */
function useCrewRepos(enabled: boolean): string[] {
  const [repos, setRepos] = useState<string[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void (async () => {
      const res = await fetch('/api/crew/repos', { cache: 'no-store' }).catch(() => null);
      const body = (await res?.json().catch(() => null)) as { repos?: Array<{ repo: string }>; runner?: { ready?: boolean } } | null;
      if (alive && res?.ok && body?.runner?.ready) setRepos((body.repos ?? []).map((r) => r.repo).slice(0, 20));
    })();
    return () => {
      alive = false;
    };
  }, [enabled]);
  return repos;
}

export function IssueSideExtras({
  issueId,
  watch,
  crew = false,
  onIssueChange,
}: {
  issueId: string;
  watch?: string;
  /** Quien mira puede usar Crew: el issue se le puede delegar a Crew en uno de sus repos. */
  crew?: boolean;
  /** Delegar a Crew asigna el issue y lo pasa a "en curso": la página lo vuelve a leer. */
  onIssueChange?: () => void;
}) {
  const t = useTranslations('trackTriage');
  const tc = useTranslations('track.crew');
  const { data, reload } = useIssueInsights(issueId);
  const [error, setError] = useState<string | null>(null);
  const crewRepos = useCrewRepos(crew);
  const crewTasks = useIssueCrewTasks(issueId, crew);
  // Cambió la prioridad o el estado: el SLA se recalcula en el servidor.
  const seen = useRef(watch);
  useEffect(() => {
    if (seen.current === watch) return;
    seen.current = watch;
    void reload();
  }, [watch, reload]);
  if (!data) return null;
  // El delegate sigue siendo el agente de la última sesión hasta que se lo quita (como en Linear).
  const current = data.sessions.find((s) => s.state !== 'stopped') ?? null;
  // Sin sesión abierta, una tarea de Crew en curso del issue hace de delegate (Crew trabaja en ese repo).
  const crewNow = current ? null : (crewTasks.find((x) => crewActive(x.status)) ?? null);
  const crewName = (repo: string) => tc('delegateTo', { repo });

  const delegateCrew = async (repo: string) => {
    setError(null);
    const res = await call('/api/crew/tasks', { method: 'POST', json: { repo, trackIssueId: issueId } });
    if (res.ok) {
      void reloadIssueCrew(issueId);
      onIssueChange?.();
    } else setError(t('agents.error'));
  };

  const delegate = async (kind: string, agentId: string) => {
    setError(null);
    const res = await call(`/api/track/issues/${issueId}/agent`, { method: 'POST', json: { kind, agentId } });
    if (res.ok) void reload();
    else setError(t('agents.error'));
  };
  const remove = async () => {
    await call(`/api/track/issues/${issueId}/agent`, { method: 'DELETE' });
    void reload();
  };

  return (
    <dl className="track-x-props" data-testid="track-side-extras">
      {data.statusTime && data.statusTime.totals.length > 0 && <StatusTimeProp data={data.statusTime} />}
      {(data.slaEnabled || data.sla) && (
        <div className="track-x-prop">
          <PropLabel icon="flag" label={t('sla.label')} />
          <dd data-testid="track-issue-sla">
            {data.sla ? (
              data.sla.completedAt ? (
                <SlaChip dueAt={data.sla.dueAt} riskAt={data.sla.riskAt} completedAt={data.sla.completedAt} />
              ) : (
                <SlaChip dueAt={data.sla.dueAt} riskAt={data.sla.riskAt} />
              )
            ) : (
              <span className="track-x-muted">{t('sla.none')}</span>
            )}
          </dd>
        </div>
      )}
      <div className="track-x-prop">
        <PropLabel icon="user" label={t('agents.label')} />
        <dd>
          <Popover
            ariaLabel={t('agents.delegate')}
            width={240}
            trigger={
              <span data-testid="track-agent-trigger" data-crew={crewNow ? crewNow.repo : undefined} className={current || crewNow ? undefined : 'track-x-muted'}>
                {current ? current.agentName : crewNow ? crewName(crewNow.repo) : t('agents.none')}
              </span>
            }
          >
            {(close) => (
              <>
                {data.agents.length === 0 && crewRepos.length === 0 && <p className="ui-help track-x-menu-note">{t('agents.noAgents')}</p>}
                {data.agents.map((a) => (
                  <button
                    key={`${a.kind}:${a.id}`}
                    type="button"
                    role="menuitemradio"
                    aria-checked={current?.agentId === a.id}
                    className="track-menu-item"
                    onClick={() => {
                      close();
                      void delegate(a.kind, a.id);
                    }}
                    data-testid="track-agent-option"
                  >
                    <span className="track-menu-label">{a.name}</span>
                    {a.kind === 'external' && <span className="track-menu-meta">{t('agents.external')}</span>}
                  </button>
                ))}
                {crewRepos.length > 0 && (
                  <>
                    {data.agents.length > 0 && <div className="track-menu-sep" role="separator" />}
                    <p className="track-menu-heading" id={`track-crew-agents-${issueId}`}>
                      {tc('title')}
                    </p>
                    <div role="group" aria-labelledby={`track-crew-agents-${issueId}`}>
                      {crewRepos.map((repo) => (
                        <button
                          key={repo}
                          type="button"
                          role="menuitemradio"
                          aria-checked={crewNow?.repo === repo}
                          className="track-menu-item"
                          title={crewName(repo)}
                          onClick={() => {
                            close();
                            void delegateCrew(repo);
                          }}
                          data-testid="track-agent-crew-option"
                          data-repo={repo}
                        >
                          <span className="track-menu-label data">{repo}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
                {current && (
                  <button
                    type="button"
                    role="menuitem"
                    className="track-menu-item"
                    onClick={() => {
                      close();
                      void remove();
                    }}
                  >
                    <span className="track-menu-label">{t('agents.remove')}</span>
                  </button>
                )}
              </>
            )}
          </Popover>
          {error && (
            <p className="ui-error" role="alert">
              {error}
            </p>
          )}
        </dd>
      </div>
    </dl>
  );
}
