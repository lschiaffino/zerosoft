'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useTranslations } from 'next-intl';
import type { ChatDiff, ChatMessage, ChatSession } from '@/lib/crew/chat';
import { WS_LIMITS, type WorkspaceDto } from '@/lib/crew/types';
import { api, useErrorText } from './ui';

/** Cada cuánto se vuelve a leer la sesión con la pestaña a la vista: seguido si el agente trabaja, tranquilo si no. */
const POLL_WORKING_MS = 3000;
const POLL_IDLE_MS = 15_000;

/**
 * La pestaña Chat de un workspace: la conversación del agente como mensajes (lo que le pediste, lo que respondió, las
 * herramientas que usó y el diff de cada edición), leída de la sesión que el agente guarda en la VM. Solo pide mientras
 * está a la vista. Lo que escribís abajo va a la terminal del agente, como si lo tipearas ahí, sin cambiar de pestaña.
 * Arriba se elige otra sesión guardada para leerla y retomarla en una pestaña de agente nueva.
 */
export default function ChatTab({
  ws,
  visible,
  working,
  sendToAgent,
  onResume,
}: {
  ws: WorkspaceDto;
  visible: boolean;
  working: boolean;
  sendToAgent: (text: string) => Promise<boolean>;
  /** Abre una pestaña de agente que retoma esa sesión. */
  onResume: (session: string) => void;
}) {
  const t = useTranslations('crew.ide.chat');
  const errorText = useErrorText();
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  // '' = la sesión de ahora (la más nueva); si no, el UUID de una guardada que se está leyendo.
  const [session, setSession] = useState('');
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const list = useRef<HTMLOListElement>(null);
  const stick = useRef(true);
  const canResume = ws.agent === 'claude-code' || ws.agent === 'codex';

  const load = useCallback(
    async (withSessions = false) => {
      const q = new URLSearchParams();
      if (session) q.set('session', session);
      if (withSessions) q.set('sessions', '1');
      const r = await api<{ messages: ChatMessage[]; sessions?: ChatSession[] }>(`/api/crew/workspaces/${ws.id}/chat${q.toString() ? `?${q}` : ''}`);
      if (!r.ok) return setError(errorText(r.data.error));
      setError('');
      setMessages((cur) => (cur && JSON.stringify(cur) === JSON.stringify(r.data.messages) ? cur : r.data.messages));
      if (r.data.sessions) setSessions(r.data.sessions);
    },
    [ws.id, session, errorText],
  );

  // Una sesión guardada no cambia: se lee una vez. La de ahora se vuelve a leer mientras está a la vista.
  useEffect(() => {
    if (!visible || ws.status !== 'ready') return;
    let timer = 0;
    let alive = true;
    let first = true;
    const tick = async () => {
      if (!document.hidden) await load(first && canResume);
      first = false;
      if (alive && !session) timer = window.setTimeout(tick, working ? POLL_WORKING_MS : POLL_IDLE_MS);
    };
    void tick();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [visible, ws.status, working, load, session, canResume]);

  const pick = (id: string) => {
    setMessages(null);
    stick.current = true;
    setSession(id);
  };

  // Abajo de todo al llegar algo nuevo, salvo que hayas subido a leer.
  useEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    const ok = await sendToAgent(text);
    setSending(false);
    if (!ok) return;
    setDraft('');
    stick.current = true;
    window.setTimeout(() => void load(), 1200);
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  const fmt = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  };

  return (
    <div className="cw-chat" data-testid="crew-chat" data-session={session}>
      {canResume && (
        <div className="cw-chat-bar">
          <label className="cw-chat-pick">
            <span className="label">{t('session')}</span>
            <select
              className="input"
              value={session}
              onChange={(e) => pick(e.target.value)}
              onFocus={() => void load(true)}
              data-testid="crew-chat-session"
            >
              <option value="">{t('current')}</option>
              {sessions.map((x) => (
                <option key={x.id} value={x.id}>
                  {`${x.title || t('untitled')} · ${fmt(x.updatedAt)}`}
                </option>
              ))}
            </select>
          </label>
          {session && (
            <div className="cw-actions">
              <button type="button" className="btn btn-primary" onClick={() => onResume(session)} data-testid="crew-chat-resume">
                {t('resume')}
              </button>
              <button type="button" className="btn" onClick={() => pick('')} data-testid="crew-chat-back">
                {t('backToCurrent')}
              </button>
            </div>
          )}
        </div>
      )}
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
      <ol
        className="cw-chat-list"
        ref={list}
        aria-live="polite"
        aria-label={t('label')}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        data-testid="crew-chat-list"
      >
        {messages?.map((m, i) => (
          <li key={i} className={`cw-chat-msg is-${m.role}`} data-role={m.role} data-testid="crew-chat-msg">
            {m.role === 'tool' ? (
              <>
                <span className="cw-chat-tool cw-mono">{m.text}</span>
                {m.diffs?.map((d, j) => <EditDiff key={j} d={d} />)}
              </>
            ) : (
              <>
                <span className="cw-chat-who">{m.role === 'user' ? t('you') : t('agent')}</span>
                <p className="cw-chat-text">{m.text}</p>
              </>
            )}
          </li>
        ))}
      </ol>
      {messages && !messages.length && <p className="cw-review-empty">{ws.agent === 'shell' ? t('shellBody') : ws.agent === 'claude-code' || ws.agent === 'codex' ? t('emptyBody') : t('otherAgentBody')}</p>}
      {ws.agent !== 'shell' && !session && (
        <form className="cw-chat-form" onSubmit={send}>
          <textarea
            className="input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKey}
            maxLength={WS_LIMITS.input}
            rows={2}
            placeholder={t('placeholder')}
            aria-label={t('placeholder')}
            data-testid="crew-chat-input"
          />
          <button type="submit" className="btn btn-primary" disabled={sending || !draft.trim()} data-testid="crew-chat-send">
            {t('send')}
          </button>
        </form>
      )}
    </div>
  );
}

/** El diff de una edición del agente: cerrado, con el archivo y cuánto sumó y sacó; abierto, las líneas. */
function EditDiff({ d }: { d: ChatDiff }) {
  const t = useTranslations('crew.ide.chat');
  const add = d.lines.filter((l) => l.k === 'add').length;
  const del = d.lines.filter((l) => l.k === 'del').length;
  return (
    <details className="cw-chat-diff" data-testid="crew-chat-diff">
      <summary className="cw-diff-head">
        <span className="cw-diff-path cw-mono">{d.file}</span>
        <span className="cw-stat num">
          <span className="cw-add">+{add}</span> <span className="cw-del">−{del}</span>
        </span>
      </summary>
      <div className="cw-diff-scroll" tabIndex={0} role="region" aria-label={d.file}>
        <table className="cw-diff-table">
          <tbody>
            {d.lines.map((l, i) => (
              <tr key={i} className={`cw-dl is-${l.k}`}>
                <td className="cw-dl-sign cw-mono" aria-hidden="true">
                  {l.k === 'add' ? '+' : l.k === 'del' ? '−' : ' '}
                </td>
                <td className="cw-dl-code cw-mono">{l.t}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {d.more > 0 && <p className="ui-help">{t('moreLines', { n: d.more })}</p>}
    </details>
  );
}
