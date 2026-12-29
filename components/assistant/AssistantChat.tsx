'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { deliverComposeDraft } from '@/components/ai/compose-insert';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import type { ActionView } from '@/lib/assistant/engine';
import {
  ASSISTANT_APPLIED_EVENT,
  ASSISTANT_CHATS_EVENT,
  readEvents,
  toChatItems,
  type AssistantStatus,
  type ChatItem,
  type ChatPart,
  type StoredMessage,
} from './client';
import { MessageAttachments, PendingTray, useAttachments } from './Attachments';
import { Activity, AssistantMarkdown, RequestNotes, UserText, type StepPart } from './Parts';
import { CollapsedRows } from './Rows';
import TokenCard from './TokenCard';
import { TOKEN_TOOL } from '@/lib/assistant/token-card';
import { HoldScrollContext, useFollow } from './useFollow';

export interface PageInfo {
  path: string;
  title?: string;
  selection?: string;
}

const ERROR_KEYS = new Set(['attachment_not_found', 'offline', 'server_error', 'not_configured', 'ai_disabled', 'quota_exceeded', 'rate_limited', 'provider_auth', 'provider_error', 'network']);

function errorKey(code: string | undefined): string {
  return `errors.${code && ERROR_KEYS.has(code) ? code : 'provider_error'}`;
}

/** Valor de un campo de la tarjeta: completo; si es largo, se abre con un expansor (se ve todo lo que se va a escribir). */
function DetailValue({ value, full = false }: { value: string; full?: boolean }) {
  const t = useTranslations('assistant');
  // Un texto que se va a mandar o a dejar en un chat (un programado, un borrador, una nota): siempre entero, con sus
  // saltos de línea, sin plegar nada.
  if (full) return <span className="asst-detail-full asst-detail-text">{value}</span>;
  // Una lista (una carpeta o un chat por renglón): los primeros renglones y "Mostrar las N" (sin scroll propio).
  const lines = value.split('\n');
  if (lines.length > 1 && lines.length <= 2000 && lines.every((l) => l.length <= 300)) return <CollapsedRows rows={lines} />;
  // Hasta unos 600 caracteres se ve entero (un mensaje común); más largo, se abre con el expansor.
  if (value.length <= 600) return <span className="asst-detail-full">{value}</span>;
  return (
    <details className="asst-action-long">
      <summary>
        {value.split('\n')[0].slice(0, 120)}… <span className="muted">({t('action.showAll', { count: value.length })})</span>
      </summary>
      <pre>{value}</pre>
    </details>
  );
}

/** La zona horaria del navegador (las horas de las tarjetas se leen y se muestran en ella). */
function browserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

/** Tarjeta de confirmación: resumen, qué cambia y Confirmar / Cancelar (tipeado si es destructiva). */
function ActionCard({ action, onDecided, onGranted }: { action: ActionView; onDecided: (a: ActionView) => void; onGranted?: () => void }) {
  const t = useTranslations('assistant');
  const locale = useLocale();
  const router = useRouter();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsText = action.destructive && action.confirmText;
  const matches = !needsText || typed.trim().toLowerCase() === action.confirmText!.trim().toLowerCase();

  /** El permiso para leer chats: "esta vez", "siempre" o "no" (no se tipea nada). */
  const consent = action.tool === 'grant_chat_access';

  async function decide(decision: 'confirm' | 'cancel', option?: 'once' | 'always') {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/assistant/actions/${action.id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision, typed, locale, ...(option ? { option } : {}) }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { action?: ActionView; error?: string } | null;
    setBusy(false);
    if (data?.action) onDecided(data.action);
    if (!res?.ok) {
      setError(t(`actionErrors.${data?.error && ['forbidden', 'confirm_text_mismatch', 'not_pending', 'not_found'].includes(data.error) ? data.error : 'failed'}`));
      return;
    }
    // Con el permiso dado, el asistente sigue solo con lo que se le había pedido.
    if (consent && decision === 'confirm' && data?.action?.status === 'done') {
      onGranted?.();
      return;
    }
    if (decision === 'confirm' && data?.action?.status === 'done') {
      // Borradores de respuesta (Lines): al campo del chat si está abierto, o cuando se abra. Nunca se mandan.
      for (const d of data.action.result?.drafts ?? []) deliverComposeDraft(d.chatId, d.text);
      window.dispatchEvent(new CustomEvent(ASSISTANT_APPLIED_EVENT, { detail: { tool: action.tool } }));
      router.refresh();
    }
  }

  const pending = action.status === 'pending';
  return (
    <div
      className={`asst-action${action.destructive ? ' is-destructive' : ''}${consent ? ' is-consent' : ''}`}
      data-testid="assistant-action"
      data-kind={consent ? 'consent' : 'change'}
      data-status={action.status}
    >
      <p className="asst-action-kicker">{consent ? t('consentCard.kicker') : action.destructive ? t('action.destructive') : t('action.review')}</p>
      <p className="asst-action-summary">{action.summary}</p>
      {/* El cuerpo: la barra de botones se pega abajo solo dentro de él, así nunca tapa el resumen de arriba. */}
      <div className="asst-action-body">
      {action.details.length > 0 && (
        <dl className="asst-action-details">
          {action.details.map((d, i) => (
            <div key={i}>
              <dt>{d.label}</dt>
              <dd>
                {d.before != null && d.before !== '' && (
                  <>
                    <del>{d.before}</del>
                    <span aria-hidden="true"> → </span>
                  </>
                )}
                <DetailValue value={d.after} full={d.full === true} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {pending ? (
        // La barra de Confirmar / Cancelar queda pegada abajo de la charla mientras se recorre una tarjeta larga.
        <div className="asst-action-bar" data-testid="assistant-action-bar">
          {needsText && (
            <label className="asst-action-typed">
              <span>{t('action.typeToConfirm', { text: action.confirmText! })}</span>
              <input
                className="input"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && matches) {
                    e.preventDefault();
                    void decide('confirm');
                  }
                }}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
          )}
          {consent ? (
            <div className="asst-action-buttons">
              <button type="button" className="btn btn-sm btn-primary" data-testid="assistant-consent-once" onClick={() => void decide('confirm', 'once')} disabled={busy}>
                {t('consentCard.once')}
              </button>
              <button type="button" className="btn btn-sm" data-testid="assistant-consent-always" onClick={() => void decide('confirm', 'always')} disabled={busy}>
                {t('consentCard.always')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" data-testid="assistant-consent-deny" onClick={() => void decide('cancel')} disabled={busy}>
                {t('consentCard.deny')}
              </button>
            </div>
          ) : (
          <div className="asst-action-buttons">
            <button
              type="button"
              className={`btn btn-sm btn-primary${action.destructive ? ' btn-danger' : ''}`}
              onClick={() => void decide('confirm')}
              disabled={busy || !matches}
            >
              {busy ? (action.working ?? t('action.working')) : t('action.confirm')}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void decide('cancel')} disabled={busy}>
              {t('action.cancel')}
            </button>
          </div>
          )}
        </div>
      ) : (
        <p className={`asst-action-result is-${action.status}${action.result?.partial ? ' is-partial' : ''}`} role="status">
          {action.status === 'done' && action.result?.partial && <strong>{t('action.partial')}. </strong>}
          {action.status === 'done'
            ? action.result?.message || t('action.done')
            : action.status === 'cancelled'
              ? consent
                ? t('consentCard.denied')
                : t('action.cancelled')
              : action.status === 'running'
                ? (action.working ?? t('action.working'))
                : t('action.failed', { error: action.result?.error ?? '' })}
          {action.status === 'done' && action.result?.href && (
            <>
              {' '}
              <Link href={action.result.href}>{t('action.open')}</Link>
            </>
          )}
          {/* Un borrador confirmado se puede volver a poner en el campo del chat (otra pestaña, o si no llegó). */}
          {action.status === 'done' &&
            (action.result?.drafts ?? []).map((d, i) => (
              <button key={i} type="button" className="btn btn-ghost btn-sm asst-draft-again" data-testid="assistant-draft-again" onClick={() => deliverComposeDraft(d.chatId, d.text)}>
                {t('action.putDraft')}
              </button>
            ))}
        </p>
      )}
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * La charla: mensajes, tarjetas de herramientas y de acciones, y el campo
 * para escribir. La comparten el panel lateral y la página del asistente.
 */
export default function AssistantChat({
  conversationId,
  onConversation,
  status,
  statusError,
  page,
  suggestions,
  initialPrompt,
  compact = false,
  inputRef: externalInputRef,
}: {
  conversationId: string | null;
  onConversation: (id: string, title: string) => void;
  status: AssistantStatus | null;
  statusError?: boolean;
  page: PageInfo | null;
  suggestions: string[];
  initialPrompt?: string | null;
  compact?: boolean;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const t = useTranslations('assistant');
  const locale = useLocale();
  const [items, setItems] = useState<ChatItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const ownRef = useRef<HTMLTextAreaElement>(null);
  const inputRef = externalInputRef ?? ownRef;
  const listRef = useRef<HTMLDivElement>(null);
  /** La charla que creó este componente al mandar (no se recarga encima del stream). */
  const createdRef = useRef<string | null>(null);
  const sentInitial = useRef(false);
  const att = useAttachments();
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);

  const [hasMore, setHasMore] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);

  const load = useCallback(async (id: string) => {
    setLoading(true);
    setLoadError(false);
    const res = await fetch(`/api/assistant/conversations/${id}`).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { messages?: StoredMessage[]; actions?: ActionView[]; hasMore?: boolean } | null;
    setLoading(false);
    if (!res?.ok || !data?.messages) {
      setLoadError(true);
      setItems([]);
      return;
    }
    setItems(toChatItems(data.messages, data.actions ?? []));
    setHasMore(Boolean(data.hasMore));
  }, []);

  /** Charlas largas: los mensajes anteriores de a 100. */
  async function loadEarlier() {
    const oldest = items[0];
    if (!conversationId || !oldest || loadingEarlier) return;
    setLoadingEarlier(true);
    const res = await fetch(`/api/assistant/conversations/${conversationId}?before=${encodeURIComponent(oldest.id)}`).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { messages?: StoredMessage[]; actions?: ActionView[]; hasMore?: boolean } | null;
    setLoadingEarlier(false);
    if (!res?.ok || !data?.messages) return;
    setItems((prev) => [...toChatItems(data.messages!, data.actions ?? []), ...prev]);
    setHasMore(Boolean(data.hasMore));
  }

  useEffect(() => {
    if (!conversationId) {
      setItems([]);
      setLoadError(false);
      return;
    }
    if (createdRef.current === conversationId) return;
    void load(conversationId);
  }, [conversationId, load]);

  // Una sola barra de scroll: la charla. Abre en el último mensaje y sigue lo nuevo solo si estabas al final.
  const { hold: holdScroll, follow, showJump } = useFollow(listRef, status?.state === 'ready');
  const [pastedNote, setPastedNote] = useState(false);
  /** El campo crece con el texto hasta un tope (después scrollea), como en ChatGPT. */
  const grow = useCallback((el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, []);
  useEffect(() => {
    if (!draft) grow(inputRef.current);
  }, [draft, grow, inputRef]);
  const pastedCount = useRef(0);

  const updateAction = useCallback((a: ActionView) => {
    setItems((prev) => prev.map((m) => ({ ...m, parts: m.parts.map((p) => (p.type === 'action' && p.action.id === a.id ? { ...p, action: a } : p)) })));
  }, []);

  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      const files = att.ready;
      if ((!text && !files.length) || busy || att.uploading || att.failed) return;
      setDraft('');
      setBusy(true);
      follow();
      const userItem: ChatItem = { id: `u-${Date.now()}`, role: 'user', content: text, parts: [], attachments: files };
      const replyId = `a-${Date.now()}`;
      setItems((prev) => [...prev, userItem, { id: replyId, role: 'assistant', content: '', parts: [], streaming: true, waiting: true }]);
      const patch = (fn: (m: ChatItem) => ChatItem) => setItems((prev) => prev.map((m) => (m.id === replyId ? fn(m) : m)));
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ conversationId, message: text, page, locale, timeZone: browserTimeZone(), ...(files.length ? { attachments: files.map((f) => f.id) } : {}) }),
      }).catch(() => null);
      if (!res || !res.ok || !res.body) {
        // No llegó: el texto y los adjuntos vuelven al campo para reintentar. Sin red, sin respuesta del servidor o un error con código.
        const data = (await res?.json().catch(() => null)) as { error?: string } | null;
        const code = !res ? (typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'network') : (data?.error ?? (res.status >= 500 ? 'server_error' : 'provider_error'));
        setItems((prev) => prev.filter((m) => m.id !== userItem.id).map((m) => (m.id === replyId ? { ...m, streaming: false, error: code, failedSend: true } : m)));
        setDraft(text);
        setBusy(false);
        window.setTimeout(() => inputRef.current?.focus(), 0);
        return;
      }
      // El servidor la tomó: la bandeja se vacía y los avisos de los intentos que no llegaron se van.
      att.clear();
      setPastedNote(false);
      setItems((prev) => prev.filter((m) => !m.failedSend));
      await readEvents(res, (e) => {
        if (e.type === 'conversation') {
          createdRef.current = e.id;
          onConversation(e.id, e.title);
          window.dispatchEvent(new CustomEvent(ASSISTANT_CHATS_EVENT));
        } else if (e.type === 'text') {
          patch((m) => ({ ...m, content: m.content + e.delta, waiting: false }));
        } else if (e.type === 'reasoning') {
          patch((m) => {
            const last = m.parts[m.parts.length - 1];
            if (last?.type === 'reasoning' && last.ms === null) return { ...m, waiting: false, parts: [...m.parts.slice(0, -1), { ...last, text: last.text + e.delta }] };
            return { ...m, waiting: false, parts: [...m.parts, { type: 'reasoning', key: `${replyId}-r${m.parts.length}`, text: e.delta, ms: null }] };
          });
        } else if (e.type === 'reasoning-end') {
          patch((m) => ({ ...m, waiting: true, parts: m.parts.map((p) => (p.type === 'reasoning' && p.ms === null ? { ...p, ms: e.ms } : p)) }));
        } else if (e.type === 'tool') {
          patch((m) => ({ ...m, waiting: false, parts: [...m.parts, { type: 'tool', callId: e.callId, tool: e.tool, input: e.input, running: true }] }));
        } else if (e.type === 'tool-result') {
          patch((m) => ({
            ...m,
            waiting: true,
            parts: m.parts.map((p) => (p.type === 'tool' && p.callId === e.callId ? { ...p, output: e.output, ok: e.ok, running: false } : p)),
          }));
        } else if (e.type === 'action') {
          patch((m) => ({ ...m, parts: [...m.parts, { type: 'action', action: e.action }] }));
        } else if (e.type === 'notice') {
          patch((m) => (e.code === 'step_limit' ? { ...m, limit: e.steps ?? 0 } : { ...m, notice: e.code }));
        } else if (e.type === 'error') {
          patch((m) => ({ ...m, error: e.code, waiting: false }));
        } else if (e.type === 'done') {
          patch((m) => ({ ...m, streaming: false, waiting: false }));
        }
      }).catch(() => patch((m) => ({ ...m, error: m.error ?? 'network' })));
      patch((m) => ({
        ...m,
        streaming: false,
        waiting: false,
        parts: m.parts.map((p) => (p.type === 'tool' && p.running ? { ...p, running: false } : p.type === 'reasoning' && p.ms === null ? { ...p, ms: 0 } : p)),
      }));
      setBusy(false);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    },
    [busy, conversationId, page, locale, onConversation, inputRef, att, follow],
  );

  // Con el permiso dado, el asistente sigue solo. Si la respuesta que trajo la tarjeta todavía está llegando,
  // `send` no manda nada (busy): el "seguí" espera a que termine en vez de perderse.
  const [continueQueued, setContinueQueued] = useState<string | null>(null);
  useEffect(() => {
    if (!continueQueued || busy) return;
    setContinueQueued(null);
    void send(continueQueued);
  }, [continueQueued, busy, send]);

  // Pregunta que llega desde el inicio (?q=) o desde ⌘K: se manda una vez.
  useEffect(() => {
    if (!initialPrompt || sentInitial.current || status?.state !== 'ready') return;
    sentInitial.current = true;
    void send(initialPrompt);
  }, [initialPrompt, status, send]);

  if (statusError) {
    return (
      <div className="asst-state" role="alert">
        <p>{t('errors.status')}</p>
      </div>
    );
  }
  if (!status) {
    return (
      <div className="asst-state" role="status">
        <p className="muted">{t('loading')}</p>
      </div>
    );
  }
  if (status.state !== 'ready') {
    return (
      <div className="asst-state" data-testid="assistant-not-configured">
        <p className="asst-state-title">{status.state === 'disabled' ? t('notConfigured.disabledTitle') : t('notConfigured.title')}</p>
        <p className="muted">{status.admin ? t('notConfigured.admin') : t('notConfigured.member')}</p>
      </div>
    );
  }

  return (
    <div
      className={`asst-chat${compact ? ' is-compact' : ''}${dragging ? ' is-dragging' : ''}`}
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setDragging(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        att.add(e.dataTransfer.files);
        inputRef.current?.focus();
      }}
    >
      {dragging && (
        <div className="asst-drop" data-testid="assistant-drop" aria-hidden="true">
          <p>{t('attach.drop')}</p>
        </div>
      )}
      <HoldScrollContext.Provider value={holdScroll}>
      <div className="asst-messages" ref={listRef} aria-live="polite" aria-busy={busy || loading} data-testid="assistant-messages">
        {loading ? (
          <p className="muted" role="status">
            {t('loading')}
          </p>
        ) : loadError ? (
          <p className="form-error" role="alert">
            {t('errors.load')}
          </p>
        ) : items.length === 0 ? (
          <div className="asst-empty">
            <p className="asst-empty-title">{t('empty.title')}</p>
            <p className="muted">{t('empty.body')}</p>
            <ul className="asst-suggestions" aria-label={t('empty.suggestions')}>
              {suggestions.map((s) => (
                <li key={s}>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void send(s)}>
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <>
          {hasMore && (
            <button type="button" className="btn btn-ghost btn-sm asst-load-earlier" onClick={() => void loadEarlier()} disabled={loadingEarlier}>
              {loadingEarlier ? t('loading') : t('loadEarlier')}
            </button>
          )}
          {items.map((m, index) => {
            const steps = m.parts.filter((p): p is StepPart => p.type !== 'action');
            const actions = m.parts.filter((p): p is Extract<ChatPart, { type: 'action' }> => p.type === 'action');
            // Trabajando: antes de la primera palabra, entre herramientas o con una herramienta corriendo.
            const live = Boolean(m.streaming) && !m.error && (Boolean(m.waiting) || !m.content || steps.some((p) => (p.type === 'tool' ? p.running : p.ms === null)));
            return (
              <div key={m.id} className={`asst-msg asst-msg-${m.role}`} data-testid={`assistant-msg-${m.role}`}>
                {m.role === 'assistant' && (steps.length > 0 || live) && <Activity parts={steps} live={live} />}
                {m.attachments && m.attachments.length > 0 && <MessageAttachments files={m.attachments} />}
                {m.notice === 'no_vision' && (
                  <p className="asst-notice muted" role="status" data-testid="assistant-notice">
                    {t('attach.noVision')}
                  </p>
                )}
                {m.content && (m.role === 'user' ? <UserText text={m.content} /> : <AssistantMarkdown text={m.content} streaming={Boolean(m.streaming)} />)}
                {m.role === 'assistant' && <RequestNotes parts={steps} />}
                {actions.map((p) =>
                  // Un token de API tiene su propia tarjeta: se crea con su botón y el valor se muestra una sola vez ahí.
                  p.action.tool === TOKEN_TOOL ? (
                    <TokenCard key={p.action.id} action={p.action} onDecided={updateAction} />
                  ) : (
                    <ActionCard key={p.action.id} action={p.action} onDecided={updateAction} onGranted={() => setContinueQueued(t('consentCard.continue'))} />
                  ),
                )}
                {m.role === 'assistant' && m.limit != null && (
                  // Llegó al tope de pasos (servidor): lo dice y, en la última respuesta, ofrece seguir con otro pedido.
                  <div className="asst-limit" data-testid="assistant-step-limit">
                    <p className="asst-notice muted" role="status">
                      {t('stepLimit.notice', { steps: m.limit })}
                    </p>
                    {index === items.length - 1 && !m.streaming && (
                      <button type="button" className="btn btn-secondary btn-sm" data-testid="assistant-continue" disabled={busy} onClick={() => void send(t('stepLimit.message'))}>
                        {t('stepLimit.continue')}
                      </button>
                    )}
                  </div>
                )}
                {m.error && (
                  <p className="form-error" role="alert">
                    {t(errorKey(m.error))}
                  </p>
                )}
              </div>
            );
          })}
          </>
        )}
      </div>
      </HoldScrollContext.Provider>
      {showJump && (
        <div className="asst-jump-wrap">
          <button type="button" className="btn btn-secondary btn-sm asst-jump" data-testid="assistant-jump"
            onClick={() => {
              follow();
              // El botón se va: el foco pasa al campo.
              inputRef.current?.focus({ preventScroll: true });
            }}
          >
            <span aria-hidden="true">↓</span> {t('jumpToLatest')}
          </button>
        </div>
      )}
      <form
        className="asst-form"
        onSubmit={(e) => {
          e.preventDefault();
          void send(draft);
        }}
      >
        {page?.selection && <p className="asst-context muted">{t('usingSelection')}</p>}
        {pastedNote && att.items.length > 0 && <p className="asst-context muted">{t('attach.pasted')}</p>}
        <div className="asst-composer">
          <PendingTray items={att.items} limitHit={att.limitHit} onRemove={att.remove} />
          <input
            ref={fileRef}
            type="file"
            multiple
            hidden
            data-testid="assistant-file-input"
            onChange={(e) => {
              if (e.target.files) att.add(e.target.files);
              e.target.value = '';
              inputRef.current?.focus();
            }}
          />
          <label className="sr-only" htmlFor={compact ? 'asst-input-panel' : 'asst-input-page'}>
            {t('placeholder')}
          </label>
          <textarea
            id={compact ? 'asst-input-panel' : 'asst-input-page'}
            // El panel tiene su propio + y poco lugar: sin el micrófono flotante del dictado.
            data-voice-off={compact ? '' : undefined}
            ref={inputRef}
            className="asst-input"
            rows={1}
            value={draft}
            maxLength={4000}
            placeholder={t('placeholder')}
            onChange={(e) => {
              setDraft(e.target.value);
              grow(e.currentTarget);
            }}
            onPaste={(e) => {
              // Una imagen o archivo copiado se adjunta; el texto se pega como siempre.
              const files = Array.from(e.clipboardData.files);
              if (files.length) {
                e.preventDefault();
                att.add(files);
                return;
              }
              // Un texto largo (un JSON exportado) no entra en el mensaje: va como archivo, entero.
              const pasted = e.clipboardData.getData('text/plain');
              if (pasted.length > 3000 || draft.length + pasted.length > 4000) {
                e.preventDefault();
                const json = /^\s*[[{]/.test(pasted);
                pastedCount.current += 1;
                const name = t('attach.pastedName', { n: pastedCount.current, ext: json ? 'json' : 'txt' });
                att.add([new File([pasted], name, { type: json ? 'application/json' : 'text/plain' })]);
                setPastedNote(true);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send(draft);
              }
            }}
          />
          <div className="asst-composer-bar">
            <button type="button" className="asst-icon-btn asst-attach" aria-label={t('attach.add')} title={t('attach.add')} onClick={() => fileRef.current?.click()}>
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" fill="none" />
              </svg>
            </button>
            <button type="submit" className="btn btn-primary btn-sm asst-send" disabled={busy || att.uploading || att.failed || (!draft.trim() && !att.ready.length)}>
              {busy ? t('sending') : t('send')}
            </button>
          </div>
        </div>
        <p className="asst-foot muted">{t('foot')}</p>
      </form>
    </div>
  );
}
