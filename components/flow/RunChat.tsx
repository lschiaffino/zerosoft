'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import Icon from '@/components/app/icons';
import { useScrollAnchor } from '@/components/ui/useScrollAnchor';
import type { RunChatDto, RunChatItem } from '@/lib/flow-run-chat';
import { parseDbUtc } from '@/lib/utils';
import { formatDuration, i18nKey, pretty, RUN_BADGE, stepErrorInfo } from './flow-ui';

/**
 * Una corrida de Flow como chat con su agente (como los Loops de Linear): lo
 * que hizo paso a paso (lo que le pidió el flow, lo que respondió, cada paso
 * con su salida, las esperas de aprobación), en vivo mientras corre, y un
 * campo para seguir la conversación. Se abre como panel lateral desde la
 * lista de corridas de Flow y desde el issue de Track donde se disparó.
 */

interface Props {
  runId: string;
  onClose: () => void;
}

/** Cada cuánto se refresca mientras la corrida anda (o espera una aprobación). */
const POLL_MS = 2000;
const POLL_WAITING_MS = 6000;

type Pending = { id: string; text: string };

export default function RunChat({ runId, onClose }: Props) {
  const t = useTranslations('flow.runChat');
  const tn = useTranslations('flow.nodes');
  const ts = useTranslations('flow.stepStatus');
  const tr = useTranslations('flow.runs.status');
  const te = useTranslations('flow.stepErrors');
  const format = useFormatter();
  const locale = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const titleId = useId();
  const [chat, setChat] = useState<RunChatDto | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [text, setText] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const anchor = useScrollAnchor(listRef, [chat?.items.length ?? 0, pending?.id ?? '', chat?.run.status ?? ''], 'frc-');

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  const load = useCallback(async () => {
    const res = await fetch(`/api/flow/runs/${runId}/chat`, { cache: 'no-store' }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { chat?: RunChatDto } | null;
    if (!res?.ok || !data?.chat) {
      setLoadError(true);
      return;
    }
    setLoadError(false);
    setChat(data.chat);
  }, [runId]);

  useEffect(() => {
    setChat(null);
    void load().then(() => requestAnimationFrame(() => anchor.toBottom()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  // En vivo: mientras corre se pide cada 2 s; esperando una aprobación, cada 6 s.
  const status = chat?.run.status;
  useEffect(() => {
    if (status !== 'queued' && status !== 'running' && status !== 'waiting') return;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, status === 'waiting' ? POLL_WAITING_MS : POLL_MS);
    return () => clearInterval(id);
  }, [status, load]);

  function close() {
    ref.current?.close();
    onClose();
  }

  async function send(e?: FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body || pending || !chat || chat.blocked) return;
    setPending({ id: `p-${Date.now()}`, text: body });
    setText('');
    setSendError(null);
    requestAnimationFrame(() => anchor.toBottom());
    const res = await fetch(`/api/flow/runs/${runId}/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: body, locale }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { chat?: RunChatDto; error?: string } | null;
    setPending(null);
    if (!res?.ok || !data?.chat) {
      const code = data?.error ?? 'generic';
      setSendError(t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic'));
      setText(body);
      requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }
    setChat(data.chat);
    requestAnimationFrame(() => {
      anchor.toBottom();
      inputRef.current?.focus();
    });
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  }

  function toggle(id: string) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const nodeTitle = (type: string) => (tn.has(`${i18nKey(type)}.title`) ? tn(`${i18nKey(type)}.title`) : type);
  const time = (at: string) => format.dateTime(parseDbUtc(at), { timeStyle: 'short' });
  const errorText = (raw: string) => {
    const info = stepErrorInfo(raw);
    return info && te.has(info.key) ? te(info.key, info.values ?? {}) : raw;
  };
  const agentLabel = chat?.agentName ?? t('agent');

  function renderItem(it: RunChatItem) {
    switch (it.kind) {
      case 'start':
        return (
          <li key={it.id} id={`frc-${it.id}`} className="frc-event" data-kind="start">
            <span className="frc-event-icon" aria-hidden="true">
              <Icon name="flow" size={12} />
            </span>
            <span className="frc-event-text">
              {it.by ? t('startBy', { who: it.by }) : t('start')}
              {it.issue && (
                <span className="frc-issue">
                  <span className="data">{it.issue.identifier}</span> {it.issue.title}
                </span>
              )}
            </span>
            <time className="frc-time" dateTime={it.at} suppressHydrationWarning>
              {time(it.at)}
            </time>
          </li>
        );
      case 'prompt':
        return (
          <li key={it.id} id={`frc-${it.id}`} className="frc-msg is-flow" data-kind="prompt">
            <p className="frc-author">
              {t('flow')} <span className="frc-node data">{it.nodeId}</span>
            </p>
            <div className="frc-body">{it.text}</div>
          </li>
        );
      case 'agent': {
        const working = it.status === 'running';
        return (
          <li key={it.id} id={`frc-${it.id}`} className="frc-msg is-agent" data-kind="agent" data-status={it.status}>
            <p className="frc-author">
              {it.nodeType === 'ai.agent' ? agentLabel : nodeTitle(it.nodeType)}
              {!working && (
                <time className="frc-time" dateTime={it.at} suppressHydrationWarning>
                  {time(it.at)}
                </time>
              )}
            </p>
            {working ? (
              <p className="frc-working" role="status">
                {t('working')}
              </p>
            ) : it.error ? (
              <p className="frc-error">{errorText(it.error)}</p>
            ) : (
              <div className="frc-body">{it.text || <span className="frc-muted">{t('noReply')}</span>}</div>
            )}
            {it.tools.length > 0 && <p className="frc-tools data">{t('tools', { tools: it.tools.join(', ') })}</p>}
          </li>
        );
      }
      case 'step': {
        const isOpen = open.has(it.id);
        const canOpen = it.output !== null || it.input !== null;
        return (
          <li key={it.id} id={`frc-${it.id}`} className="frc-step" data-kind="step" data-status={it.status}>
            <button
              type="button"
              className="frc-step-head"
              aria-expanded={canOpen ? isOpen : undefined}
              disabled={!canOpen}
              onClick={() => toggle(it.id)}
              data-testid="frc-step-toggle"
            >
              <span className="frc-step-chevron" aria-hidden="true">
                {canOpen ? <Icon name="chevronRight" size={12} /> : null}
              </span>
              <span className="frc-step-name">
                {nodeTitle(it.nodeType)} <span className="data frc-muted">{it.nodeId}</span>
              </span>
              <span className={`badge ${it.dry ? '' : (RUN_BADGE[it.status] ?? '')}`}>{it.dry ? ts('dryRun') : ts(it.status)}</span>
              <span className="frc-step-time data frc-muted">{formatDuration(it.startedAt, it.finishedAt)}</span>
            </button>
            {it.error && <p className="frc-error frc-step-error">{errorText(it.error)}</p>}
            {isOpen && (
              <div className="frc-step-io">
                {it.input !== null && (
                  <div>
                    <p className="label">{t('input')}</p>
                    <pre className="frc-json">{pretty(it.input)}</pre>
                  </div>
                )}
                <div>
                  <p className="label">{t('output')}</p>
                  <pre className="frc-json">{pretty(it.output)}</pre>
                </div>
              </div>
            )}
          </li>
        );
      }
      case 'approval':
        return (
          <li key={it.id} id={`frc-${it.id}`} className="frc-approval" data-kind="approval" data-state={it.state}>
            <p className="frc-approval-head">
              <span className={`badge ${it.state === 'pending' ? 'badge-warn' : it.state === 'approved' ? 'badge-ok' : it.state === 'rejected' ? 'badge-bad' : ''}`}>
                {t(`approval.${it.state}`)}
              </span>
              {it.recipients > 0 && <span className="frc-muted">{t('approval.sentTo', { count: it.recipients })}</span>}
            </p>
            {it.subject && <p className="frc-approval-subject">{it.subject}</p>}
            {it.message && <div className="frc-body">{it.message}</div>}
            {it.comment && <p className="frc-muted">{t('approval.comment', { comment: it.comment })}</p>}
          </li>
        );
      case 'person':
        return (
          <li key={it.id} id={`frc-${it.id}`} className="frc-msg is-person" data-kind="person">
            <p className="frc-author">
              {it.mine ? t('you') : (it.author ?? t('you'))}
              <time className="frc-time" dateTime={it.at} suppressHydrationWarning>
                {time(it.at)}
              </time>
            </p>
            <div className="frc-body">{it.text}</div>
          </li>
        );
      case 'reply':
        return (
          <li key={it.id} id={`frc-${it.id}`} className="frc-msg is-agent" data-kind="reply">
            <p className="frc-author">
              {agentLabel}
              <time className="frc-time" dateTime={it.at} suppressHydrationWarning>
                {time(it.at)}
              </time>
            </p>
            <div className="frc-body">{it.text}</div>
            {it.tools.length > 0 && <p className="frc-tools data">{t('tools', { tools: it.tools.join(', ') })}</p>}
          </li>
        );
      case 'end':
        return (
          <li key={it.id} id={`frc-${it.id}`} className="frc-event" data-kind="end" data-status={it.status}>
            <span className="frc-event-icon" aria-hidden="true">
              <Icon name={it.status === 'success' ? 'check' : 'close'} size={12} />
            </span>
            <span className="frc-event-text">
              {it.status === 'success' ? t('endSuccess') : t('endFailed')}
              {it.error && <span className="frc-error">{errorText(it.error.replace(/^[A-Za-z0-9_-]+: /, ''))}</span>}
            </span>
            <time className="frc-time" dateTime={it.at} suppressHydrationWarning>
              {time(it.at)}
            </time>
          </li>
        );
      default:
        return null;
    }
  }

  const live = status === 'queued' || status === 'running';
  const blocked = chat?.blocked ?? null;

  return (
    <dialog
      ref={ref}
      className="ui-drawer frc"
      aria-labelledby={titleId}
      data-testid="flow-run-chat"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="ui-drawer-head frc-head">
        <div className="frc-head-main">
          <h2 id={titleId} className="ui-drawer-title frc-title">
            {chat ? t('title', { flow: chat.run.flowName }) : t('loading')}
          </h2>
          {chat && (
            <p className="frc-head-meta">
              <span className={`badge ${RUN_BADGE[chat.run.held ? 'held' : chat.run.status] ?? ''}`} data-testid="frc-status" data-status={chat.run.status}>
                {tr(chat.run.status)}
              </span>
              {chat.run.dryRun && <span className="badge">{t('dryRun')}</span>}
              {live && (
                <span className="frc-live" data-testid="frc-live">
                  <span className="frc-live-dot" aria-hidden="true" />
                  {t('live')}
                </span>
              )}
              <span className="frc-muted data">{chat.run.id.slice(0, 8)}</span>
            </p>
          )}
        </div>
        <button type="button" className="btn btn-ghost btn-icon" aria-label={t('close')} onClick={close} data-testid="frc-close">
          <Icon name="close" size={16} />
        </button>
      </div>
      <div className="frc-scroll" ref={listRef} onScroll={anchor.capture}>
        {!chat && !loadError && (
          <div className="ui-loading-stack frc-pad" aria-busy="true">
            <span className="ui-skeleton ui-skeleton-row" />
            <span className="ui-skeleton ui-skeleton-block" />
            <span className="ui-skeleton ui-skeleton-row" />
            <span className="sr-only">{t('loading')}</span>
          </div>
        )}
        {loadError && !chat && (
          <div className="frc-load-error frc-pad" role="alert">
            <p className="ui-error">{t('loadError')}</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
              {t('retry')}
            </button>
          </div>
        )}
        {chat && (
          <>
            {chat.run.dataHidden && (
              <p className="ui-help frc-pad frc-note" data-testid="frc-hidden">
                {t('hidden')}
              </p>
            )}
            <ol className="frc-list" role="log" aria-live="polite" aria-labelledby={titleId}>
              {chat.items.map(renderItem)}
              {pending && (
                <>
                  <li id={`frc-${pending.id}`} className="frc-msg is-person" data-kind="person" data-pending="true">
                    <p className="frc-author">{t('you')}</p>
                    <div className="frc-body">{pending.text}</div>
                  </li>
                  <li id={`frc-${pending.id}-r`} className="frc-msg is-agent" data-kind="reply" data-pending="true">
                    <p className="frc-author">{agentLabel}</p>
                    <p className="frc-working" role="status">
                      {t('working')}
                    </p>
                  </li>
                </>
              )}
            </ol>
          </>
        )}
      </div>
      {chat && (
        <div className="ui-drawer-foot frc-foot">
          {blocked ? (
            <p className="ui-help frc-blocked" data-testid="frc-blocked" data-reason={blocked}>
              {t(`blocked.${blocked}`)}
            </p>
          ) : (
            <form className="frc-composer" onSubmit={(e) => void send(e)}>
              <label className="sr-only" htmlFor={`${titleId}-input`}>
                {chat.mode === 'agent' && chat.agentName ? t('placeholderAgent', { agent: chat.agentName }) : t('placeholder')}
              </label>
              <textarea
                id={`${titleId}-input`}
                ref={inputRef}
                className="input frc-input"
                rows={2}
                maxLength={4000}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={chat.mode === 'agent' && chat.agentName ? t('placeholderAgent', { agent: chat.agentName }) : t('placeholder')}
                data-testid="frc-input"
              />
              <div className="frc-composer-row">
                <p className="frc-mode frc-muted" data-testid="frc-mode" data-mode={chat.mode}>
                  {chat.mode === 'agent' && chat.agentName ? t('modeAgent', { agent: chat.agentName }) : t('modeAssistant')}
                </p>
                <button type="submit" className="btn btn-sm" disabled={!text.trim() || pending !== null} aria-busy={pending !== null || undefined} data-testid="frc-send">
                  {t('send')}
                </button>
              </div>
              {sendError && (
                <p className="ui-error" role="alert" data-testid="frc-send-error">
                  {sendError}
                </p>
              )}
            </form>
          )}
        </div>
      )}
    </dialog>
  );
}
