'use client';

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { initialDraft, useDraftAutosave } from '@/components/ui/useDraft';
import { fillSnippet, type MessageDto, type SnippetDto, type ThreadDto } from '@/lib/inbox/types';
import { api } from './api';
import { useDismiss } from '@/components/groups/wa/useDismiss';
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
import { EmailFormatBar, formatShortcut } from './EmailFormatBar';
import { InlineImageStrip, useInlineImages } from './InlineImages';
import { AvailabilityDialog } from '@/components/groups/wa/lazy-dialogs';
import { CalendarCheck } from '@/components/groups/wa/icons';
import { insertBlock } from '@/lib/availability';
import ReceiptToggle from './ReceiptToggle';
import { moveToBcc, replyAllAddsPeople, replyRecipients, swapIntroLine, type ReplySource } from '@/lib/inbox/reply-recipients';
import MenuSelect from '@/components/ui/MenuSelect';
import { replyFromDefault, type SendAsAddress } from '@/lib/inbox/send-as';
import InstantReplies from './InstantReplies';
import { fetchSavedMedia } from '@/lib/saved-reply-media-client';
import { SavedMediaTag } from '@/components/ui/SavedMediaField';

/** Correo: lo que hace falta para mostrar a quién va la respuesta (lo arma la conversación). */
export interface ReplyContext {
  /** El último correo del hilo (`from`: si es mío y salió desde un alias, cuál). */
  last: (ReplySource & { from?: string }) | null;
  /** El id del último correo: las respuestas rápidas se piden una vez por correo. */
  lastId?: string;
  /** La dirección de la cuenta (no se responde a una misma). */
  own: string;
  /** Nombres conocidos por dirección (en minúsculas), para mostrar "Ana" en vez de la dirección. */
  names: Record<string, string>;
  /** Gmail con alias "Enviar como" (dos o más direcciones, la de la cuenta primero): se elige desde cuál sale la respuesta. */
  sendAs?: SendAsAddress[];
}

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
    /** `info.autoReminder`: el correo pedía respuesta y dejó un recordatorio a esa hora (lib/inbox/auto-remind.ts). */
    onSent: (messages: MessageDto[], info?: { autoReminder?: string; done?: boolean }) => void;
    /** `opts.replyAll: false`: la respuesta programada sale solo a quien escribió; `opts.bcc`: quienes van en Cco (lo elegido en el campo). */
    onSendLater: (text: string, opts?: { replyAll?: boolean; bcc?: string[]; from?: string }) => void;
    onError: (code: string) => void;
    /** Comandos "/" del chat (los arma la conversación con las acciones de su cabecera). */
    commands?: SlashCommand[];
    /** Correo: la confirmación de lectura de la cuenta (Ajustes › Cuentas). El botón del ojo la cambia para un correo. */
    receiptsDefault?: boolean;
    /** Correo: a quién va la respuesta (a todos por defecto, o solo a quien escribió). */
    reply?: ReplyContext;
  }
>(function Composer({ thread, snippets, disabled, paused, onSent, onError, onSendLater, commands, receiptsDefault = false, reply }, ref) {
  const t = useTranslations('inbox.composer');
  // Un composer por chat (Conversation lo monta con key): abre con el borrador más nuevo, el local o el del servidor.
  const [text, setText] = useState(() => initialDraft('inbox', thread.id, thread.draft));
  const tc = useTranslations('common.aiCompose');
  const ts = useTranslations('common.slash');
  const tav = useTranslations('groups.wa.availability');
  const [availOpen, setAvailOpen] = useState(false);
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
  // Correo: imágenes pegadas o arrastradas dentro del texto (components/inbox/InlineImages.tsx).
  const pics = useInlineImages(area, setText, onError);
  const canSend = (text.trim() !== '' || (email && att.payload.length > 0)) && !att.uploading && !att.failed && !pics.uploading;
  // Correo: confirmación de lectura de este correo. null: la de la cuenta; vuelve a esa después de mandar.
  const [receipts, setReceipts] = useState<boolean | null>(null);
  const receiptsOn = receipts ?? receiptsDefault;
  // Correo: responder a todos (como Superhuman) o solo a quien escribió. Vuelve a todos después de mandar.
  const [replyAll, setReplyAll] = useState(true);
  const canChooseAll = email && !!reply && replyAllAddsPeople(reply.last, reply.own);
  const allRcpt = email && reply ? replyRecipients(reply.last, reply.own, replyAll || !canChooseAll, thread.handle) : null;
  // Correo: pasar a alguien a copia oculta (como el Instant Intro de Superhuman: quien presentó a dos personas deja de
  // recibir el resto del hilo). Solo con dos o más personas en la respuesta; si deja de estar (responder solo a quien
  // escribió), la elección no cuenta.
  const bccCandidates = allRcpt ? [...allRcpt.to, ...allRcpt.cc] : [];
  const tr = useTranslations('inbox.reply');
  const nameOf = (a: string) => reply?.names[a] || a;
  const introLine = (a: string) => (a ? tr('bccLine', { name: nameOf(a).split(/\s+/)[0] || a }) : '');
  const [bccPick, setBccPick] = useState('');
  // Un borrador guardado que empieza con el renglón de alguien vuelve con esa persona en Cco (una vez, cuando se
  // sabe a quién va la respuesta).
  const bccRestored = useRef(false);
  const bccKey = bccCandidates.join(',');
  useEffect(() => {
    if (bccRestored.current || !bccKey) return;
    bccRestored.current = true;
    const hit = bccKey.split(',').find((a) => text.startsWith(introLine(a)));
    if (hit && bccKey.includes(',')) setBccPick(hit);
  }, [bccKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const bccAddr = bccCandidates.length > 1 && bccCandidates.includes(bccPick) ? bccPick : '';
  const rcpt = allRcpt ? (moveToBcc(allRcpt, bccAddr ? [bccAddr] : []) ?? { ...allRcpt, bcc: [] }) : null;
  // Correo con alias "Enviar como": desde qué dirección sale. Por defecto, la mía a la que llegó el último correo
  // (lib/inbox/send-as.ts); lo elegido vale para este hilo mientras esté abierto. La de la cuenta no se manda (sale así).
  const sendAs = email && reply?.sendAs && reply.sendAs.length > 1 ? reply.sendAs : null;
  const fromDefault = sendAs ? replyFromDefault(reply?.last, sendAs) : '';
  const [fromPick, setFromPick] = useState('');
  const fromAddr = sendAs ? (sendAs.some((a) => a.email === fromPick) ? fromPick : fromDefault) : '';
  const fromSend = sendAs && fromAddr && fromAddr !== sendAs[0].email ? fromAddr : '';
  // Programar la respuesta recuerda la elección: solo a quien escribió sale así a la hora elegida.
  // Programar la respuesta también recuerda a quién se pasó a Cco y desde qué dirección sale.
  const laterOpts =
    email && ((canChooseAll && !replyAll) || bccAddr || fromSend)
      ? { ...(canChooseAll && !replyAll ? { replyAll: false } : {}), ...(bccAddr ? { bcc: [bccAddr] } : {}), ...(fromSend ? { from: fromSend } : {}) }
      : undefined;
  const pickBcc = (a: string) => {
    setText((v) => swapIntroLine(v, introLine(bccAddr), introLine(a)));
    setBccPick(a);
    requestAnimationFrame(() => area.current?.focus());
  };
  // Correo: respuestas rápidas (Instant Reply) desde que se entra al campo, si el último correo es de otra persona.
  const [quickOn, setQuickOn] = useState(false);
  const quickActive = email && quickOn && !!reply?.last && !reply.last.fromMe && text.trim() === '' && !disabled && !paused && busy === '';
  const pickQuick = (value: string) => {
    setText(value);
    requestAnimationFrame(() => {
      const el = area.current;
      el?.focus();
      el?.setSelectionRange(value.length, value.length);
    });
  };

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
  // La lista de snippets (";") cierra como los otros menús: un clic o toque afuera, o Esc.
  const snipList = useRef<HTMLUListElement>(null);
  useDismiss(matches.length > 0, () => setSnipQ(null), [snipList, area]);

  const send = useCallback(async (markDone = false) => {
    const body = text.trim();
    const attachments = email ? att.payload : [];
    if ((!body && !attachments.length) || att.uploading || att.failed || pics.uploading || busy || disabled || paused) return;
    setBusy('send');
    draft.sending();
    // Mientras sale (también si se cambia de chat en el medio), sus archivos no se borran desde la pantalla.
    att.sendingStart(attachments.map((a) => a.url));
    // Deshacer envío (Ajustes › Visualización): el correo espera con el texto en el campo; deshecho, queda como estaba.
    // Si la pestaña se cierra mientras espera, el texto queda como borrador del hilo (no sale ni se pierde).
    const leave = () => void api(`/api/inbox/threads/${thread.id}`, { method: 'PATCH', json: { draft: text }, keepalive: true });
    if (!(await holdSend(newClientId(), `inbox:${thread.id}`, undoMs, Date.now(), leave))) {
      att.sendingEnd();
      setBusy('');
      draft.failed(text);
      area.current?.focus();
      return;
    }
    const r = await api<{ messages: MessageDto[]; autoReminder?: string }>(`/api/inbox/threads/${thread.id}/messages`, { method: 'POST', json: { body, ...(attachments.length ? { attachments } : {}), ...(email && receipts !== null ? { receipts } : {}), ...(email && canChooseAll && !replyAll ? { replyAll: false } : {}), ...(email && bccAddr ? { bcc: [bccAddr] } : {}), ...(fromSend ? { from: fromSend } : {}) } });
    setBusy('');
    att.sendingEnd();
    if (!r.ok) {
      draft.failed(text);
      onError(r.data.error ?? 'send_failed');
      return;
    }
    setText('');
    att.clear();
    setReceipts(null);
    setReplyAll(true);
    setBccPick('');
    saved.current = '';
    ai.clearUndo();
    onSent(r.data.messages, r.data.autoReminder || (markDone && email) ? { ...(r.data.autoReminder ? { autoReminder: r.data.autoReminder } : {}), ...(markDone && email ? { done: true } : {}) } : undefined);
  }, [text, att.payload, att.uploading, att.failed, pics.uploading, email, busy, disabled, thread.id, onSent, onError, ai.clearUndo, undoMs, receipts, replyAll, canChooseAll, bccAddr, fromSend]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const insertSnippet = (s: SnippetDto) => {
    const el = area.current;
    const caret = el?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(/;[\w-]*$/, '');
    const filled = fillSnippet(s.body, thread.title);
    const next = before + filled + text.slice(caret);
    // Un campo para completar ("{fecha}") queda marcado para escribir encima; Tab pasa al siguiente.
    const field = slash.fieldsAfterInsert(next, before.length, before.length + filled.length);
    setText(next);
    setSnipQ(null);
    attachSnippetMedia(s.id);
    requestAnimationFrame(() => {
      el?.focus();
      const pos = before.length + filled.length;
      el?.setSelectionRange(field?.start ?? pos, field?.end ?? pos);
    });
  };

  // Comandos con "/": las acciones del chat (las pasa la conversación), las del campo, los snippets y la AI.
  const fieldCommands = useInboxComposerCommands({
    onLater: () => busy === '' && text.trim() && onSendLater(text.trim(), laterOpts),
    dictate: () => {
      area.current?.focus();
      window.dispatchEvent(new Event('zs:voice-dictate'));
    },
    availability: () => setAvailOpen(true),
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
    inserts: snippets.map((sn) => ({ id: sn.id, shortcut: sn.shortcut, title: sn.title, body: fillSnippet(sn.body, thread.title), ...(email && sn.media ? { media: sn.media } : {}) })),
    insertsLabel: t('snippets'),
    onInsert: (ins) => attachSnippetMedia(ins.id),
  });

  /** Un snippet con un archivo: en un correo, el archivo se suma a los adjuntos (como en Superhuman). */
  function attachSnippetMedia(id: string) {
    const sn = snippets.find((x) => x.id === id);
    if (!email || !sn?.media) return;
    void fetchSavedMedia(`/api/inbox/snippets/${encodeURIComponent(id)}/media`, sn.media).then(
      (file) => att.add([file]),
      () => onError('snippet_media'),
    );
  }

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
        <ul ref={snipList} className="ib-snippets" role="listbox" aria-label={t('snippets')} data-testid="snippet-list">
          {matches.map((s, i) => (
            <li key={s.id} role="option" aria-selected={i === snipIdx} data-testid="snippet-option">
              <button type="button" className={`ib-snippet${i === snipIdx ? ' is-active' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => insertSnippet(s)}>
                <span className="ib-snippet-title">{s.title}</span>
                {s.shortcut && <span className="ib-snippet-key" data-testid="snippet-key">;{s.shortcut}</span>}
                <span className="ib-snippet-body">{s.body}</span>
                {email && s.media && <SavedMediaTag name={s.media.name} />}
              </button>
            </li>
          ))}
        </ul>
      )}
      {rcpt && rcpt.to.length > 0 && (
        <div className={`ib-reply-to${sendAs ? ' has-from' : ''}`} data-testid="ib-reply-recipients">
          <p className="ib-reply-to-list ib-dim">
            <span data-testid="ib-reply-to" title={rcpt.to.join(', ')}>
              {tr('to')} {rcpt.to.map((a) => reply?.names[a] || a).join(', ')}
            </span>
            {rcpt.cc.length > 0 && (
              <span data-testid="ib-reply-cc" title={rcpt.cc.join(', ')}>
                {tr('cc')} {rcpt.cc.map((a) => reply?.names[a] || a).join(', ')}
              </span>
            )}
          </p>
          <span className="ib-reply-actions">
            {sendAs && (
              <MenuSelect
                value={fromAddr}
                label={tr('fromMenu')}
                testId="ib-reply-from"
                className="ib-reply-from"
                listClassName="ib-reply-from-list"
                options={sendAs.map((a) => ({ value: a.email, label: tr('fromAddress', { address: a.email }), ...(a.name ? { hint: a.name } : {}) }))}
                onChange={(v) => {
                  setFromPick(v);
                  requestAnimationFrame(() => area.current?.focus());
                }}
              />
            )}
            {bccCandidates.length > 1 && (
              <MenuSelect
                value={bccAddr}
                label={tr('bccMenu')}
                testId="ib-reply-bcc"
                className="ib-reply-bcc"
                options={[
                  { value: '', label: tr('bcc'), hint: tr('bccNobody') },
                  ...bccCandidates.map((a) => ({ value: a, label: tr('bccTo', { name: nameOf(a) }) })),
                ]}
                onChange={pickBcc}
              />
            )}
            {canChooseAll && (
              <button
                type="button"
                className="btn btn-ghost btn-sm ib-reply-all"
                data-testid="ib-reply-all-toggle"
                aria-pressed={replyAll}
                title={replyAll ? tr('onlySenderHint') : tr('allHint')}
                disabled={disabled || busy !== ''}
                onClick={() => {
                  // Solo a quien escribió: quien estaba en Cco deja de estar en la respuesta, y su renglón se va.
                  if (bccAddr && replyAll) pickBcc('');
                  setReplyAll((v) => !v);
                }}
              >
                {tr('all')}
              </button>
            )}
          </span>
        </div>
      )}
      {email && <InstantReplies key={reply?.lastId ?? ''} threadId={thread.id} lastKey={reply?.lastId ?? ''} active={quickActive} onPick={pickQuick} onExit={() => area.current?.focus()} />}
      <label className="sr-only" htmlFor={`ib-compose-${thread.id}`}>
        {email ? t('labelEmail') : t('label')}
      </label>
      <textarea
        id={`ib-compose-${thread.id}`}
        data-testid="ib-composer-input"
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
        onFocus={() => setQuickOn(true)}
        {...slash.inputProps}
        {...(email ? { onPaste: pics.onPaste, onDrop: pics.onDrop, onDragOver: pics.onDragOver } : {})}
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
          if (email && formatShortcut(e, setText)) return;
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
            if (!disabled && busy === '' && text.trim()) onSendLater(text.trim(), laterOpts);
            return;
          }
          // ⌘⌥Enter (Ctrl+Alt+Enter): enviar y marcar el hilo como hecho (solo correo).
          if (email && e.key === 'Enter' && mod && e.altKey && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void send(true);
            return;
          }
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && ((mod && !e.shiftKey && !e.altKey) || (!email && !mod && !e.shiftKey && !e.altKey))) {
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
      {email && <InlineImageStrip text={text} uploading={pics.uploading} />}
      {email && <AttachmentList state={att} disabled={busy !== ''} />}
      <div className="ib-composer-bar">
        <div className="ib-composer-tools">
          {email && <AttachButton state={att} disabled={disabled || busy !== ''} />}
          {email && <EmailFormatBar target={area} setText={setText} disabled={disabled || busy !== ''} />}
          {email && <ReceiptToggle on={receiptsOn} onChange={setReceipts} disabled={disabled || busy !== ''} />}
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
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-icon"
            aria-label={tav('menu')}
            title={tav('menu')}
            disabled={disabled}
            onClick={() => setAvailOpen(true)}
            data-testid="ib-availability"
          >
            <CalendarCheck size={16} />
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
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            data-testid="ib-send-later"
            disabled={disabled || !text.trim() || busy !== '' || att.files.length > 0}
            onClick={() => onSendLater(text.trim(), laterOpts)}
          >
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
      <AvailabilityDialog
        open={availOpen}
        onClose={() => {
          setAvailOpen(false);
          // Después de que el <dialog> cierra (devuelve el foco al botón que lo abrió).
          requestAnimationFrame(() => area.current?.focus());
        }}
        onInsert={(block) => {
          // Donde estaba el cursor, en renglones propios; queda en el campo para revisarlo (nada sale solo).
          const el = area.current;
          const next = insertBlock(text, block, el?.selectionStart ?? text.length, el?.selectionEnd ?? text.length);
          setAvailOpen(false);
          setText(next.text);
          setCaret(next.caret);
          requestAnimationFrame(() => {
            el?.focus();
            el?.setSelectionRange(next.caret, next.caret);
          });
        }}
      />
    </div>
  );
});

export default Composer;

