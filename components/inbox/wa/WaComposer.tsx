'use client';

import { isPlainArrowUp } from '@/lib/wa-edit-last';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { initialDraft, useDraftAutosave } from '@/components/ui/useDraft';
import { isOffline, newClientId } from '@/lib/optimistic-send';
import { withTimeout } from '@/lib/conditional-fetch';
import { speedSinceInput } from '@/lib/speed/client';
import { inboxQueue, pendingSends, tempInboxMessage } from './pending';
import { hasQueued, queueInboxText } from './outbox';
import { fillSnippet, type MessageDto, type SnippetDto, type ThreadDto } from '@/lib/inbox/types';
import { EmojiPicker, preloadEmoji } from '@/components/groups/wa/lazy-panels';
import type { GifItem } from '@/components/groups/wa/GifPanel';
import Avatar from '@/components/groups/wa/Avatar';
import MentionTextarea from '@/components/groups/wa/MentionTextarea';
import { findMentionHits, mentionQueryAt, mentionText } from '@/lib/crm-mentions';
import { deleteMentionToken, mentionAlreadyDone, serializeWaMentions, waMentionId, waMentionLid, waMentionables, waMentionPicks, waMentionSuggestions, type WaMentionPick } from '@/lib/wa-compose-mentions';
import { MENTION_ALL } from '@/lib/wa-mention-all';
import { useEmojiSuggest } from '@/components/groups/wa/useEmojiSuggest';
import { useExpressionShortcuts } from '@/components/groups/wa/useExpressionShortcuts';
import { MessageMenu, type MenuItem } from '@/components/groups/wa/Menu';
import { useDismiss } from '@/components/groups/wa/useDismiss';
import { enterSends } from '@/components/groups/wa/keyboard';
import { typedEmoticon } from '@/lib/emoticons';
import { CalendarCheck, CheckIcon, ClockIcon, Close, Mic, Plus, SendIcon, Smiley } from '@/components/groups/wa/icons';
import { AvailabilityDialog } from '@/components/groups/wa/lazy-dialogs';
import { insertBlock } from '@/lib/availability';
import { api } from '../api';
import AiComposeBar, { AiComposeButton, AiComposeChip, PencilSparkle } from '@/components/ai/AiComposeBar';
import { useComposeInsert } from '@/components/ai/compose-insert';
import { useAiCompose, type ComposeAdapter } from '@/components/ai/useAiCompose';
import { INBOX_TRANSLATE_LANGS, inboxCompose } from '../ai-compose';
import type { ComposerHandle } from '../Composer';
import { useSlashMenu } from '@/components/ui/useSlashMenu';
import { SlashIcon } from '@/components/ui/SlashMenu';
import type { SlashCommand } from '@/lib/slash-commands';
import { useAiSlashCommands } from '@/components/ai/slash-commands';
import { useComposerLinkPreview } from '@/components/groups/wa/ComposerLinkPreview';
import { useInboxComposerCommands } from '../slash-commands';
import { useFocusOnOpen } from '@/lib/ui/focus-on-open';
import { notifyChatSent } from '@/lib/ui/chat-sent';
import { keepFocus } from '@/components/groups/wa/keyboard';
import { pastedFiles } from '@/components/groups/wa/attachments';
import { phoneLabel } from './util';
import UndoSendBar from '@/components/chat-style/UndoSendBar';
import { useChatDisplay } from '@/components/chat-style/ChatStyle';
import { signBody, signatureOf } from '@/lib/chat-display';
import { holdSend, undoSendMs } from '@/lib/undo-send';
import InstantReplies from '../InstantReplies';
import { fetchSavedMedia } from '@/lib/saved-reply-media-client';
import CatalogPicker from '@/components/groups/wa/CatalogPicker';
import { catalogCaption, catalogPhotoUrl, type CatalogProductDto } from '@/components/groups/wa/catalog-client';
import { SavedMediaTag } from '@/components/ui/SavedMediaField';

/**
 * Campo de WhatsApp como en WhatsApp Web: emoji, el campo que crece, y
 * enviar (o el micrófono con el campo vacío). Arriba, la cita de la
 * respuesta o el mensaje que se edita. Lo de Inbox va en íconos al lado:
 * "Ayudame a escribir" (el lápiz, ⌘J; components/ai/AiComposeBar), enviar
 * más tarde, y un menú con dictar y snippets.
 * Enter manda, Shift+Enter baja de línea, Esc cancela la cita o la edición.
 */
const WaComposer = forwardRef<
  ComposerHandle,
  {
    thread: ThreadDto;
    snippets: SnippetDto[];
    disabled: boolean;
    /** Se está abriendo otro chat: lo que se escriba ahora no va a este (el campo queda quieto hasta que abre). */
    paused?: boolean;
    /** Barra de la cita o de la edición (la arma la conversación). */
    banner?: ReactNode;
    /**
     * Lo que va arriba del campo sin ser una barra que Esc cierra ("Responder desde"). Aparte de `banner`: si fuera
     * parte de él, Esc lo tomaría por una cita abierta y no soltaría el foco.
     */
    above?: ReactNode;
    editing: MessageDto | null;
    replyToId: string | null;
    /**
     * Adjuntar (lo agrega la conversación cuando hay envío de archivos). Recibe lo que el composer suma a ese menú y
     * `openCatalog` (Adjuntar › Catálogo, que el composer resuelve: la foto a la bandeja o el texto al campo).
     */
    attach?: (extra: MenuItem[], tools: { openCatalog?: () => void }) => ReactNode;
    onCancelBanner: () => void;
    onSent: (messages: MessageDto[]) => void;
    /** ⌘⌥Enter: el mensaje salió y el chat se marca hecho (lo hace la bandeja, con el id del chat al que se mandó). */
    onSendDone?: (threadId: string) => void;
    /** "Responder desde": el chat de otra cuenta por el que sale (vacío: este). */
    via?: string;
    /** La cuenta de WhatsApp por la que sale la respuesta: la pestaña Stickers muestra los de esa. */
    stickerLine: string;
    onSaveEdit: (m: MessageDto, body: string) => Promise<boolean>;
    /** Programar lo escrito; en un grupo, con sus menciones ("@Nombre" → teléfono) para que salgan como mención. */
    onSendLater: (text: string, mentions?: WaMentionPick[]) => void;
    onError: (code: string) => void;
    onMic?: () => void;
    /** Pegar fotos o archivos en el campo (van a la vista previa); `caption`, el pie del primero. */
    onPasteFiles?: (files: File[], caption?: string) => void;
    /** Participantes para mencionar con "@" (grupos). Quien solo se ve por su lid va con `phone: ''` y su `lid`. */
    mentionables?: Array<{ phone: string; name: string; avatar?: string; lid?: string }>;
    /** "@all" en un grupo: la palabra ("all" o "todos"), cuántos avisa y el grupo para el avatar (lib/wa-mention-all.ts). */
    mentionAll?: { word: string; count: number; name: string; picture?: string; seed: string } | null;
    /** Se escribió algo (para mandar "escribiendo"). */
    onTyping?: () => void;
    /** Comandos "/" del chat (los arma la conversación con las acciones de su cabecera). */
    commands?: SlashCommand[];
    /** El último mensaje del chat (sin avisos del grupo): si es de otra persona, el campo vacío ofrece respuestas rápidas. */
    quickLast?: { id: string; fromMe: boolean } | null;
    /** Flecha arriba con el campo vacío: editar el último mensaje propio (lib/wa-edit-last.ts). true si empezó a editar. */
    onEditLast?: () => boolean;
  }
>(function WaComposer({ thread, via, stickerLine, snippets, disabled, paused, banner, above, editing, replyToId, attach, onCancelBanner, onSent, onSendDone, onSaveEdit, onSendLater, onError, onMic, onPasteFiles, mentionables, mentionAll, onTyping, commands, quickLast, onEditLast }, ref) {
  const t = useTranslations('inbox.composer');
  const w = useTranslations('inboxWa');
  const tav = useTranslations('groups.wa.availability');
  // Un composer por chat (WaConversation lo monta con key): abre con el borrador más nuevo, el local o el del servidor.
  const [text, setText] = useState(() => initialDraft('inbox', thread.id, thread.draft));
  const [caret, setCaret] = useState(0);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const tc = useTranslations('common.aiCompose');
  const ts = useTranslations('common.slash');
  const [busy, setBusy] = useState<'' | 'send'>('');
  const [emoji, setEmoji] = useState(false);
  // Ctrl+Alt+E, G y S abren el panel de emojis, GIF o stickers, como WhatsApp Web y Lines (GIF y stickers no al editar).
  const expression = useExpressionShortcuts(emoji, setEmoji, { gifs: !editing, stickers: !editing }, !disabled);
  const [availOpen, setAvailOpen] = useState(false);
  const [snipQ, setSnipQ] = useState<string | null>(null);
  const [snipIdx, setSnipIdx] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  // Abrir el chat con un clic deja el cursor en el campo, como WhatsApp (no con j/k ni en el teléfono).
  useFocusOnOpen(area, thread.id);
  const saved = useRef(thread.draft);
  const beforeEdit = useRef<string | null>(null);
  // Sigue en true el render en que se sale de editar, hasta que vuelve lo que había: si no, ese render (con el texto
  // del mensaje todavía en el campo) lo guardaba como borrador y la fila mostraba "Borrador:" con el mensaje editado.
  const [editShown, setEditShown] = useState(false);
  const [mentionIdx, setMentionIdx] = useState(0);
  // Esc cierra la lista de "@" para esa mención (dónde empieza).
  const [mentionClosedAt, setMentionClosedAt] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  // El campo pudo recibir el foco antes de que React lo viera (un clic antes de hidratar): se lee al montar.
  useLayoutEffect(() => setFocused(typeof document !== 'undefined' && document.activeElement === area.current), []); // eslint-disable-line react-hooks/exhaustive-deps
  // Lo elegido de la lista: etiqueta escrita → teléfono (con dos personas del mismo nombre, gana esta).
  const picked = useRef(new Map<string, string>());
  const [pickedVersion, setPickedVersion] = useState(0);
  // Respuestas rápidas (Instant Reply): se piden cuando la persona entra al campo (un clic o Tab), no cuando el chat lo
  // enfoca solo al abrirse, así abrir chats no le pide nada a la IA.
  const [quickOn, setQuickOn] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Vista previa del link que se está escribiendo (arriba del campo, con X para no mandarla).
  const linkPv = useComposerLinkPreview(text, { disabled: !!editing || !!disabled });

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
  // La respuesta sugerida de la pestaña AI del panel: al campo, con Deshacer (nunca se manda sola). Editando un
  // mensaje no se pisa lo que se está editando.
  useComposeInsert(thread.id, (draft) => {
    if (editing || paused || disabled) return false;
    ai.insertText(draft);
    return true;
  });

  // Editar: el texto del mensaje en el campo; al salir, vuelve lo que había.
  useEffect(() => {
    if (editing) {
      beforeEdit.current = text;
      setEditShown(true);
      setText(editing.body);
      requestAnimationFrame(() => {
        area.current?.focus();
        const n = editing.body.length;
        area.current?.setSelectionRange(n, n);
      });
    } else if (beforeEdit.current !== null) {
      setText(beforeEdit.current);
      beforeEdit.current = null;
    }
    if (!editing) setEditShown(false);
  }, [editing?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (replyToId) area.current?.focus();
  }, [replyToId]);

  // Borrador: la fila de la lista lo muestra al instante y se guarda solo (no mientras se edita un mensaje).
  // Textos que no salieron → su clientId, para que reintentarlos no los duplique si en verdad habían salido.
  const retryIds = useRef(new Map<string, string>());
  // Lo último que se sabe de este composer, para cuando la respuesta de un envío llega tarde (incluso desmontado).
  const latest = useRef({ text, mounted: true, threadId: thread.id });
  latest.current.text = text;
  latest.current.threadId = thread.id;
  // Deshacer envío (Ajustes › Visualización): cuánto espera lo que se manda antes de salir.
  const chatDisplay = useChatDisplay();
  const undoMs = undoSendMs(chatDisplay.undoSend);
  // Firma (Ajustes › Visualización): el nombre en negrita arriba de lo que sale a WhatsApp.
  const signature = signatureOf(chatDisplay);
  useEffect(() => {
    const l = latest.current;
    l.mounted = true;
    return () => {
      l.mounted = false;
    };
  }, []);
  const draft = useDraftAutosave({ scope: 'inbox', id: thread.id, text, saved, paused: !!editing || editShown, save: async (id, value) => (await api(`/api/inbox/threads/${id}`, { method: 'PATCH', json: { draft: value }, keepalive: true })).ok });

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 148)}px`;
  }, [text]);

  const matches = useMemo(() => {
    if (snipQ === null) return [];
    const q = snipQ.toLowerCase();
    return snippets.filter((s) => !q || s.shortcut.startsWith(q) || s.title.toLowerCase().includes(q)).slice(0, 8);
  }, [snipQ, snippets]);
  // La lista de snippets (";") cierra como los otros menús del chat: un clic o toque afuera, o Esc.
  const snipList = useRef<HTMLUListElement>(null);
  useDismiss(matches.length > 0,() => setSnipQ(null), [snipList, area]);

  // Menciones (grupos): "@" abre los participantes; en el campo la mención se ve en verde y al mandar sale como
  // mención de WhatsApp ("@<teléfono>" con la lista de mencionados), que le avisa a la persona.
  const mentionPics = useMemo(() => new Map((mentionables ?? []).filter((p) => p.avatar).map((p) => [waMentionId(p), p.avatar!])), [mentionables]);
  const mentionPool = useMemo(() => (mentionables?.length ? waMentionables(mentionables, picked.current, mentionAll?.word) : null), [mentionables, pickedVersion, mentionAll?.word]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Programar lo escrito: en un grupo, con las menciones (al salir "@Nombre" pasa a "@<teléfono>", como al mandar ya). */
  const later = () => {
    const out = text.trim();
    onSendLater(signBody(out, signature), mentionPool ? waMentionPicks(out, mentionPool) : []);
  };
  const mentionHits = useMemo(() => (mentionPool && !editing ? findMentionHits(text, mentionPool) : []), [text, mentionPool, editing]);
  const mentionQuery = mentionPool && !editing ? mentionQueryAt(text, caret) : null;
  // La lista del "@" se ve solo con el campo en foco: tocar afuera la cierra y volver al campo la vuelve a abrir.
  const mentionOpen = !!mentionQuery && focused && mentionClosedAt !== mentionQuery.start && !mentionAlreadyDone(mentionQuery.start, caret, mentionHits);
  const people = mentionOpen && mentionPool ? waMentionSuggestions(mentionQuery.query, mentionPool, 50) : [];

  /** Cambia "@an" por "@Ana " y recuerda a quién se mencionó. */
  const insertMention = (p: (typeof people)[number]) => {
    const el = area.current;
    if (!mentionQuery) return;
    if (p.name) {
      picked.current.set(p.name, p.id);
      setPickedVersion((v) => v + 1);
    }
    const before = text.slice(0, mentionQuery.start);
    const ins = `${mentionText(p)} `;
    const pos = before.length + ins.length;
    setText(before + ins + text.slice(caret));
    setCaret(pos);
    setMentionIdx(0);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(pos, pos);
    });
  };

  // ⌘⌥Enter: enviar y marcar hecho. Se marca cuando el mensaje salió: guardarlo saca el chat de Archivados (como
  // WhatsApp), así que marcarlo antes lo volvería a traer.
  const sendDone = useRef(onSendDone);
  sendDone.current = onSendDone;
  const send = useCallback(async (andDone = false) => {
    const body = text.trim();
    if (!body || busy || disabled || paused) return;
    if (editing) {
      setBusy('send');
      const ok = await onSaveEdit(editing, body);
      setBusy('');
      if (ok) {
        beforeEdit.current = beforeEdit.current ?? '';
        onCancelBanner();
      }
      return;
    }
    // Mandado: la lista sale de la búsqueda, como WhatsApp (lib/ui/chat-sent.ts).
    notifyChatSent(thread.id);
    // Menciones: "@Ana" sale como "@5491…" con la lista de teléfonos (WhatsApp la muestra con el nombre).
    const plain = mentionPool ? serializeWaMentions(body, mentionPool) : { body, mentions: [] as string[] };
    // Con firma, lo que sale (y la burbuja que aparece ya) lleva el nombre arriba; lo que vuelve al campo, no.
    const out = signBody(plain.body, signature);
    const mentions = plain.mentions;
    // La vista previa del link que la persona sacó antes de mandar no sale.
    const noPreview = !linkPv.linkPreview;
    // Texto solo (sin responder a otro): la burbuja aparece ya y el envío sigue por detrás, en orden; el campo queda
    // libre para el próximo. Todo va con el id de ESTE chat: la respuesta puede llegar con otro chat abierto.
    // Sin red (o con algo de este chat esperando la red): a la cola. La burbuja queda con el reloj y sale sola, en
    // orden, cuando vuelve la conexión (./outbox.ts); se puede borrar antes de que salga.
    if (isOffline() || hasQueued(thread.id)) {
      queueInboxText({ threadId: thread.id, body: out, replyTo: replyToId, mentions, noPreview });
      draft.sending();
      picked.current.clear();
      setText('');
      linkPv.reset();
      saved.current = '';
      ai.clearUndo();
      if (replyToId) onCancelBanner();
      return;
    }
    if (!replyToId) {
      // El mismo texto que no salió, mandado de nuevo: el mismo clientId (si en verdad había salido, no se duplica).
      const clientId = retryIds.current.get(out) ?? newClientId();
      retryIds.current.delete(out);
      const temp = tempInboxMessage(clientId, signBody(body, signature), noPreview);
      const threadId = thread.id;
      pendingSends.emit({ type: 'add', threadId, message: temp });
      // Velocidad (lib/speed/client.ts): de Enter (o el botón) a la burbuja a la vista.
      speedSinceInput('inbox.rum.send', 2000);
      draft.sending();
      picked.current.clear();
      setText('');
      linkPv.reset();
      saved.current = '';
      ai.clearUndo();
      const sendNow = () => void inboxQueue(threadId)(async () => {
        // Sin respuesta en 30 s: no salió (el texto vuelve al campo). Si en verdad salió, mandarlo de nuevo con el mismo
        // clientId no lo duplica. La cola del chat no se traba.
        const r = await api<{ messages: MessageDto[] }>(`/api/inbox/threads/${via || threadId}/messages`, {
          method: 'POST',
          json: { body: out, clientId, ...(mentions.length ? { mentions } : {}), ...(noPreview ? { linkPreview: false } : {}) },
          signal: withTimeout(undefined, 30_000),
        });
        // Se cortó la red mientras salía: la burbuja queda en cola, con el mismo clientId (si llegó, no se duplica).
        if (!r.ok && r.status === 0 && isOffline()) {
          queueInboxText({ threadId, body: out, mentions, noPreview, clientId });
          return;
        }
        if (!r.ok) {
          retryIds.current.set(out, clientId);
          // No salió: la burbuja se va y el texto no se pierde. Vuelve al campo, delante de lo que se haya escrito
          // después; si este chat ya no está abierto, queda como su borrador y se avisa igual.
          pendingSends.emit({ type: 'drop', threadId, id: temp.id });
          const after = latest.current.text;
          const back = after.trim() ? `${body}\n${after}` : body;
          draft.failed(back);
          if (latest.current.mounted) setText(back);
          onError(r.data.error ?? 'send_failed');
          return;
        }
        // Salió: la provisoria se va y entra la página del servidor de ese chat, que ya trae el mensaje guardado.
        pendingSends.emit({ type: 'sent', threadId, messages: r.data.messages, id: temp.id });
        if (andDone) sendDone.current?.(threadId);
      });
      if (undoMs <= 0) {
        sendNow();
        return;
      }
      // Deshacer envío: la burbuja ya está; sale cuando se cumple el tiempo (o con Enviar ya). Deshecho: la burbuja se
      // va y el texto vuelve al campo, delante de lo escrito después (o queda como borrador de su chat).
      void holdSend(clientId, `inbox:${threadId}`, undoMs).then((go) => {
        if (go) return sendNow();
        pendingSends.emit({ type: 'drop', threadId, id: temp.id });
        const here = latest.current.mounted && latest.current.threadId === threadId;
        const after = here ? latest.current.text : '';
        const back = after.trim() ? `${body}\n${after}` : body;
        draft.failed(back);
        if (here) {
          setText(back);
          area.current?.focus();
        }
      });
      return;
    }
    setBusy('send');
    draft.sending();
    // Una respuesta también lleva su clientId: si no le llega la respuesta y se vuelve a mandar, no sale dos veces.
    const replyKey = `${replyToId}\n${out}`;
    const replyClientId = retryIds.current.get(replyKey) ?? newClientId();
    retryIds.current.delete(replyKey);
    // Deshacer envío: la respuesta espera con el texto y la cita en el campo; deshecha, queda todo como estaba.
    if (!(await holdSend(replyClientId, `inbox:${thread.id}`, undoMs))) {
      setBusy('');
      draft.failed(text);
      area.current?.focus();
      return;
    }
    // Por la misma cola del chat: una respuesta no se adelanta a un texto que todavía está saliendo.
    const r = await inboxQueue(thread.id)(() =>
      api<{ messages: MessageDto[] }>(`/api/inbox/threads/${via || thread.id}/messages`, {
        method: 'POST',
        json: { body: out, clientId: replyClientId, ...(replyToId ? { replyTo: replyToId } : {}), ...(mentions.length ? { mentions } : {}), ...(noPreview ? { linkPreview: false } : {}) },
      }),
    );
    setBusy('');
    if (!r.ok) {
      retryIds.current.set(replyKey, replyClientId);
      draft.failed(text);
      onError(r.data.error ?? 'send_failed');
      return;
    }
    picked.current.clear();
    setText('');
    linkPv.reset();
    saved.current = '';
    ai.clearUndo();
    if (replyToId) onCancelBanner();
    onSent(r.data.messages);
    if (andDone) sendDone.current?.(thread.id);
  }, [text, busy, disabled, editing, thread.id, via, replyToId, onSaveEdit, onCancelBanner, onSent, onError, ai.clearUndo, linkPv.linkPreview, linkPv.reset, mentionPool, undoMs, signature]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Un sticker del panel de emojis (pestaña Stickers): sale por la cola del chat, como respuesta si hay una cita. */
  const sendSticker = async (stickerId: string): Promise<boolean> => {
    if (disabled || paused) return false;
    const threadId = thread.id;
    const r = await inboxQueue(threadId)(() =>
      api<{ messages: MessageDto[] }>('/api/inbox/stickers', {
        method: 'POST',
        // Sale por la cuenta elegida en "Responder desde", la misma de la que son los stickers que se muestran.
        json: { action: 'send', id: stickerId, threadId: via || threadId, clientId: newClientId(), ...(replyToId ? { replyTo: replyToId } : {}) },
      }),
    );
    if (!r.ok) {
      onError(r.data.error ?? 'send_failed');
      return false;
    }
    if (replyToId) onCancelBanner();
    onSent(r.data.messages);
    return true;
  };

  /** Un GIF de la pestaña GIFs: el servidor baja el MP4 y lo manda como video con gifPlayback. '' si salió. */
  const sendGif = async (g: GifItem): Promise<string> => {
    if (disabled || paused) return 'send_failed';
    const threadId = thread.id;
    const r = await inboxQueue(threadId)(() =>
      api<{ messages: MessageDto[] }>('/api/inbox/gifs', {
        method: 'POST',
        json: { threadId, url: g.mp4, width: g.width, height: g.height, clientId: newClientId(), ...(replyToId ? { replyTo: replyToId } : {}) },
      }),
    );
    if (!r.ok) return r.data.error ?? 'send_failed';
    if (replyToId) onCancelBanner();
    onSent(r.data.messages);
    return '';
  };

  /** Dicta con Voice: el texto entra en el campo. */
  const dictate = () => {
    area.current?.focus();
    window.dispatchEvent(new Event('zs:voice-dictate'));
  };

  // Comandos con "/": las acciones del chat (las pasa la conversación), las del campo, los snippets y la AI.
  // Con el menú abierto no se muestran las menciones, los snippets de ";" ni los emojis de ":".
  const fieldCommands = useInboxComposerCommands({ onLater: () => busy === '' && later(), openEmoji: () => setEmoji(true), dictate, availability: () => setAvailOpen(true), catalog: attach && onPasteFiles ? () => setCatalogOpen(true) : undefined });
  const aiCommands = useAiSlashCommands(ai);
  const slash = useSlashMenu({
    text,
    caret,
    inputRef: area,
    disabled: !!disabled || !!paused || !!editing,
    apply: (next, at) => {
      setText(next);
      setCaret(at);
    },
    commands: [...(commands ?? []), ...fieldCommands, ...aiCommands],
    inserts: snippets.map((sn) => ({ id: sn.id, shortcut: sn.shortcut, title: sn.title, body: fillSnippet(sn.body, thread.title), ...(sn.media ? { media: sn.media } : {}) })),
    insertsLabel: t('snippets'),
    onInsert: (ins, next) => attachSnippetMedia(ins.id, next),
  });

  /**
   * Un snippet con foto, video o documento (como las respuestas rápidas de WhatsApp Business): el archivo va a la
   * vista previa de adjuntos y lo escrito pasa a ser su pie, como al pegar un archivo con texto en el campo.
   */
  const attachSnippetMedia = (id: string, next: string) => {
    const sn = snippets.find((x) => x.id === id);
    if (!sn?.media || !onPasteFiles) return;
    void fetchSavedMedia(`/api/inbox/snippets/${encodeURIComponent(id)}/media`, sn.media).then(
      (file) => {
        const caption = next.trim() ? next : undefined;
        onPasteFiles([file], caption);
        if (caption) setText('');
      },
      () => onError('snippet_media'),
    );
  };

  /**
   * Adjuntar › Catálogo (como WhatsApp Business): la foto del producto va a la vista previa de adjuntos con el nombre,
   * el precio, la descripción y el link como pie; sin foto, ese texto va al campo. Se revisa y se manda como siempre.
   */
  const sendProduct = (p: CatalogProductDto) => {
    setCatalogOpen(false);
    const caption = catalogCaption(p);
    if (!p.media || !onPasteFiles) {
      const next = text.trim() ? `${text.replace(/\s+$/, '')}\n${caption}` : caption;
      setText(next);
      setCaret(next.length);
      requestAnimationFrame(() => {
        area.current?.focus();
        area.current?.setSelectionRange(next.length, next.length);
      });
      return;
    }
    void fetchSavedMedia(catalogPhotoUrl('/api/inbox/catalog', p), p.media).then(
      (file) => onPasteFiles([file], caption),
      () => onError('catalog_photo'),
    );
  };

  /** Abre la lista de snippets (lo mismo que escribir ";"). */
  const openSnippets = () => {
    const el = area.current;
    const caret = el?.selectionStart ?? text.length;
    const sep = caret > 0 && !/\s$/.test(text.slice(0, caret)) ? ' ' : '';
    setText(`${text.slice(0, caret)}${sep};${text.slice(caret)}`);
    setSnipQ('');
    setSnipIdx(0);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(caret + sep.length + 1, caret + sep.length + 1);
    });
  };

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

  const emojiSuggest = useEmojiSuggest({
    text,
    caret,
    disabled: !!disabled || slash.open,
    apply: (start, end, emoji) => {
      const next = text.slice(0, start) + emoji + text.slice(end);
      setText(next);
      const at = start + emoji.length;
      setCaret(at);
      requestAnimationFrame(() => {
        area.current?.focus();
        area.current?.setSelectionRange(at, at);
      });
    },
  });
  const insertAtCaret = (s: string) => {
    const el = area.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + s + text.slice(end);
    setText(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + s.length, start + s.length);
    });
  };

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
    attachSnippetMedia(s.id, next);
    requestAnimationFrame(() => {
      el?.focus();
      const pos = before.length + filled.length;
      el?.setSelectionRange(field?.start ?? pos, field?.end ?? pos);
    });
  };

  // Van en el menú "+", debajo de adjuntar: "Ayudame a escribir" (en el teléfono no hay lugar para el lápiz en la fila), dictar y snippets.
  const toolItems: MenuItem[] = [
    ...(editing ? [] : [{ key: 'ai', label: tc('open'), icon: <PencilSparkle size={16} />, divider: true, onSelect: ai.openBar }]),
    { key: 'dictate', label: t('dictate'), icon: <Mic size={16} />, divider: !!editing, onSelect: dictate },
    ...(snippets.length ? [{ key: 'snippets', label: t('snippets'), icon: <SnippetIcon />, onSelect: openSnippets }] : []),
    ...(editing ? [] : [{ key: 'availability', label: tav('menu'), icon: <CalendarCheck size={16} />, onSelect: () => setAvailOpen(true) }]),
    ...(editing ? [] : [{ key: 'commands', label: ts('menuItem'), icon: <SlashIcon />, onSelect: slash.openFromButton }]),
  ];

  const hasText = !!text.trim();
  const quickActive = quickOn && !!quickLast && !quickLast.fromMe && !hasText && !editing && !disabled && !paused && busy === '' && !emoji;
  const pickQuick = (value: string) => {
    setText(value);
    requestAnimationFrame(() => {
      const el = area.current;
      el?.focus();
      el?.setSelectionRange(value.length, value.length);
    });
  };
  return (
    // Con el chip de la AI ("Pulir", "Insertado · Deshacer") el composer se hace lugar arriba: nunca tapa la conversación.
    <div ref={rootRef} className={`wa-composer ib-wa-composer`} data-tour="inbox-composer" aria-busy={busy !== '' || undefined}>
      <UndoSendBar scope={`inbox:${thread.id}`} onUndone={() => area.current?.focus()} />
      {above}
      {banner}
      {linkPv.card}
      {slash.menu}
      {!slash.open && people.length > 0 && (
        <ul className="wa-mention-pop ib-wa-mentions" role="listbox" aria-label={w('mention')} onMouseDown={(e) => e.preventDefault()}>
          {people.map((p, i) => (
            <li key={`${p.id}:${p.name}`} role="option" aria-selected={i === mentionIdx}>
              {p.id === MENTION_ALL && mentionAll ? (
                <button
                  type="button"
                  data-testid="mention-all"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => i !== mentionIdx && setMentionIdx(i)}
                  onClick={() => insertMention(p)}
                >
                  <Avatar name={mentionAll.name} kind="group" size={32} src={mentionAll.picture || undefined} seed={mentionAll.seed} />
                  <span className="wa-mention-who">
                    <span className="wa-mention-name">{w('mentionAll', { word: p.name ?? MENTION_ALL })}</span>
                    <span className="wa-mention-phone">{w('mentionAllHint', { count: mentionAll.count })}</span>
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  title={waMentionLid(p.id) ? (p.name ?? '') : phoneLabel(p.id)}
                  {...(waMentionLid(p.id) ? { 'data-testid': 'mention-lid' } : {})}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => i !== mentionIdx && setMentionIdx(i)}
                  onClick={() => insertMention(p)}
                >
                  <Avatar name={p.name || p.id} kind="dm" size={32} src={mentionPics.get(p.id) || undefined} seed={p.id} />
                  <span className="wa-mention-who">
                    {/* Sin nombre, el teléfono con formato de WhatsApp (+1 555 000 0000), como en la lista de miembros (y en Lines).
                        Quien solo se ve por su lid: su nombre, sin segundo renglón (no tiene teléfono a la vista). */}
                    <span className="wa-mention-name">{!waMentionLid(p.id) && (!p.name || p.name === p.id) ? phoneLabel(p.id) : p.name}</span>
                    {!waMentionLid(p.id) && p.name && p.name !== p.id && <span className="wa-mention-phone">{phoneLabel(p.id)}</span>}
                  </span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!slash.open && snipQ !== null && matches.length > 0 && (
        <ul ref={snipList} className="ib-snippets" role="listbox" aria-label={t('snippets')} data-testid="snippet-list">
          {matches.map((s, i) => (
            <li key={s.id} role="option" aria-selected={i === snipIdx} data-testid="snippet-option">
              <button type="button" className={`ib-snippet${i === snipIdx ? ' is-active' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => insertSnippet(s)}>
                <span className="ib-snippet-title">{s.title}</span>
                {s.shortcut && <span className="ib-snippet-key" data-testid="snippet-key">;{s.shortcut}</span>}
                <span className="ib-snippet-body">{s.body}</span>
                {s.media && <SavedMediaTag name={s.media.name} />}
              </button>
            </li>
          ))}
        </ul>
      )}
      {!editing && <AiComposeBar ai={ai} floating />}
      {emojiSuggest.strip}
      {quickLast && (
        <InstantReplies key={quickLast.id} threadId={thread.id} lastKey={quickLast.id} active={quickActive} onPick={pickQuick} onExit={() => area.current?.focus()} className="ib-wa-quick" />
      )}
      <div className="wa-bar">
        <span className="wa-emoji-wrap">
          <button type="button" className="wa-icon-btn" data-emoji-toggle aria-label={w('emoji')} title={w('emoji')} aria-expanded={emoji} onPointerEnter={preloadEmoji} onFocus={preloadEmoji} onClick={() => setEmoji((v) => !v)} disabled={disabled}>
            <Smiley size={24} />
          </button>
          {emoji && (
            <EmojiPicker
              key={expression.key}
              initialPanel={expression.initialPanel}
              onPanelChange={expression.onPanelChange}
              stickers={editing ? undefined : { api: '/api/inbox/stickers', line: stickerLine, onSend: (s) => sendSticker(s.id) }}
              gifs={editing ? undefined : { api: '/api/inbox/gifs', onSend: sendGif }}
              onPick={(e) => insertAtCaret(e)}
              onClose={(reason) => {
                setEmoji(false);
                // Un toque afuera deja el foco donde se tocó.
                if (reason !== 'outside') area.current?.focus();
              }}
            />
          )}
        </span>
        {attach ? attach(toolItems, { openCatalog: editing ? undefined : () => setCatalogOpen(true) }) : <MessageMenu label={w('moreTools')} items={toolItems} trigger={<Plus size={24} />} className="wa-icon-btn wa-attach" align="left" />}
        <label className="sr-only" htmlFor={`ib-compose-${thread.id}`}>
          {t('label')}
        </label>
        <MentionTextarea
          id={`ib-compose-${thread.id}`}
          ref={area}
          highlights={mentionHits}
          readOnly={paused}
          adornment={editing ? null : <AiComposeChip ai={ai} />}
          aria-busy={paused || undefined}
          className="wa-input"
          data-testid="composer-input"
          spellCheck={chatDisplay.spellCheck}
          rows={1}
          value={text}
          disabled={disabled}
          placeholder={disabled ? t('disconnected') : slash.placeholder(w('placeholder'))}
          {...slash.inputProps}
          onPaste={(e) => {
            if (!onPasteFiles || editing) return;
            const files = pastedFiles(e.clipboardData);
            if (!files.length) return;
            e.preventDefault();
            onPasteFiles(files);
          }}
          onSelect={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart ?? 0)}
          // Tocar afuera cierra la lista del "@" (elegir una opción no saca el foco: onMouseDown la frena).
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onPointerDown={() => setQuickOn(true)}
          onKeyUp={(e) => {
            if (e.key === 'Tab') setQuickOn(true);
          }}
          onChange={(e) => {
            // "Reemplazar texto por emojis" (Ajustes › Visualización › Teclado): ":)" → 🙂 mientras se escribe.
            const v = typedEmoticon(e.target, (e.nativeEvent as InputEvent).inputType, chatDisplay.emojiReplace);
            setText(v);
            setCaret(e.target.selectionStart ?? v.length);
            if (v.trim()) onTyping?.();
            const m = /(?:^|\s);([\w-]*)$/.exec(v.slice(0, e.target.selectionStart));
            setSnipQ(m && snippets.length ? m[1] : null);
            setSnipIdx(0);
            setMentionIdx(0);
            if (mentionClosedAt !== null && !v.slice(mentionClosedAt).startsWith('@')) setMentionClosedAt(null);
          }}
          onKeyDown={(e) => {
            if (slash.onKeyDown(e)) return;
            if (emojiSuggest.onKeyDown(e)) return;
            if (!slash.open && people.length) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                setMentionIdx((i) => (i + (e.key === 'ArrowDown' ? 1 : people.length - 1)) % people.length);
                return;
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                insertMention(people[Math.min(mentionIdx, people.length - 1)]);
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                if (mentionQuery) setMentionClosedAt(mentionQuery.start);
                return;
              }
            }
            // Borrar contra una mención la saca entera (como WhatsApp).
            if ((e.key === 'Backspace' || e.key === 'Delete') && mentionHits.length && !e.altKey && !e.metaKey && !e.ctrlKey) {
              const el = e.currentTarget;
              const cut = deleteMentionToken(text, el.selectionStart, el.selectionEnd, e.key, mentionHits);
              if (cut) {
                e.preventDefault();
                setText(cut.text);
                setCaret(cut.caret);
                requestAnimationFrame(() => el.setSelectionRange(cut.caret, cut.caret));
                return;
              }
            }
            if (!slash.open && snipQ !== null && matches.length) {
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
            // Flecha arriba con el campo vacío: a las respuestas rápidas, si están.
            if (e.key === 'ArrowUp' && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey && quickActive && !text) {
              const first = rootRef.current?.querySelector<HTMLButtonElement>('[data-testid="ib-quick-reply"]');
              if (first) {
                e.preventDefault();
                first.focus();
                return;
              }
            }
            // Flecha arriba con el campo vacío (y sin respuestas rápidas a la vista): editar tu último mensaje, como en WhatsApp Web.
            if (isPlainArrowUp({ key: e.key, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey, isComposing: e.nativeEvent.isComposing }) && !text && !editing && onEditLast?.()) {
              e.preventDefault();
              return;
            }
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
              e.preventDefault();
              e.stopPropagation();
              if (!editing && !disabled) ai.openBar();
              return;
            }
            // ⌘⇧Enter (Ctrl+Shift+Enter): enviar más tarde.
            if (e.key === 'Enter' && e.shiftKey && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (!editing && !disabled && busy === '') later();
              return;
            }
            // ⌘⌥Enter (Ctrl+Alt+Enter): enviar y marcar el chat como hecho, como en el correo.
            if (e.key === 'Enter' && e.altKey && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (!editing) void send(true);
              return;
            }
            // En el teléfono Enter hace un renglón nuevo y se manda con el botón (keyboard.ts enterSends).
            if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.nativeEvent.isComposing && enterSends(e, chatDisplay.enterSends)) {
              e.preventDefault();
              void send();
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              if (banner) onCancelBanner();
              else area.current?.blur();
            }
          }}
        />
        {!editing && <AiComposeButton ai={ai} className="wa-icon-btn wa-ai-btn" disabled={disabled} />}
        {!editing && (
          <button type="button" className="wa-icon-btn" data-testid="inbox-send-later" aria-label={t('later')} title={t('laterHint')} disabled={disabled || busy !== ''} onClick={() => later()}>
            <ClockIcon size={20} />
          </button>
        )}
        {hasText || editing || !onMic ? (
          <button type="button" className="wa-send" data-testid="composer-send" {...keepFocus} aria-label={editing ? w('saveEdit') : t('send')} title={editing ? w('saveEdit') : t('send')} disabled={disabled || !hasText || busy !== ''} onClick={() => void send()} onContextMenu={(e) => {
            // Clic derecho en Enviar: programar el envío (como en WhatsApp).
            if (editing || !hasText) return;
            e.preventDefault();
            later();
          }}>
            {editing ? <CheckIcon size={22} /> : <SendIcon size={20} />}
          </button>
        ) : (
          <button type="button" className="wa-send is-mic" aria-label={w('recordVoice')} title={w('recordVoice')} disabled={disabled} onClick={onMic}>
            <Mic size={22} />
          </button>
        )}
      </div>
      <CatalogPicker
        open={catalogOpen}
        api="/api/inbox/catalog"
        manageHref="/app/inbox/settings#catalog"
        onClose={() => {
          setCatalogOpen(false);
          requestAnimationFrame(() => area.current?.focus());
        }}
        onPick={sendProduct}
      />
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

export default WaComposer;

/** Ícono de snippets: un bloque de texto guardado. */
function SnippetIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 6h14M5 12h14M5 18h8" />
    </svg>
  );
}

/** Barra arriba del campo: la cita de la respuesta o el mensaje que se edita, con la X para cancelar. */
export function ComposerBanner({ children, onClose, label }: { children: ReactNode; onClose: () => void; label: string }) {
  return (
    <div className="wa-replying">
      {children}
      <button type="button" className="wa-icon-btn" aria-label={label} title={label} onClick={onClose}>
        <Close size={20} />
      </button>
    </div>
  );
}
