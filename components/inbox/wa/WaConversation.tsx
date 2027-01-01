'use client';

import { lastOwnEditable } from '@/lib/wa-edit-last';
import { type MouseEvent as ReactMouseEvent, forwardRef, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import EditHistory from '@/components/groups/wa/EditHistory';
import { PromiseCue } from '@/components/groups/wa/PromiseCue';
import { useLocale, useTranslations } from 'next-intl';
import { exportQuery } from '@/lib/chat-export-text';
import ReplyFromSelect from '@/components/groups/ReplyFromSelect';
import { defaultReplyLine } from '@/lib/same-chat';
import { useRouter } from '@/i18n/navigation';
import type { FolderDto, MessageDto, MessageQuote, ScheduledDto, SnippetDto, ThreadDto, WaDetailsDto } from '@/lib/inbox/types';
import { useScrollAnchor } from '@/components/ui/useScrollAnchor';
import { atBottom as isAtBottom } from '@/lib/scroll-anchor';
import { chatSpot, readChatSpot, restoreChatSpot, saveChatSpot } from '@/lib/chat-spot';
import { PhoneActionsProvider, type PhoneActions } from '@/components/groups/wa/PhoneLink';
import Avatar from '@/components/groups/wa/Avatar';
import { useNamedLidMembers } from '@/components/groups/wa/useNamedLidMembers';
import RichText from '@/components/groups/wa/RichText';
import LongText, { openReadMore } from '@/components/groups/wa/LongText';
import type { ViewerItem } from '@/components/groups/wa/MediaViewer';
import { useInboxPersonSheet } from './person-sheet';
import { canReplyPrivately } from '@/lib/wa-person';
import { FloatingReactPicker, ReactionChip, ReactionDetails } from '@/components/groups/wa/Reactions';
import type { WaMessageInfo } from '@/lib/wa-receipts';
import { useDismiss } from '@/components/groups/wa/useDismiss';
import type { WaReactor } from '@/lib/wa-reactions';
import { markScrollIntent, markStuckDays, personScrolling } from '@/components/groups/wa/stuck-days';
import { ContactCards, DocCard, GifView, ImageView, LocationCard, MediaUnavailable, StickerMissing, VideoNoteView, VideoView, VoicePlayer } from '@/components/groups/wa/MediaParts';
import { LottieSticker } from '@/components/groups/wa/LottieSticker';
import { stickerView } from '@/lib/wa-lottie';
import MediaAlbum from '@/components/groups/wa/MediaAlbum';
import { groupAlbums } from '@/lib/wa-albums';
import { MessageMenu, openMenuAt, pointerOf, type MenuItem } from '@/components/groups/wa/Menu';
import { orderMessageMenu } from '@/components/groups/wa/message-menu-order';
import { withMessageMenuIcons } from '@/components/groups/wa/message-menu-icons';
import { canCopyImage, copyImage } from '@/components/groups/wa/copy-image';
import { colorIndex, dayLabel, firstUrl, lastSeenText, localDayKey, emojiCount } from '@/components/groups/wa/format';
import { ArchiveIcon, ArrowDown, ArrowLeft, Ban, Bell, ChatIcon, CheckCircle, Chevron, ClockIcon, CopyIcon, DisplayIcon, Download, FolderIcon, Forwarded, GroupIcon, HeartIcon, InfoIcon, LinkIcon, MuteIcon, Note, FlagIcon, PencilIcon, PinIcon, Plus, ReadIcon, Retry, Search as SearchIcon, Smiley, Sparkle, StarIcon, Ticks, Trash, UnreadIcon, UserPlus, VipIcon } from '@/components/groups/wa/icons';
import { TEAM_TAB } from '../team-tab';
import { showDetailsTab } from '@/components/groups/wa/DetailsTabs';
import { canEditGroupInfo } from './GroupSettings';
import { ChatSearchPanel, dayBounds, useChatSearchShortcut, type ChatSearchFn, type JumpToDateFn } from '@/components/groups/wa/ChatSearch';
import { parseDbUtc } from '@/lib/utils';
import type { MessageHit } from '@/lib/inbox/message-search';
import SelectionBar from '@/components/groups/wa/SelectionBar';
import ChatViewers from '@/components/groups/wa/ChatViewers';
import PinnedBar from '@/components/groups/wa/PinnedBar';
import LeftGroupBar from '@/components/groups/wa/LeftGroupBar';
import { SelectCheck, useMessageSelection } from '@/components/groups/wa/useMessageSelection';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import DeleteMessageDialog from '@/components/groups/wa/DeleteMessageDialog';
import { tapClosesKeyboard } from '@/components/groups/wa/keyboard';
import { api, longWhen } from '../api';
import { Modal } from '../InboxDialogs';
import type { ComposerHandle } from '../Composer';
import WaComposer, { ComposerBanner } from './WaComposer';
import { chatName, formatPhone, groupReactions, senderLabel } from './util';
import { groupSubtitle, sendersAsMembers } from '@/lib/wa-group-subtitle';
import { mentionLabels, replaceMentions } from '@/lib/wa-mentions';
import type { MentionLabels } from '@/components/groups/wa/RichText';
import { swipeAndHold } from './gestures';
import { useChatStyle } from '@/components/chat-style/ChatStyle';
import { signBody, signatureOf } from '@/lib/chat-display';
import LinkPreview from '@/components/groups/wa/LinkPreview';
import type { InviteJoin } from '@/components/groups/wa/InviteCard';
import { inviteLinks } from '@/lib/wa-invite';
import Transcript from '@/components/groups/wa/Transcript';
import OlderHistoryChip, { useOlderHistory, type OlderReply } from '@/components/groups/wa/OlderHistory';
import RefreshMissingBar, { useRefreshMissing, type RefreshProgress, type RefreshReply } from '@/components/groups/wa/RefreshMissing';
import { AttachButton, discardInboxMedia, retryInboxMedia, useSendTray, VoiceBar } from './media-send';
import { inboxMediaUrl, pendingSends } from './pending';
import { QuoteKindIcon, QuoteThumb } from '@/components/groups/wa/QuoteParts';
import { EventCard, editDraftOf, waEventOf } from '@/components/groups/wa/EventCard';
import { quoteHasThumb, quoteKind, type QuoteKind } from '@/lib/wa-quote';
import { discardInboxText, queuedText, retryInboxText } from './outbox';
import { isTempId, localPreviews, TEMP_PREFIX } from '@/lib/optimistic-send';
import UploadRing from '@/components/groups/wa/UploadRing';
import { AttachPreview, EmojiPicker, MediaViewer, MessageInfo, preloadChatPanels } from '@/components/groups/wa/lazy-panels';
import type { AttachMenuHandle } from '@/components/groups/wa/AttachMenu';
import type { ContactSource } from '@/components/groups/wa/ContactPicker';
import type { PollDraft } from '@/components/groups/wa/PollDialog';
import { ContactPicker, EventDialog, MuteDialog, PinDialog, PollDialog, ReportDialog, TouchMessageMenu, createSticker, preloadChatDialogs } from '@/components/groups/wa/lazy-dialogs';
import type { PinDuration } from '@/lib/wa-pins';
import type { EventDraft } from '@/lib/wa-event';
import type { WaEventResponse } from '@/lib/wa-event-rsvps';
import PollCard from '@/components/groups/wa/PollCard';
import { pollWithVotes } from '@/lib/groups-polls';
import { newClientId } from '@/lib/optimistic-send';
import { filesFrom, hasFiles } from '@/components/groups/wa/attachments';
import ScheduledList from '../ScheduledList';
import { useInboxThreadCommands } from '../slash-commands';
import { typingLabel } from './ChatRow';
import { GroupEventLine, NewGroupCard } from '@/components/groups/wa/GroupEvent';
import { adminsOnlyFor, parseEvent } from '@/lib/wa-group-events';
import { forwardedMany } from '@/lib/wa-forward';
import type { WaMentionPick } from '@/lib/wa-compose-mentions';
import { mentionAllWord } from '@/lib/wa-mention-all';
import { groupSenderName } from '@/lib/wa-sender-name';
import { unreadMarkShown, unseenAfter, type UnreadMark } from '@/lib/wa-unread-mark';
import { useChatCommands } from '@/components/ui/useChatCommands';
import { inboxThreadUrl } from '@/lib/chat-link';
import { MentionJumpButton, useMentionJump } from '@/components/groups/wa/MentionJump';
import { mentionsAccount } from '@/lib/wa-mention-jump';

export interface WaThreadDetail {
  thread: ThreadDto;
  messages: MessageDto[];
  more: boolean;
  scheduled: ScheduledDto[];
  wa?: WaDetailsDto | null;
  /** Se cargaron mensajes anteriores a la primera página. */
  extended?: boolean;
  /** Mensaje al que ir (resultado de búsqueda). */
  focus?: string;
  /** Mensajes fijados del chat (la franja de arriba), aunque sean más viejos que la página. */
  pinned?: MessageDto[];
}

const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

/** Se puede reenviar: guardado, no borrado, no aviso de sistema ni "ver una vez", con algo que mandar. */
function canForwardMsg(m: MessageDto): boolean {
  return !isTempId(m.id) && !m.revoked && m.mediaType !== 'system' && !m.meta?.viewOnce && !(m.fromMe && m.status === 'failed') && (m.mediaType ? m.hasMedia : Boolean(m.body?.trim()));
}

function senderKey(m: MessageDto): string {
  return m.fromMe ? 'me' : m.senderHandle || m.senderName || 'them';
}

/** Acciones del "/" que viven en el campo de texto y no van en ⌘K. */
const INBOX_CMDK_SKIP = ['emoji', 'dictate'];

const LAST_SEEN_KEYS = { today: 'lastSeenToday', yesterday: 'lastSeenYesterday', on: 'lastSeenOn' } as const;

/** "últ. vez hoy a las 14:05" / "ayer" / la fecha (lo mismo que Lines, components/groups/wa/format.ts). */
function lastSeen(iso: string, locale: string, w: ReturnType<typeof useTranslations>): string {
  return lastSeenText(iso, locale, (key, values) => w(LAST_SEEN_KEYS[key], values));
}

/**
 * Conversación de WhatsApp como en WhatsApp Web: cabecera con foto, nombre y
 * estado (escribiendo, en línea, últ. vez, participantes), fondo del chat,
 * burbujas con cola en el primero de cada tanda, nombres de color en grupos,
 * separadores de día, citas, reacciones, reenviado, editado, borrado, media
 * con visor, tildes. Menú por mensaje (flecha al pasar, clic derecho o toque
 * largo) y deslizar a la derecha para responder en el teléfono.
 */
const WaConversation = forwardRef<
  ComposerHandle,
  {
    detail: WaThreadDetail;
    /** Foto de la cuenta, para los audios propios. */
    meImage?: string;
    folders: FolderDto[];
    snippets: SnippetDto[];
    connected: boolean;
    /** Se está abriendo otro chat (esta conversación es la anterior hasta que llegue). */
    paused?: boolean;
    threads: ThreadDto[];
    infoOpen: boolean;
    onBack: () => void;
    onAction: (action: string) => void;
    onSent: (messages: MessageDto[]) => void;
    /** ⌘⌥Enter en el campo: el mensaje salió y el chat se marca hecho. */
    onSendDone?: (threadId: string) => void;
    /** `file`: un archivo de la vista previa (sale con el texto como pie); `onScheduled` cierra la vista previa. */
    onSendLater: (text: string, mentions?: WaMentionPick[], withFile?: { file: File; onScheduled: () => void }) => void;
    onScheduledChange: () => void;
    onError: (code: string) => void;
    /** `undo`: el aviso trae "Deshacer" (también ⌘Z). */
    onToast: (text: string, opts?: { undo?: () => void }) => void;
    onToggleInfo: () => void;
    onRename: (title: string) => void;
    onRefresh: () => void;
    /** Trae de lo guardado los mensajes anteriores a los que hay; devuelve cuántos sumó. */
    loadOlder: () => Promise<number>;
    /** Abrir otro chat de Inbox (el 1:1 de alguien del grupo, un grupo en común). */
    onOpenThread?: (id: string) => void;
    /** Abrir (o crear) el chat 1:1 con un teléfono. */
    onStartChat?: (phone: string, accountId?: string) => Promise<void>;
    /** "Mensaje a <persona>" o "Responder en privado" (con la cita) desde un grupo. */
    onMessagePerson?: (phone: string, threadId: string | null, quote?: { message: MessageDto; chat: { id: string; title: string } }) => Promise<void>;
    /** Respuesta en privado pendiente: si es para este chat, se abre respondiendo al mensaje del grupo. */
    privateReply?: { threadId: string; message: MessageDto; chat: { id: string; title: string } } | null;
    onPrivateReplyUsed?: () => void;
    /** Recordatorio del chat para la promesa del último mensaje mío (components/groups/wa/PromiseCue.tsx). */
    onRemind?: (at: string) => Promise<boolean>;
    /** Ir a un mensaje que no está en la pantalla (un fijado viejo): se abre el chat alrededor de él. */
    onJumpToMessage?: (id: string) => void;
    /** El separador "N mensajes sin leer" (lo que estaba sin leer al abrir el chat), como WhatsApp y Lines. */
    unreadMark?: UnreadMark | null;
  }
>(function WaConversation(props, composerRef) {
  const { detail, connected, onAction, onError, onRefresh } = props;
  const t = useTranslations('inbox');
  const w = useTranslations('inboxWa');
  const ws = useTranslations('groups.wa.stickers');
  const gw = useTranslations('groups.wa');
  const tp = useTranslations('groups.polls');
  const tsheet = useTranslations('groups.wa.contactSheet');
  const gt = useTranslations('groups.thread');
  const router = useRouter();
  const { style: chatStyle, setStyle: setChatStyle, display: chatDisplay } = useChatStyle();
  // Firma (Ajustes › Visualización): el pie del archivo programado la lleva, como lo que sale ya.
  const signature = signatureOf(chatDisplay);
  const locale = useLocale();
  const { thread, messages, scheduled } = detail;
  // El último mensaje mío del chat, para la promesa con fecha (components/groups/wa/PromiseCue.tsx).
  const lastMine = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.fromMe) return m.revoked || isTempId(m.id) || !m.body || m.meta?.autoReply ? null : { id: m.id, body: m.body, sentAt: m.sentAt };
    }
    return null;
  }, [messages]);
  // Lo que te prometieron: el último mensaje del chat 1:1, si es de la otra persona (en un grupo, no: ¿de quién?).
  const lastTheirs = useMemo(() => {
    if (thread.kind === 'group') return null;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.meta?.sys) continue;
      return m.fromMe || m.revoked || !m.body ? null : { id: m.id, body: m.body, sentAt: m.sentAt };
    }
    return null;
  }, [messages, thread.kind]);
  const wa = detail.wa ?? null;
  const group = thread.kind === 'group';
  // Ya no es miembro del grupo (salió o la sacaron): historial de solo lectura, como en WhatsApp.
  const left = group && !!thread.leftAt;
  // El grupo deja escribir solo a los admins y el número no lo es: sin campo de mensaje, como en WhatsApp.
  const adminsOnly = group && !left && adminsOnlyFor(wa?.settings?.announce, wa?.settings?.role);
  const readOnly = left || adminsOnly;
  const name = chatName(thread, w('group'));
  const tg = useTranslations('groups.wa.newGroup');
  const tev = useTranslations('groups.wa.events');
  // El aviso de creación del grupo (para la tarjeta del grupo sin mensajes: quién lo creó).
  const createdEvent = useMemo(() => {
    for (const m of messages) {
      const e = m.mediaType === 'system' ? parseEvent(m.meta?.sys) : null;
      if (e?.t === 'create') return e;
    }
    return null;
  }, [messages]);
  const scroller = useRef<HTMLDivElement>(null);
  const openedFor = useRef('');
  const [replyTo, setReplyTo] = useState<MessageDto | null>(null);
  // Respondiendo en privado: el mensaje citado es de un grupo (su nombre va en la cita).
  const [replyChat, setReplyChat] = useState<{ msgId: string; id: string; title: string } | null>(null);
  // Los mensajes que se respondieron (por id): si la respuesta no sale, la cita vuelve aunque el mensaje ya no esté cargado.
  const repliedTo = useRef(new Map<string, MessageDto>());
  useEffect(() => {
    if (replyTo) repliedTo.current.set(replyTo.id, replyTo);
  }, [replyTo]);
  const [editing, setEditing] = useState<MessageDto | null>(null);
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const [fullPickerFor, setFullPickerFor] = useState<string | null>(null);
  // El cuadro de quién reaccionó: el mensaje (el primero del álbum) y su globito.
  const [rxFor, setRxFor] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  // La barra rápida de reacciones: un toque afuera o Esc la cierra (el botón de reaccionar la alterna).
  const quickBar = useRef<HTMLSpanElement>(null);
  useDismiss(pickerFor !== null, () => setPickerFor(null), [quickBar, '.wa-react-btn']);
  const [viewerAt, setViewerAt] = useState<string | null>(null);
  // Audios que se volvieron a bajar en esta pantalla (por mensaje): la transcripción se vuelve a pedir.
  const [recoveredAudio, setRecoveredAudio] = useState<Record<string, number>>({});
  // Info del mensaje: el cuadro al lado del globito (components/groups/wa/MessageInfo.tsx).
  const [infoFor, setInfoFor] = useState<{ m: MessageDto; anchor: HTMLElement } | null>(null);
  const [forwardFor, setForwardFor] = useState<MessageDto | MessageDto[] | null>(null);
  // Toque largo (teléfono): el mensaje marcado con su menú abajo. Selección: varios mensajes con la barra en lugar del campo.
  const [held, setHeld] = useState<{ id: string; el: HTMLElement } | null>(null);
  // Lo que el reenvío acepta (lo mismo que rechaza el servidor): ni borrado, ni "ver una vez", ni sin salir, ni un archivo que no está.
  const canPickMsg = (m: MessageDto, forward: boolean) => !isTempId(m.id) && (!forward || canForwardMsg(m));
  const selection = useMessageSelection({
    resetKey: thread.id,
    box: scroller,
    canPick: (id, forward) => {
      const m = messages.find((x) => x.id === id);
      return !!m && canPickMsg(m, forward);
    },
  });
  const { selecting, setSelecting } = selection;
  const [deletingSel, setDeletingSel] = useState(false);
  // "Reportar" (menú de un mensaje recibido): el mensaje y si está en curso.
  const [reporting, setReporting] = useState<MessageDto | null>(null);
  // El diálogo de "Borrar" de un mensaje (para mí o, si se puede, para todos), como WhatsApp Web.
  const [deleteAsk, setDeleteAsk] = useState<{ m: MessageDto; forEveryone: boolean } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [atBottom, setAtBottom] = useState(true);
  const [flash, setFlash] = useState<string | null>(null);
  const [hitId, setHitId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  // Lo que mando desde acá: la conversación va abajo de todo (aunque estuviera leyendo más arriba).
  const sentHere = (msgs: MessageDto[]) => {
    anchor.toBottom();
    props.onSent(msgs);
  };
  // "Responder desde" (el mismo chat en varias cuentas, thread.lines): por defecto la cuenta del último mensaje que
  // entró o salió, si puede mandar; elegir otra vale hasta cambiar de chat.
  const [pickedFrom, setPickedFrom] = useState<{ chat: string; line: string } | null>(null);
  const sameLines = thread.lines ?? [];
  let lastLineChat: string | null = null;
  for (let i = messages.length - 1; i >= 0 && !lastLineChat; i--) {
    const m = messages[i];
    if (m.mediaType !== 'system' && !isTempId(m.id)) lastLineChat = m.threadId ?? thread.id;
  }
  const pickedLine = pickedFrom?.chat === thread.id ? pickedFrom.line : null;
  const replyLine =
    pickedLine && sameLines.some((l) => l.chatId === pickedLine && l.canSend) ? pickedLine : (defaultReplyLine(sameLines, lastLineChat, thread.id)?.chatId ?? thread.id);
  const via = sameLines.length > 1 && replyLine !== thread.id ? replyLine : '';
  // Los stickers son por cuenta: los de la cuenta por la que sale la respuesta (la del chat, o la elegida en "Responder desde").
  const stickerLine = sameLines.find((l) => l.chatId === (via || thread.id))?.lineId ?? thread.accountId;
  const tray = useSendTray(thread.id, onError, via || undefined);
  const attachRef = useRef<AttachMenuHandle>(null);
  // Menú + de WhatsApp: contacto y encuesta (diálogos compartidos con Lines) y sticker nuevo.
  const [contactOpen, setContactOpen] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const [muteOpen, setMuteOpen] = useState(false);
  // Fijar un mensaje: el cuadro de cuánto dura (24 horas, 7 o 30 días, como WhatsApp).
  const [pinAsk, setPinAsk] = useState<MessageDto | null>(null);
  const [eventOpen, setEventOpen] = useState(false);
  /** Encuesta o tarjetas de contacto: '' si salió; si no, el código de error (el diálogo lo muestra). */
  const sendCard = async (card: { poll: PollDraft } | { contacts: Array<{ name: string; phone: string }> } | { event: EventDraft }): Promise<string> => {
    const r = await api<{ messages: MessageDto[] }>(`/api/inbox/threads/${via || thread.id}/messages`, {
      method: 'POST',
      json: { ...card, clientId: newClientId() },
    });
    if (!r.ok) return r.data.error ?? 'send_failed';
    sentHere(r.data.messages);
    return '';
  };
  const contactSource = useMemo<ContactSource>(
    () => ({
      list: async (q) => {
        const r = await api<{ frequent?: Array<{ key: string; name: string; phone: string; pictureUrl?: string }>; contacts?: Array<{ key: string; name: string; phone: string; pictureUrl?: string }> }>(
          `/api/inbox/contacts?${new URLSearchParams({ q, limit: '40' })}`,
        );
        if (!r.ok) return null;
        const seen = new Set<string>();
        return [...(r.data.frequent ?? []), ...(r.data.contacts ?? [])]
          .filter((c) => c.phone && !seen.has(c.phone) && (seen.add(c.phone), true))
          .map((c) => ({ id: c.key, name: c.name, phone: c.phone, pictureUrl: c.pictureUrl }));
      },
      send: (contacts) => sendCard({ contacts }),
    }),
    [thread.id], // eslint-disable-line react-hooks/exhaustive-deps
  );
  /** "Sticker nuevo": se crea desde la imagen (queda en la colección) y sale al chat. */
  const newSticker = async (file: File) => {
    const made = await createSticker('/api/inbox/stickers', stickerLine, file);
    if (!made.sticker) return onError(made.error === 'sticker_too_large' ? 'sticker_too_large' : made.error === 'sticker_convert_unavailable' ? 'sticker_convert_unavailable' : 'send_failed');
    const r = await api<{ messages: MessageDto[] }>('/api/inbox/stickers', { method: 'POST', json: { action: 'send', id: made.sticker.id, threadId: via || thread.id, clientId: newClientId() } });
    if (!r.ok) return onError(r.data.error ?? 'send_failed');
    sentHere(r.data.messages);
  };
  // Al dejar el chat, lo ya guardado que se mandó desde acá suelta su copia local (lo que sigue saliendo la conserva).
  useEffect(() => () => localPreviews.releaseScope(`inbox:${thread.id}`), [thread.id]);
  // Los paneles que se abren a pedido (components/groups/wa/lazy-panels.tsx) se bajan cuando el navegador queda libre.
  useEffect(() => {
    preloadChatPanels();
    preloadChatDialogs();
  }, []);
  // El texto que se acaba de mandar aparece ya (burbuja provisoria, ./pending.ts): la conversación va abajo de todo.
  useEffect(() => pendingSends.subscribe((e) => void (e.type === 'add' && e.threadId === thread.id && anchor.toBottom())), [thread.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Presencia: al abrir se suscribe a la del otro; escribiendo y grabando salen cada 4 s como mucho.
  const lastPresence = useRef(0);
  const presence = useCallback(
    (state: 'composing' | 'recording' | 'paused') => {
      if (!connected) return;
      if (state !== 'paused') {
        const now = Date.now();
        if (now - lastPresence.current < 4000) return;
        lastPresence.current = now;
      }
      void api(`/api/inbox/threads/${thread.id}/wa`, { method: 'POST', json: { action: 'presence', state } });
    },
    [connected, thread.id],
  );
  useEffect(() => {
    lastPresence.current = 0;
    presence('paused');
  }, [thread.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setReplyTo(null);
    setEditing(null);
    setPickerFor(null);
    setFullPickerFor(null);
    setRxFor(null);
    setRevealed(new Set());
    setHeld(null);
  }, [thread.id]);

  // "Responder en privado": este chat 1:1 se abre respondiendo al mensaje del grupo (una vez).
  const { privateReply, onPrivateReplyUsed } = props;
  useEffect(() => {
    if (!privateReply || privateReply.threadId !== thread.id) return;
    setEditing(null);
    setReplyTo(privateReply.message);
    setReplyChat({ msgId: privateReply.message.id, ...privateReply.chat });
    onPrivateReplyUsed?.();
  }, [privateReply, thread.id, onPrivateReplyUsed]);

  // Quienes solo se ven por su lid: con su nombre o, sin ninguno conocido, "Miembro 1", "Miembro 2"... (como Lines).
  const lidMembers = useNamedLidMembers(group ? wa?.lidMembers : undefined, wa?.participants);
  // Nombres de los participantes (para remitentes, menciones y "escribiendo").
  const names = useMemo(() => {
    const m = new Map<string, string>();
    // Quienes solo se ven por su lid, por sus dígitos (así sale "@<lid>" en el texto): las menciones llevan su nombre.
    for (const p of lidMembers) if (p.name) m.set(p.lid, p.name);
    for (const p of wa?.participants ?? []) if (p.name) m.set(p.phone, p.name);
    for (const msg of messages) if (!msg.fromMe && msg.senderHandle && msg.senderName && !m.has(msg.senderHandle)) m.set(msg.senderHandle, msg.senderName);
    if (wa?.myPhone) m.set(wa.myPhone, w('you'));
    return m;
  }, [wa, lidMembers, messages, w]);

  const participantBy = useMemo(() => new Map((wa?.participants ?? []).filter((p) => !p.me).map((p) => [p.phone, p])), [wa]);
  // Fotos de perfil de los participantes (remitentes del grupo, visor, notas de voz).
  const avatars = useMemo(() => new Map((wa?.participants ?? []).filter((p) => p.avatar).map((p) => [p.phone, p.avatar])), [wa]);
  // "@" en un grupo (el campo del chat y el pie de los archivos): los participantes, sin la cuenta misma.
  // Participantes internos (del equipo o de la empresa; lib/internal-contacts.ts): "Interno" al lado de su nombre.
  const internalPhones = useMemo(() => new Set((wa?.participants ?? []).filter((p) => p.internal).map((p) => p.phone)), [wa]);
  // Quienes solo se ven por su lid (sin teléfono) también: se mencionan por su nombre y salen como "@<lid>" (lib/wa-lid-members.ts).
  const groupMentionables = useMemo(
    () =>
      group
        ? [
            ...(wa?.participants ?? []).filter((p) => !p.me).map((p) => ({ phone: p.phone, name: p.name, avatar: p.avatar })),
            ...lidMembers.map((p) => ({ phone: '', lid: p.lid, name: p.name, avatar: p.picture })),
          ]
        : undefined,
    [group, wa, lidMembers],
  );
  // "@all" (o "@todos"): todo el grupo. El WhatsApp de Inbox va por Evolution, que lo manda (lib/wa-mention-all.ts).
  const mentionAllOpt = useMemo(
    () => (group && groupMentionables?.length ? { word: mentionAllWord(locale), count: groupMentionables.length, name: thread.title, picture: thread.avatar || undefined, seed: thread.id } : null),
    [group, groupMentionables, locale, thread.title, thread.avatar, thread.id],
  );

  // "Info del contacto" de alguien del grupo (su foto o su nombre): la ficha de WhatsApp.
  const personSheet = useInboxPersonSheet(thread.id, { onOpenThread: props.onOpenThread, onStartChat: props.onStartChat, onError, onToast: props.onToast, onChanged: props.onScheduledChange });
  const openPerson = personSheet.open;
  // Una mención ("@Nombre") en un grupo también abre la ficha de esa persona, como en WhatsApp.
  const openMention = (e: ReactMouseEvent, m: MessageDto) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('.wa-mention[data-mention]');
    if (!el) return;
    const d = el.dataset.mention ?? '';
    const phone = m.mentionNames?.[d]?.phone || (wa?.participants.some((p) => p.phone === d) ? d : '');
    if (!phone || phone === wa?.myPhone) return;
    e.stopPropagation();
    openPerson(phone, names.get(phone) || (el.textContent ?? '').replace(/^@/, ''), avatars.get(phone));
  };

  // Menciones ("@<dígitos>" → "@Nombre"): los participantes y, por mensaje, lo que resolvió el servidor (también lids).
  const baseMentions = useMemo<MentionLabels>(() => Object.fromEntries(names), [names]);
  // Solo el teléfono: "@+teléfono"; nada (un lid sin resolver): "@alguien", nunca los dígitos.
  const someone = w('mentionSomeone');
  const mentionsFor = (m: { body: string; mentionNames?: MessageDto['mentionNames'] }): MentionLabels | undefined => {
    if (!m.body || !m.body.includes('@')) return undefined;
    return mentionLabels(baseMentions, m.mentionNames, formatPhone, someone);
  };
  /** Texto plano con las menciones nombradas (copiar, editar, info). */
  const mentionText = (m: { body: string; mentionNames?: MessageDto['mentionNames'] }) => replaceMentions(m.body, mentionsFor(m));

  // "Cargar mensajes anteriores": cuando lo guardado se terminó, se le piden al teléfono los anteriores
  // (components/groups/wa/OlderHistory.tsx). Lo que llega entra por loadOlder, como al subir en la conversación.
  const olderHistory = useOlderHistory(
    thread.id,
    messages[0]?.id ?? '',
    async (): Promise<OlderReply> => {
      const r = await fetch(`/api/inbox/threads/${thread.id}/wa`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'loadOlder' }) }).catch(() => null);
      const body = r ? ((await r.json().catch(() => ({}))) as Omit<OlderReply, 'status'>) : {};
      return { status: r?.status ?? 0, ...body };
    },
    async () => {
      // Lo que llegó puede ser más de una página de lo guardado: se traen todas (hasta 4), así la ficha no se cambia
      // por el botón de "anteriores" a mitad de camino.
      let total = 0;
      for (let i = 0; i < 4; i++) {
        const n = await props.loadOlder();
        total += n;
        if (n === 0) break;
        // Que la página recién sumada ya esté en pantalla antes de pedir la que sigue (el cursor sale de ahí).
        await new Promise((res) => setTimeout(res, 80));
      }
      return total;
    },
  );

  // Leyendo más arriba, la conversación no se mueve sola (fotos que cargan, reacciones o
  // "editado" que llegan con la consulta, anteriores que se suman arriba); abajo de todo, sigue al final.
  const anchor = useScrollAnchor(scroller, [messages]);
  // Al abrir el chat: abajo de todo, una sola vez. Las cargas que siguen (la página completa, la
  // consulta periódica) no fuerzan nada: si se estaba leyendo más arriba, ahí se queda.
  useLayoutEffect(() => {
    const last = messages[messages.length - 1];
    if (!scroller.current || !last) return;
    // Por chat (no por mensaje): cambiar de chat abre el nuevo abajo de todo en el mismo render. Sin un mensaje
    // buscado ni nada sin leer, vuelve a donde se estaba leyendo la última vez (lib/chat-spot.ts), si sigue cargado.
    if (openedFor.current !== thread.id) {
      const spot = !props.unreadMark && !detail.focus ? chatSpot(`inbox:${thread.id}`) : null;
      anchor.unstick();
      if (spot && restoreChatSpot(scroller.current, spot)) {
        anchor.capture();
        setAtBottom(false);
      } else anchor.toBottom();
    }
    openedFor.current = thread.id;
  }, [messages, thread.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lo sin leer al abrir (props.unreadMark): el separador va antes del primero y, si lo sin leer no entra entero en
  // pantalla, la conversación arranca ahí (como WhatsApp y Lines). Una vez por chat, y solo si no se movió de abajo.
  // Al responder se va, como en WhatsApp: ya los leíste (lib/wa-unread-mark.ts).
  const unreadMark = unreadMarkShown(props.unreadMark ?? null, messages, (m) => m.fromMe && m.mediaType !== 'system');
  const unreadJumped = useRef('');
  useLayoutEffect(() => {
    const box = scroller.current;
    // Por chat y por separador: volver a un chat con mensajes nuevos sin leer vuelve a arrancar en ellos.
    const key = unreadMark ? `${thread.id}:${unreadMark.id}` : '';
    if (!box || !unreadMark || unreadJumped.current === key || detail.focus) return;
    const sep = box.querySelector<HTMLElement>('#wa-unread');
    if (!sep) return;
    unreadJumped.current = key;
    // Abajo de todo o todavía pegada abajo: algo que apareció mientras abría (la barra de "Prometiste" arriba del campo)
    // achica la lista y la deja lejos del final un momento, sin que nadie la haya movido.
    if (!isAtBottom(box) && !anchor.stuck()) return;
    const top = sep.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    if (box.scrollHeight - top <= box.clientHeight) return;
    anchor.unstick();
    box.scrollTop = Math.max(0, top - 80);
    anchor.capture();
    setAtBottom(isAtBottom(box));
  }, [unreadMark, thread.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // El número del botón para ir al final: lo que entró después del último mensaje que se vio abajo de todo.
  const [seenId, setSeenId] = useState('');
  const lastId = messages[messages.length - 1]?.id ?? '';
  // Respuestas rápidas del campo: el último mensaje sin contar los avisos del grupo; uno borrado o que todavía sale no.
  const quickLast = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.mediaType === 'system') continue;
      return isTempId(m.id) || m.revoked ? null : { id: m.id, fromMe: m.fromMe };
    }
    return null;
  }, [messages]);
  useEffect(() => {
    if (atBottom) setSeenId(lastId);
  }, [atBottom, lastId]);
  const unseen = atBottom ? 0 : unseenAfter(messages, seenId, (m) => !m.fromMe && m.mediaType !== 'system');
  // El "@" de WhatsApp: las menciones a la cuenta (o respuestas a un mensaje tuyo) sin leer, de a una
  // (components/groups/wa/MentionJump.tsx).
  const myPhone = wa?.myPhone ?? '';
  const mentionItems = useMemo(
    () =>
      messages.map((m) => ({
        id: m.id,
        own: m.fromMe && m.mediaType !== 'system',
        mention: group && !m.fromMe && !m.revoked && m.mediaType !== 'system' && (Boolean(m.reply?.fromMe) || mentionsAccount({ body: m.body, mentions: m.meta?.mentions, mentionNames: m.mentionNames }, myPhone)),
      })),
    [messages, group, myPhone],
  );
  const mentionJump = useMentionJump({ chatKey: thread.id, markId: props.unreadMark?.id, items: mentionItems, atBottom, scroller });


  // La fecha fija arriba ("Hoy", "Ayer") se ve solo mientras se desplaza, como en WhatsApp y en Lines (styles/groups-wa.css).
  const scrollIdle = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (scrollIdle.current) clearTimeout(scrollIdle.current);
  }, []);
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    anchor.capture();
    setAtBottom(isAtBottom(el));
    // Para volver acá al abrirlo de nuevo; abajo de todo no se anota (abre al final, como siempre).
    saveChatSpot(`inbox:${thread.id}`, isAtBottom(el) ? null : readChatSpot(el));
    markStuckDays(el);
    // Solo mientras la persona desplaza: abrir el chat abajo de todo no la muestra (components/groups/wa/stuck-days.ts).
    if (!personScrolling(el)) return;
    el.classList.add('is-scrolling');
    if (scrollIdle.current) clearTimeout(scrollIdle.current);
    // Al quedar quieta se vuelve a mirar (una foto que terminó de cargar corre los días sin scroll) y la pegada se va.
    scrollIdle.current = setTimeout(() => {
      markStuckDays(el);
      el.classList.remove('is-scrolling');
    }, 1200);
  };

  // Una foto que terminó de cargar: la conversación queda donde estaba (o abajo de todo, si estaba ahí).
  const keepAtEnd = () => anchor.restore();

  const jumpTo = (id: string, load = true, smooth = true) => {
    const el = document.getElementById(`m-${id}`);
    if (!el) {
      // Más viejo que lo cargado (un fijado): el chat se abre alrededor de ese mensaje (una vez).
      if (load) props.onJumpToMessage?.(id);
      return;
    }
    anchor.unstick();
    openReadMore(el);
    el.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
    setFlash(id);
    window.setTimeout(() => setFlash((f) => (f === id ? null : f)), 1500);
  };

  // Ir al mensaje buscado (después de que se pintó la conversación).
  useEffect(() => {
    if (!detail.focus) return;
    const focus = detail.focus;
    let off = 0;
    const id = window.setTimeout(() => {
      // Sin animación: la conversación recién se armó alrededor del mensaje (y en el teléfono una animación larga se cortaba).
      jumpTo(focus, false, false);
      // Marcado un rato más largo que el de una cita (para encontrarlo al llegar).
      setHitId(focus);
      off = window.setTimeout(() => setHitId((h) => (h === focus ? null : h)), 3000);
    }, 60);
    return () => {
      window.clearTimeout(id);
      window.clearTimeout(off);
    };
  }, [detail.focus, detail.thread.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mensajes que WhatsApp no pudo entregar (lib/wa-history-gaps.ts): se le pide el historial del chat al teléfono. Lo que
  // manda llega como historial (con su hora): se vuelve a traer el chat unas veces.
  const historyTimers = useRef<number[]>([]);
  useEffect(() => () => historyTimers.current.forEach((t) => window.clearTimeout(t)), []);
  const watchHistory = useCallback(() => {
    onRefresh();
    for (const ms of [3_000, 10_000, 30_000]) historyTimers.current.push(window.setTimeout(onRefresh, ms));
  }, [onRefresh]);
  // "Traer mensajes que faltan" (components/groups/wa/RefreshMissing.tsx): pide, mira qué llegó y lo dice en la franja.
  const postWa = useCallback(async (body: Record<string, unknown>) => {
    const r = await fetch(`/api/inbox/threads/${detail.thread.id}/wa`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    return { status: r?.status ?? 0, body: r ? ((await r.json().catch(() => ({}))) as Record<string, unknown>) : {} };
  }, [detail.thread.id]);
  const refreshMissing = useRefreshMissing(
    detail.thread.id,
    async (): Promise<RefreshReply> => {
      const r = await postWa({ action: 'fetchMissing' });
      return { status: r.status, ...(r.body as Omit<RefreshReply, 'status'>) };
    },
    async () => {
      const r = await postWa({ action: 'fetchMissingStatus' });
      return r.status === 200 ? (r.body as unknown as RefreshProgress) : null;
    },
    onRefresh,
  );
  // Abrir un chat con la marca: se pide una vez sola, sin aviso (el servidor tiene sus topes).
  // Solo al abrirlo: un hueco que aparece con el chat abierto lo pide el servidor solo (lib/wa-history-gaps.ts).
  const autoHistory = useRef('');
  useEffect(() => {
    const id = detail.thread.id;
    if (autoHistory.current === id) return;
    autoHistory.current = id;
    if (!detail.thread.historyGap) return;
    void api<{ ok?: boolean }>(`/api/inbox/threads/${id}/wa`, { method: 'POST', json: { action: 'fetchMissing', auto: true } }).then((r) => r.ok && r.data.ok && watchHistory());
  }, [detail.thread.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = useCallback(
    async (m: MessageDto, body: Record<string, unknown>, method: 'PATCH' | 'DELETE' = 'PATCH'): Promise<boolean> => {
      const r = await api(`/api/inbox/messages/${m.id}`, { method, ...(method === 'PATCH' ? { json: body } : {}) });
      if (!r.ok) {
        onError(r.data.error ?? 'generic');
        return false;
      }
      onRefresh();
      return true;
    },
    [onError, onRefresh],
  );

  // Votar en una encuesta como la cuenta (lib/inbox/wa-polls.ts): la encuesta ya lo muestra; si no salió, vuelve atrás.
  // Un servidor de WhatsApp que todavía no sabe votar (sin el parche 0017): las encuestas de este chat quedan como antes,
  // con la nota de votar desde el teléfono.
  const [voteGone, setVoteGone] = useState(false);
  const vote = async (m: MessageDto, options: string[]) => {
    const r = await api(`/api/inbox/messages/${m.id}`, { method: 'PATCH', json: { action: 'vote', options } });
    if (!r.ok) {
      if (r.data.error === 'poll_vote_unsupported') setVoteGone(true);
      onError(r.data.error ?? 'generic');
      return false;
    }
    onRefresh();
    return true;
  };

  // Voy, Quizás, No voy en un evento, como la cuenta (lib/inbox/wa-polls.ts respondToInboxEvent).
  const [rsvpGone, setRsvpGone] = useState(false);
  const respondEvent = async (m: MessageDto, response: WaEventResponse) => {
    const r = await api(`/api/inbox/messages/${m.id}`, { method: 'PATCH', json: { action: 'rsvp', response } });
    if (!r.ok) {
      if (r.data.error === 'event_rsvp_unsupported') setRsvpGone(true);
      onError(r.data.error ?? 'generic');
      return false;
    }
    onRefresh();
    return true;
  };

  // "Editar evento" en un evento propio: cambiarlo o cancelarlo, como el teléfono (lib/inbox/wa-polls.ts editInboxEvent).
  const [editingEvent, setEditingEvent] = useState<MessageDto | null>(null);
  const [eventEditGone, setEventEditGone] = useState(false);
  const saveEventEdit = async (change: { event: EventDraft } | { cancel: true }): Promise<string> => {
    const m = editingEvent;
    if (!m) return '';
    const r = await api(`/api/inbox/messages/${m.id}`, { method: 'PATCH', json: { action: 'event_edit', ...change } });
    if (!r.ok) {
      if (r.data.error === 'event_edit_unsupported') setEventEditGone(true);
      return r.data.error ?? 'send_failed';
    }
    setEditingEvent(null);
    props.onToast('cancel' in change ? gw('eventCanceledDone') : gw('eventEdited'));
    onRefresh();
    return '';
  };

  const react = async (m: MessageDto, emoji: string) => {
    setPickerFor(null);
    setFullPickerFor(null);
    const mine = (m.reactions ?? []).find((r) => r.by === 'me');
    await act(m, { action: 'react', emoji: mine?.emoji === emoji ? '' : emoji });
  };

  // Quién reaccionó (nombre, foto y teléfono), para el cuadro de reacciones.
  const openInfo = (m: MessageDto) => {
    const row = document.getElementById(`m-${m.id}`);
    const anchor = row?.querySelector<HTMLElement>('.gr-bubble') ?? row;
    if (anchor) setInfoFor({ m, anchor });
  };
  // Info del mensaje: quién lo recibió y lo leyó, con sus horas.
  const loadInfo = async (id: string): Promise<WaMessageInfo | null> => {
    const r = await api<{ info: WaMessageInfo }>(`/api/inbox/threads/${thread.id}/wa?part=info&message=${encodeURIComponent(id)}`);
    return r.ok && r.data.info && typeof r.data.info === 'object' ? r.data.info : null;
  };

  const loadReactions = async (ids: string[]): Promise<WaReactor[] | null> => {
    const r = await api<{ reactions: WaReactor[] }>(`/api/inbox/threads/${thread.id}/wa?part=reactions&messages=${encodeURIComponent(ids.join(','))}`);
    return r.ok && Array.isArray(r.data.reactions) ? r.data.reactions : null;
  };

  const copy = async (m: MessageDto) => {
    try {
      await navigator.clipboard.writeText(mentionText(m));
      props.onToast(w('copied'));
    } catch {
      onError('generic');
    }
  };

  const copyPhoto = async (url: string) => {
    try {
      await copyImage(url);
      props.onToast(w('photoCopied'));
    } catch {
      onError('generic');
    }
  };

  const favoriteSticker = async (m: MessageDto) => {
    const r = await api('/api/inbox/stickers', { method: 'POST', json: { action: 'favoriteMessage', messageId: m.id } });
    if (r.ok) props.onToast(ws('favorited'));
    else onError(r.data.error ?? 'generic');
  };

  const startReply = (m: MessageDto) => {
    setEditing(null);
    setReplyTo(m);
    setReplyChat(null);
  };
  const downloadFile = (url: string, filename: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || '';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  const startEdit = (m: MessageDto) => {
    setReplyTo(null);
    setEditing(m);
  };
  const openFullPicker = (id: string) => {
    setPickerFor(null);
    setFullPickerFor(id);
  };

  const canEdit = (m: MessageDto) => m.fromMe && !m.revoked && !m.mediaType && Date.now() - Date.parse(m.sentAt) < 15 * 60_000;
  /** Flecha arriba con el campo vacío: el último mensaje propio, si todavía se puede editar (lib/wa-edit-last.ts). */
  const editLast = () => {
    if (readOnly) return false;
    const last = lastOwnEditable(
      messages,
      (m) => m.fromMe && m.mediaType !== 'system',
      (m) => canEdit(m) && !isTempId(m.id),
    );
    if (last) startEdit(last);
    return Boolean(last);
  };
  const canDeleteAll = (m: MessageDto) => m.fromMe && !m.revoked && Date.now() - Date.parse(m.sentAt) < 60 * 3600_000;

  const menuFor = (m: MessageDto): MenuItem[] => {
    // Una burbuja que todavía se está mandando no existe en el servidor: copiar el texto; si no salió, reintentar o quitar.
    if (isTempId(m.id)) {
      const items: MenuItem[] = m.body ? [{ key: 'copy', label: w('copy'), onSelect: () => void copy(m) }] : [];
      // De la cola sin conexión (un texto o un archivo mandado sin red): borrarlo antes de que salga; si el servidor
      // lo rechazó, reintentar o quitar.
      const queued = queuedText(m.id);
      if (!queued && m.status === 'failed' && m.hasMedia) {
        items.push({ key: 'retry', label: w('retry'), onSelect: () => retryInboxMedia(m.id) });
        items.push({ key: 'remove', label: w('removeUnsent'), danger: true, onSelect: () => discardInboxMedia(m.id) });
      }
      if (queued?.status === 'queued') items.push({ key: 'remove', label: w('deleteQueued'), danger: true, onSelect: () => discardInboxText(m.id) });
      if (queued?.status === 'failed') {
        items.push({ key: 'retry', label: w('retry'), onSelect: () => retryInboxText(m.id) });
        items.push({ key: 'remove', label: w('removeUnsent'), danger: true, onSelect: () => discardInboxText(m.id) });
      }
      return withMessageMenuIcons(items);
    }
    const items: MenuItem[] = [];
    // El orden y las rayas, iguales a Lines, los pone orderMessageMenu (components/groups/wa/message-menu-order.ts).
    if (!m.revoked) {
      if (m.fromMe) items.push({ key: 'info', label: w('info'), onSelect: () => openInfo(m) });
      // Solo admins escriben: un miembro no responde, pero reacciona (como en WhatsApp).
      if (!readOnly) items.push({ key: 'reply', label: w('reply'), onSelect: () => startReply(m) });
      if (!left) items.push({ key: 'react', label: w('react'), onSelect: () => setFullPickerFor(m.id) });
      const url = m.hasMedia && m.mediaType !== 'sticker' && !m.meta?.viewOnce ? inboxMediaUrl(m) : '';
      if (url) items.push({ key: 'download', label: w('download'), onSelect: () => downloadFile(url, m.mediaName) });
      items.push({ key: 'star', label: m.starred ? w('unstar') : w('star'), onSelect: () => void act(m, { action: m.starred ? 'unstar' : 'star' }) });
      if (m.mediaType !== 'system') items.push({ key: 'pin', label: m.pinnedAt ? w('unpin') : w('pin'), onSelect: () => void togglePin(m) });
      // Texto y cualquier archivo (audios incluidos), como WhatsApp; "ver una vez" no.
      if (canForwardMsg(m)) items.push({ key: 'forward', label: w('forward'), onSelect: () => selection.startForward(m.id) });
      if (m.body) items.push({ key: 'copy', label: w('copy'), onSelect: () => void copy(m) });
      // Copiar foto, como la app de escritorio de WhatsApp (igual que en Lines).
      if (m.mediaType === 'image' && url && canCopyImage()) items.push({ key: 'copyImage', label: w('copyPhoto'), onSelect: () => void copyPhoto(url) });
      if (canEdit(m) && !readOnly) items.push({ key: 'edit', label: w('edit'), onSelect: () => startEdit(m) });
      if (m.mediaType === 'sticker' && m.hasMedia) items.push({ key: 'stickerFav', label: ws('addFavorite'), onSelect: () => void favoriteSticker(m) });
      // Grupo, mensaje de otra persona: escribirle por privado (con la cita o sin ella), como en WhatsApp.
      if (group && props.onMessagePerson && canReplyPrivately({ group, fromMe: m.fromMe, deleted: !!m.revoked, senderPhone: m.senderHandle, myPhone: wa?.myPhone })) {
        const dmId = wa?.participants.find((p) => p.phone === m.senderHandle)?.threadId ?? null;
        const who = names.get(m.senderHandle) || senderLabel(m.senderName, m.senderHandle);
        items.push({ key: 'replyPrivately', label: w('replyPrivately'), onSelect: () => void props.onMessagePerson?.(m.senderHandle, dmId, { message: m, chat: { id: thread.id, title: name } }) });
        items.push({ key: 'messageSender', label: w('messageName', { name: who }), onSelect: () => void props.onMessagePerson?.(m.senderHandle, dmId) });
      }
    }
    // Elegir varios desde el menú de la burbuja, como en Lines (antes solo con el toque largo del teléfono).
    if (!m.revoked && m.mediaType !== 'system') items.push({ key: 'select', label: gw('select'), onSelect: () => setSelecting(new Set([m.id])) });
    // Reportar lo que mandó otra persona, como WhatsApp (una vez; después queda la banderita).
    if (!m.fromMe && !m.revoked && m.mediaType !== 'system' && !m.meta?.reported) items.push({ key: 'report', label: gw('report.action'), onSelect: () => setReporting(m) });
    // Un solo "Borrar", como WhatsApp Web (y Lines): el diálogo ofrece "Borrar para mí" y, si se puede, "Borrar para todos".
    items.push({ key: 'delete', label: gw('deleteMessage.action'), danger: true, onSelect: () => setDeleteAsk({ m, forEveryone: canDeleteAll(m) }) });
    return withMessageMenuIcons(orderMessageMenu(items));
  };

  // Selección ("Reenviar" o "Seleccionar" en un mensaje, o toque largo y tocar otros, como WhatsApp): tocar un mensaje lo suma o lo saca.
  const toggleSelected = selection.toggle;
  const selectedMsgs = () => messages.filter((m) => selecting?.has(m.id) && !isTempId(m.id));
  const copySelected = async () => {
    const list = selectedMsgs().filter((m) => m.body && !m.revoked);
    setSelecting(null);
    // Varios: cada uno con su hora y quién lo mandó, como lo copia WhatsApp.
    const text =
      list.length === 1
        ? mentionText(list[0])
        : list.map((m) => `[${new Date(m.sentAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })}] ${m.fromMe ? w('you') : group ? names.get(m.senderHandle) || senderLabel(m.senderName, m.senderHandle) : name}: ${mentionText(m)}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      props.onToast(w('copied'));
    } catch {
      onError('generic');
    }
  };
  // Fijar (hasta 3, como WhatsApp): la franja de arriba del chat. En WhatsApp también si el proveedor puede.
  const pinned = detail.pinned ?? [];
  // Fijar abre "cuánto dura"; desfijar va directo.
  const togglePin = async (m: MessageDto, duration?: PinDuration) => {
    const on = !m.pinnedAt;
    if (on && !duration) {
      setPinAsk(m);
      return;
    }
    const r = await api<{ inWhatsApp?: boolean }>(`/api/inbox/messages/${m.id}`, { method: 'PATCH', json: on ? { action: 'pin', duration } : { action: 'unpin' } });
    if (!r.ok) {
      onError(r.data.error ?? 'generic');
      return;
    }
    props.onToast(on ? (r.data.inWhatsApp ? gt('pinnedWhatsApp') : w('pinnedHereOnly')) : gt('unpinned'));
    onRefresh();
  };
  /** Reportar: queda marcado en Inbox; a la vez, bloquear (1:1) o salir del grupo si se marcó. */
  const confirmReport = async (opts: { block: boolean; leave: boolean }) => {
    if (!reporting) return;
    setReportBusy(true);
    const r = await api<{ blocked?: boolean; left?: boolean; error?: string }>(`/api/inbox/messages/${reporting.id}`, { method: 'PATCH', json: { action: 'report', ...opts } });
    setReportBusy(false);
    setReporting(null);
    if (!r.ok) {
      onError(r.data.error ?? 'generic');
      return;
    }
    onRefresh();
    if (r.data.error) {
      const code = r.data.error;
      props.onToast(gw('report.partial', { error: t.has(`errors.${code}`) ? t(`errors.${code}`) : w.has(`errors.${code}`) ? w(`errors.${code}`) : t('errors.generic') }));
      return;
    }
    props.onToast(r.data.blocked ? gw('report.doneBlocked', { name }) : r.data.left ? gw('report.doneLeft') : gw('report.done'));
  };
  const starSelected = async () => {
    const list = selectedMsgs().filter((m) => !m.revoked);
    // Si alguno no está destacado, se destacan todos; si ya lo estaban todos, se sacan.
    const star = list.some((m) => !m.starred);
    setSelecting(null);
    for (const m of list) if (Boolean(m.starred) !== star) await api(`/api/inbox/messages/${m.id}`, { method: 'PATCH', json: { action: star ? 'star' : 'unstar' } });
    onRefresh();
  };
  const deleteSelected = async () => {
    const list = selectedMsgs();
    setDeletingSel(false);
    setSelecting(null);
    await hideForMe(list);
  };
  /**
   * "Borrar para mí" de uno o de los elegidos. Como WhatsApp, el aviso trae "Deshacer": vuelven al chat. Si alguno no
   * se borró, el aviso lo dice (y no deshace nada: lo que quedó, quedó).
   */
  const hideForMe = async (list: MessageDto[]) => {
    const done: MessageDto[] = [];
    let error = '';
    for (const m of list) {
      const r = await api(`/api/inbox/messages/${m.id}`, { method: 'PATCH', json: { action: 'hide' } });
      if (r.ok) done.push(m);
      else error ||= r.data.error ?? 'generic';
    }
    onRefresh();
    if (!done.length) return onError(error || 'generic');
    const undo = async () => {
      for (const m of done) await api(`/api/inbox/messages/${m.id}`, { method: 'PATCH', json: { action: 'unhide' } });
      onRefresh();
    };
    const text = list.length === 1 ? gw('deletedForMe') : gw('deleteSelectedDone', { n: done.length });
    props.onToast(text, { undo: () => void undo() });
  };
  const heldMsg = held ? (messages.find((m) => m.id === held.id) ?? null) : null;
  /** En el teléfono, el menú del toque largo también deja elegir varios (si el menú no lo trae ya). */
  const withSelect = (items: MenuItem[], id: string): MenuItem[] =>
    isTempId(id) || items.some((it) => it.key === 'select') ? items : [...items, { key: 'select', label: gw('select'), onSelect: () => setSelecting(new Set([id])) }];

  const quoteAuthor = (q: { fromMe: boolean; senderName: string; senderHandle: string }) => (q.fromMe ? w('you') : group ? names.get(q.senderHandle) || senderLabel(q.senderName, q.senderHandle) : name);
  // La cita como WhatsApp Web (lib/wa-quote.ts): el ícono de lo que es, su texto o la palabra del tipo y, en fotos,
  // videos y stickers, la miniatura a la derecha. `kind` viene del servidor en las citas; en el mensaje a responder sale de su meta.
  type Quotable = { id: string; body: string; mediaType: string; kind?: QuoteKind; hasMedia?: boolean; meta?: MessageDto['meta'] };
  const kindOfQuote = (q: Quotable): QuoteKind =>
    q.kind || quoteKind({ mediaType: q.mediaType, ptt: q.meta?.ptt, animated: q.meta?.animated, poll: q.meta?.poll, waEvent: q.meta?.waEvent, location: q.meta?.location, contacts: q.meta?.contacts });
  const quoteText = (q: Quotable) => {
    const k = kindOfQuote(q);
    return q.body || (k ? w(`kind.${k}`) : q.mediaType ? w('kind.document') : '');
  };
  // La cita de la burbuja que aparece ya al mandar una respuesta (WaComposer), igual a la que trae el servidor.
  const replyQuote: MessageQuote | null = replyTo
    ? {
        id: replyTo.id,
        fromMe: replyTo.fromMe,
        senderName: replyTo.senderName,
        senderHandle: replyTo.senderHandle,
        body: replyTo.body,
        mediaType: replyTo.mediaType,
        kind: kindOfQuote(replyTo),
        hasMedia: replyTo.hasMedia,
        ...(replyTo.mentionNames ? { mentionNames: replyTo.mentionNames } : {}),
        ...(replyChat?.msgId === replyTo.id ? { chat: { id: replyChat.id, title: replyChat.title } } : {}),
      }
    : null;
  const quoteThumb = (q: Quotable) => {
    const k = kindOfQuote(q);
    if (!q.hasMedia || !quoteHasThumb(k) || q.meta?.viewOnce) return '';
    return k === 'image' || k === 'sticker' ? inboxMediaUrl({ id: q.id, hasMedia: true, meta: q.meta ?? null }) : `/api/inbox/media/${q.id}?thumb=1`;
  };

  // Media para el visor (fotos y videos del chat, en orden).
  const viewerItems: ViewerItem[] = useMemo(
    () =>
      messages
        .filter((m) => m.hasMedia && (m.mediaType === 'image' || m.mediaType === 'video') && !m.revoked)
        .map((m) => ({
          id: m.id,
          url: inboxMediaUrl(m),
          type: m.mediaType === 'video' ? 'video/mp4' : 'image/jpeg',
          name: m.mediaName,
          caption: m.body,
          author: m.fromMe ? w('you') : group ? names.get(m.senderHandle) || senderLabel(m.senderName, m.senderHandle) : name,
          createdAt: m.sentAt,
          avatar: m.fromMe ? undefined : group ? { src: avatars.get(m.senderHandle) ?? '', seed: m.senderHandle || m.senderName, kind: 'dm' as const } : { src: thread.avatar, seed: thread.id, kind: 'dm' as const },
          viewOnce: Boolean(m.meta?.viewOnce),
          starred: Boolean(m.starred),
          forwardable: canForwardMsg(m),
          // Como "Reaccionar" en el menú del mensaje: no en un grupo del que se salió.
          reactable: !left && !isTempId(m.id),
          reaction: (m.reactions ?? []).find((r) => r.by === 'me')?.emoji ?? '',
        })),
    [messages, names, avatars, group, name, thread.avatar, thread.id, w, left],
  );
  const viewerIndex = viewerAt ? viewerItems.findIndex((v) => v.id === viewerAt) : -1;

  // Subtítulo de la cabecera.
  let subtitle = '';
  let live = false;
  if (thread.presence === 'typing' || thread.presence === 'recording') {
    live = true;
    subtitle = typingLabel(thread, w, names);
  } else if (!group && thread.presence === 'online') subtitle = w('online');
  else if (!group && thread.lastSeenAt) subtitle = lastSeen(thread.lastSeenAt, locale, w);
  else if (group) {
    // Sin la lista de miembros todavía (un grupo recién llegado): quienes escribieron, como Lines, que suma a quien
    // escribe. Sin nadie, lo de WhatsApp Web para un grupo; nunca "info del contacto".
    const members = wa?.participants.length ? wa.participants.map((p) => ({ name: p.name, phone: formatPhone(p.phone), me: p.me })) : sendersAsMembers(messages, names, formatPhone);
    subtitle = groupSubtitle(members, w('you'), wa?.participants.length ? wa.size : 0) || w('clickGroupInfo');
  } else subtitle = w('clickInfo');

  // "Cambiar duración" en el aviso de mensajes temporales de un grupo: abre la info del grupo en el ajuste, solo si
  // el servidor lo puede cambiar y la cuenta tiene permiso (components/inbox/wa/GroupSettings.tsx).
  const changeTimer =
    group && !left && wa?.settings?.canEphemeral && canEditGroupInfo(wa.settings)
      ? {
          label: tev('changeTimer'),
          onSelect: () => {
            showDetailsTab('info');
            if (!props.infoOpen) props.onToggleInfo();
            let tries = 0;
            const focus = () => {
              const el = document.querySelector<HTMLElement>('[data-testid="group-ephemeral"]');
              if (el) {
                el.scrollIntoView({ block: 'center' });
                el.focus();
              } else if (tries++ < 30) requestAnimationFrame(focus);
            };
            requestAnimationFrame(focus);
          },
        }
      : undefined;
  // Notas del chat: la pestaña Notas del panel de info (components/inbox/wa/ThreadNotes.tsx).
  const openNotes = () => {
    showDetailsTab('notes');
    if (!props.infoOpen) props.onToggleInfo();
  };
  // Compartir y comentar con el equipo: la pestaña Equipo del panel (components/inbox/ThreadTeam.tsx).
  const openTeam = () => {
    showDetailsTab(TEAM_TAB);
    if (!props.infoOpen) props.onToggleInfo();
  };

  // Comandos "/" del campo: las mismas acciones de esta cabecera y de su menú.
  const slashCommands = useInboxThreadCommands({
    thread,
    onAction,
    openNotes,
    openInfo: props.onToggleInfo,
    rename: () => setRenaming(thread.title),
    attach: connected ? () => document.querySelector<HTMLInputElement>('.ib-wa-attach input[type=file]')?.click() : undefined,
  });

  // Buscar en el chat (la lupa de la cabecera): components/groups/wa/ChatSearch.tsx. Busca en este chat y en el mismo
  // chat de las otras cuentas; un resultado viejo abre la conversación alrededor de él (jumpTo).
  const [searchOpen, setSearchOpen] = useState(false);
  useChatSearchShortcut(() => setSearchOpen(true));
  useEffect(() => setSearchOpen(false), [thread.id]);
  // Las mismas acciones también en ⌘K (como Superhuman), más buscar en el chat.
  useChatCommands(name, slashCommands, { prefix: 'inbox-chat', skip: INBOX_CMDK_SKIP }, [
    { id: 'inbox-chat:search', label: gw('chatSearch.open'), meta: '⌘⇧F', keywords: 'search find', run: () => setSearchOpen(true) },
  ]);
  const searchThreads = [thread.id, ...sameLines.map((l) => l.chatId).filter((id) => id !== thread.id)].join(',');
  const searchChat = useCallback<ChatSearchFn>(
    async (q, before) => {
      const sp = new URLSearchParams({ q, limit: '30' });
      if (before) sp.set('before', before);
      for (const id of searchThreads.split(',')) sp.append('thread', id);
      const r = await api<{ messages: MessageHit[]; more: boolean }>(`/api/inbox/search?${sp}`);
      if (!r.ok) return null;
      return { hits: r.data.messages.map((h) => ({ id: h.id, sentAt: h.sentAt, fromMe: h.fromMe, senderName: h.senderName, snippet: h.snippet })), more: r.data.more };
    },
    [searchThreads],
  );

  /**
   * Ir a una fecha (el calendario de la búsqueda, como en WhatsApp Web): el primer mensaje de ese día. Se piden los de
   * antes del día siguiente y, si el día no entra en una página, los anteriores; después se abre la conversación
   * alrededor de ese mensaje, como un resultado viejo de la búsqueda.
   */
  const jumpToDate: JumpToDateFn = async (day, covering) => {
    const bounds = dayBounds(day);
    if (!bounds) return 'error';
    const start = Date.parse(bounds.start);
    let target: string | null = null;
    let before = bounds.end;
    for (let page = 0; page < 6; page++) {
      const r = await api<{ messages: Array<{ id: string; sentAt: string }>; more: boolean; cursor: string | null }>(`/api/inbox/threads/${thread.id}/messages?before=${encodeURIComponent(before)}`);
      if (!r.ok) return 'error';
      const list = r.data.messages ?? [];
      const inDay = list.filter((m) => parseDbUtc(m.sentAt).getTime() >= start);
      if (inDay.length) target = inDay[0].id;
      // El día sigue antes de esta página: se piden los anteriores.
      if (!r.data.more || !r.data.cursor || inDay.length < list.length) break;
      before = r.data.cursor;
    }
    if (!target) return 'none';
    const id = target;
    if (covering) setSearchOpen(false);
    window.setTimeout(() => jumpTo(id, true, !covering), covering ? 60 : 0);
    return 'ok';
  };

  const mo = useTranslations('inbox.more');
  // Con íconos y el mismo orden de ideas que el ⋯ de Lines (ChatThread): chat, estado, IA y herramientas, aspecto.
  const headMenu: MenuItem[] = [
    { key: 'info', glyph: <InfoIcon size={18} />, label: group ? w('groupInfo') : w('contactInfo'), onSelect: props.onToggleInfo },
    // También en el menú: en el teléfono la lupa no entra en la cabecera.
    { key: 'search', glyph: <SearchIcon size={18} />, label: gw('chatSearch.open'), onSelect: () => setSearchOpen(true) },
    // Seleccionar mensajes, como el ⋯ de WhatsApp Web y el de Lines: abre la selección vacía (copiar, reenviar, destacar, borrar).
    { key: 'select', glyph: <CheckCircle size={18} />, label: gw('selectMessages'), onSelect: () => setSelecting(new Set()) },
    {
      key: 'copyLink',
      glyph: <LinkIcon size={18} />,
      label: t('rowMenu.copyLink'),
      onSelect: () =>
        void navigator.clipboard?.writeText(inboxThreadUrl(thread.id)).then(
          () => props.onToast(t('rowMenu.linkCopied')),
          () => onError('generic'),
        ),
    },
    { key: 'followUp', glyph: <ClockIcon size={18} />, label: t('actions.followUp'), onSelect: () => onAction('followUp') },
    { key: 'move', glyph: <FolderIcon size={18} />, label: t('actions.move'), onSelect: () => onAction('move') },
    { key: 'notes', glyph: <Note size={18} />, label: t('actions.notes'), onSelect: openNotes },
    { key: 'team', glyph: <GroupIcon size={18} />, label: t('team.open'), onSelect: openTeam },
    { key: 'rename', glyph: <PencilIcon size={18} />, label: t('actions.rename'), onSelect: () => setRenaming(thread.title) },
    { key: 'unread', glyph: thread.unread ? <ReadIcon size={18} /> : <UnreadIcon size={18} />, label: thread.unread ? mo('read') : mo('unread'), divider: true, onSelect: () => onAction('unread') },
    { key: 'pin', glyph: <PinIcon size={18} />, label: thread.pinned ? mo('unpin') : mo('pin'), onSelect: () => onAction('pin') },
    { key: 'favorite', glyph: <HeartIcon size={18} />, label: thread.favorite ? mo('unfavorite') : mo('favorite'), onSelect: () => onAction('favorite') },
    ...(!group && thread.handle ? [{ key: 'vip', glyph: <VipIcon size={18} />, label: thread.vip ? mo('unvip') : mo('vip'), onSelect: () => onAction('vip') }] : []),
    // Silenciar: un ítem que abre el diálogo de duración (8 horas, una semana, siempre), como Lines y WhatsApp; antes eran
    // tres ítems sueltos que alargaban el menú hasta el borde de la ventana.
    thread.mutedUntil
      ? { key: 'unmute', glyph: <Bell size={18} />, label: mo('unmute'), onSelect: () => onAction('unmute') }
      : { key: 'mute', glyph: <MuteIcon size={18} />, label: t('rowMenu.mute'), onSelect: () => setMuteOpen(true) },
    { key: 'archive', glyph: <ArchiveIcon size={18} />, label: thread.archived || thread.done ? t('actions.unarchive') : t('actions.archive'), onSelect: () => onAction(thread.archived || thread.done ? 'unarchive' : 'archive') },
    ...(thread.archived ? [{ key: 'keepArchived', glyph: <ArchiveIcon size={18} />, label: thread.keepArchived ? w('keepArchivedOff') : w('keepArchived'), onSelect: () => onAction('keepArchived') }] : []),
    ...(thread.followUpAt ? [{ key: 'clearFollowUp', glyph: <ClockIcon size={18} />, label: mo('clearFollowUp'), onSelect: () => onAction('clearFollowUp') }] : []),
    ...(thread.snoozedUntil ? [{ key: 'unsnooze', glyph: <ClockIcon size={18} />, label: mo('unsnooze'), onSelect: () => onAction('unsnooze') }] : []),
    { key: 'aiDraft', glyph: <Sparkle size={18} />, label: mo('aiDraft'), divider: true, onSelect: () => onAction('aiDraft') },
    { key: 'fetchMissing', glyph: <Retry size={18} />, label: w('fetchMissing'), onSelect: () => void refreshMissing.run() },
    // Exportar chat, como en WhatsApp: un .txt con todo el chat (lib/chat-export-text.ts).
    { key: 'export', glyph: <Download size={18} />, label: w('exportChat'), onSelect: () => window.location.assign(`/api/inbox/threads/${encodeURIComponent(thread.id)}/messages?export=txt&${exportQuery(locale)}`) },
    {
      key: 'chatStyle',
      glyph: <ChatIcon size={18} />,
      label: chatStyle === 'whatsapp' ? w('styleUseZerosoft') : w('styleUseWhatsapp'),
      divider: true,
      onSelect: () => void setChatStyle(chatStyle === 'whatsapp' ? 'zerosoft' : 'whatsapp').then((ok) => !ok && onError('generic')),
    },
    // Visualización (texto, fotos, lista, fondo): vale para Inbox y Lines; abre Ajustes en esa sección.
    { key: 'display', glyph: <DisplayIcon size={18} />, label: w('display.title'), onSelect: () => router.push('/app/inbox/settings#chat-display') },
    { key: 'delete', glyph: <Trash size={18} />, label: mo('delete'), divider: true, onSelect: () => onAction('delete') },
  ];

  // El mismo chat en varias cuentas (thread.lines): cada mensaje sabe por cuál entró o salió (MessageDto.threadId). La
  // etiqueta de la cuenta va en el primero y cada vez que cambia; todos la llevan en el título de la hora.
  const lineNames = new Map((thread.lines ?? []).map((l) => [l.chatId, l.name]));
  const lineOf = (m: MessageDto) => m.threadId ?? thread.id;
  const lineTags = new Set<string>();
  if (lineNames.size > 1) {
    let last = '';
    for (const m of messages) {
      if (m.mediaType === 'system') continue;
      if (lineOf(m) !== last) lineTags.add(m.id);
      last = lineOf(m);
    }
  }
  // Mensajes agrupados por día; cola en el primero de cada tanda del mismo remitente.
  const days: Array<{ key: string; at: string; items: ReactNode[] }> = [];
  let prev: MessageDto | null = null;
  // Fotos y videos mandados juntos van en un álbum (lib/wa-albums.ts): una tanda, una burbuja.
  const runs = groupAlbums(messages, (m) => ({
    media: (m.mediaType === 'image' || m.mediaType === 'video') && m.hasMedia && !m.revoked && !m.reply && !m.meta?.viewOnce && !m.meta?.round && !m.meta?.poll && m.status !== 'failed',
    key: `${senderKey(m)}|${localDayKey(m.sentAt)}|${m.forwarded ? 'f' : ''}|${lineNames.size > 1 ? lineOf(m) : ''}`,
    at: new Date(m.sentAt).getTime(),
    caption: Boolean(m.body?.trim()),
    start: unreadMark?.id === m.id,
  }));
  for (const run of runs) {
    const m = run[0];
    const key = localDayKey(m.sentAt);
    if (days.at(-1)?.key !== key) {
      days.push({ key, at: m.sentAt, items: [] });
      prev = null;
    }
    // Aviso del grupo ("Ana te agregó", "Beto salió"): una línea centrada, sin burbuja ni menú.
    const sys = m.mediaType === 'system' ? parseEvent(m.meta?.sys) : null;
    if (m.mediaType === 'system') {
      if (sys) days[days.length - 1].items.push(<GroupEventLine key={m.id} e={sys} id={m.id} action={sys.t === 'ephemeral' ? changeTimer : undefined} />);
      prev = null;
      continue;
    }
    if (unreadMark?.id === m.id) {
      days[days.length - 1].items.push(
        <div key="wa-unread" id="wa-unread" className="wa-unread-sep" role="separator" data-testid="unread-sep">
          <span>{gw('unreadCount', { n: unreadMark.n })}</span>
        </div>,
      );
      prev = null;
    }
    const cont = !!prev && senderKey(prev) === senderKey(m) && !lineTags.has(m.id);
    prev = run[run.length - 1];
    days[days.length - 1].items.push(run.length > 1 ? renderMessage(prev, cont, run) : renderMessage(m, cont));
  }

  /** `album`: las fotos y videos que van juntos con `m` (la última); la burbuja es la de `m` con la grilla en vez de una foto. */
  /**
   * "Unirme al grupo" en una invitación: entra con la cuenta del chat donde llegó (en un chat de varias cuentas,
   * la del mensaje) y abre el grupo. Solo la dueña de la cuenta (el servidor filtra por ella).
   */
  function inviteJoinFor(m: MessageDto, url: string): InviteJoin | undefined {
    if (!url) return undefined;
    const threadId = lineOf(m);
    return {
      lineName: lineNames.get(threadId) ?? '',
      run: async () => {
        const r = await api<{ thread?: { id: string; title?: string } }>('/api/inbox/groups/join', { method: 'POST', json: { invite: url, threadId } });
        return r.ok && r.data.thread ? { ok: true, id: r.data.thread.id, name: r.data.thread.title } : { ok: false, code: r.data.error ?? 'failed' };
      },
      onOpen: props.onOpenThread,
    };
  }

  function renderMessage(m: MessageDto, cont: boolean, album?: MessageDto[]) {
    const dir = m.fromMe ? 'out' : 'in';
    const hidden = m.revoked && !revealed.has(m.id);
    const meta = m.meta ?? {};
    const kind = m.mediaType;
    const sticker = kind === 'sticker';
    // Mensaje de video (el redondo de WhatsApp): un círculo sin burbuja, como un sticker.
    const videoNote = kind === 'video' && meta.round === true && m.hasMedia && !hidden && !meta.viewOnce;
    const bigEmoji = !kind && !m.reply && !m.revoked && !meta.location && !meta.contacts && !meta.waEvent ? emojiCount(m.body) : 0;
    const groupIn = group && !m.fromMe;
    // Como WhatsApp Web: el nombre agendado tal cual; si no, el de perfil con "~" adelante (lib/wa-sender-name.ts).
    const sender = groupIn ? groupSenderName(participantBy.get(m.senderHandle), m.senderName || '') : null;
    const author = groupIn ? (sender && !sender.push && sender.name) || names.get(m.senderHandle) || senderLabel(m.senderName, m.senderHandle) : '';
    const color = groupIn ? `wa-n${colorIndex(m.senderHandle || m.senderName)}` : '';
    const time = new Date(m.sentAt).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
    const allReactions = (album ?? [m]).flatMap((x) => x.reactions ?? []);
    const reactions = groupReactions(allReactions);
    const rxLite = (album ?? [m]).flatMap((x) => (x.reactions ?? []).map((r) => ({ messageId: x.id, emoji: r.emoji, me: r.by === 'me' })));
    const has = (id: string | null) => (album ? album.some((x) => x.id === id) : m.id === id);
    // Reaccionar desde el menú de una foto del álbum abre las reacciones de esa foto.
    const reactTo = album?.find((x) => x.id === pickerFor) ?? (pickerFor === m.id ? m : null);
    const fullFor = album?.find((x) => x.id === fullPickerFor) ?? (fullPickerFor === m.id ? m : null);
    // Lo que se mandó desde esta pestaña se ve con su copia local (al instante, y sin volver a bajarlo al guardarse).
    const url = inboxMediaUrl(m);
    // Foto o video (aunque no esté disponible: su lugar ocupa el mismo ancho) al ras de la burbuja.
    const flush = (kind === 'image' || kind === 'video') && !videoNote && !hidden && !meta.viewOnce;
    const body = m.body ?? '';
    const poll = meta.poll;
    // Un evento de WhatsApp: su nombre es el texto del mensaje, la tarjeta lo muestra (lib/wa-event.ts).
    const waEvent = waEventOf(meta);
    const caption = !!body && !poll && !waEvent && !(kind === 'document' && body === m.mediaName);
    const canRetry = isTempId(m.id) && m.status === 'failed' && (m.hasMedia || !!queuedText(m.id));
    // Lugar para la hora flotante, con lo que va en su línea (también el botón de reintentar: sin él, el texto de un
    // mensaje que no salió se pisaba con la hora).
    const spacer = Math.ceil(time.length * 6.6 + (m.fromMe ? 26 : 8) + (m.edited ? 52 : 0) + (m.starred ? 14 : 0) + (m.pinnedAt ? 16 : 0) + (m.meta?.reported ? 16 : 0) + (canRetry ? 22 : 0));
    const gestures = swipeAndHold({
      onSwipe: selecting || readOnly || m.revoked || isTempId(m.id) ? undefined : () => startReply(m),
      onHold: (el) => (selecting ? toggleSelected(m.id) : setHeld({ id: m.id, el })),
    });
    const selected = !album && (selecting?.has(m.id) || held?.id === m.id);
    return (
      <article
        key={m.id}
        id={`m-${m.id}`}
        data-testid="wa-message"
        data-status={m.fromMe ? m.status : undefined}
        data-unsent={isTempId(m.id) ? 'true' : undefined}
        data-line={lineNames.size > 1 ? lineOf(m) : undefined}
        // El mensaje al que llevó el link (?m=): el resaltado se va a los 3 s, esta marca queda mientras el chat esté abierto ahí.
        data-focus-target={detail.focus && has(detail.focus) ? 'true' : undefined}
        className={`gr-msg gr-msg-${dir}${m.revoked ? ' is-deleted' : ''}${cont ? ' is-cont' : ' has-tail'}${bigEmoji || sticker || videoNote ? ' is-bare' : ''}${reactions.length ? ' has-reactions' : ''}${groupIn ? ' has-avatar' : ''}${has(flash) ? ' is-target' : ''}${has(hitId) ? ' ib-msg-hit' : ''}${selected ? ' is-selected' : ''}${selecting && !canPickMsg(m, selection.forwardOnly) ? ' is-unpickable' : ''}`}
        onContextMenu={(e) => {
          // Un enlace guarda su menú del navegador; el de una burbuja que todavía no salió (la copia local de un
          // documento en cola) no sirve de nada: ahí el menú es el de la burbuja (borrarla antes de que salga).
          if (selecting || (e.target as HTMLElement).closest(isTempId(m.id) ? 'input, textarea, video, audio' : 'a, input, textarea, video, audio')) return;
          e.preventDefault();
          // En el puntero, como el menú contextual de WhatsApp (la flecha lo abre pegado a la burbuja).
          openMenuAt(e.currentTarget.querySelector<HTMLButtonElement>('.wa-chevron'), pointerOf(e));
        }}
        {...gestures}
        onClick={selecting ? (album ? undefined : () => toggleSelected(m.id)) : group ? (e) => openMention(e, m) : undefined}
      >
        {selecting && !album && canPickMsg(m, selection.forwardOnly) && <SelectCheck id={m.id} checked={Boolean(selecting.has(m.id))} label={gw('selectMessage')} preview={body} onToggle={toggleSelected} />}
        <span className="wa-swipe-reply" aria-hidden="true">
          <ArrowLeft size={18} />
        </span>
        {groupIn && (
          <span className="wa-sender-avatar">
            {!cont && (
              <button
                type="button"
                className="wa-person"
                tabIndex={-1}
                aria-label={tsheet('openFor', { name: author })}
                onClick={() => openPerson(m.senderHandle, author, avatars.get(m.senderHandle))}
                data-testid="wa-sender-avatar"
              >
                <Avatar name={author} kind="dm" size={26} src={avatars.get(m.senderHandle) || undefined} seed={m.senderHandle || m.senderName} />
              </button>
            )}
          </span>
        )}
        <div className={`gr-bubble${flush ? ' is-media' : ''}`}>
          {groupIn && !cont && author && (
            <p className={`gr-msg-author ${color}`}>
              {sender?.push && (
                <span className="wa-push-mark" aria-hidden="true" data-testid="wa-push-mark">
                  ~
                </span>
              )}
              <button type="button" className="wa-person wa-author-name" onClick={() => openPerson(m.senderHandle, author, avatars.get(m.senderHandle))} data-testid="wa-sender-name">
                {author}
              </button>
              {internalPhones.has(m.senderHandle) && (
                <span className="wa-internal-tag" data-testid="wa-internal-tag">
                  {gw('internal.tag')}
                </span>
              )}
              {m.senderHandle && author !== formatPhone(m.senderHandle) && <span className="wa-phone">{formatPhone(m.senderHandle)}</span>}
            </p>
          )}
          {/* El mensaje automático del número (lib/inbox/wa-auto-replies.ts): no lo escribió la persona. */}
          {m.fromMe && m.meta?.autoReply && !hidden && (
            <p className="gr-forwarded wa-auto-tag" data-testid="wa-auto-tag" data-kind={m.meta.autoReply}>
              {w(m.meta.autoReply === 'away' ? 'autoReplies.tagAway' : 'autoReplies.tagGreeting')}
            </p>
          )}
          {m.forwarded && !hidden && (
            <p className="gr-forwarded" data-forwarded={forwardedMany(m.forwarded, m.meta) ? 'many' : 'once'}>
              <Forwarded size={13} /> {forwardedMany(m.forwarded, m.meta) ? w('forwardedMany') : w('forwarded')}
            </p>
          )}
          {m.reply && !hidden && (
            <button
              type="button"
              className={`gr-quote ${m.reply.fromMe ? 'wa-q-me' : group ? `wa-q${colorIndex(m.reply.senderHandle || m.reply.senderName)}` : 'wa-q-them'}`}
              onClick={() => (m.reply!.chat ? props.onOpenThread?.(m.reply!.chat.id) : jumpTo(m.reply!.id))}
              data-testid={m.reply.chat ? 'wa-private-quote' : 'wa-quote'}
            >
              <strong>
                {quoteAuthor(m.reply)}
                {m.reply.chat && <span className="wa-quote-chat"> · {m.reply.chat.title || w('group')}</span>}
              </strong>
              <span>
                <QuoteKindIcon kind={kindOfQuote(m.reply)} />
                <RichText text={quoteText(m.reply)} inline mentions={mentionsFor({ body: quoteText(m.reply), mentionNames: m.reply.mentionNames })} />
              </span>
              <QuoteThumb src={quoteThumb(m.reply)} />
            </button>
          )}
          {hidden ? (
            <p className="wa-deleted">
              <Ban size={15} /> {m.fromMe ? w('youDeleted') : w('deleted')}
              {(m.body || m.mediaType) && (
                <button type="button" className="gr-link-btn" onClick={() => setRevealed((r) => new Set(r).add(m.id))}>
                  {w('showDeleted')}
                </button>
              )}
              <span className="wa-spacer" aria-hidden="true" style={{ width: `${spacer}px` }} />
            </p>
          ) : null}
          {kind && !hidden && (
            <div className="gr-media">
              {album ? (
                <MediaAlbum
                  tiles={album.map((x) => ({
                    id: x.id,
                    kind: x.mediaType === 'video' ? 'video' : 'image',
                    url: inboxMediaUrl(x),
                    alt: x.mediaName || w('kind.image'),
                    thumbnail: x.meta?.thumb,
                    seconds: x.meta?.duration,
                    menu: isTempId(x.id) ? [] : menuFor(x),
                    selected: selecting?.has(x.id) || held?.id === x.id,
                  }))}
                  selecting={Boolean(selecting)}
                  onSelect={toggleSelected}
                  onHold={(id, el) => (selecting ? toggleSelected(id) : setHeld({ id, el }))}
                  onOpen={setViewerAt}
                  menuLabel={w('messageMenu')}
                  align={m.fromMe ? 'right' : 'left'}
                  onLoad={keepAtEnd}
                />
              ) : meta.viewOnce ? (
                <span className="wa-viewonce">{w('viewOnce')}</span>
              ) : sticker && !url ? (
                <StickerMissing label={ws('missing')} />
              ) : !url && (kind === 'image' || kind === 'video') ? (
                <MediaUnavailable kind={kind} width={meta.width} height={meta.height} thumbnail={meta.thumb} />
              ) : !url ? (
                <DocCard url="" name={m.mediaName || w(`kind.${['image', 'video', 'audio', 'document', 'sticker'].includes(kind) ? kind : 'document'}`)} type={meta.mime ?? ''} size={meta.size} pages={meta.pages} thumbnail={meta.thumb} />
              ) : sticker && stickerView({ lottie: meta.lottie, url, mime: meta.mime }) === 'lottie' ? (
                <LottieSticker key={url} url={url} label={w('kind.sticker')} missingLabel={ws('missing')} />
              ) : kind === 'image' || sticker ? (
                <ImageView url={url} alt={m.mediaName || w('kind.image')} sticker={sticker} caption={!sticker && Boolean(m.body?.trim())} thumbnail={meta.thumb} width={meta.width} height={meta.height} onLoad={keepAtEnd} onOpen={() => setViewerAt(m.id)} />
              ) : videoNote ? (
                <VideoNoteView url={url} seconds={meta.duration} thumbnail={meta.thumb} />
              ) : kind === 'video' && meta.animated ? (
                <GifView url={url} thumbnail={meta.thumb} width={meta.width} height={meta.height} onOpen={() => setViewerAt(m.id)} />
              ) : kind === 'video' ? (
                <VideoView url={url} seconds={meta.duration} thumbnail={meta.thumb} width={meta.width} height={meta.height} onOpen={() => setViewerAt(m.id)} />
              ) : kind === 'audio' ? (
                <VoicePlayer id={m.id} src={url} seconds={meta.duration} voice={!!meta.ptt} name={meta.ptt ? undefined : m.mediaName || undefined}
                  waveform={meta.waveform}
                  onRecovered={() => setRecoveredAudio((prev) => ({ ...prev, [m.id]: (prev[m.id] ?? 0) + 1 }))}
                  avatar={m.fromMe ? { name: w('you'), src: props.meImage || undefined, seed: 'me' } : group ? { name: author || senderLabel(m.senderName, m.senderHandle), src: avatars.get(m.senderHandle) || undefined, seed: m.senderHandle || m.senderName } : { name, src: thread.avatar || undefined, seed: thread.id }}
                />
              ) : (
                <DocCard url={url} name={m.mediaName || w('kind.document')} type={meta.mime ?? ''} size={meta.size} pages={meta.pages} thumbnail={meta.thumb} saveThumbTo={isTempId(m.id) ? undefined : `/api/inbox/media/${m.id}`} verify={url.startsWith('/api/')} />
              )}
              {(album ?? [m]).some((x) => isTempId(x.id) && x.status === 'pending') && (
                <UploadRing
                  ids={(album ?? [m]).filter((x) => isTempId(x.id) && x.status === 'pending').map((x) => x.id.slice(TEMP_PREFIX.length))}
                  label={w('uploading', { name: m.mediaName || w(`kind.${['image', 'video', 'audio', 'document', 'sticker'].includes(kind) ? kind : 'document'}`) })}
                  overlay={Boolean(album) || kind === 'image' || kind === 'video' || sticker}
                />
              )}
            </div>
          )}
          {kind === 'audio' && url && !hidden && !meta.viewOnce && (
            <Transcript
              endpoint={`/api/inbox/messages/${m.id}`}
              retryKey={recoveredAudio[m.id] ?? 0}
              labels={{ working: w('transcribing'), failed: w('transcribeFailed'), more: w('showMore'), less: w('showLess'), summary: w('audioSummary'), title: w('transcript') }}
            />
          )}
          {meta.location && !hidden && <LocationCard lat={meta.location.lat} lng={meta.location.lng} name={meta.location.name ?? ''} address={meta.location.address} url={meta.location.url} live={meta.location.live} />}
          {!hidden && meta.contacts?.length ? (
            <ContactCards
              cards={meta.contacts}
              onMessage={props.onStartChat ? (i) => void props.onStartChat?.((meta.contacts?.[i]?.phones[0] ?? '').replace(/\D/g, '')) : undefined}
            />
          ) : null}
          {!hidden && !kind && !poll && !waEvent && !meta.noPreview && (meta.link || firstUrl(m.body)) && (
            <LinkPreview
              url={inviteLinks(m.body)[0]?.url ?? meta.link?.url ?? firstUrl(m.body)}
              join={isTempId(m.id) ? undefined : inviteJoinFor(m, inviteLinks(m.body)[0]?.url ?? meta.link?.url ?? '')}
              given={
                meta.link
                  ? {
                      url: meta.link.url,
                      title: meta.link.title,
                      description: meta.link.description,
                      // La imagen grande que mandó WhatsApp (guardada al llegar); si no, su miniatura chica.
                      image: meta.link.image ?? meta.link.thumb,
                      imageWidth: meta.link.image ? meta.link.imageWidth : undefined,
                      imageHeight: meta.link.image ? meta.link.imageHeight : undefined,
                    }
                  : null
              }
            />
          )}
          {waEvent && !hidden && (
            <EventCard
              event={waEvent}
              uid={m.id}
              rsvps={m.eventRsvps}
              canRespond={m.eventCanRespond === true && !rsvpGone && !m.revoked && !isTempId(m.id) && !left && m.status !== 'failed'}
              reason={m.eventCanRespond === false || rsvpGone ? gw('eventRespondFromPhoneAccount') : undefined}
              onRespond={(response) => respondEvent(m, response)}
              onEdit={
                m.fromMe && m.eventCanEdit === true && !eventEditGone && !waEvent.canceled && !m.revoked && !isTempId(m.id) && !left && m.status !== 'failed'
                  ? () => setEditingEvent(m)
                  : undefined
              }
            />
          )}
          {poll && !hidden && (
            <PollCard
              poll={m.poll ?? pollWithVotes({ question: poll.question, options: poll.options, multi: !!poll.multi }, [])}
              canVote={m.poll?.canVote === true && !voteGone && !m.revoked && !isTempId(m.id) && !left && m.status !== 'failed'}
              reason={m.poll?.canVote === false || voteGone ? tp('voteFromPhoneAccount') : undefined}
              onVote={(options) => vote(m, options)}
            />
          )}
          {caption && !hidden && !(meta.location && body === [meta.location.name, meta.location.address].filter(Boolean).join(' · ')) && !(meta.contacts && body === meta.contacts.map((c) => c.name).join(', ')) && (
            <p className={`gr-pre wa-text${bigEmoji ? ` is-emoji is-emoji-${bigEmoji}` : ''}${editing?.id === m.id ? ' is-editing' : ''}`} dir="auto">
              <LongText text={body} mentions={mentionsFor(m)} label={w('readMore')} />
              <span className="wa-spacer" aria-hidden="true" style={{ width: `${spacer}px` }} />
            </p>
          )}
          {((m.revoked && !hidden) || lineTags.has(m.id)) && (
            <p className="wa-tags">
              {lineTags.has(m.id) && (
                <span className="gr-line-tag" data-testid="msg-line">
                  {w(m.fromMe ? 'sentFromLine' : 'receivedOnLine', { line: lineNames.get(lineOf(m)) ?? '' })}
                </span>
              )}
              {m.revoked && !hidden && <span className="gr-deleted-tag">{w('deletedTag')}</span>}
            </p>
          )}
          <p className="gr-msg-foot">
            {m.starred && (
              <span className="wa-star" role="img" aria-label={w('starred')}>
                ★
              </span>
            )}
            {m.pinnedAt && <PinIcon size={12} label={gt('pinned')} />}
            {m.meta?.reported && <FlagIcon size={12} label={gw('report.reported')} data-testid="msg-reported" />}
            {m.edited && !m.revoked && <EditHistory label={w('edited')} versions={m.editHistory} current={m.body} currentAt={m.editedAt} />}
            <time dateTime={m.sentAt} title={lineNames.size > 1 ? lineNames.get(lineOf(m)) : undefined}>
              {time}
            </time>
            {m.fromMe && !m.revoked && m.status && <Ticks status={m.status} label={t(m.status === 'read' && thread.readHidden ? 'message.status.readHidden' : `message.status.${['pending', 'queued', 'sent', 'delivered', 'read', 'failed'].includes(m.status) ? m.status : 'sent'}`)} />}
            {canRetry && (
              <button type="button" className="wa-retry" onClick={() => (m.hasMedia ? retryInboxMedia(m.id) : retryInboxText(m.id))} aria-label={w('retry')} title={w('retry')}>
                <Retry size={14} />
              </button>
            )}
          </p>
          <span className="wa-hover">
            <MessageMenu label={w('messageMenu')} items={menuFor(m)} trigger={<Chevron size={18} />} className="wa-chevron" align={m.fromMe ? 'right' : 'left'} />
          </span>
        </div>
        {reactions.length > 0 && <ReactionChip reactions={rxLite} className="ib-wa-reactions" expanded={rxFor?.id === m.id} onOpen={(el) => setRxFor(rxFor?.id === m.id ? null : { id: m.id, anchor: el })} />}
        {rxFor?.id === m.id && (
          <ReactionDetails
            anchor={rxFor.anchor}
            reactions={rxLite}
            load={() => loadReactions((album ?? [m]).map((x) => x.id))}
            me={{ picture: props.meImage }}
            canReact={!m.revoked && connected && !isTempId(m.id)}
            align={m.fromMe ? 'right' : 'left'}
            onReact={() => {
              setRxFor(null);
              setPickerFor(m.id);
              // El foco pasa a la barra de emojis (Esc la cierra).
              requestAnimationFrame(() => document.getElementById(`m-${m.id}`)?.querySelector<HTMLButtonElement>('.gr-emoji-picker button')?.focus());
            }}
            onRemove={async ({ messageId, emoji }) => {
              const target = (album ?? [m]).find((x) => x.id === messageId);
              if (target) await react(target, emoji);
            }}
            onClose={(restore) => {
              const anchor = rxFor.anchor;
              setRxFor(null);
              if (restore && anchor.isConnected) anchor.focus();
            }}
          />
        )}
        {!m.revoked && connected && !isTempId(m.id) && (
          <div className="gr-msg-actions">
            <button
              type="button"
              className="wa-react-btn"
              onClick={() => setPickerFor(pickerFor === m.id ? null : m.id)}
              aria-expanded={pickerFor === m.id}
              aria-label={w('react')}
              title={w('react')}
            >
              <Smiley size={18} />
            </button>
          </div>
        )}
        {reactTo && (
          <span className="gr-emoji-picker" role="group" aria-label={w('react')} ref={quickBar} data-testid="wa-quick-react">
            {QUICK.map((e) => (
              <button key={e} type="button" className={(reactTo.reactions ?? []).some((r) => r.by === 'me' && r.emoji === e) ? 'is-mine' : ''} onClick={() => void react(reactTo, e)} aria-label={e}>
                {e}
              </button>
            ))}
            <button type="button" onClick={() => openFullPicker(reactTo.id)} aria-label={w('moreEmoji')} title={w('moreEmoji')}>
              <Plus size={20} />
            </button>
          </span>
        )}
        {fullFor && (
          <FloatingReactPicker anchorId={`m-${m.id}`} align={m.fromMe ? 'right' : 'left'}>
            <EmojiPicker onPick={(e) => void react(fullFor, e)} onClose={() => setFullPickerFor(null)} />
          </FloatingReactPicker>
        )}
      </article>
    );
  }

  const banner = editing ? (
    <ComposerBanner label={w('cancelEdit')} onClose={() => setEditing(null)}>
      <span className="gr-quote wa-q-me gr-quote-plain wa-editing">
        <strong>{w('editing')}</strong>
        <span>{mentionText(editing)}</span>
      </span>
    </ComposerBanner>
  ) : replyTo ? (
    <ComposerBanner label={w('cancelReply')} onClose={() => setReplyTo(null)}>
      <span className={`gr-quote gr-quote-plain ${replyTo.fromMe ? 'wa-q-me' : group ? `wa-q${colorIndex(replyTo.senderHandle || replyTo.senderName)}` : 'wa-q-them'}`}>
        <strong>
          {quoteAuthor(replyTo)}
          {replyChat?.msgId === replyTo.id && <span className="wa-quote-chat"> · {replyChat.title}</span>}
        </strong>
        <span>
          <QuoteKindIcon kind={kindOfQuote(replyTo)} />
          <RichText text={quoteText(replyTo)} inline mentions={mentionsFor({ body: quoteText(replyTo), mentionNames: replyTo.mentionNames })} />
        </span>
        <QuoteThumb src={quoteThumb(replyTo)} />
      </span>
    </ComposerBanner>
  ) : null;

  const targets = props.threads.filter((x) => x.channel === 'whatsapp' && x.id !== thread.id).slice(0, 50);
  // Un teléfono escrito en un mensaje (groups/wa/PhoneLink.tsx): "Chatear con" abre su chat 1:1 en la cuenta de este chat.
  const phoneActions: PhoneActions = {
    chatWith: props.onStartChat ? (phone) => props.onStartChat?.(phone, thread.accountId) : undefined,
    onCopied: () => props.onToast(gw('phoneCopied')),
  };

  return (
    <PhoneActionsProvider value={phoneActions}>
    <section
      className={`gr-thread wa-thread ib-wa-thread${dragging ? ' is-dragging' : ''}${searchOpen ? ' has-search' : ''}`}
      aria-label={name}
      onDragEnter={(e) => {
        if (!connected || readOnly || !hasFiles(e.dataTransfer)) return;
        e.preventDefault();
        dragDepth.current++;
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (!connected || readOnly || !hasFiles(e.dataTransfer)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(e) => {
        if (!hasFiles(e.dataTransfer)) return;
        e.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        if (connected && !readOnly) tray.add(filesFrom(e.dataTransfer));
      }}
    >
      <header className="gr-thread-head wa-head">
        <button type="button" className="wa-icon-btn ib-back ib-wa-back" onClick={props.onBack} aria-label={t('actions.back')}>
          <ArrowLeft size={22} />
        </button>
        <button type="button" className="wa-head-who" onClick={props.onToggleInfo} aria-expanded={props.infoOpen} aria-label={group ? w('groupInfo') : w('contactInfo')}>
          <Avatar name={name} kind={group ? 'group' : 'dm'} src={thread.avatar || undefined} seed={thread.id} size={36} />
          <span className="gr-thread-title">
            <h2 dir="auto">{name}</h2>
            <span className={`wa-head-sub${live ? ' is-typing' : ''}`} data-testid="wa-head-sub">{subtitle}</span>
          </span>
        </button>
        <div className="gr-thread-actions" data-tour="inbox-triage">
          <button type="button" className={`wa-icon-btn${thread.done ? ' is-on' : ''}`} onClick={() => onAction(thread.done ? 'undone' : 'done')} aria-label={thread.done ? t('actions.undone') : t('actions.done')} title={`${thread.done ? t('actions.undone') : t('actions.done')} (${thread.done ? '⇧E' : 'E'})`}>
            <CheckCircle size={20} />
          </button>
          <button type="button" className="wa-icon-btn" onClick={() => onAction('snooze')} aria-label={t('actions.snooze')} title={`${t('actions.snooze')} (H)`}>
            <ClockIcon size={20} />
          </button>
          <button type="button" className={`wa-icon-btn ib-hide-sm${thread.followUpAt ? ' is-on' : ''}`} onClick={() => onAction('followUp')} aria-label={t('actions.followUp')} title={`${t('actions.followUp')} (F)`}>
            <Bell size={20} />
          </button>
          <button type="button" className="wa-icon-btn ib-hide-sm" onClick={() => onAction('move')} aria-label={t('actions.move')} title={`${t('actions.move')} (V)`}>
            <FolderIcon size={20} />
          </button>
          <button type="button" className="wa-icon-btn ib-hide-sm" onClick={openNotes} aria-label={t('actions.notes')} title={t('actions.notes')}>
            <Note size={20} />
          </button>
          <button type="button" className="wa-icon-btn ib-hide-sm" onClick={openTeam} aria-label={t('team.open')} title={t('team.open')} data-testid="inbox-team-open">
            <UserPlus size={20} />
          </button>
          {thread.pinned && <PinIcon size={16} label={t('list.pinned')} />}
          <button
            type="button"
            className={`wa-icon-btn ib-hide-sm${searchOpen ? ' is-on' : ''}`}
            onClick={() => setSearchOpen((o) => !o)}
            aria-expanded={searchOpen}
            aria-label={gw('chatSearch.open')}
            title={`${gw('chatSearch.open')} (${gw('chatSearch.shortcut')})`}
            data-testid="chat-search-open"
          >
            <SearchIcon size={20} />
          </button>
          <MessageMenu label={t('actions.more')} items={headMenu} className="wa-icon-btn" hang />
        </div>
      </header>
      {searchOpen && (
        <ChatSearchPanel
          chatKey={thread.id}
          chatName={name}
          group={group}
          search={searchChat}
          onPick={(h, covering) => {
            if (covering) setSearchOpen(false);
            window.setTimeout(() => jumpTo(h.id, true, !covering), covering ? 60 : 0);
          }}
          onJumpToDate={jumpToDate}
          onClose={() => setSearchOpen(false)}
        />
      )}
      <PinnedBar
        pinned={pinned}
        onJump={(m) => jumpTo(m.id)}
        onUnpin={(m) => void togglePin(m)}
        textOf={(m) => mentionText(m)}
        mediaOf={(m) => w(`kind.${m.meta?.ptt ? 'voice' : ['image', 'video', 'audio', 'document', 'sticker'].includes(m.mediaType) ? m.mediaType : 'document'}`)}
      />
      {(thread.snoozedUntil || thread.followUpAt) && (
        <p className="gr-banner wa-strip">
          {thread.snoozedUntil && t('list.snoozedUntil', { when: longWhen(thread.snoozedUntil, locale) })}
          {thread.snoozedUntil && thread.followUpAt && ' · '}
          {thread.followUpAt && t('list.followUpAt', { when: longWhen(thread.followUpAt, locale) })}
        </p>
      )}
      <RefreshMissingBar state={refreshMissing.state} count={refreshMissing.count} onRetry={() => void refreshMissing.run()} onDismiss={refreshMissing.dismiss} />
      <div className="wa-scroll">
        <div className={`gr-messages wa-messages${selecting ? ' is-selecting' : ''}`} ref={scroller} onScroll={onScroll} onWheel={markScrollIntent} onTouchMove={markScrollIntent} onPointerDown={markScrollIntent} onKeyDown={markScrollIntent} onClick={tapClosesKeyboard} tabIndex={-1}>
          {detail.more && (
            <div className="wa-older">
              <button type="button" className="btn btn-sm" onClick={() => void props.loadOlder()}>
                {t('message.older')}
              </button>
            </div>
          )}
          {!detail.more && messages.length > 0 && thread.channel === 'whatsapp' && (
            // Lo guardado se terminó: lo anterior se le pide al teléfono.
            <OlderHistoryChip state={olderHistory.state} offline={!connected} onLoad={() => void olderHistory.run()} />
          )}
          {group && !detail.more && !messages.some((m) => m.mediaType !== 'system') ? (
            <NewGroupCard
              name={name}
              avatar={thread.avatar || undefined}
              seed={thread.id}
              created={createdEvent}
              members={wa?.size || wa?.participants.length || 0}
              actions={props.infoOpen ? [] : [{ key: 'info', label: tg('info'), icon: <InfoIcon size={18} />, onSelect: props.onToggleInfo }]}
            />
          ) : (
            messages.length === 0 && <p className="wa-empty-thread">{t('message.empty')}</p>
          )}
          {days.map((d) => (
            <section key={d.key} className="wa-dayblock">
              <div className="wa-day" role="separator">
                <span>{dayLabel(d.at, locale)}</span>
              </div>
              {d.items}
            </section>
          ))}
        </div>
        <MentionJumpButton
          count={mentionJump.pending.length}
          raised={!atBottom}
          onJump={() => {
            const id = mentionJump.take();
            if (id) jumpTo(id);
          }}
        />
        {!atBottom && (
          <button type="button" className="wa-to-end" aria-label={w('toEnd')} onClick={() => anchor.toBottom()} data-testid="to-end">
            {unseen > 0 && (
              <span className="wa-to-end-n" data-testid="to-end-count">
                {unseen}
              </span>
            )}
            <ArrowDown size={20} />
          </button>
        )}
      </div>
      <ScheduledList thread={thread} scheduled={scheduled} connected={connected} onChange={props.onScheduledChange} onError={onError} />
      {/* Un hilo compartido con el equipo: quién más lo tiene abierto o está respondiendo (detección de colisiones). */}
      <ChatViewers target={{ app: 'inbox', threadId: thread.id }} input={() => document.querySelector<HTMLTextAreaElement>('.ib-wa-thread [data-testid="composer-input"]')} />
      {selecting ? (
        <div className="wa-composer ib-wa-composer">
          <SelectionBar
            count={selecting.size}
            label={gw('selectedN', { n: selecting.size })}
            cancelLabel={w('cancel')}
            onCancel={() => setSelecting(null)}
            actions={[
              { key: 'star', label: w('star'), icon: <StarIcon size={22} />, onClick: () => void starSelected(), disabled: !selectedMsgs().some((m) => !m.revoked) },
              { key: 'copy', label: w('copy'), icon: <CopyIcon size={22} />, onClick: () => void copySelected(), disabled: !selectedMsgs().some((m) => m.body && !m.revoked) },
              {
                key: 'forward',
                label: w('forward'),
                icon: <Forwarded size={22} />,
                onClick: () => setForwardFor(selectedMsgs().filter(canForwardMsg)),
                disabled: !connected || !selectedMsgs().some(canForwardMsg),
              },
              { key: 'delete', label: w('deleteForMe'), icon: <Trash size={22} />, onClick: () => setDeletingSel(true), danger: true },
            ]}
          />
        </div>
      ) : readOnly ? (
        <div className="wa-composer ib-wa-composer is-left">
          <LeftGroupBar adminsOnly={adminsOnly} />
        </div>
      ) : recording ? (
        <div className="wa-composer ib-wa-composer">
          {banner}
          <VoiceBar
            threadId={thread.id}
            via={via || undefined}
            replyTo={replyTo?.id}
            onQueued={() => setReplyTo(null)}
            onScheduled={(iso) => {
              setReplyTo(null);
              props.onScheduledChange();
              props.onToast(t('toast.scheduled', { when: longWhen(iso, locale) }));
            }}
            onError={onError}
            onDone={() => setRecording(false)}
            onStart={() => presence('recording')}
          />
        </div>
      ) : (
        <WaComposer
          key={thread.id}
          ref={composerRef}
          thread={thread}
          via={via || undefined}
          stickerLine={stickerLine}
          snippets={props.snippets}
          disabled={!connected}
          paused={props.paused}
          onEditLast={editLast}
          banner={banner}
          above={
            <>
              {props.onRemind && !readOnly && (
                <PromiseCue message={lastMine} theirs={lastTheirs} hidden={!!editing || !!selecting || !!thread.followUpAt} onRemind={(at) => props.onRemind!(at)} />
              )}
              {!editing && sameLines.length > 1 ? (
                <ReplyFromSelect
                  lines={sameLines}
                  value={replyLine}
                  onChange={(id) => setPickedFrom({ chat: thread.id, line: id })}
                  label={w('replyFrom')}
                  unavailable={w('lineUnavailable')}
                />
              ) : null}
            </>
          }
          editing={editing}
          replyToId={replyTo?.id ?? null}
          replyQuote={replyQuote}
          onReplyBack={(id) => {
            const m = messages.find((x) => x.id === id) ?? repliedTo.current.get(id);
            if (m) setReplyTo(m);
          }}
          attach={(extra, tools) => (
            <AttachButton
              ref={attachRef}
              onFiles={tray.add}
              disabled={!connected}
              onContact={() => setContactOpen(true)}
              onPoll={() => setPollOpen(true)}
              onEvent={() => setEventOpen(true)}
              onNewSticker={(f) => void newSticker(f)}
              onCatalog={tools.openCatalog}
              extra={extra}
            />
          )}
          onMic={connected && typeof MediaRecorder !== 'undefined' ? () => setRecording(true) : undefined}
          onPasteFiles={connected ? tray.add : undefined}
          mentionables={groupMentionables}
          mentionAll={mentionAllOpt}
          onTyping={() => presence('composing')}
          commands={slashCommands}
          quickLast={quickLast}
          onCancelBanner={() => {
            setEditing(null);
            setReplyTo(null);
          }}
          onSent={sentHere}
          onSendDone={props.onSendDone}
          onSaveEdit={async (m, body) => act(m, { action: 'edit', body })}
          onSendLater={props.onSendLater}
          onError={onError}
        />
      )}
      {tray.items.length > 0 && (
        <AttachPreview
          items={tray.items}
          sending={tray.sending}
          errText={(code) => (code && t.has(`errors.${code}`) ? t(`errors.${code}`) : code && w.has(`errors.${code}`) ? w(`errors.${code}`) : w('sendFailed'))}
          onCaption={tray.setCaption}
          onRemove={tray.remove}
          onRetry={tray.retry}
          onAdd={() => attachRef.current?.pickFiles()}
          onClose={tray.clear}
          onSend={() => {
            if (tray.sendAll(replyTo?.id)) setReplyTo(null);
          }}
          onFiles={(files) => void tray.add(files)}
          onReplace={tray.replace}
          stickerApi="/api/inbox/stickers"
          stickerLine={stickerLine}
          mentionables={groupMentionables}
          mentionAll={mentionAllOpt}
          onLater={
            editing
              ? undefined
              : () => {
                  // Un archivo, con su pie (y sus menciones en un grupo): se programa como el primer mensaje.
                  const it = tray.items.length === 1 ? tray.items[0] : null;
                  if (!it) return;
                  props.onSendLater(signBody((it.caption ?? '').trim(), signature), it.captionOut?.picks ?? [], { file: it.file, onScheduled: tray.clear });
                }
          }
        />
      )}
      {dragging && (
        <div className="wa-drop" aria-hidden="true">
          <span>
            <strong>{w('dropTitle')}</strong>
            {w('dropBody')}
          </span>
        </div>
      )}
      {viewerIndex >= 0 && (
        <MediaViewer
          items={viewerItems}
          index={viewerIndex}
          onIndex={(i) => setViewerAt(viewerItems[i]?.id ?? null)}
          onClose={() => setViewerAt(null)}
          onShowInChat={(id) => window.setTimeout(() => jumpTo(id), 0)}
          onStar={(id) => {
            const m = messages.find((x) => x.id === id);
            if (m) void act(m, { action: m.starred ? 'unstar' : 'star' });
          }}
          onForward={(id) => window.setTimeout(() => selection.startForward(id), 0)}
          onReact={(id, emoji) => {
            const m = messages.find((x) => x.id === id);
            if (m) void react(m, emoji);
          }}
          quickEmojis={QUICK}
        />
      )}
      <ContactPicker open={contactOpen} chatId={thread.id} onClose={() => setContactOpen(false)} source={contactSource} />
      <EventDialog
        open={eventOpen}
        onClose={() => setEventOpen(false)}
        onSend={async (event) => {
          const err = await sendCard({ event });
          if (!err) setEventOpen(false);
          return err;
        }}
      />
      <EventDialog
        open={editingEvent !== null}
        initial={editingEvent ? editDraftOf(editingEvent.meta) : null}
        onClose={() => setEditingEvent(null)}
        onSend={(event) => saveEventEdit({ event })}
        onCancelEvent={() => saveEventEdit({ cancel: true })}
        errorText={(code) => (t.has(`errors.${code}`) ? t(`errors.${code}`) : null)}
      />
      <PinDialog
        open={!!pinAsk}
        onConfirm={(duration) => {
          const m = pinAsk;
          setPinAsk(null);
          if (m) void togglePin(m, duration);
        }}
        onCancel={() => setPinAsk(null)}
      />
      <MuteDialog
        open={muteOpen}
        onConfirm={(choice) => {
          setMuteOpen(false);
          onAction(choice === '8h' ? 'mute8h' : choice === 'week' ? 'muteWeek' : 'muteAlways');
        }}
        onCancel={() => setMuteOpen(false)}
      />
      <PollDialog
        open={pollOpen}
        onClose={() => setPollOpen(false)}
        onSend={async (poll) => {
          const err = await sendCard({ poll });
          if (!err) setPollOpen(false);
          return err;
        }}
      />
      {personSheet.sheet}
      {infoFor && (
        <MessageInfo
          anchor={infoFor.anchor}
          load={() => loadInfo(infoFor.m.id)}
          preview={mentionText(infoFor.m) || quoteText({ ...infoFor.m, body: '' })}
          previewTime={new Date(infoFor.m.sentAt).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })}
          status={infoFor.m.revoked ? '' : infoFor.m.status}
          statusLabel={t(
            infoFor.m.status === 'read' && thread.readHidden
              ? 'message.status.readHidden'
              : `message.status.${['pending', 'queued', 'sent', 'delivered', 'read', 'failed'].includes(infoFor.m.status) ? infoFor.m.status : 'sent'}`,
          )}
          onClose={() => setInfoFor(null)}
        />
      )}
      <Modal open={renaming !== null} title={t('actions.rename')} onClose={() => setRenaming(null)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const v = (renaming ?? '').trim();
            if (v) props.onRename(v);
            setRenaming(null);
          }}
        >
          <div className="ui-modal-body">
            <label className="sr-only" htmlFor="ib-rename">
              {t('actions.rename')}
            </label>
            <input id="ib-rename" className="input" value={renaming ?? ''} maxLength={200} autoFocus onChange={(e) => setRenaming(e.target.value)} />
          </div>
          <div className="ui-modal-foot">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRenaming(null)}>
              {t('more.cancel')}
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={!(renaming ?? '').trim()}>
              {t('actions.save')}
            </button>
          </div>
        </form>
      </Modal>
      <Modal open={!!forwardFor && (!Array.isArray(forwardFor) || forwardFor.length > 0)} title={w('forwardTo')} onClose={() => setForwardFor(null)}>
        {forwardFor && (
          <ForwardPicker
            targets={targets}
            groupLabel={w('group')}
            preview={
              Array.isArray(forwardFor)
                ? forwardFor.length === 1
                  ? forwardFor[0].body || w(`kind.${forwardFor[0].meta?.ptt ? 'voice' : ['image', 'video', 'audio', 'document', 'sticker'].includes(forwardFor[0].mediaType) ? forwardFor[0].mediaType : 'document'}`)
                  : gw('messagesN', { n: forwardFor.length })
                : forwardFor.body || w(`kind.${forwardFor.meta?.ptt ? 'voice' : ['image', 'video', 'audio', 'document', 'sticker'].includes(forwardFor.mediaType) ? forwardFor.mediaType : 'document'}`)
            }
            onCancel={() => setForwardFor(null)}
            onSend={async (ids) => {
              // Varios mensajes elegidos: salen en orden, uno detrás del otro (como WhatsApp).
              const list = Array.isArray(forwardFor) ? forwardFor : [forwardFor];
              setForwardFor(null);
              setSelecting(null);
              const sent = new Set<string>();
              const failed: Array<{ id: string; error: string }> = [];
              let error = '';
              for (const m of list) {
                const r = await api<{ sent: string[]; failed?: Array<{ id: string; error: string }> }>(`/api/inbox/messages/${m.id}`, { method: 'PATCH', json: { action: 'forward', to: ids } });
                if (!r.ok) {
                  error = r.data.error ?? 'send_failed';
                  break;
                }
                r.data.sent.forEach((x) => sent.add(x));
                failed.push(...(r.data.failed ?? []).filter((f) => !failed.some((g) => g.id === f.id)));
              }
              const r = error ? { ok: false as const, data: { error } } : { ok: true as const, data: { sent: [...sent].filter((x) => !failed.some((f) => f.id === x)) } };
              if (!r.ok) onError(r.data.error ?? 'send_failed');
              else if (r.data.sent.length === 0 && failed.length) onError(failed[0].error);
              else if (failed.length) {
                const code = failed[0].error;
                const why = t.has(`errors.${code}`) ? t(`errors.${code}`) : w.has(`errors.${code}`) ? w(`errors.${code}`) : w('sendFailed');
                props.onToast(w('forwardPartial', { ok: r.data.sent.length, total: ids.length, error: why }));
              } else props.onToast(w('forwardedTo', { n: r.data.sent.length }));
              onRefresh();
            }}
          />
        )}
      </Modal>
      <ReportDialog
        open={!!reporting}
        name={name}
        extra={group ? (left ? null : 'leave') : wa?.blocked ? null : 'block'}
        busy={reportBusy}
        onConfirm={(opts) => void confirmReport(opts)}
        onCancel={() => setReporting(null)}
      />
      <DeleteMessageDialog
        open={!!deleteAsk}
        forMe
        forEveryone={!!deleteAsk?.forEveryone}
        busy={deleteBusy}
        onForMe={() => {
          const m = deleteAsk?.m;
          setDeleteAsk(null);
          if (m) void hideForMe([m]);
        }}
        onForEveryone={() => {
          const m = deleteAsk?.m;
          if (!m) return;
          setDeleteBusy(true);
          void act(m, {}, 'DELETE').finally(() => {
            setDeleteBusy(false);
            setDeleteAsk(null);
          });
        }}
        onCancel={() => setDeleteAsk(null)}
      />
      <ConfirmDialog
        open={deletingSel && !!selecting}
        title={gw('deleteSelectedTitle', { n: selecting?.size ?? 0 })}
        body={gw('deleteSelectedForMe')}
        confirmLabel={w('deleteForMe')}
        cancelLabel={w('cancel')}
        danger
        onConfirm={() => void deleteSelected()}
        onCancel={() => setDeletingSel(false)}
      />
      {held && heldMsg && (
        <TouchMessageMenu
          anchor={held.el}
          label={w('messageMenu')}
          items={withSelect(menuFor(heldMsg), heldMsg.id)}
          reactions={
            !heldMsg.revoked && connected && !isTempId(heldMsg.id)
              ? {
                  quick: QUICK,
                  mine: (heldMsg.reactions ?? []).filter((r) => r.by === 'me').map((r) => r.emoji),
                  onPick: (e) => void react(heldMsg, e),
                  onMore: () => openFullPicker(heldMsg.id),
                  label: w('react'),
                  moreLabel: w('moreEmoji'),
                }
              : null
          }
          onClose={() => setHeld(null)}
          onOutside={(target) => {
            // Tocar otro mensaje lo suma a la selección, como WhatsApp (una foto de un álbum es su propio mensaje).
            setHeld(null);
            const other = target.closest<HTMLElement>('[data-msg-id], .gr-msg');
            const otherId = other?.dataset.msgId ?? other?.id.replace(/^m-/, '');
            if (!other || !otherId || otherId === held.id || !scroller.current?.contains(other) || isTempId(held.id) || isTempId(otherId)) return false;
            setSelecting(new Set([held.id, otherId]));
            return true;
          }}
        />
      )}
    </section>
    </PhoneActionsProvider>
  );
});

export default WaConversation;

/** Elegir hasta 5 chats para reenviar (como WhatsApp), con búsqueda. */
function ForwardPicker({
  targets,
  groupLabel,
  preview,
  onCancel,
  onSend,
}: {
  targets: ThreadDto[];
  groupLabel: string;
  /** Lo que se reenvía (el texto o el tipo de archivo), arriba de la lista. */
  preview: string;
  onCancel: () => void;
  onSend: (ids: string[]) => void;
}) {
  const w = useTranslations('inboxWa');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const list = targets.filter((x) => chatName(x, groupLabel).toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <div className="ui-modal-body">
        <p className="gr-quote ib-wa-fwd-preview">{preview.slice(0, 200)}</p>
        <label className="sr-only" htmlFor="ib-wa-fwd-q">
          {w('search')}
        </label>
        <input id="ib-wa-fwd-q" className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={w('search')} autoFocus />
        <ul className="ib-pick-list">
          {list.length === 0 && <li className="ib-dim">{w('noChats')}</li>}
          {list.map((x) => {
            const on = picked.includes(x.id);
            return (
              <li key={x.id}>
                <label className={`ib-pick${on ? ' is-on' : ''}`}>
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={!on && picked.length >= 5}
                    onChange={() => setPicked((p) => (on ? p.filter((i) => i !== x.id) : [...p, x.id]))}
                  />
                  <Avatar name={chatName(x, groupLabel)} kind={x.kind === 'group' ? 'group' : 'dm'} src={x.avatar || undefined} seed={x.id} size={32} />
                  <span className="ib-pick-name">{chatName(x, groupLabel)}</span>
                </label>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="ui-modal-foot">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          {w('cancel')}
        </button>
        <button type="button" className="btn btn-primary btn-sm" disabled={!picked.length} onClick={() => onSend(picked)}>
          {w('send', { n: picked.length })}
        </button>
      </div>
    </>
  );
}
