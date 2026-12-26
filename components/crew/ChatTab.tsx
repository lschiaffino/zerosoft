'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useTranslations } from 'next-intl';
import type { ChatMessage } from '@/lib/crew/chat';
import { WS_LIMITS, type WorkspaceDto } from '@/lib/crew/types';
import { api, useErrorText } from './ui';

/** Cada cuánto se vuelve a leer la sesión con la pestaña a la vista: seguido si el agente trabaja, tranquilo si no. */
const POLL_WORKING_MS = 3000;
const POLL_IDLE_MS = 15_000;

/**
 * La pestaña Chat de un workspace: la conversación del agente como mensajes (lo que le pediste, lo que respondió y las
 * herramientas que usó), leída de la sesión que el agente guarda en la VM. Solo pide mientras está a la vista. Lo que
 * escribís abajo va a la terminal del agente, como si lo tipearas ahí, sin cambiar de pestaña.
 */
export default function ChatTab({
  ws,
  visible,
  working,
  sendToAgent,
}: {
  ws: WorkspaceDto;
  visible: boolean;
  working: boolean;
  sendToAgent: (text: string) => Promise<boolean>;
}) {
  const t = useTranslations('crew.ide.chat');
  const errorText = useErrorText();
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const stick = useRef(true);

  const load = useCallback(async () => {
    const r = await api<{ messages: ChatMessage[] }>(`/api/crew/workspaces/${ws.id}/chat`);
    if (!r.ok) return setError(errorText(r.data.error));
    setError('');
    setMessages((cur) => (cur && JSON.stringify(cur) === JSON.stringify(r.data.messages) ? cur : r.data.messages));
  }, [ws.id, errorText]);

  useEffect(() => {
    if (!visible || ws.status !== 'ready') return;
    let timer = 0;
    let alive = true;
    const tick = async () => {
      if (!document.hidden) await load();
      if (alive) timer = window.setTimeout(tick, working ? POLL_WORKING_MS : POLL_IDLE_MS);
    };
    void tick();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [visible, ws.status, working, load]);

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

  return (
    <div className="cw-chat" data-testid="crew-chat">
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
              <span className="cw-chat-tool cw-mono">{m.text}</span>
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
      {ws.agent !== 'shell' && (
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
