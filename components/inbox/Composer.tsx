'use client';

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { initialDraft, useDraftAutosave } from '@/components/ui/useDraft';
import { fillSnippet, type MessageDto, type SnippetDto, type ThreadDto } from '@/lib/inbox/types';
import { api } from './api';
import AiComposeBar, { AiComposeButton } from '@/components/ai/AiComposeBar';
import { useAiCompose, type ComposeAdapter } from '@/components/ai/useAiCompose';
import { INBOX_TRANSLATE_LANGS, inboxCompose } from './ai-compose';
import { useSlashMenu } from '@/components/ui/useSlashMenu';
import type { SlashCommand } from '@/lib/slash-commands';
import { useAiSlashCommands } from '@/components/ai/slash-commands';
import { useInboxComposerCommands } from './slash-commands';
import UndoSendBar from '@/components/chat-style/UndoSendBar';
import { useChatDisplay } from '@/components/chat-style/ChatStyle';
import { newClientId } from '@/lib/optimistic-send';
import { holdSend, undoSendMs } from '@/lib/undo-send';
import { AttachButton, AttachmentList, useEmailAttachments } from './EmailAttachments';
import { applyEmailFormat, type EmailFormat } from './email-format-ui';

export interface ComposerHandle {
  focus: () => void;
  /** Abre "Ayudame a escribir". */
  draft: () => void;
  /** Vacía el campo y el borrador guardado (después de programar el envío). */
  clear: () => void;
}

/**
 * Campo de respuesta. WhatsApp: Enter manda y Shift+Enter baja de línea (como
 * WhatsApp Web); correo: ⌘Enter manda. ";" abre los snippets, "/" los
 * comandos (las acciones del chat, los snippets y la AI), ⌘J abre
 * "Ayudame a escribir" (components/ai/AiComposeBar), el micrófono dicta con
 * Voice y "Más tarde" programa el envío. El borrador se guarda solo.
 */
const Composer = forwardRef<
  ComposerHandle,
  {
    thread: ThreadDto;
    snippets: SnippetDto[];
    disabled: boolean;
    /** Se está abriendo otro chat: lo que se escriba ahora no va a este (el campo queda quieto hasta que abre). */
    paused?: boolean;
    onSent: (messages: MessageDto[]) => void;
    onSendLater: (text: string) => void;
    onError: (code: string) => void;
    /** Comandos "/" del chat (los arma la conversación con las acciones de su cabecera). */
    commands?: SlashCommand[];
  }
>(function Composer({ thread, snippets, disabled, paused, onSent, onError, onSendLater, commands }, ref) {
  const t = useTranslations('inbox.composer');
  // Un composer por chat (Conversation lo monta con key): abre con el borrador más nuevo, el local o el del servidor.
  const [text, setText] = useState(() => initialDraft('inbox', thread.id, thread.draft));
  const tc = useTranslations('common.aiCompose');
  const ts = useTranslations('common.slash');
  const [busy, setBusy] = useState<'' | 'send'>('');
  const [snipQ, setSnipQ] = useState<string | null>(null);
  const [snipIdx, setSnipIdx] = useState(0);
  const [caret, setCaret] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  const saved = useRef(thread.draft);
  const email = thread.channel === 'gmail';
  const undoMs = undoSendMs(useChatDisplay().undoSend);
  // Correo: los archivos a adjuntar (components/inbox/EmailAttachments.tsx).
  const att = useEmailAttachments(onError);
  const canSend = (text.trim() !== '' || (email && att.payload.length > 0)) && !att.uploading && !att.failed;



  // "Ayudame a escribir": el borrador sale con el contexto de este chat y vuelve al campo para revisarlo.
  const aiAdapter = useMemo<ComposeAdapter>(
    () => ({
      canSuggest: true,
      languages: INBOX_TRANSLATE_LANGS.map((code) => ({ code, label: tc(`langs.${code}`) })),
      run: (request, onText, signal) => inboxCompose(request, { threadId: thread.id }, onText, signal),
    }),
    [thread.id, tc],
  );
  const ai = useAiCompose({ adapter: aiAdapter, text, setText, focusComposer: () => area.current?.focus(), resetKey: thread.id });

  // Borrador: la fila de la lista lo muestra al instante y se guarda solo (lo ven las otras pestañas al recargar).
  const draft = useDraftAutosave({ scope: 'inbox', id: thread.id, text, saved, save: async (id, value) => (await api(`/api/inbox/threads/${id}`, { method: 'PATCH', json: { draft: value }, keepalive: true })).ok });

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  const matches = useMemo(() => {
    if (snipQ === null) return [];
    const q = snipQ.toLowerCase();
    return snippets.filter((s) => !q || s.shortcut.startsWith(q) || s.title.toLowerCase().includes(q)).slice(0, 8);
  }, [snipQ, snippets]);

  const send = useCallback(async () => {
    const body = text.trim();
    const attachments = email ? att.payload : [];
    if ((!body && !attachments.length) || att.uploading || att.failed || busy || disabled || paused) return;
    setBusy('send');
    draft.sending();
    // Mientras sale (también si se cambia de chat en el medio), sus archivos no se borran desde la pantalla.
    att.sendingStart(attachments.map((a) => a.url));
    // Deshacer envío (Ajustes › Visualización): el correo espera con el texto en el campo; deshecho, queda como estaba.
    if (!(await holdSend(newClientId(), `inbox:${thread.id}`, undoMs))) {
      att.sendingEnd();
      setBusy('');
      draft.failed(text);
      area.current?.focus();
      return;
    }
    const r = await api<{ messages: MessageDto[] }>(`/api/inbox/threads/${thread.id}/messages`, { method: 'POST', json: { body, ...(attachments.length ? { attachments } : {}) } });
    setBusy('');
    att.sendingEnd();
    if (!r.ok) {
      draft.failed(text);
      onError(r.data.error ?? 'send_failed');
      return;
    }
    setText('');
    att.clear();
    saved.current = '';
    ai.clearUndo();
    onSent(r.data.messages);
  }, [text, att.payload, att.uploading, att.failed, email, busy, disabled, thread.id, onSent, onError, ai.clearUndo, undoMs]); // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(
    ref,
    () => ({
      focus: () => area.current?.focus(),
      draft: () => ai.openBar(),
      clear: () => {
        setText('');
        ai.clearUndo();
      },
    }),
    [ai.openBar, ai.clearUndo, thread.id], // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** Formato del correo sobre lo seleccionado (o en el cursor), con las marcas de lib/inbox/email-format.ts. */
  const format = (kind: EmailFormat) => {
    const el = area.current;
    if (!el) return;
    const next = applyEmailFormat(text, el.selectionStart ?? text.length, el.selectionEnd ?? text.length, kind);
    setText(next.text);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.start, next.end);
    });
  };

  const insertSnippet = (s: SnippetDto) => {
    const el = area.current;
    const caret = el?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(/;[\w-]*$/, '');
    const filled = fillSnippet(s.body, thread.title);
    const next = before + filled + text.slice(caret);
    setText(next);
    setSnipQ(null);
    requestAnimationFrame(() => {
      el?.focus();
      const pos = before.length + filled.length;
      el?.setSelectionRange(pos, pos);
    });
  };

  // Comandos con "/": las acciones del chat (las pasa la conversación), las del campo, los snippets y la AI.
  const fieldCommands = useInboxComposerCommands({
    onLater: () => busy === '' && text.trim() && onSendLater(text.trim()),
    dictate: () => {
      area.current?.focus();
      window.dispatchEvent(new Event('zs:voice-dictate'));
    },
  });
  const aiCommands = useAiSlashCommands(ai);
  const slash = useSlashMenu({
    text,
    caret,
    inputRef: area,
    disabled: !!disabled || !!paused,
    apply: (next, at) => {
      setText(next);
      setCaret(at);
    },
    commands: [...(commands ?? []), ...fieldCommands, ...aiCommands],
    inserts: snippets.map((sn) => ({ id: sn.id, shortcut: sn.shortcut, title: sn.title, body: fillSnippet(sn.body, thread.title) })),
    insertsLabel: t('snippets'),
  });

  const onChange = (v: string, caret: number) => {
    setText(v);
    setCaret(caret);
    const m = /(?:^|\s);([\w-]*)$/.exec(v.slice(0, caret));
    setSnipQ(m && snippets.length ? m[1] : null);
    setSnipIdx(0);
  };

  return (
    <div className="ib-composer" data-tour="inbox-composer" aria-busy={busy !== '' || undefined}>
      <UndoSendBar scope={`inbox:${thread.id}`} onUndone={() => area.current?.focus()} />
      <AiComposeBar ai={ai} tone="app" />
      {slash.menu}
      {!slash.open && snipQ !== null && matches.length > 0 && (
        <ul className="ib-snippets" role="listbox" aria-label={t('snippets')}>
          {matches.map((s, i) => (
            <li key={s.id} role="option" aria-selected={i === snipIdx}>
              <button type="button" className={`ib-snippet${i === snipIdx ? ' is-active' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => insertSnippet(s)}>
                <span className="ib-snippet-title">{s.title}</span>
                {s.shortcut && <span className="ib-snippet-key">;{s.shortcut}</span>}
                <span className="ib-snippet-body">{s.body}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <label className="sr-only" htmlFor={`ib-compose-${thread.id}`}>
        {email ? t('labelEmail') : t('label')}
      </label>
      <textarea
        id={`ib-compose-${thread.id}`}
        ref={area}
        readOnly={paused || busy !== ''}
        aria-busy={paused || undefined}
        className="textarea ib-textarea"
        rows={1}
        value={text}
        disabled={disabled}
        placeholder={disabled ? t('disconnected') : email ? t('placeholderEmail') : t('placeholder')}
        onChange={(e) => onChange(e.target.value, e.target.selectionStart)}
        onSelect={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart ?? 0)}
        {...slash.inputProps}
        onKeyDown={(e) => {
          if (slash.onKeyDown(e)) return;
          if (snipQ !== null && matches.length) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setSnipIdx((i) => (i + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length);
              return;
            }
            if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault();
              insertSnippet(matches[snipIdx]);
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              setSnipQ(null);
              return;
            }
          }
          // Correo: ⌘B negrita, ⌘I cursiva (lib/inbox/email-format.ts).
          if (email && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key.toLowerCase() === 'b' || e.key.toLowerCase() === 'i')) {
            e.preventDefault();
            format(e.key.toLowerCase() === 'b' ? 'bold' : 'italic');
            return;
          }
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
            e.preventDefault();
            e.stopPropagation();
            if (!disabled) ai.openBar();
            return;
          }
          const mod = e.metaKey || e.ctrlKey;
          // ⌘⇧Enter (Ctrl+Shift+Enter): enviar más tarde.
          if (e.key === 'Enter' && mod && e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (!disabled && busy === '' && text.trim()) onSendLater(text.trim());
            return;
          }
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && ((mod && !e.shiftKey) || (!email && !mod && !e.shiftKey && !e.altKey))) {
            e.preventDefault();
            void send();
            return;
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            area.current?.blur();
          }
        }}
      />
      {email && <AttachmentList state={att} disabled={busy !== ''} />}
      <div className="ib-composer-bar">
        <div className="ib-composer-tools">
          {email && <AttachButton state={att} disabled={disabled || busy !== ''} />}
          {email && (
            <span className="ib-format" role="group" aria-label={t('formatting')}>
              {(['bold', 'italic', 'link', 'list'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  className="btn btn-ghost btn-sm btn-icon ib-format-btn"
                  aria-label={t(`format.${k}`)}
                  title={t(`format.${k}Hint`)}
                  disabled={disabled || busy !== ''}
                  // Sin robar el foco: la selección del campo sigue siendo la que se formatea.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => format(k)}
                >
                  <FormatIcon kind={k} />
                </button>
              ))}
            </span>
          )}
          <AiComposeButton ai={ai} className="btn btn-ghost btn-sm aic-open-label" showLabel size={15} disabled={disabled} />
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-icon"
            aria-label={t('dictate')}
            title={t('dictateHint')}
            disabled={disabled}
            onClick={() => {
              area.current?.focus();
              window.dispatchEvent(new Event('zs:voice-dictate'));
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
            </svg>
          </button>
          {snippets.length > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                const el = area.current;
                const caret = el?.selectionStart ?? text.length;
                const sep = caret > 0 && !/\s$/.test(text.slice(0, caret)) ? ' ' : '';
                const next = `${text.slice(0, caret)}${sep};${text.slice(caret)}`;
                setText(next);
                setSnipQ('');
                requestAnimationFrame(() => {
                  el?.focus();
                  el?.setSelectionRange(caret + sep.length + 1, caret + sep.length + 1);
                });
              }}
            >
              {t('snippets')}
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" disabled={disabled} onClick={slash.openFromButton}>
            {ts('menuItem')}
          </button>
        </div>
        <div className="ib-composer-send">
          <button type="button" className="btn btn-secondary btn-sm" disabled={disabled || !text.trim() || busy !== '' || att.files.length > 0} onClick={() => onSendLater(text.trim())}>
            {t('later')}
          </button>
          <button type="button" className="btn btn-primary btn-sm" disabled={disabled || !canSend || busy !== ''} onClick={() => void send()}>
            {busy === 'send' ? t('sending') : t('send')}
          </button>
        </div>
      </div>
      <p className="ib-composer-hint" aria-hidden>
        {email ? t('hintEmail') : t('hint')}
      </p>
    </div>
  );
});

export default Composer;

/** Íconos de formato del correo (trazos, como los demás del campo). */
function FormatIcon({ kind }: { kind: EmailFormat }) {
  const common = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, 'aria-hidden': true } as const;
  if (kind === 'bold') {
    return (
      <svg {...common}>
        <path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" />
      </svg>
    );
  }
  if (kind === 'italic') {
    return (
      <svg {...common}>
        <path d="M11 5h6M7 19h6M14 5l-4 14" />
      </svg>
    );
  }
  if (kind === 'link') {
    return (
      <svg {...common}>
        <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
    </svg>
  );
}
