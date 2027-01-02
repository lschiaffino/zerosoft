'use client';

import PanelSplitters from '@/components/groups/PanelSplitters';
import { INBOX_LAYOUT, inboxPanelsKey } from '@/lib/groups-panels';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { useChatLock } from '@/components/chat-lock/useChatLock';
import ChatLockGate from '@/components/chat-lock/ChatLockGate';
import EmptyState from '@/components/ui/EmptyState';
import { useMounted } from '@/components/ui/useMounted';
import type { ThreadAction } from '@/lib/inbox/core';
import type { FolderDto, InboxAccountDto, InboxView, MessageDto, SnippetDto, ThreadDto } from '@/lib/inbox/types';
import { FOLDER_COLORS } from '@/lib/inbox/types';
import MenuSelect from '@/components/ui/MenuSelect';
import type { MessageHit } from '@/lib/inbox/message-search';
import { LeavingRows } from '@/lib/leaving-rows';
import { api, INBOX_CHANGED, longWhen, notifyInboxChanged, shortWhen, typingIn } from './api';
import { aheadWhen } from '@/lib/when-presets';
import { MUTE_ALWAYS, muteUntil } from '@/lib/mute';
import { ASSISTANT_APPLIED_EVENT } from '@/components/assistant/client';
import ChatRow from './wa/ChatRow';
import WaConversation, { type WaThreadDetail } from './wa/WaConversation';
import InboxAgenda, { AgendaButton } from './InboxAgenda';
import InboxFirstUp from './InboxFirstUp';
import { StarredAllButton } from '@/components/groups/wa/StarredAll';
import { SearchKindChips, SearchKindResults, useSearchKindFocus, type KindLoader } from '@/components/groups/wa/SearchKinds';
import { SEARCH_KIND_PAGE, inboxKindQuery, linksIn, plainSnippet, type SearchKind } from '@/lib/wa-search-kinds';
import ClearChatDialog from '@/components/groups/wa/ClearChatDialog';
import { MarkAllReadBar } from '@/components/groups/wa/MarkAllRead';
import { snippetParts } from '@/components/groups/wa/rich';
import { inBatches, markAllRead as markAllUnreadRead } from '@/lib/wa-mark-all-read';
import ArchiveHistoryDialog from '@/components/groups/wa/ArchiveHistoryDialog';
import { ArchiveIcon, ArrowLeft, Ban, Bell, Chevron, ClockIcon, FolderIcon, HeartIcon, InfoIcon, LinkIcon, Lock, MuteIcon, PinIcon, ReadIcon, Search, Trash, UnreadIcon, VipIcon, WindowIcon } from '@/components/groups/wa/icons';
import { useChatStyle } from '@/components/chat-style/ChatStyle';
import { fetchIfChanged, ListCache, reuseRows } from '@/lib/conditional-fetch';
import { PRESENCE_EXPIRY_MS, useExpiry, useWaLive, useWaLiveChat } from '@/lib/wa-live-client';
import { isTempId } from '@/lib/optimistic-send';
import { optimisticThread } from '@/lib/inbox/optimistic-action';
import { applyPending, keepPending, pendingSends, showQueued, unsentInbox, withoutStale } from './wa/pending';
import { inboxOutbox, restoreInboxPreviews } from './wa/outbox';
import { pushUrl, useShallowLinks } from '@/components/app/shallowNav';
import { useNearEnd } from '@/components/app/useNearEnd';
import DebouncedInput from '@/components/app/DebouncedInput';
import { inboxUrl, parseInboxPath, type InboxRoute } from './nav';
import Avatar from '@/components/groups/wa/Avatar';
import { chatName, nameOrPhone, waNumberLabel } from './wa/util';
import { useChatGestures, type SwipeActions } from '@/components/ui/chat-gestures';
import { ContextMenu, openInNewWindow, useRowContextMenu, type ContextMenuItem } from '@/components/ui/ContextMenu';
import { dragIds, rowSwipeLayout, swipeActionKey, type RowSwipeKey } from '@/lib/chat-gestures';
import { flattenTree } from '@/lib/inbox/folder-tree';
import type { ComposerHandle } from './Composer';
import WhenDialog, { type WhenKind } from './WhenDialog';
import ScheduleDialog, { type ScheduleTarget } from './ScheduleDialog';
import ImportBanner from './ImportBanner';
import WaDelayBanner from './WaDelayBanner';
import WaArchiveBanner from './WaArchiveBanner';
import AwayBanner from './AwayBanner';
import DailyBrief, { useDailyBrief } from '@/components/groups/DailyBrief';
import type { BriefPayload } from '@/lib/daily-brief';
import RemovedList from './RemovedList';
import { ComposeDialog, FolderDialog, HelpDialog, MoreDialog, MoveDialog, type ForwardTarget, type MoreAction } from './InboxDialogs';
import { WhatsappQrDialog } from './InboxSettings';
import { ZERO_VIEWS } from '@/lib/inbox/zero-rules';
// Registra el último clic del mouse antes de abrir un chat (el campo se enfoca al abrirlo: lib/ui/focus-on-open).
import '@/lib/ui/focus-on-open';
import { useOnChatSent } from '@/lib/ui/chat-sent';
import AgentsRow, { type AgentsRowProps } from '@/components/fleet/AgentsRow';
import { TOUCH_QUERY, useBackLayer, useMediaQuery } from '@/components/groups/wa/backLayer';
import { useConversationZoom } from '@/components/groups/wa/useConversationZoom';
import { useScrollEdges } from '@/components/groups/wa/useScrollEdges';
import { useWaShortcuts } from '@/components/groups/wa/wa-shortcuts';
import { unreadMarkFor, type UnreadMark } from '@/lib/wa-unread-mark';
import { titleWithUnread } from '@/lib/wa-message-cue';
import { prefetchThread, takePrefetched, threadUrl } from './thread-prefetch';
import { useMessageCue } from '@/components/groups/wa/useMessageCue';
import { speedSinceInput, speedSinceLoad } from '@/lib/speed/client';
import { Conversation, ContactPanel, EmailPersonPanel, InboxNewChat, SubscriptionsDialog, ZeroDialog, preloadInboxParts } from './lazy-parts';
import { HubspotDock, preloadChatDialogs } from '@/components/groups/wa/lazy-dialogs';
import { inboxThreadUrl } from '@/lib/chat-link';
import { useToastLift } from '@/lib/toast-lift';

export interface InboxStateDto {
  accounts: InboxAccountDto[];
  folders: FolderDto[];
  counts: Record<string, number>;
  snippets: SnippetDto[];
  available: { whatsapp: boolean; gmail: boolean; outlook?: boolean };
}

const TABS: InboxView[] = ['inbox', 'whatsapp', 'email', 'groups', 'unread', 'favorites', 'vip'];
const UNDO: Partial<Record<ThreadAction['action'], ThreadAction['action']>> = {
  done: 'undone',
  undone: 'done',
  pin: 'unpin',
  unpin: 'pin',
  favorite: 'unfavorite',
  unfavorite: 'favorite',
  vip: 'unvip',
  unvip: 'vip',
  read: 'unread',
  unread: 'read',
  snooze: 'unsnooze',
  followUp: 'clearFollowUp',
  archive: 'unarchive',
  unarchive: 'archive',
};
/** Acciones que sacan el chat de la vista actual. */
const LEAVES: Partial<Record<InboxView, ThreadAction['action'][]>> = {
  inbox: ['done', 'snooze', 'archive'],
  whatsapp: ['done', 'snooze', 'archive'],
  email: ['done', 'snooze', 'archive'],
  groups: ['done', 'snooze', 'archive'],
  unread: ['done', 'snooze', 'read', 'archive'],
  reply: ['done', 'snooze', 'archive'],
  waiting: ['done', 'snooze', 'archive'],
  pinned: ['unpin', 'archive'],
  favorites: ['unfavorite', 'done', 'snooze', 'archive'],
  vip: ['unvip', 'done', 'snooze', 'archive'],
  calendar: ['done', 'snooze', 'archive'],
  newsletters: ['done', 'snooze', 'archive'],
  // Posponer archiva: en Archivados el chat pospuesto sigue ahí; sacarlo de Archivados cancela el pospuesto.
  archived: ['unarchive', 'undone'],
  snoozed: ['unsnooze', 'done', 'unarchive', 'undone'],
  done: ['undone', 'unarchive'],
  // "Sin carpeta": sumarlo a una carpeta también lo saca de la lista.
  nofolder: ['done', 'snooze', 'archive', 'addFolder'],
};

interface Toast {
  id: number;
  text: string;
  bad?: boolean;
  undo?: () => void;
}

const HIT_MARK_START = '\u0002';

/** Chats por página de la lista (se piden más al llegar al final). */
const PAGE = 60;
/** Tope de filas que se refrescan de una vez (lo que la API devuelve como máximo). */
const MAX_HEAD = 1000;
/** El número de WhatsApp elegido para la lista (localStorage); vacío = todos. */
const WA_NUMBER_KEY = 'zs:inbox:wa-number';

/** Últimos 4 dígitos del número, para distinguir los números en la lista (como Lines). */
function phoneTail(address: string): string {
  const d = address.replace(/\D/g, '');
  return d.length > 4 ? `···${d.slice(-4)}` : d;
}

interface ListPage {
  threads: ThreadDto[];
  next: string | null;
  /** Fijados que van adelante en la primera página (no cuentan para el tamaño de página). */
  pinned?: number;
}
/** Una lista ya vista (por vista o carpeta, y búsqueda): sus filas, el cursor para seguir y dónde quedó el scroll. */
interface CachedList extends ListPage {
  top: number;
}
type Detail = WaThreadDetail & { focus?: string; cursor?: string | null };

/**
 * Texto de un resultado con lo encontrado resaltado (marcas \u0002…\u0003 del servidor; nunca HTML). De WhatsApp, sin
 * los *asteriscos* del formato, como la fila.
 */
function Highlighted({ text, wa }: { text: string; wa: boolean }) {
  const parts = wa ? snippetParts(text) : text.split(/(\u0002[^\u0003]*\u0003)/).map((p) => (p.startsWith('\u0002') ? { text: p.slice(1, -1), hit: true } : { text: p, hit: false }));
  return (
    <>
      {parts.map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
    </>
  );
}

function viewHref(v: InboxView): string {
  return v === 'inbox' ? '/app/inbox' : `/app/inbox/v/${v}`;
}

/**
 * Inbox: la lista a la izquierda (como WhatsApp Web) y la conversación a la
 * derecha, manejable entera con el teclado (atajos de Superhuman). En
 * pantallas chicas se ve una cosa a la vez.
 */
export default function InboxApp(props: {
  /** Foto de la cuenta: va en los audios propios, como WhatsApp. */
  meImage?: string;
  /** Id de la persona (el real): lo escrito sin red es suyo y solo sale con su sesión. */
  me?: string;
  view: InboxView;
  folder: FolderDto | null;
  initialThreads: ThreadDto[];
  /** El resumen del día de la bandeja, armado con la página (null fuera de la bandeja). */
  initialBrief?: BriefPayload | null;
  /** La persona prendió la tarjeta "Hoy" (Ajustes › Avisos › Resumen del día › Avanzado). Apagada, no se pide. */
  briefEnabled?: boolean;
  /** Cursor de la página que sigue a initialThreads (null si no hay más). */
  initialNext?: string | null;
  /** Cuántos de initialThreads son los fijados de adelante. */
  initialPinned?: number;
  initialState: InboxStateDto;
  initialOpenId: string | null;
  /** Mensaje al que ir al abrir (desde Cmd+K). */
  initialFocusId?: string | null;
  composeOnLoad: boolean;
  /** Fila "Agentes" de Fleet arriba de la bandeja (si la persona prendió el espejo en Fleet). */
  agentsRow?: AgentsRowProps | null;
}) {
  const t = useTranslations('inbox');
  const tc = useTranslations('waCommon');
  const [historyOpen, setHistoryOpen] = useState(false);
  const w = useTranslations('inboxWa');
  const gw = useTranslations('groups.wa');
  const { style: chatStyle } = useChatStyle();
  // Pellizcar en el trackpad agranda solo los mensajes, no la app entera.
  useConversationZoom();
  const locale = useLocale();
  // La hora de "vencido desde" va en la zona del navegador: recién después de hidratar.
  const mounted = useMounted();
  const [state, setState] = useState(props.initialState);
  // La vista o carpeta sale de la URL. Cambiarla (pestañas, sidebar, atrás y adelante) solo cambia la lista:
  // la pantalla, el chat abierto y lo escrito en el composer quedan como están (ver ./nav.ts).
  const pathname = usePathname();
  const router = useRouter();
  const route = useMemo(() => parseInboxPath(pathname), [pathname]);
  const view = route ? route.view : props.view;
  const tl = useTranslations('inboxWa.chatLock');
  // "Chats bloqueados" (como WhatsApp): la vista que pide el PIN de la persona (lib/chat-lock.ts).
  // Entrar y salir de la carpeta cambia la lista acá mismo, como las otras vistas (pushUrl, sin ir al servidor): con
  // router.push, después de un pushState de la bandeja, a veces la navegación no llegaba y la carpeta no se abría.
  const goView = (v: InboxView) => pushUrl(inboxUrl({ view: v, folderId: null }, new URLSearchParams(window.location.search).get('t')));
  const chatLock = useChatLock('inbox', {
    onOpen: () => goView('locked'),
    onReset: () => {
      if (view === 'locked') goView('inbox');
    },
  });
  const folderId = route ? route.folderId : (props.folder?.id ?? null);
  const folder = useMemo(
    () => (folderId ? (state.folders.find((f) => f.id === folderId) ?? (props.folder?.id === folderId ? props.folder : null)) : null),
    [folderId, state.folders, props.folder],
  );
  const [threads, setThreads] = useState(props.initialThreads);
  const [cursor, setCursor] = useState(0);
  const [openId, setOpenId] = useState<string | null>(props.initialOpenId);
  // Mensaje al que ir cuando se abre el chat (resultado de búsqueda).
  const focusRef = useRef<{ threadId: string; messageId: string } | null>(props.initialOpenId && props.initialFocusId ? { threadId: props.initialOpenId, messageId: props.initialFocusId } : null);
  const [msgHits, setMsgHits] = useState<MessageHit[]>([]);
  const [msgMore, setMsgMore] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const detailRef = useRef<Detail | null>(null);
  detailRef.current = detail;
  const [detailErr, setDetailErr] = useState('');
  const [listErr, setListErr] = useState(false);
  const [q, setQ] = useState('');
  // Buscar por tipo (components/groups/wa/SearchKinds.tsx), lo mismo que en Lines: la búsqueda de mensajes con has:.
  const [searchKind, setSearchKind] = useState<SearchKind | null>(null);
  const kindFocus = useSearchKindFocus();
  const loadKind = useCallback<KindLoader>(async (kind, text, before) => {
    const sp = new URLSearchParams({ q: inboxKindQuery(kind, text), limit: String(SEARCH_KIND_PAGE) });
    if (before) sp.set('before', before);
    const r = await api<{ messages: MessageHit[]; more: boolean }>(`/api/inbox/search?${sp}`);
    if (!r.ok) return null;
    const media = kind === 'photos' || kind === 'videos';
    return {
      more: r.data.more,
      items: r.data.messages.map((h) => {
        const body = plainSnippet(h.snippet);
        return {
          id: h.id,
          chatId: h.threadId,
          chatName: h.threadTitle,
          group: h.kind === 'group',
          fromMe: h.fromMe,
          senderName: h.kind === 'group' && !h.fromMe ? h.senderName : '',
          body: body === h.mediaName ? '' : body,
          name: h.mediaName,
          // Las fotos y videos de WhatsApp se sirven por /api/inbox/media (como en la pestaña Archivos del chat).
          url: media && h.channel === 'whatsapp' ? `/api/inbox/media/${h.id}` : '',
          video: kind === 'videos',
          ...(kind === 'links' ? { links: linksIn(body) } : {}),
          sentAt: h.sentAt,
        };
      }),
    };
  }, []);
  // En el teléfono no hay tecla "/": el campo dice solo "Buscar".
  const touch = useMediaQuery(TOUCH_QUERY);
  // Resumen del día (lib/daily-brief.ts): se pide una vez; la tarjeta va donde esté la lista.
  const brief = useDailyBrief('/api/inbox/brief', props.initialBrief, props.briefEnabled ?? false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [when, setWhen] = useState<{ kind: WhenKind; ids: string[]; text?: string } | null>(null);
  const [moveIds, setMoveIds] = useState<string[] | null>(null);
  // "Vaciar chat" de WhatsApp (lib/inbox/clear.ts): el chat que se pregunta.
  const [clearing, setClearing] = useState<{ id: string; name: string } | null>(null);
  const [clearBusy, setClearBusy] = useState(false);
  const [plan, setPlan] = useState<ScheduleTarget | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  // "Más" abierto desde una fila (deslizar o toque largo): actúa sobre ese chat y no sobre el abierto.
  const [moreFor, setMoreFor] = useState<string | null>(null);
  const [moreConfirm, setMoreConfirm] = useState(false);
  const moreActionRef = useRef<(a: MoreAction) => Promise<void>>(async () => {});
  const [infoOpen, setInfoOpen] = useState(false);
  // "Info del contacto" desde el menú de una fila: el chat se abre con el panel a la vista.
  const infoFor = useRef<string | null>(null);
  // Otro chat: el panel de info se cierra (como en WhatsApp Web), salvo que se haya pedido.
  useEffect(() => {
    setInfoOpen(!!openId && infoFor.current === openId);
    infoFor.current = null;
  }, [openId]);
  const [compose, setCompose] = useState<false | 'any' | 'gmail'>(false);
  // Reenviar un correo del hilo abierto (el mismo diálogo de Mensaje nuevo, en modo reenviar).
  const [forwardOf, setForwardOf] = useState<ForwardTarget | null>(null);
  // "Administrar suscripciones" (vista Boletines): components/inbox/SubscriptionsDialog.tsx.
  const [subsOpen, setSubsOpen] = useState(false);
  // Llegar a cero (components/inbox/ZeroDialog.tsx): Hecho a lo viejo de la vista o carpeta abierta.
  const [zeroOpen, setZeroOpen] = useState(false);
  // "Chat nuevo" de WhatsApp (el panel de WhatsApp Web, el mismo de Lines).
  const [newChat, setNewChat] = useState(false);
  // Ctrl+Alt+Shift+N (grupo nuevo de WhatsApp Web): el mismo panel, abierto en "Agregar participantes".
  const [newGroup, setNewGroup] = useState(false);
  // Respuesta en privado pendiente: el chat 1:1 que se abre la toma (una vez) y responde al mensaje del grupo.
  const [privateReply, setPrivateReply] = useState<{ threadId: string; message: MessageDto; chat: { id: string; title: string } } | null>(null);
  const accountsRef = useRef(props.initialState.accounts);
  accountsRef.current = state.accounts;
  /** "Nuevo" (lateral, botón de la lista, C): con WhatsApp vinculado, el panel de chat nuevo; si no, el mensaje nuevo (correo). */
  const startNew = useCallback(() => {
    setNewGroup(false);
    if (accountsRef.current.some((a) => a.kind === 'whatsapp')) setNewChat(true);
    else setCompose('any');
  }, []);
  // ?new=1 (el "Nuevo" del lateral desde otra página): abre y saca el parámetro de la barra de direcciones.
  useEffect(() => {
    if (!props.composeOnLoad) return;
    startNew();
    const url = new URL(window.location.href);
    if (url.searchParams.get('new') !== '1') return;
    url.searchParams.delete('new');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, [props.composeOnLoad, startNew]);
  // Con la bandeja montada, el "Nuevo" del lateral (un link a /app/inbox?new=1) abre acá mismo, sin navegar.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || (link.target && link.target !== '_self')) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.searchParams.get('new') !== '1') return;
      if (!/^(\/[a-z]{2})?\/app\/inbox\/?$/.test(url.pathname)) return;
      e.preventDefault();
      startNew();
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [startNew]);
  const [help, setHelp] = useState(false);
  // Vincular WhatsApp con QR desde la bandeja vacía, sin pasar por Ajustes.
  const [qrOpen, setQrOpen] = useState(false);
  const [folderEdit, setFolderEdit] = useState<FolderDto | 'new' | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  // En el teléfono, los avisos se paran arriba de la caja de escribir del chat abierto (no la tapan).
  const toastLift = useToastLift<HTMLDivElement>(toasts, toasts.length > 0);
  const lastUndo = useRef<(() => void) | null>(null);
  const seq = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const composer = useRef<ComposerHandle>(null);
  const gPending = useRef(0);

  // Las pestañas de filtro se deslizan de costado: el borde con más para ver se esfuma.
  const tabsEdges = useScrollEdges<HTMLElement>();
  const errText = useCallback((code?: string) => (code && t.has(`errors.${code}`) ? t(`errors.${code}`) : code && w.has(`errors.${code}`) ? w(`errors.${code}`) : t('errors.generic')), [t, w]);
  const toast = useCallback((text: string, opts: { bad?: boolean; undo?: () => void } = {}) => {
    const id = ++seq.current;
    setToasts((x) => [...x.slice(-2), { id, text, ...opts }]);
    if (opts.undo) lastUndo.current = opts.undo;
    window.setTimeout(() => setToasts((x) => x.filter((i) => i.id !== id)), opts.undo ? 6000 : 4000);
  }, []);

  // Con más de un número de WhatsApp, la lista es de todos o de uno (como la línea elegida en Lines). Se recuerda en
  // este navegador; un número que ya no está vuelve a "Todos".
  const waNumbers = useMemo(() => state.accounts.filter((a) => a.kind === 'whatsapp' && (a.address || a.status === 'connected')), [state.accounts]);
  const [waPick, setWaPick] = useState('');
  useEffect(() => {
    try {
      setWaPick(window.localStorage.getItem(WA_NUMBER_KEY) ?? '');
    } catch {
      /* sin almacenamiento: todos */
    }
  }, []);
  const waNumber = waNumbers.length > 1 && waNumbers.some((a) => a.id === waPick) ? waPick : '';
  // En "Todos", cada chat de WhatsApp dice de qué número es (los últimos dígitos).
  const waTail = useMemo(() => new Map(waNumbers.map((a) => [a.id, a.address ? phoneTail(a.address) : waNumberLabel(a)])), [waNumbers]);
  // Las carpetas de un correo se ven en su fila, como las etiquetas de Gmail (también las que puso la IA).
  const folderById = useMemo(() => new Map(state.folders.map((f) => [f.id, f])), [state.folders]);
  const pickWaNumber = useCallback((v: string) => {
    const id = v === 'all' ? '' : v;
    setWaPick(id);
    try {
      if (id) window.localStorage.setItem(WA_NUMBER_KEY, id);
      else window.localStorage.removeItem(WA_NUMBER_KEY);
    } catch {
      /* sin almacenamiento */
    }
  }, []);

  // ---- La lista: una entrada de caché por vista o carpeta (y búsqueda), páginas con cursor y pedidos que se cortan.
  const listKey = `${folderId ? `f:${folderId}` : `v:${view}`}|${q.trim()}${waNumber ? `|n:${waNumber}` : ''}`;
  const listBase = useMemo(() => {
    const p = new URLSearchParams();
    if (folderId) p.set('folder', folderId);
    else p.set('view', view);
    if (q.trim()) p.set('q', q.trim());
    if (waNumber) p.set('account', waNumber);
    return `/api/inbox/threads?${p.toString()}`;
  }, [folderId, view, q, waNumber]);
  const [next, setNext] = useState<string | null>(props.initialNext ?? null);
  // De qué lista son las filas en pantalla: al cambiar de carpeta quedan las anteriores (atenuadas) hasta que llegan las nuevas.
  const [shownKey, setShownKey] = useState(listKey);
  const [loadingMore, setLoadingMore] = useState(false);
  const listCache = useRef(new ListCache<CachedList>(30)).current;
  const live = useRef({ want: listKey, base: listBase, shown: listKey, threads: props.initialThreads, next: props.initialNext ?? null, pinned: props.initialPinned ?? 0, etag: '', etagUrl: '', more: false });
  const listAbort = useRef<AbortController | null>(null);
  /** La lista que se está pidiendo ahora (su URL) y si llegó otro aviso mientras tanto. */
  const listInflight = useRef<string | null>(null);
  const listAgain = useRef(false);
  const moreAbort = useRef<AbortController | null>(null);
  const moreRef = useRef<HTMLLIElement>(null);
  const switching = shownKey !== listKey;
  /** Chats recién sacados de la lista: una relectura vieja no los vuelve a poner (lib/leaving-rows.ts). */
  const leaving = useRef(new LeavingRows()).current;

  const showList = useCallback((key: string, page: ListPage) => {
    const L = live.current;
    L.shown = key;
    L.threads = page.threads;
    L.next = page.next;
    if (page.pinned !== undefined) L.pinned = page.pinned;
    setThreads(page.threads);
    setNext(page.next);
    setShownKey(key);
  }, []);

  /**
   * Trae el principio de la lista `key`. Si es la que está en pantalla, refresca lo ya cargado (con ETag: sin
   * cambios no toca nada); si es otra, la pone en pantalla cuando llega. Un pedido anterior en curso se corta.
   */
  const fetchHead = useCallback(
    async (key: string, base: string) => {
      const L = live.current;
      const size = L.shown === key ? Math.min(Math.max(L.threads.length - L.pinned, PAGE), MAX_HEAD) : PAGE;
      const url = `${base}&cursor=&limit=${size}`;
      // Una relectura de la misma lista que ya se está pidiendo espera a esa: si cada aviso en vivo o cada consulta
      // periódica cortara la anterior, con un servidor lento la lista no llegaría nunca. Otra lista sí corta la anterior.
      if (listInflight.current === url) {
        listAgain.current = true;
        return;
      }
      listAbort.current?.abort();
      const ctrl = new AbortController();
      listAbort.current = ctrl;
      listInflight.current = url;
      const started = Date.now();
      const r = await fetchIfChanged<ListPage>(url, L.etagUrl === url ? L.etag : null, ctrl.signal);
      if (listAbort.current === ctrl) {
        listInflight.current = null;
        // Llegó otro aviso mientras tanto: se lee una vez más (puede haber cambiado algo después de esta lectura).
        if (listAgain.current) {
          listAgain.current = false;
          queueMicrotask(() => void reloadRef.current());
        }
      }
      if (r.state === 'aborted' || live.current.want !== key) return;
      if (r.state === 'error') {
        // No llegó la lista pedida: no quedan a la vista las filas de la anterior (se ve el error con "Reintentar").
        if (L.shown !== key) showList(key, { threads: [], next: null, pinned: 0 });
        setListErr(true);
        return;
      }
      setListErr(false);
      const away = leaving.hiddenFor(key, started);
      if (r.state === 'same') return;
      L.etag = r.etag;
      L.etagUrl = url;
      const got = away.size ? r.data.threads.filter((t) => !away.has(t.id)) : r.data.threads;
      const prev = L.shown === key ? L.threads : [];
      // Si hay más filas cargadas que las que cubre esta respuesta (se bajó más mientras llegaba, o pasan el tope),
      // las del fondo quedan como estaban y el cursor sigue siendo el de ellas.
      const ids = new Set(r.data.threads.map((t) => t.id));
      const covered = size + (r.data.pinned ?? 0);
      const tail = r.data.next !== null && prev.length > covered ? prev.slice(covered).filter((t) => !ids.has(t.id) && !away.has(t.id)) : [];
      showList(key, { threads: reuseRows(prev, tail.length ? [...got, ...tail] : got), next: tail.length ? L.next : r.data.next, pinned: r.data.pinned ?? 0 });
    },
    [showList, leaving],
  );

  const reloadList = useCallback(() => fetchHead(live.current.want, live.current.base), [fetchHead]);
  const reloadRef = useRef(reloadList);
  reloadRef.current = reloadList;

  /** La página que sigue (al llegar al final de la lista). */
  const loadMore = useCallback(async () => {
    const L = live.current;
    if (!L.next || L.more || L.shown !== L.want) return;
    L.more = true;
    setLoadingMore(true);
    const key = L.shown;
    const ctrl = new AbortController();
    moreAbort.current = ctrl;
    const r = await fetchIfChanged<ListPage>(`${L.base}&cursor=${encodeURIComponent(L.next)}&limit=${PAGE}`, null, ctrl.signal);
    L.more = false;
    setLoadingMore(false);
    if (r.state !== 'fresh' || live.current.shown !== key || live.current.want !== key) return;
    const have = new Set(L.threads.map((t) => t.id));
    showList(key, { threads: [...L.threads, ...r.data.threads.filter((t) => !have.has(t.id))], next: r.data.next });
  }, [showList]);

  // Las filas en pantalla quedan en la caché de su lista (también lo que cambian las acciones).
  useEffect(() => {
    const L = live.current;
    L.threads = threads;
    listCache.set(L.shown, { threads, next: L.next, pinned: L.pinned, top: listCache.get(L.shown)?.top ?? 0 });
  }, [threads, next, shownKey, listCache]);

  // Otra vista, carpeta o búsqueda: si ya se vio, aparece al instante (con su scroll) y se revalida; si no,
  // quedan las filas anteriores atenuadas hasta que llega la nueva. Lo pedido para la lista anterior se corta.
  useEffect(() => {
    const L = live.current;
    if (L.want === listKey) return;
    const left = listCache.get(L.shown);
    if (left) left.top = listRef.current?.scrollTop ?? 0;
    L.want = listKey;
    L.base = listBase;
    moreAbort.current?.abort();
    setSelected(new Set());
    setCursor(0);
    const hit = listCache.get(listKey);
    if (hit) {
      showList(listKey, hit);
      requestAnimationFrame(() => {
        if (listRef.current && live.current.shown === listKey) listRef.current.scrollTop = hit.top;
      });
    }
    void fetchHead(listKey, listBase).then(() => {
      if (!hit && live.current.shown === listKey && listRef.current) listRef.current.scrollTop = 0;
    });
  }, [listKey, listBase, listCache, fetchHead, showList]);

  // Al llegar al final de la lista se pide la página que sigue (toda la historia, de a una página).
  const nearEnd = useCallback(() => void loadMore(), [loadMore]);
  useNearEnd(moreRef, !!next && !switching, nearEnd, threads.length);

  /** Va a otra vista o carpeta sin recargar la pantalla: el chat abierto sigue abierto. */
  const openRef = useRef(openId);
  openRef.current = openId;
  const go = useCallback((to: InboxRoute) => pushUrl(inboxUrl(to, openRef.current)), []);
  // Los links a una vista o carpeta (pestañas, carpetas del sidebar, "Archivados") cambian la lista acá mismo.
  // Un link con parámetros (?new=1, ?t=<chat>) pide otra cosa: navega como siempre.
  useShallowLinks((url) => {
    const to = url.search ? null : parseInboxPath(url.pathname);
    return to ? inboxUrl(to, openRef.current) : null;
  });
  // Otra vista o carpeta: la búsqueda se limpia (como al entrar).
  const routeKey = `${view}:${folderId ?? ''}`;
  const lastRoute = useRef(routeKey);
  const closeRef = useRef<() => void>(() => {});
  // Teléfono (un panel por vez), como WhatsApp: "atrás" cierra el panel de info y después el chat, sin salir de la
  // bandeja.
  const singlePane = useMediaQuery('(max-width: 1023px)');
  useBackLayer(!!openId && singlePane, () => closeRef.current());
  useBackLayer(infoOpen && !!openId && singlePane, () => setInfoOpen(false));
  // Al volver a la entrada de antes de abrir el chat, esa entrada todavía dice ?t=: sin chat abierto, se saca.
  const openIdRef = useRef(openId);
  openIdRef.current = openId;
  useEffect(() => {
    const onPop = () => {
      if (openIdRef.current) return;
      const url = new URL(window.location.href);
      if (!url.searchParams.has('t')) return;
      url.searchParams.delete('t');
      window.history.replaceState(window.history.state, '', url.toString());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    if (lastRoute.current === routeKey) return;
    lastRoute.current = routeKey;
    setQ('');
    // Pantalla chica (un panel por vez): con un chat abierto la lista no se ve, y elegir otra vista o carpeta es
    // ir a esa lista. En pantallas anchas el chat sigue abierto al lado.
    const pane = document.querySelector<HTMLElement>('.ib-list-pane');
    if (pane && window.getComputedStyle(pane).display === 'none') closeRef.current();
  }, [routeKey]);
  // La carpeta de la URL ya no existe (se borró): a la bandeja.
  useEffect(() => {
    if (folderId && !folder && state.folders !== props.initialState.folders) go({ view: 'inbox', folderId: null });
  }, [folderId, folder, state.folders, props.initialState.folders, go]);

  const stateEtag = useRef('');
  const reloadState = useCallback(async () => {
    const r = await fetchIfChanged<InboxStateDto>('/api/inbox/state', stateEtag.current);
    if (r.state !== 'fresh') return;
    stateEtag.current = r.etag;
    setState(r.data);
  }, []);

  // Chats ya abiertos: al volver a uno se ve al instante con lo último que se tenía, y se pone al día.
  const detailCache = useRef(new ListCache<Detail>(20)).current;
  const detailEtag = useRef({ id: '', etag: '' });
  // Cuántos mensajes había sin leer al abrir el chat abierto (la pestaña AI: "desde la última lectura").
  // `mark`: dónde va el separador "N mensajes sin leer" de la conversación (lib/wa-unread-mark.ts).
  const [unreadAtOpen, setUnreadAtOpen] = useState<{ id: string; n: number; from?: string; mark?: UnreadMark | null } | null>(null);
  // El chat cuya conversación ya llegó del servidor al abrirlo (lo guardado que se ve antes puede estar atrasado).
  const [freshId, setFreshId] = useState('');
  const loadDetail = useCallback(async (id: string, quiet = false) => {
    if (!quiet) setDetailErr('');
    const focus = !quiet && focusRef.current?.threadId === id ? focusRef.current.messageId : '';
    if (focus) focusRef.current = null;
    // Lo que se consulta cada pocos segundos va con ETag: sin cambios no se vuelve a dibujar la conversación.
    const etag = quiet && detailEtag.current.id === id ? detailEtag.current.etag : null;
    // Al abrir: el pedido que salió al apretar la fila (components/inbox/thread-prefetch.ts), si llegó bien; si no, uno nuevo.
    const early = !focus && !etag ? takePrefetched<Detail>(id) : null;
    const ahead = early ? await early : null;
    const r = ahead?.state === 'fresh' ? ahead : await fetchIfChanged<Detail>(`${threadUrl(id)}${focus ? `?around=${encodeURIComponent(focus)}` : ''}`, etag);
    // Se abrió otro chat mientras llegaba la respuesta: no es para este.
    if (openRef.current !== id || r.state === 'aborted') return;
    if (r.state === 'error') {
      if (!quiet) setDetailErr(r.code);
      return;
    }
    // Volvió a responder (también una relectura callada, con o sin cambios): el aviso de error de antes se va.
    setDetailErr('');
    setFreshId(id);
    if (r.state === 'same') return;
    const data = r.data;
    if (focus) {
      detailEtag.current = { id: '', etag: '' };
      setDetail({ ...data, focus, extended: true });
      return;
    }
    detailEtag.current = { id, etag: r.etag };
    setDetail((d) => {
      // Abierto en un mensaje (link, búsqueda): otra lectura del mismo chat que llega después (la de siempre al abrirlo,
      // la de cada pocos segundos) no se lleva la marca ni la página de alrededor del mensaje.
      const focused = d && d.thread.id === id && d.focus ? d.focus : undefined;
      // Con mensajes anteriores ya cargados: quedan los de antes de esta página y lo reciente se actualiza
      // (reacciones, tildes, borrados). Si no, la página nueva tal cual. Lo que se está mandando sigue a la vista.
      // También cuando la página nueva arranca después de lo que se ve (llegó uno nuevo a un chat largo): el más viejo
      // a la vista no se va de abajo de quien lo está leyendo (abrir en el primer sin leer deja la lectura arriba).
      // Solo si hay anteriores en el servidor (data.more): si la página trae todo, lo que falta se borró ("borrar para mí").
      const shifted = !!d && !!data.more && d.messages.length > 0 && data.messages.length > 0 && d.messages[0].sentAt < data.messages[0].sentAt;
      if (!((quiet || focused) && d && d.thread.id === id && (d.extended || shifted))) return keepPending(d, data);
      const first = data.messages[0]?.sentAt;
      const older = first ? d.messages.filter((m) => m.sentAt < first && !isTempId(m.id)) : d.messages.filter((m) => !isTempId(m.id));
      const merged = keepPending(d, { ...data, messages: [...older, ...data.messages], more: d.more, cursor: d.cursor, extended: true });
      return focused && merged ? { ...merged, focus: focused } : merged;
    });
  }, []);
  // El texto que se acaba de mandar aparece ya en la conversación, y lo que vuelve del servidor al terminar un envío
  // entra SOLO en la conversación de ese chat (components/inbox/wa/pending.ts): si ya hay otro abierto, va a la copia
  // guardada del suyo y lo que está a la vista no se toca.
  // Mandar desde un chat archivado lo desarchiva, como WhatsApp (el servidor lo hace al guardar el mensaje): sale de
  // Archivados ya, el contador baja y la conversación sigue abierta. En Archivados, cuando el envío terminó, un aviso
  // con Deshacer (antes, el envío que llega después lo volvería a desarchivar).
  const unarchivedBySend = useRef(new Map<string, { back: ThreadAction; notice: boolean }>());
  const inArchivedView = (view === 'archived' || view === 'done') && !q && !folder;
  const unarchiveOnSend = useCallback(
    (threadId: string) => {
      if (unarchivedBySend.current.has(threadId)) return;
      const was = live.current.threads.find((x) => x.id === threadId) ?? (detailRef.current?.thread.id === threadId ? detailRef.current.thread : null);
      if (!was || was.channel !== 'whatsapp' || !(was.archived || was.done) || was.keepArchived) return;
      unarchivedBySend.current.set(threadId, { back: { action: was.archived ? 'archive' : 'done' }, notice: inArchivedView });
      setThreads((xs) => (inArchivedView ? xs.filter((x) => x.id !== threadId) : xs.map((x) => (x.id === threadId ? { ...x, archived: false, done: false } : x))));
      setDetail((d) => (d && d.thread.id === threadId ? { ...d, thread: { ...d.thread, archived: false, done: false } } : d));
      setState((st) => ({ ...st, counts: { ...st.counts, archived: Math.max(0, (st.counts.archived ?? 0) - 1) } }));
    },
    [inArchivedView],
  );
  /** El envío terminó: el contador se confirma con el servidor y, si se mandó desde Archivados, el aviso con Deshacer. */
  const settleUnarchive = useCallback(
    (threadId: string, sent: boolean) => {
      const done = unarchivedBySend.current.get(threadId);
      if (!done) return;
      unarchivedBySend.current.delete(threadId);
      stateEtag.current = '';
      void reloadState();
      // No salió: el chat sigue archivado y vuelve a su lista.
      if (!sent) return void reloadList();
      if (!done.notice) return;
      toast(t('toast.unarchive', { n: 1 }), {
        undo: () =>
          void api('/api/inbox/threads', { method: 'POST', json: { ids: [threadId], ...done.back } }).then(() => {
            void reloadList();
            void reloadState();
            if (openRef.current === threadId) void loadDetail(threadId, true);
            notifyInboxChanged();
          }),
      });
    },
    [toast, t], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(
    () =>
      pendingSends.subscribe((e) => {
        const kept = detailCache.get(e.threadId);
        if (kept) detailCache.set(e.threadId, applyPending(kept, e) ?? kept);
        setDetail((d) => applyPending(d, e));
        if (e.type !== 'drop') unarchiveOnSend(e.threadId);
        if (e.type === 'sent') void reloadList();
        if (e.type !== 'add') settleUnarchive(e.threadId, e.type === 'sent');
      }),
    [detailCache, reloadList, unarchiveOnSend, settleUnarchive],
  );
  // Lo escrito sin red (en esta pestaña o en otra, también antes de recargar) sale solo al volver la conexión.
  useEffect(() => {
    if (!props.me) return;
    unsentInbox.setOwner(props.me);
    // La conversación pudo cargarse antes de saber quién es la persona: sus burbujas en cola aparecen ahora.
    showQueued();
    // Archivos mandados sin red antes de recargar: la burbuja vuelve a mostrar la foto desde lo guardado.
    void restoreInboxPreviews();
    inboxOutbox.start();
  }, [props.me]);
  /**
   * Lo que devuelve un envío (texto con respuesta, archivo, nota de voz, email): la página de mensajes de SU chat. El
   * envío pudo haber empezado con ese chat abierto y terminar con otro a la vista, así que va con su id.
   */
  const sentTo = (threadId: string) => (messages: MessageDto[]) => pendingSends.emit({ type: 'sent', threadId, messages });
  /**
   * Recordatorio automático (lib/inbox/auto-remind.ts): el correo que salió pedía respuesta y el hilo quedó con
   * "Recordame si no contesta". Se avisa con Deshacer, que lo saca; el hilo abierto muestra la etiqueta enseguida.
   */
  const autoReminderToast = (threadId: string, at: string) => {
    if (openIdRef.current === threadId) void loadDetail(threadId, true);
    void reloadList();
    toast(t('toast.autoReminder', { when: longWhen(at, locale) }), { undo: () => void runAction([threadId], { action: 'clearFollowUp' }, { silent: true }) });
  };
  // Mandar un mensaje desde un chat encontrado con la búsqueda vuelve a la bandeja (como WhatsApp).
  useOnChatSent(() => setQ(''));
  // "Escribiendo…" no queda pegado si la otra persona deja de escribir sin más avisos.
  const typing = detail?.thread.presence === 'typing' || detail?.thread.presence === 'recording';
  useExpiry(typing, detail?.thread, PRESENCE_EXPIRY_MS, () =>
    setDetail((d) => (d && (d.thread.presence === 'typing' || d.thread.presence === 'recording') ? { ...d, thread: { ...d.thread, presence: '' } } : d)),
  );
  // Velocidad (lib/speed/client.ts): la lista a la vista en la primera carga (llega armada del servidor), y del toque
  // en un chat a su conversación a la vista (la guardada o la del servidor, lo que llegue primero).
  useEffect(() => speedSinceLoad('inbox.rum.list'), []);
  // Los paneles y cuadros que no hacen falta para pintar (./lazy-parts.tsx), cuando el navegador queda libre.
  useEffect(() => {
    preloadInboxParts();
    preloadChatDialogs();
  }, []);
  const shownThreadId = detail?.thread.id ?? '';
  useEffect(() => {
    if (shownThreadId && shownThreadId === openId) speedSinceInput('inbox.rum.open');
  }, [shownThreadId, openId]);
  useEffect(() => {
    if (!detail) return;
    const { focus: _focus, ...rest } = detail;
    detailCache.set(detail.thread.id, rest);
  }, [detail, detailCache]);

  /** Los mensajes anteriores a los que hay (al subir en la conversación), con el cursor de la página más vieja. */
  const loadOlder = useCallback(async (): Promise<number> => {
    const d = detailRef.current;
    const first = d?.messages[0];
    if (!d || !first) return 0;
    const id = d.thread.id;
    const r = await api<{ messages: MessageDto[]; more: boolean; cursor?: string | null }>(`/api/inbox/threads/${id}/messages?before=${encodeURIComponent(d.cursor ?? first.sentAt)}`);
    if (!r.ok) return 0;
    const have = new Set(d.messages.map((m) => m.id));
    const fresh = r.data.messages.filter((m) => !have.has(m.id)).length;
    setDetail((cur) => {
      if (!cur || cur.thread.id !== id) return cur;
      const seen = new Set(cur.messages.map((m) => m.id));
      return { ...cur, messages: [...r.data.messages.filter((m) => !seen.has(m.id)), ...cur.messages], more: r.data.more, cursor: r.data.cursor ?? null, extended: true };
    });
    // Cuántos sumó: "Cargar mensajes anteriores" lo usa para saber si el teléfono ya mandó algo.
    return fresh;
  }, []);

  /** Mensajes que coinciden con la búsqueda (texto completo y filtros). */
  const searchMsgs = useCallback(
    async (more = false) => {
      const term = q.trim();
      if (!term) {
        setMsgHits([]);
        setMsgMore(false);
        return;
      }
      const last = more ? msgHits[msgHits.length - 1]?.sentAt : undefined;
      const r = await api<{ messages: MessageHit[]; more: boolean }>(`/api/inbox/search?q=${encodeURIComponent(term)}${last ? `&before=${encodeURIComponent(last)}` : ''}`);
      if (!r.ok) return;
      setMsgHits((h) => (more ? [...h, ...r.data.messages] : r.data.messages));
      setMsgMore(r.data.more);
    },
    [q, msgHits],
  );

  const openHit = (h: Pick<MessageHit, 'threadId' | 'id'>) => {
    focusRef.current = { threadId: h.threadId, messageId: h.id };
    if (openId === h.threadId) void loadDetail(h.threadId);
    else {
      const idx = threads.findIndex((x) => x.id === h.threadId);
      if (idx >= 0) setCursor(idx);
      setOpenId(h.threadId);
    }
  };

  // Búsqueda: los mensajes que coinciden (la lista de chats la pide el cambio de `listKey`).
  useEffect(() => {
    if (!q.trim() && msgHits.length === 0) return;
    void searchMsgs();
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  // Abrir un chat: lo trae, lo marca leído (y "volvió" visto) y deja la URL compartible.
  useEffect(() => {
    if (!openId) {
      setDetail(null);
      return;
    }
    // Ya se abrió antes: se ve al instante y se pone al día sin esqueleto.
    const kept = focusRef.current?.threadId === openId ? undefined : detailCache.get(openId);
    // Sin burbujas de envíos que ya terminaron: nunca vuelve un "enviando" que nadie está mandando.
    const cached = kept ? withoutStale(kept) : undefined;
    if (cached) setDetail(cached);
    setFreshId('');
    void loadDetail(openId, !!cached);
    const url = new URL(window.location.href);
    url.searchParams.set('t', openId);
    window.history.replaceState(window.history.state, '', url.toString());
    const th = threads.find((x) => x.id === openId);
    // Lo que estaba sin leer al abrir (antes de marcarlo leído): la pestaña AI resume desde ahí.
    setUnreadAtOpen({ id: openId, n: th?.unread ?? 0 });
    if (th && (th.unread > 0 || th.woke)) {
      void api(`/api/inbox/threads/${openId}`, { method: 'PATCH', json: { action: 'seen' } }).then(() => {
        setThreads((xs) => xs.map((x) => (x.id === openId ? { ...x, unread: 0, woke: '', wokeAt: null } : x)));
        void reloadState();
      });
    }
  }, [openId]); // eslint-disable-line react-hooks/exhaustive-deps

  // El primer mensaje sin leer al abrir (una vez, con la primera página): la pestaña AI resume desde ahí aunque después
  // lleguen más.
  // Con lo que llegó del servidor (lo guardado puede no tener los nuevos). También el separador "N mensajes sin leer".
  useEffect(() => {
    if (!detail || !unreadAtOpen || unreadAtOpen.from !== undefined || unreadAtOpen.n <= 0 || detail.thread.id !== unreadAtOpen.id || freshId !== detail.thread.id) return;
    const incoming = detail.messages.filter((m) => !m.fromMe);
    const first = incoming.length >= unreadAtOpen.n ? incoming[incoming.length - unreadAtOpen.n] : null;
    // Abierto en un mensaje buscado (o fijado), la página es la de alrededor de ese: sin separador.
    const mark = detail.focus ? null : unreadMarkFor(detail.messages, unreadAtOpen.n, (m) => !m.fromMe && m.mediaType !== 'system');
    setUnreadAtOpen({ ...unreadAtOpen, from: first?.id ?? '', mark });
  }, [detail, unreadAtOpen, freshId]);

  // Al instante: un mensaje nuevo (también el que saca un chat de Archivados), archivar desde el teléfono, otra pestaña.
  // Una consulta por índice cada 3 s (lib/wa-live.ts) reemplaza releer la lista y el estado cada pocos segundos:
  // se releen solo cuando algo cambió.
  // Devuelve las cargas: el aviso espera a que terminen antes de pedir otras (nunca corta una en curso, a lo sumo una
  // por segundo; lib/wa-live-client.ts).
  const { live: liveOn } = useWaLive('inbox', () => Promise.all([reloadList(), reloadState()]));
  // El chat abierto no espera a que se junten los avisos de la lista: se relee apenas llega el suyo (un mensaje, las
  // tildes, una reacción, escribiendo…).
  useWaLiveChat(
    'inbox',
    openId,
    () => {
      const o = openRef.current;
      return o ? loadDetail(o, true) : undefined;
    },
    // El mismo chat en otras cuentas: un mensaje por cualquiera relee la conversación.
    detail?.thread.id === openId ? (detail?.thread.lines ?? []).map((l) => l.chatId) : [],
  );

  // La primera lista viene con la página: una relectura al arrancar pide los datos que faltan de los chats a la vista
  // (asunto de un grupo, foto), que llegan después por el aviso.
  const primed = useRef(false);
  useEffect(() => {
    if (!liveOn || primed.current) return;
    primed.current = true;
    void reloadList();
  }, [liveOn, reloadList]);

  // Red de seguridad (y lo que el aviso no cubre, como Gmail): cada 8 s si el aviso no anda, cada 2 min si anda;
  // y al volver a la pestaña.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== 'visible') return;
      void reloadList();
      void reloadState();
      if (openId) void loadDetail(openId, true);
    };
    const id = window.setInterval(tick, liveOn ? 120_000 : 8000);
    const onVis = () => tick();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener(INBOX_CHANGED, tick);
    // Un cambio confirmado en el asistente (carpetas desde un JSON): la lista se pone al día sin recargar.
    window.addEventListener(ASSISTANT_APPLIED_EVENT, tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener(INBOX_CHANGED, tick);
      window.removeEventListener(ASSISTANT_APPLIED_EVENT, tick);
    };
  }, [reloadList, reloadState, loadDetail, openId, liveOn]);

  // Chat de WhatsApp abierto: escribiendo…, tildes y reacciones llegan por el aviso (lib/wa-live-client.ts); con él
  // andando queda la relectura de cada 10 s como red de seguridad (sin cambios es un 304 que lee una fila); si no,
  // cada 3 s.
  const openIsWa = detail?.thread.channel === 'whatsapp' && detail.thread.id === openId;
  useEffect(() => {
    if (!openId || !openIsWa) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadDetail(openId, true);
    }, liveOn ? 10_000 : 3000);
    return () => window.clearInterval(id);
  }, [openId, openIsWa, loadDetail, liveOn]);

  useEffect(() => {
    if (cursor >= threads.length && threads.length) setCursor(threads.length - 1);
  }, [threads.length, cursor]);

  // El cursor siempre a la vista.
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${cursor}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  const current = threads[cursor] ?? null;
  const targetIds = useCallback((): string[] => {
    if (selected.size) return [...selected];
    if (openId) return [openId];
    return current ? [current.id] : [];
  }, [selected, openId, current]);

  const runAction = useCallback(
    async (ids: string[], action: ThreadAction, opts: { silent?: boolean } = {}): Promise<boolean> => {
      if (!ids.length) return false;
      // Lo que saca el chat de la vista se ve al instante, antes de que conteste el servidor (si falla, la lista se relee).
      const leaves = !q && (folder ? ['done', 'snooze', 'archive'] : (LEAVES[view] ?? [])).includes(action.action);
      if (action.action === 'snooze') {
        // Posponer archiva: Pospuestos y Archivados suben ya (el servidor confirma después).
        const fresh = threads.filter((x) => ids.includes(x.id));
        const newly = fresh.filter((x) => !x.snoozedUntil).length;
        const toArchive = fresh.filter((x) => !x.archived && !x.done).length;
        setState((st) => ({ ...st, counts: { ...st.counts, snoozed: (st.counts.snoozed ?? 0) + newly, archived: (st.counts.archived ?? 0) + toArchive } }));
      }
      if (leaves) {
        leaving.mark(ids, live.current.shown);
        const idx = threads.findIndex((x) => ids.includes(x.id));
        const rest = threads.filter((x) => !ids.includes(x.id));
        setThreads(rest);
        setSelected(new Set());
        if (openId && ids.includes(openId)) {
          const next = rest[Math.min(Math.max(idx, 0), rest.length - 1)];
          setOpenId(next ? next.id : null);
          if (!next) {
            const url = new URL(window.location.href);
            url.searchParams.delete('t');
            window.history.replaceState(window.history.state, '', url.toString());
          }
        }
        setCursor(Math.min(Math.max(idx, 0), Math.max(rest.length - 1, 0)));
      }
      // Lo que deja el chat en la lista (fijar, favorito, VIP, leído) también se ve al instante; la relectura confirma.
      const inPlace = !leaves && threads.some((x) => ids.includes(x.id) && optimisticThread(x, action));
      if (inPlace) setThreads((xs) => xs.map((x) => (ids.includes(x.id) ? (optimisticThread(x, action) ?? x) : x)));
      const r = await api('/api/inbox/threads', { method: 'POST', json: { ids, ...action } });
      if (leaves) leaving.settle(ids, r.ok);
      if (!r.ok) {
        toast(errText(r.data.error), { bad: true });
        if (leaves || inPlace || action.action === 'snooze') {
          void reloadList();
          void reloadState();
        }
        return false;
      }
      if (!leaves) void reloadList();
      if (openId && ids.includes(openId)) void loadDetail(openId, true);
      void reloadState();
      notifyInboxChanged();
      const inverse = UNDO[action.action];
      if (!opts.silent) {
        const undo = inverse || action.action === 'addFolder' ? () => {
          const back: ThreadAction = action.action === 'addFolder' ? { action: 'removeFolder', folderId: action.folderId } : ({ action: inverse } as ThreadAction);
          leaving.forget(ids);
          void api('/api/inbox/threads', { method: 'POST', json: { ids, ...back } }).then(() => {
            void reloadList();
            void reloadState();
            notifyInboxChanged();
          });
        } : undefined;
        toast(t(`toast.${action.action}`, { n: ids.length }), { undo });
      }
      return true;
    },
    [q, folder, view, threads, openId, toast, errText, t, reloadList, reloadState, loadDetail, leaving],
  );
  // Enviar y hecho en un chat de WhatsApp (⌘⌥Enter): se llama cuando el mensaje salió, que puede ser después (Deshacer
  // envío) y con otro chat abierto; va por la última versión de runAction. Sale de la bandeja, con Deshacer.
  const runActionRef = useRef(runAction);
  runActionRef.current = runAction;
  const sendDone = useCallback(
    (id: string) =>
      void runActionRef.current([id], { action: 'done' }, { silent: true }).then((ok) =>
        toast(t('toast.sentDone'), ok ? { undo: () => void runActionRef.current([id], { action: 'undone' }, { silent: true }) } : {}),
      ),
    [toast, t],
  );

  /**
   * "Marcar todo como leído" en No leídos (como el menú de la lista de WhatsApp Web, y lo mismo que en Lines): toda la
   * vista, no solo lo cargado, en tandas de 500 (app/api/inbox/threads). Deshacer los vuelve a dejar sin leer.
   */
  const markAllRead = useCallback(async () => {
    const base = listBase;
    const res = await markAllUnreadRead<ThreadDto>({
      fetchPage: async (cursor) => {
        const r = await api<{ threads: ThreadDto[]; next?: string | null }>(`${base}&cursor=${encodeURIComponent(cursor)}&limit=200`);
        return r.ok && Array.isArray(r.data.threads) ? { rows: r.data.threads, next: r.data.next ?? null } : null;
      },
      isUnread: (th) => th.unread > 0,
      mark: async (ids) => (await api('/api/inbox/threads', { method: 'POST', json: { ids, action: 'read' } })).ok,
      batch: 500,
    });
    const refresh = () => {
      void reloadList();
      void reloadState();
      notifyInboxChanged();
    };
    refresh();
    const ids = res.marked;
    if (res.error) return toast(w('markAllRead.error'), { bad: true });
    const undo = ids.length
      ? () => {
          void (async () => {
            for (const part of inBatches(ids, 500)) await api('/api/inbox/threads', { method: 'POST', json: { ids: part, action: 'unread' } });
            refresh();
          })();
        }
      : undefined;
    toast(res.complete ? w('markAllRead.done', { n: ids.length }) : w('markAllRead.more', { n: ids.length }), { undo });
  }, [listBase, reloadList, reloadState, toast, w]);

  /** "Mantener archivado": prenderlo archiva el chat (sale de la bandeja); el aviso deja deshacerlo. */
  const keepArchived = useCallback(
    async (ids: string[], on: boolean) => {
      if (!(await runAction(ids, { action: 'keepArchived', on }, { silent: true }))) return;
      if (openRef.current && ids.includes(openRef.current)) void loadDetail(openRef.current, true);
      toast(t(on ? 'toast.keepArchivedOn' : 'toast.keepArchivedOff'));
    },
    [runAction, loadDetail, toast, t],
  );

  /**
   * Papelera (#) o spam (!) de correo, como Superhuman: sale de la lista ya, se mueve en Gmail u Outlook y espera en
   * Sacados de Inbox; Deshacer (o Z) lo recupera también en el proveedor. Los chats de WhatsApp no tienen: se avisa.
   */
  const binThreads = useCallback(
    async (ids: string[], bin: 'trash' | 'spam') => {
      const known = ids.map((id) => threads.find((x) => x.id === id) ?? (detail?.thread.id === id ? detail.thread : null));
      const mail = ids.filter((_, i) => known[i]?.channel === 'gmail');
      if (!mail.length) {
        toast(t('toast.binEmailOnly'), { bad: true });
        return;
      }
      const gone = new Set(mail);
      const idx = threads.findIndex((x) => gone.has(x.id));
      const rest = threads.filter((x) => !gone.has(x.id));
      setThreads(rest);
      setSelected(new Set());
      if (openId && gone.has(openId)) {
        const next = rest[Math.min(Math.max(idx, 0), rest.length - 1)];
        if (next) setOpenId(next.id);
        else closeRef.current();
      }
      setCursor(Math.min(Math.max(idx, 0), Math.max(rest.length - 1, 0)));
      const r = await api<{ changed: string[] }>('/api/inbox/threads', { method: 'POST', json: { ids: mail, action: bin } });
      const refresh = () => {
        void reloadList();
        void reloadState();
        notifyInboxChanged();
      };
      if (!r.ok) {
        toast(errText(r.data.error), { bad: true });
        refresh();
        return;
      }
      refresh();
      const changed = r.data.changed ?? [];
      const undo = changed.length
        ? () =>
            void api('/api/inbox/threads', { method: 'POST', json: { ids: changed, action: 'restore' } }).then((u) => {
              if (!u.ok) toast(errText(u.data.error), { bad: true });
              refresh();
            })
        : undefined;
      toast(t(`toast.${bin}`, { n: Math.max(changed.length, 1) }), { undo });
    },
    [threads, detail, openId, toast, t, errText, reloadList, reloadState],
  );

  const act = useCallback(
    (name: string) => {
      const ids = targetIds();
      if (!ids.length) return;
      const th = threads.find((x) => x.id === ids[0]) ?? detail?.thread;
      switch (name) {
        case 'done':
        case 'undone':
          void runAction(ids, { action: name });
          break;
        case 'toggleDone':
          void runAction(ids, { action: th?.done ? 'undone' : 'done' });
          break;
        case 'snooze':
          setWhen({ kind: 'snooze', ids });
          break;
        case 'followUp':
          setWhen({ kind: 'followUp', ids });
          break;
        case 'move':
          setMoveIds(ids);
          break;
        case 'more':
          setMoreFor(null);
          setMoreConfirm(false);
          setMoreOpen(true);
          break;
        case 'delete':
          setMoreFor(null);
          setMoreConfirm(true);
          setMoreOpen(true);
          break;
        case 'aiDraft':
        case 'mute8h':
        case 'muteWeek':
        case 'muteAlways':
        case 'unmute':
        case 'clearFollowUp':
        case 'unsnooze':
          void moreActionRef.current(name);
          break;
        case 'archive':
        case 'unarchive':
          void runAction(ids, { action: name });
          break;
        case 'keepArchived':
          void keepArchived(ids, !th?.keepArchived);
          break;
        case 'unread':
          void runAction(ids, { action: th && th.unread > 0 ? 'read' : 'unread' });
          break;
        // Ctrl+Alt+Shift+E y Ctrl+Alt+Shift+M de WhatsApp Web: archivar o desarchivar, silenciar 8 horas o quitar.
        case 'toggleArchive':
          void runAction(ids, { action: th && (th.archived || th.done) ? 'unarchive' : 'archive' });
          break;
        case 'toggleMute':
          void runAction(ids, { action: 'mute', until: th?.mutedUntil ? null : new Date(Date.now() + 8 * 3600_000).toISOString() });
          break;
        case 'pin':
          void runAction(ids, { action: th?.pinned ? 'unpin' : 'pin' });
          break;
        case 'favorite':
          void runAction(ids, { action: th?.favorite ? 'unfavorite' : 'favorite' });
          break;
        case 'vip':
          void runAction(ids, { action: th?.vip ? 'unvip' : 'vip' });
          break;
        case 'trash':
        case 'spam':
          void binThreads(ids, name);
          break;
      }
    },
    [targetIds, threads, detail, runAction, keepArchived, binThreads],
  );

  /**
   * Chats soltados sobre una carpeta del sidebar. En la bandeja (o una vista)
   * se suman a la carpeta; dentro de otra carpeta se mueven (salen de la
   * actual). Deshacer vuelve exactamente a como estaban.
   */
  const dropOnFolder = useCallback(
    async ({ ids, folderId, folderName }: { ids: string[]; folderId: string; folderName: string }) => {
      const from = folder && folder.id !== folderId ? folder.id : null;
      const fresh = ids.filter((id) => !(threads.find((x) => x.id === id)?.folderIds ?? []).includes(folderId));
      const post = (list: string[], a: ThreadAction) => (list.length ? api('/api/inbox/threads', { method: 'POST', json: { ids: list, ...a } }) : Promise.resolve({ ok: true, status: 200, data: {} as { error?: string } }));
      const r = await post(fresh, { action: 'addFolder', folderId });
      const r2 = r.ok && from ? await post(ids, { action: 'removeFolder', folderId: from }) : r;
      if (!r.ok || !r2.ok) {
        toast(errText((r.ok ? r2 : r).data.error), { bad: true });
        return;
      }
      setSelected(new Set());
      // En "Sin carpeta" los chats ya tienen carpeta: salen de la lista sin esperar a que vuelva.
      if (view === 'nofolder' && !folder && !q) {
        const gone = new Set(ids);
        setThreads((list) => list.filter((x) => !gone.has(x.id)));
      }
      const refresh = () => {
        void reloadList();
        void reloadState();
        notifyInboxChanged();
      };
      refresh();
      const undo = () =>
        void post(fresh, { action: 'removeFolder', folderId })
          .then(() => (from ? post(ids, { action: 'addFolder', folderId: from }) : null))
          .then(refresh);
      toast(t(from ? 'toast.movedTo' : 'toast.addedTo', { n: ids.length, name: folderName }), { undo });
    },
    [folder, view, q, threads, toast, errText, t, reloadList, reloadState],
  );

  const open = (id: string) => {
    const idx = threads.findIndex((x) => x.id === id);
    if (idx >= 0) setCursor(idx);
    setOpenId(id);
  };

  const closeConvo = useCallback(() => {
    setOpenId(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('t');
    window.history.replaceState(window.history.state, '', url.toString());
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-idx="${cursor}"] .ib-row-btn`)?.focus());
  }, [cursor]);
  closeRef.current = closeConvo;

  /**
   * Bloquear (o desbloquear, en "Chats bloqueados") un chat de WhatsApp: sale de la lista en el acto, se olvida su
   * copia y, si estaba abierto, se cierra. La primera vez pide poner el PIN (lib/chat-lock.ts).
   */
  const toggleLocked = async (th: ThreadDto) => {
    const on = view !== 'locked';
    const ok = on ? await chatLock.lock([th.id]) : await chatLock.unlockChats([th.id]);
    if (!ok) return;
    const gone = new Set([th.id, ...(th.lines ?? []).map((l) => l.chatId)]);
    setThreads((xs) => xs.filter((x) => !gone.has(x.id)));
    for (const id of gone) detailCache.delete(id);
    if (openId && gone.has(openId)) closeConvo();
    toast(on ? tl('lockedToast') : tl('unlockedToast'));
    void reloadState();
  };

  /** Salir de "Chats bloqueados": la carpeta se cierra (la próxima vez pide el PIN de nuevo). */
  const leaveLocked = () => {
    if (openId && threads.some((x) => x.id === openId)) closeConvo();
    goView('inbox');
    void chatLock.relock();
  };

  const moreAction = async (a: MoreAction) => {
    setMoreOpen(false);
    setMoreConfirm(false);
    const th = (moreFor ? threads.find((x) => x.id === moreFor) : null) ?? detail?.thread ?? current;
    if (!th) return;
    if (a === 'lock') return void toggleLocked(th);
    if (a === 'clear') return setClearing({ id: th.id, name: chatName(th, w('group')) });
    if (a === 'delete') {
      const r = await api(`/api/inbox/threads/${th.id}`, { method: 'DELETE' });
      if (!r.ok) {
        toast(errText(r.data.error), { bad: true });
        return;
      }
      setThreads((xs) => xs.filter((x) => x.id !== th.id));
      if (openId === th.id) closeConvo();
      // Deshacer: vuelve a donde estaba (carpetas, archivado y fijado no se tocaron al sacarlo).
      const undo = () =>
        void api('/api/inbox/threads', { method: 'POST', json: { ids: [th.id], action: 'restore' } }).then((u) => {
          if (!u.ok) toast(errText(u.data.error), { bad: true });
          void reloadList();
          void reloadState();
          notifyInboxChanged();
        });
      toast(t('toast.deleted'), { undo });
      void reloadState();
      notifyInboxChanged();
      return;
    }
    if (a === 'trash' || a === 'spam') {
      await binThreads([th.id], a);
      return;
    }
    if (a === 'mute8h' || a === 'muteWeek' || a === 'muteAlways' || a === 'unmute') {
      const until = a === 'unmute' ? null : muteUntil(a === 'mute8h' ? '8h' : a === 'muteWeek' ? 'week' : 'always');
      await runAction([th.id], { action: 'mute', until });
      return;
    }
    if (a === 'unread') await runAction([th.id], { action: th.unread > 0 ? 'read' : 'unread' });
    if (a === 'pin') await runAction([th.id], { action: th.pinned ? 'unpin' : 'pin' });
    if (a === 'clearFollowUp') await runAction([th.id], { action: 'clearFollowUp' });
    if (a === 'unsnooze') await runAction([th.id], { action: 'unsnooze' });
    if (a === 'aiDraft') {
      // El borrador se escribe en la conversación: si "Más" vino de otra fila, primero se abre.
      if (moreFor && openId !== th.id) {
        open(th.id);
        window.setTimeout(() => composer.current?.draft(), 350);
      } else composer.current?.draft();
    }
  };
  moreActionRef.current = moreAction;

  /**
   * "Mensaje a <persona>" o "Responder en privado" desde un grupo: su chat 1:1 (el que ya existe o uno nuevo)
   * y, si se responde, ese chat se abre respondiendo al mensaje del grupo.
   */
  const messagePerson = async (phone: string, threadId: string | null, quote?: { message: MessageDto; chat: { id: string; title: string } }) => {
    let id = threadId;
    if (!id) {
      const r = await api<{ thread: ThreadDto }>('/api/inbox/compose', { method: 'POST', json: { channel: 'whatsapp', to: phone } });
      if (!r.ok) {
        toast(errText(r.data.error), { bad: true });
        return;
      }
      setThreads((xs) => [r.data.thread, ...xs.filter((x) => x.id !== r.data.thread.id)]);
      id = r.data.thread.id;
    }
    setPrivateReply(quote ? { threadId: id, ...quote } : null);
    setInfoOpen(false);
    open(id);
  };
  /** Abre (o crea) el chat 1:1 de WhatsApp con un teléfono (participantes de un grupo, su ficha). */
  const startChatWith = async (phone: string, accountId?: string) => {
    const r = await api<{ thread: ThreadDto }>('/api/inbox/compose', { method: 'POST', json: { channel: 'whatsapp', to: phone, ...(accountId ? { accountId } : {}) } });
    if (!r.ok) {
      toast(errText(r.data.error), { bad: true });
      return;
    }
    setInfoOpen(false);
    setThreads((xs) => [r.data.thread, ...xs.filter((x) => x.id !== r.data.thread.id)]);
    setOpenId(r.data.thread.id);
  };
  const modalOpen = !!when || !!plan || !!moveIds || moreOpen || !!compose || newChat || help || qrOpen || !!folderEdit || subsOpen || zeroOpen;

  // Atajos de una letra (fuera de los campos y sin modales abiertos).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (modalOpen || e.defaultPrevented || typingIn(document.activeElement) || document.querySelector('dialog[open]')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key;
      if (gPending.current && Date.now() - gPending.current < 1200) {
        gPending.current = 0;
        const jump: Record<string, InboxView> = { i: 'inbox', d: 'archived', s: 'snoozed', r: 'reply', w: 'waiting', l: 'scheduled', u: 'unread' };
        if (jump[k]) {
          e.preventDefault();
          go({ view: jump[k], folderId: null });
        }
        return;
      }
      // Sacados de Inbox: los chats no se abren ni se marcan; quedan los atajos generales.
      if (view === 'removed' && !['c', '/', '?', 'g', 'z'].includes(k)) return;
      const handled = () => e.preventDefault();
      switch (k) {
        case 'j':
        case 'ArrowDown':
          handled();
          setCursor((c) => {
            const n = Math.min(c + 1, threads.length - 1);
            if (openId && threads[n]) setOpenId(threads[n].id);
            return n;
          });
          break;
        case 'k':
        case 'ArrowUp':
          handled();
          setCursor((c) => {
            const n = Math.max(c - 1, 0);
            if (openId && threads[n]) setOpenId(threads[n].id);
            return n;
          });
          break;
        case 'Enter':
        case 'o':
          // Enter sobre un botón, un link o una pestaña (el panel del chat, un rango, un menú) es de ese control: no
          // abre el chat del cursor ni le saca el clic.
          if (k === 'Enter' && document.activeElement?.closest('button, a[href], [role="button"], [role="tab"], summary, select')) break;
          if (current) {
            handled();
            setOpenId(current.id);
          }
          break;
        case 'Escape':
          if (selected.size) setSelected(new Set());
          else if (infoOpen) setInfoOpen(false);
          else if (openId) closeConvo();
          else if (q) setQ('');
          break;
        case 'e':
          handled();
          act('toggleDone');
          break;
        case 'E':
          handled();
          act('undone');
          break;
        case 'h':
          handled();
          act('snooze');
          break;
        // Superhuman: # a la papelera y ! reportar spam (solo correo).
        case '#':
          handled();
          act('trash');
          break;
        case '!':
          handled();
          act('spam');
          break;
        case 'f':
          handled();
          act('followUp');
          break;
        case 'u':
          handled();
          act('unread');
          break;
        case 'p':
          handled();
          act('pin');
          break;
        case 'v':
          handled();
          act('move');
          break;
        case 'x':
          if (current) {
            handled();
            setSelected((s) => {
              const n = new Set(s);
              if (n.has(current.id)) n.delete(current.id);
              else n.add(current.id);
              return n;
            });
          }
          break;
        case 'r':
          if (current || openId) {
            handled();
            if (!openId && current) setOpenId(current.id);
            window.setTimeout(() => composer.current?.focus(), openId ? 0 : 350);
          }
          break;
        case 'c':
          handled();
          startNew();
          break;
        case '/':
          handled();
          searchRef.current?.focus();
          break;
        case 'z':
          if (lastUndo.current) {
            handled();
            const u = lastUndo.current;
            lastUndo.current = null;
            u();
            toast(t('toast.reverted'));
          }
          break;
        case '?':
          handled();
          setHelp(true);
          break;
        case 'g':
          gPending.current = Date.now();
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, threads, current, openId, selected, q, act, closeConvo, go, toast, t, infoOpen, startNew, view]);

  // Los atajos de WhatsApp Web (Ctrl+Alt+…), también con el foco en el campo del mensaje, como en WhatsApp.
  const stepChat = (delta: number) => {
    if (!threads.length) return;
    const at = openId ? threads.findIndex((x) => x.id === openId) : -1;
    const n = Math.min(Math.max((at < 0 ? cursor : at) + delta, 0), threads.length - 1);
    setCursor(n);
    setOpenId(threads[n].id);
  };
  const chatKeys = !modalOpen && view !== 'removed';
  useWaShortcuts(
    {
      search: () => searchRef.current?.focus(),
      newChat: () => startNew(),
      newGroup: () => {
        if (!accountsRef.current.some((a) => a.kind === 'whatsapp' && a.status === 'connected')) return;
        setNewGroup(true);
        setNewChat(true);
      },
      ...(chatKeys
        ? {
            nextChat: () => stepChat(1),
            prevChat: () => stepChat(-1),
            unread: () => act('unread'),
            pin: () => act('pin'),
            archive: () => act('toggleArchive'),
            mute: () => act('toggleMute'),
            // Borrar el chat abierto (Ctrl+Alt+Backspace de WhatsApp Web), con la confirmación de "Sacar de Inbox".
            deleteChat: () => {
              if (!openId) return;
              setMoreFor(openId);
              setMoreConfirm(true);
              setMoreOpen(true);
            },
          }
        : {}),
      // Perfil (Ctrl+Alt+P) y Ajustes (Ctrl+Alt+,) de WhatsApp Web. El perfil es el del número del chat abierto, o el
      // del primero conectado (Ajustes lo elige si ese no está conectado).
      profile: () => {
        const th = openId ? threads.find((x) => x.id === openId) : undefined;
        const wa = th?.channel === 'whatsapp' ? th.accountId : (accountsRef.current.find((a) => a.kind === 'whatsapp' && a.status === 'connected')?.id ?? '');
        router.push(`/app/inbox/settings?profile=${encodeURIComponent(wa || 'any')}#accounts`);
      },
      settings: () => router.push('/app/inbox/settings'),
    },
    !modalOpen,
  );

  const accounts = state.accounts;
  const noAccounts = accounts.length === 0;
  const detailAccount = detail ? accounts.find((a) => a.id === detail.thread.accountId) : null;
  // Las cuentas de correo de Outlook: su punto en la lista es azul y dice Outlook (las demás de correo son Gmail).
  const outlookIds = new Set(accounts.filter((a) => a.mail === 'outlook').map((a) => a.id));
  // Calendario (los correos con una invitación) y Boletines (los de listas) solo con una cuenta de correo.
  const hasGmail = accounts.some((a) => a.kind === 'gmail');
  const mailTabs: InboxView[] = hasGmail ? ['calendar', 'newsletters'] : (['calendar', 'newsletters'] as InboxView[]).filter((v) => v === view);
  const tabs: InboxView[] = [...TABS, ...mailTabs];
  const tabView = folder ? null : tabs.includes(view) ? view : null;

  // El botón de la barra de selección: desarchiva si todo lo elegido está en Archivados (archivado o "hecho"), también
  // buscando desde otra vista; antes miraba solo la vista y ofrecía "Archivar" para chats ya archivados.
  const selectionArchived =
    selected.size > 0
      ? [...selected].every((id) => {
          const x = threads.find((y) => y.id === id);
          return Boolean(x && (x.archived || x.done));
        })
      : view === 'archived';
  const viewTitle = folder ? folder.name : q ? t('list.searchResults') : t(`views.${view}`);
  const canZero = !noAccounts && !q && (!!folder || ZERO_VIEWS.has(view));
  const loading = switching;
  // El título de la pestaña sigue a la vista (la página no se vuelve a pedir al cambiarla).
  const tabTitle = folder ? folder.name : t(`views.${view}`);
  // Con la cuenta de no leídos adelante, como "(3) WhatsApp": se ve con la pestaña atrás.
  const unreadThreads = state.counts.inbox ?? 0;
  useEffect(() => {
    document.title = titleWithUnread(unreadThreads, `${tabTitle} · Inbox`);
  }, [tabTitle, unreadThreads]);
  // La cuenta también en el ícono, y un sonido cuando llega un WhatsApp (components/groups/wa/useMessageCue.ts). El correo no suena.
  const cueRows = useMemo(
    () => threads.filter((th) => th.channel === 'whatsapp').map((th) => ({ id: th.id, unread: th.unread, muted: Boolean(th.mutedUntil && Date.parse(th.mutedUntil) > Date.now()), at: th.lastMessageAt })),
    [threads],
  );
  useMessageCue({ rows: cueRows, unread: unreadThreads, openId });

  /**
   * Deslizar una fila, como WhatsApp (y como Lines): a la derecha, leído o no
   * leído (la principal), fijar y posponer; a la izquierda, archivar (la principal) y
   * más. Con chats seleccionados no se desliza. Todo sigue en el menú y en los
   * atajos (U, P, V, M).
   */
  const swipeActions = (id: string): SwipeActions | null => {
    const th = threads.find((x) => x.id === id);
    if (!th || selected.size > 0) return null;
    const run: Record<RowSwipeKey, () => void> = {
      read: () => void runAction([id], { action: 'read' }),
      unread: () => void runAction([id], { action: 'unread' }),
      pin: () => void runAction([id], { action: 'pin' }),
      unpin: () => void runAction([id], { action: 'unpin' }),
      // Posponer abre el mismo diálogo que el menú y la tecla H (#393): elegir la hora archiva el chat hasta entonces.
      snooze: () => setWhen({ kind: 'snooze', ids: [id] }),
      unsnooze: () => void runAction([id], { action: 'unsnooze' }),
      archive: () => void runAction([id], { action: 'archive' }),
      unarchive: () => void runAction([id], { action: 'unarchive' }),
      more: () => openMoreFor(id),
    };
    const layout = rowSwipeLayout({ unread: th.unread > 0, pinned: Boolean(th.pinned), archived: Boolean(th.archived || th.done), snoozed: Boolean(th.snoozedUntil) });
    const action = (key: RowSwipeKey) => ({ key: swipeActionKey(key), label: t(`swipe.${key}`), icon: key, onSelect: run[key], ...(key === 'archive' || key === 'unarchive' ? { leaves: true } : {}) });
    return { right: layout.right.map(action), left: layout.left.map(action) };
  };
  /**
   * Clic derecho sobre un chat (o la tecla de menú), como WhatsApp: las
   * mismas acciones de "Más", del deslizado y de los atajos, en el puntero.
   */
  const rowMenu = useRowContextMenu();
  const copyInboxLink = async (id: string) => {
    const ok = await navigator.clipboard?.writeText(inboxThreadUrl(id)).then(() => true, () => false);
    toast(ok ? t('rowMenu.linkCopied') : t('errors.generic'), { bad: !ok });
  };
  const rowMenuItems = (id: string): ContextMenuItem[] => {
    const th = threads.find((x) => x.id === id);
    if (!th) return [];
    const mute = (until: string | null) => void runAction([id], { action: 'mute', until });
    const hours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
    const items: ContextMenuItem[] = [
      {
        key: 'newWindow',
        icon: <WindowIcon size={18} />,
        label: t('rowMenu.newWindow'),
        onSelect: () => {
          const url = new URL(window.location.href);
          url.searchParams.set('t', id);
          openInNewWindow(url.pathname + url.search);
        },
      },
      // Como "Copiar link" de Front y Missive: la dirección de este chat (o correo) en Inbox.
      {
        key: 'copyLink',
        icon: <LinkIcon size={18} />,
        label: t('rowMenu.copyLink'),
        onSelect: () => void copyInboxLink(id),
      },
      { key: 'unread', icon: th.unread > 0 ? <ReadIcon size={18} /> : <UnreadIcon size={18} />, label: th.unread > 0 ? t('more.read') : t('more.unread'), onSelect: () => void runAction([id], { action: th.unread > 0 ? 'read' : 'unread' }) },
      // En Archivados están los archivados y los "hechos": los dos llevan la etiqueta Archivado y los dos se desarchivan.
      { key: 'archive', icon: <ArchiveIcon size={18} />, label: th.archived || th.done ? t('rowMenu.unarchive') : t('rowMenu.archive'), onSelect: () => void runAction([id], { action: th.archived || th.done ? 'unarchive' : 'archive' }) },
      // Mantener archivado: en un chat de WhatsApp archivado, lo mismo que la llave del panel del chat.
      ...(th.channel === 'whatsapp' && (th.archived || th.done)
        ? [{ key: 'keepArchived', icon: <ArchiveIcon size={18} />, label: th.keepArchived ? t('rowMenu.keepArchivedOff') : t('rowMenu.keepArchived'), onSelect: () => void keepArchived([id], !th.keepArchived) }]
        : []),
      th.snoozedUntil
        ? { key: 'unsnooze', icon: <ClockIcon size={18} />, label: t('rowMenu.unsnooze'), onSelect: () => void runAction([id], { action: 'unsnooze' }) }
        : { key: 'snooze', icon: <ClockIcon size={18} />, label: t('rowMenu.snooze'), onSelect: () => setWhen({ kind: 'snooze', ids: [id] }) },
      { key: 'pin', icon: <PinIcon size={18} />, label: th.pinned ? t('rowMenu.unpin') : t('rowMenu.pin'), onSelect: () => void runAction([id], { action: th.pinned ? 'unpin' : 'pin' }) },
      th.mutedUntil
        ? { key: 'unmute', icon: <Bell size={18} />, label: t('rowMenu.unmute'), onSelect: () => mute(null) }
        : {
            key: 'mute',
            icon: <MuteIcon size={18} />,
            label: t('rowMenu.mute'),
            submenu: [
              { key: 'mute8h', label: t('more.mute8h'), onSelect: () => mute(hours(8)) },
              { key: 'muteWeek', label: t('more.muteWeek'), onSelect: () => mute(hours(168)) },
              { key: 'muteAlways', label: t('more.muteAlways'), onSelect: () => mute(MUTE_ALWAYS) },
            ],
          },
      // Como WhatsApp: Favoritos al lado de las listas (acá, las carpetas).
      { key: 'favorite', icon: <HeartIcon size={18} />, label: th.favorite ? t('rowMenu.unfavorite') : t('rowMenu.favorite'), onSelect: () => void runAction([id], { action: th.favorite ? 'unfavorite' : 'favorite' }) },
      // VIP es la persona: 1:1 y correos con dirección o teléfono (un chat por lid sin teléfono no tiene a quién marcar).
      ...(th.kind !== 'group' && th.handle ? [{ key: 'vip', icon: <VipIcon size={18} />, label: th.vip ? t('rowMenu.unvip') : t('rowMenu.vip'), onSelect: () => void runAction([id], { action: th.vip ? 'unvip' : 'vip' }) }] : []),
      { key: 'move', icon: <FolderIcon size={18} />, label: t('rowMenu.move'), onSelect: () => setMoveIds([id]) },
      // Bloquear el chat (como WhatsApp): sale de la lista y queda en "Chats bloqueados", que pide el PIN.
      ...(th.channel === 'whatsapp' ? [{ key: 'lock', icon: <Lock size={18} />, label: view === 'locked' ? tl('unlockChat') : tl('lockChat'), onSelect: () => void toggleLocked(th) }] : []),
    ];
    if (th.channel === 'whatsapp') {
      items.push({
        key: 'info',
        icon: <InfoIcon size={18} />,
        label: th.kind === 'group' ? t('rowMenu.groupInfo') : t('rowMenu.contactInfo'),
        divider: true,
        onSelect: () => {
          if (openId === id) setInfoOpen(true);
          else {
            infoFor.current = id;
            open(id);
          }
        },
      });
    }
    // Correo: papelera (#) y spam (!), como Superhuman.
    if (th.channel === 'gmail') {
      items.push(
        { key: 'trash', icon: <Trash size={18} />, label: t('more.trash'), divider: true, onSelect: () => void binThreads([id], 'trash') },
        { key: 'spam', icon: <Ban size={18} />, label: t('more.spam'), onSelect: () => void binThreads([id], 'spam') },
      );
    }
    // Vaciar chat, como WhatsApp: solo chats de WhatsApp.
    if (th.channel === 'whatsapp') items.push({ key: 'clear', icon: <Ban size={18} />, label: gw('clearChat.menu'), danger: true, divider: true, onSelect: () => setClearing({ id, name: chatName(th, w('group')) }) });
    items.push({
      key: 'delete',
      icon: <Trash size={18} />,
      label: t('more.delete'),
      danger: true,
      onSelect: () => {
        setMoreFor(id);
        setMoreConfirm(true);
        setMoreOpen(true);
      },
    });
    return items;
  };
  /** Vaciar chat: los mensajes se borran acá (los destacados se pueden conservar) y el chat sigue en la bandeja. */
  const clearChat = async (id: string, keepStarred: boolean) => {
    setClearBusy(true);
    const r = await api(`/api/inbox/threads/${id}`, { method: 'PATCH', json: { clear: true, keepStarred } });
    setClearBusy(false);
    setClearing(null);
    if (!r.ok) return toast(errText(r.data.error), { bad: true });
    detailCache.delete(id);
    if (openId === id) void loadDetail(id);
    toast(gw('clearChat.done'));
    void reloadList();
  };
  const openMoreFor = (id: string) => {
    setMoreFor(id);
    setMoreConfirm(false);
    setMoreOpen(true);
  };
  const gestures = useChatGestures({
    scope: 'inbox',
    actionsFor: swipeActions,
    // Levantar un chat seleccionado lleva la selección entera.
    idsFor: (id) => dragIds(id, selected, threads.map((x) => x.id)),
    chipFor: (id, ids) => {
      const th = threads.find((x) => x.id === id);
      if (ids.length > 1 || !th) return { label: t('list.dragMany', { n: ids.length }) };
      const name = chatName(th, w('group'));
      return { label: name, avatar: <Avatar name={name} kind={th.kind === 'group' ? 'group' : 'dm'} src={th.avatar || undefined} seed={th.id} size={24} /> };
    },
    // Un chat puede estar en varias carpetas: no sirve soltarlo donde ya están todos.
    canDrop: (ids, target) => ids.some((id) => !(threads.find((x) => x.id === id)?.folderIds ?? []).includes(target)),
    onDrop: (ids, target, name) => void dropOnFolder({ ids, folderId: target, folderName: state.folders.find((f) => f.id === target)?.name ?? name }),
    onHoldTap: (id) => {
      if (selected.size === 0) openMoreFor(id);
    },
    tray: {
      title: t('swipe.dropTitle'),
      empty: t('swipe.dropEmpty'),
      items: flattenTree(state.folders).map(({ folder: f, depth }) => ({ id: f.id, name: f.name, depth })),
    },
  });

  const rowFor = (th: ThreadDto, i: number) => {
    const isSel = selected.has(th.id);
    // El mismo chat en varias cuentas es una sola fila: está abierta si el chat abierto es el de cualquiera de ellas.
    const isOpen = th.id === openId || Boolean(openId && th.lines?.some((l) => l.chatId === openId));
    const marker = th.woke === 'snooze' ? t('list.woke') : th.woke === 'followup' ? t('list.noReply') : '';
    return (
      <li
        key={th.id}
        data-idx={i}
        data-thread-id={th.id}
        className={`ib-item${i === cursor ? ' is-cursor' : ''}${isOpen ? ' is-open' : ''}${th.unread ? ' is-unread' : ''}${isSel ? ' is-selected' : ''}`}
        data-testid="inbox-row"
        data-thread={th.id}
        data-lines={th.lines?.length ? th.lines.length : undefined}
        data-overdue={th.woke ? 'true' : undefined}
        {...gestures.rowProps(th.id)}
        {...rowMenu.handlers(th.id, t('rowMenu.label', { name: chatName(th, w('group')) }), selected.size === 0)}
      >
        {gestures.actions(th.id)}
        <input
          type="checkbox"
          className="ib-check"
          checked={isSel}
          aria-label={t('list.select', { name: th.title })}
          onChange={() =>
            setSelected((s) => {
              const n = new Set(s);
              if (n.has(th.id)) n.delete(th.id);
              else n.add(th.id);
              return n;
            })
          }
        />
        <button
          type="button"
          className="ib-row-btn"
          data-tour="inbox-chat-row"
          aria-current={isOpen ? 'true' : undefined}
          title={th.lines?.length ? th.lines.map((l) => l.name).join(' · ') : undefined}
          onPointerDown={(e) => {
            // Mouse o lápiz: entre apretar y soltar ya sale el pedido, como en Lines. Con el dedo, tocar también es empezar a deslizar.
            if (e.pointerType !== 'touch' && e.button === 0 && !e.shiftKey && !e.metaKey && !isOpen) prefetchThread(th.id);
          }}
          onClick={(e) => {
            if (e.shiftKey || e.metaKey) {
              setSelected((s) => new Set(s).add(th.id));
              return;
            }
            open(th.id);
          }}
          onFocus={() => setCursor(i)}
        >
          {/* Vencido (volvió de posponer o venció el recordatorio): un filete de color al borde, sin sumar alto (styles/wa-accent.css). */}
          {th.woke && (
            <span
              className="wa-overdue-edge"
              data-testid="row-overdue-edge"
              aria-hidden="true"
              title={th.wokeAt && mounted ? t(th.woke === 'snooze' ? 'list.overdueSnoozeSince' : 'list.overdueFollowUpSince', { when: longWhen(th.wokeAt, locale) }) : t(th.woke === 'snooze' ? 'list.overdueSnooze' : 'list.overdueFollowUp')}
            />
          )}
          <ChatRow
            th={th}
            timeLabel={view === 'snoozed' && th.snoozedUntil ? longWhen(th.snoozedUntil, locale) : view === 'sent' && th.lastOutboundAt ? longWhen(th.lastOutboundAt, locale) : undefined}
            // Como WhatsApp: en la búsqueda (que también trae lo archivado), "Archivado" a la derecha.
            archivedTag={!!q && view !== 'archived' && view !== 'done' && (th.archived || th.done)}
            extra={
              <>
                {th.channel === 'gmail' && (outlookIds.has(th.accountId) ? <span className="ib-chan-dot" data-ch="outlook" role="img" aria-label="Outlook" /> : <span className="ib-chan-dot" data-ch="gmail" role="img" aria-label="Gmail" />)}
                {/* Las carpetas de la fila: todas en un correo; en un chat de WhatsApp, solo las que puso la IA (lib/inbox/ai-labels.ts). */}
                <RowLabels ids={th.folderIds} folders={folderById} skip={folderId} onlyAi={th.channel === 'whatsapp'} />
                {th.channel === 'whatsapp' && waNumbers.length > 1 && !waNumber && (
                  <span className="ib-tag ib-number-tag" data-testid="inbox-row-number" title={t('list.fromNumber')}>
                    {[...new Set(th.lines?.length ? th.lines.map((l) => l.lineId) : [th.accountId])].map((id) => waTail.get(id) ?? '').filter(Boolean).join(' · ')}
                  </span>
                )}
                {marker && <span className="ib-tag ib-tag-strong">{marker}</span>}
                {/* Enviados: el tuyo fue el último mensaje de un 1:1 o un correo, como en Esperando. */}
                {view === 'sent' && th.lastFromMe && th.kind !== 'group' && (
                  <span className="ib-tag" data-testid="inbox-row-awaiting">
                    {t('list.awaitingReply')}
                  </span>
                )}
                {view !== 'snoozed' && th.snoozedUntil && (
                  <span className="ib-tag" data-testid="inbox-row-snoozed" title={t('list.snoozedUntil', { when: longWhen(th.snoozedUntil, locale) })}>
                    {t('list.snoozedShort', { when: aheadWhen(th.snoozedUntil, locale) })}
                  </span>
                )}
                {th.scheduledCount > 0 && <span className="ib-tag">{t('list.scheduled', { n: th.scheduledCount })}</span>}
              </>
            }
          />
        </button>
        {/* La flecha de opciones al pasar el mouse, como WhatsApp Web y Lines: abre el mismo menú que el clic derecho,
            al lado de la flecha (un clic derecho en su esquina de abajo a la derecha, así el menú, el teclado y el foco son
            los mismos). Si no entra abajo se abre hacia arriba, sin tapar la flecha: un segundo clic no cae en una opción. */}
        {selected.size === 0 && (
          <button
            type="button"
            className="ib-row-chevron"
            data-testid="inbox-row-chevron"
            data-no-gesture
            aria-haspopup="menu"
            aria-label={t('rowMenu.label', { name: chatName(th, w('group')) })}
            title={t('rowMenu.label', { name: chatName(th, w('group')) })}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              e.currentTarget.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.right, clientY: r.bottom + 2 }));
            }}
          >
            <Chevron size={20} />
          </button>
        )}
      </li>
    );
  };

  const anyConnected = accounts.some((a) => a.status === 'connected');
  // Sin nada abierto, como Lines y WhatsApp Web: "Elegí un chat" si hay chats en la lista, aunque el WhatsApp se esté
  // vinculando o se haya desconectado (el aviso de reconectar va aparte). "Conectá una cuenta" solo con la lista vacía.
  const blankNoAccount = !anyConnected && threads.length === 0;
  // El panel de al lado: la info del chat de WhatsApp, o la persona de un hilo de correo (components/inbox/EmailPersonPanel.tsx).
  const showInfo = infoOpen && !!openId && !!detail && detail.thread.id === openId && (detail.thread.channel === 'whatsapp' || (detail.thread.channel === 'gmail' && detail.thread.kind !== 'group'));

  // En la bandeja, sin búsqueda ni carpeta; se cierra por hoy. En la lista, primer renglón; vacía, arriba.
  const briefCard = (as: 'li' | 'div') =>
    !q && !folder && view === 'inbox' ? (
      <DailyBrief
        brief={brief}
        as={as}
        onOpen={(kind, chats) => {
          if (kind === 'reply') go({ view: 'reply', folderId: null });
          else if (chats[0]) open(chats[0].id);
        }}
        onOpenChat={(id) => open(id)}
      />
    ) : null;

  return (
    <div className={`ib-app gr-inbox${openId ? ' has-open' : ''}${showInfo ? ' has-details' : ''}`} data-chat-style={chatStyle}>
      <PanelSplitters
        me=""
        storageKey={inboxPanelsKey('')}
        layout={INBOX_LAYOUT}
        hasDetails={showInfo}
        labels={{ list: t('panels.list'), details: t('panels.details'), hint: t('panels.hint') }}
      />
      <div className="ib-list-pane">
        <div className="ib-list-head">
          <div className={`ib-list-title${folder || (view === 'nofolder' && !q) ? ' has-folder' : ''}`}>
            {/* En escritorio la miga ya dice "Bandeja" y el lateral tiene "Nuevo": se ocultan (styles/inbox.css, como Lines). En una carpeta queda su nombre. */}
            <h1 className="ib-h1">{viewTitle}</h1>
            {folder && (
              <span className="ib-row">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFolderEdit(folder)}>
                  {t('folders.edit')}
                </button>
              </span>
            )}
            <button type="button" className="btn btn-ghost btn-sm ib-compose-btn" onClick={startNew} title="C" data-testid="ib-compose">
              {t('actions.compose')}
            </button>
          </div>
          {waNumbers.length > 1 && view !== 'removed' && (
            <div className="ib-number-row">
              <MenuSelect
                className="ib-number-select"
                testId="inbox-number-filter"
                label={t('list.numberFilter')}
                value={waNumber || 'all'}
                onChange={pickWaNumber}
                options={[{ value: 'all', label: t('list.allNumbers') }, ...waNumbers.map((a) => ({ value: a.id, label: waNumberLabel(a) }))]}
              />
            </div>
          )}
          {!(view === 'removed' && !folder) && (
            <div className="ib-search-row">
            <div className="ib-search" data-tour={noAccounts ? undefined : 'inbox-search'}>
              <label className="sr-only" htmlFor="ib-search">
                {t('list.search')}
              </label>
              {/* La lupa a la izquierda del campo, como en WhatsApp Web y en Lines. */}
              <Search size={18} />
              <DebouncedInput
                id="ib-search"
                ref={searchRef}
                className="input"
                type="search"
                placeholder={touch ? t('list.searchPlaceholderTouch') : t('list.searchPlaceholder')}
                value={q}
                maxLength={200}
                clearLabel={gw('clearSearch')}
                onCommit={setQ}
                // Con un tipo elegido, Esc vuelve a los chats sin borrar lo escrito.
                clearOnEscape={!searchKind}
                {...kindFocus.bind}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && searchKind) {
                    // Con un tipo elegido, Esc vuelve a los chats (y deja lo escrito).
                    e.preventDefault();
                    setSearchKind(null);
                    return;
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setQ('');
                    (e.target as HTMLInputElement).blur();
                  }
                  if (e.key === 'Enter' || e.key === 'ArrowDown') {
                    e.preventDefault();
                    (e.target as HTMLInputElement).blur();
                    setCursor(0);
                    listRef.current?.querySelector<HTMLElement>('.ib-row-btn')?.focus();
                  }
                }}
              />
            </div>
            {/* Llegar a cero: en las vistas de pendientes y en las carpetas, sin búsqueda. */}
            {canZero && (
              <button type="button" className="btn btn-ghost btn-sm ib-agenda-btn" onClick={() => setZeroOpen(true)} aria-haspopup="dialog" aria-label={t('zero.button')} title={t('zero.button')} data-testid="inbox-zero-button">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M1.5 8.5l3 3 6-7M8 11.5l.5.5 6-7" />
                </svg>
              </button>
            )}
            {/* Los destacados de todos los chats, como "Mensajes destacados" de WhatsApp Web (lo mismo que en Lines). Antes de la agenda: su panel se abre alineado a ese botón, al final de la fila. */}
            <StarredAllButton
              endpoint="/api/inbox/starred"
              buttonClassName="btn btn-ghost btn-sm ib-agenda-btn"
              openClass="is-open"
              iconSize={18}
              onOpen={(it) => openHit({ threadId: it.chatId, id: it.id })}
              unstar={async (it) => (await api(`/api/inbox/messages/${encodeURIComponent(it.id)}`, { method: 'PATCH', json: { action: 'unstar' } })).ok}
            />
            {/* La agenda del día (los calendarios conectados en Cal): components/inbox/InboxAgenda.tsx. */}
            <AgendaButton />
            </div>
          )}
          {/* Mientras se busca, los filtros por tipo del buscador de WhatsApp (Fotos, Videos, Links, Audio, Documentos). */}
          {(kindFocus.focused || q.trim() !== '' || searchKind) && view !== 'removed' && <SearchKindChips value={searchKind} onChange={setSearchKind} bind={kindFocus.bind} />}
          {tabView && !q && (
            <nav ref={tabsEdges} className="ui-tabs ib-tabs" aria-label={t('list.filters')} data-tour={noAccounts ? undefined : 'inbox-filters'}>
              {tabs.map((v) => (
                <Link key={v} href={viewHref(v)} prefetch={false} className={`ui-tab${v === view ? ' is-active' : ''}`} aria-current={v === view ? 'page' : undefined} data-testid={`inbox-tab-${v}`}>
                  {t(`tabs.${v}`)}
                </Link>
              ))}
            </nav>
          )}
          {/* En el teléfono las pestañas son esta lista: el paso de filtros del tour la señala. */}
          <div className="ib-mobile-views" data-tour={noAccounts ? undefined : 'inbox-filters'}>
            <label className="sr-only" htmlFor="ib-view-select">
              {t('list.goTo')}
            </label>
            <select
              id="ib-view-select"
              className="select"
              value={folder ? `f:${folder.id}` : `v:${view}`}
              onChange={(e) => {
                const [kind, id] = e.target.value.split(':');
                go(kind === 'f' ? { view: 'inbox', folderId: id } : { view: id as InboxView, folderId: null });
              }}
            >
              {(['inbox', 'reply', 'waiting', 'unread', 'whatsapp', 'email', 'groups', 'favorites', 'vip', ...mailTabs, 'internal', 'pinned', 'snoozed', 'scheduled', 'drafts', 'sent', 'archived', ...(view === 'removed' ? ['removed'] : []), ...(view === 'locked' ? ['locked'] : [])] as InboxView[]).map((v) => (
                <option key={v} value={`v:${v}`}>
                  {t(`views.${v}`)}
                </option>
              ))}
              {state.folders.length > 0 && <option value="v:nofolder">{t('views.nofolder')}</option>}
              {state.folders.map((f) => (
                <option key={f.id} value={`f:${f.id}`}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
          {/* En No leídos: "Marcar todo como leído", como el menú de la lista de WhatsApp Web (y en Lines). */}
          {view === 'unread' && !folder && !q && threads.some((th) => th.unread > 0) && <MarkAllReadBar onRun={markAllRead} />}
          {/* Boletines: la lista de suscripciones (darse de baja, bloquear a quien sigue escribiendo). */}
          {view === 'newsletters' && !folder && !q && hasGmail && (
            <div className="ib-news-bar">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSubsOpen(true)} data-testid="inbox-subscriptions-open">
                {t('subscriptions.open')}
              </button>
            </div>
          )}
          {selected.size > 0 && (
            <div className="ib-bulk" role="toolbar" aria-label={t('list.bulk', { n: selected.size })}>
              <span>{t('list.bulk', { n: selected.size })}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => act('toggleDone')}>
                {view === 'done' || view === 'archived' ? t('actions.undone') : t('actions.done')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => act('snooze')}>
                {t('actions.snooze')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => act('move')}>
                {t('actions.move')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => act(selectionArchived ? 'unarchive' : 'archive')}>
                {selectionArchived ? t('actions.unarchive') : t('actions.archive')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())}>
                {t('actions.clear')}
              </button>
            </div>
          )}
        </div>
        {/* El avance de la importación, como en Lines. */}
        {!q && <ImportBanner />}
        {/* Un WhatsApp que recibe en tandas atrasadas y no se curó solo (lib/wa-delivery-delay.ts). */}
        {!q && <WaDelayBanner accounts={accounts} onLinked={() => void reloadState()} />}
        {!q && <WaArchiveBanner accounts={accounts} onLinked={() => void reloadState()} />}
        {/* La respuesta automática de ausencia contestando (lib/inbox/away.ts), con Apagar. */}
        {!q && <AwayBanner accounts={accounts} onChanged={() => void reloadState()} />}
        {/* "Chats bloqueados" (como WhatsApp): arriba de todo en la bandeja, solo si hay alguno. Abre con el PIN. */}
        {!q && !folder && view === 'inbox' && (state.counts.locked ?? 0) > 0 && (
          <button type="button" className="ib-archived-entry ib-locked-entry" onClick={() => void chatLock.openFolder()} data-testid="chat-lock-entry">
            <Lock size={20} />
            <span>{tl('folder')}</span>
            <span className="ib-archived-n">{state.counts.locked}</span>
          </button>
        )}
        {view === 'locked' && !folder && (
          // El mismo encabezado que en Lines (InboxShell): flecha para cerrar la carpeta, su nombre y "Cambiar PIN".
          <div className="ib-locked-head" data-testid="chat-lock-head">
            <button type="button" className="wa-icon-btn" onClick={leaveLocked} aria-label={tl('relock')} title={tl('relock')} data-testid="chat-lock-back">
              <ArrowLeft size={22} />
            </button>
            <h3 className="ib-locked-title">{tl('folder')}</h3>
            <button type="button" className="btn btn-ghost btn-sm" onClick={chatLock.changePin} data-testid="chat-lock-change-pin">
              {tl('changePin')}
            </button>
          </div>
        )}
        {/* Qué quiere decir que esté acá, como en Lines. */}
        {view === 'locked' && !folder && <p className="wa-deleted-note ib-locked-note">{tl('note')}</p>}
        {!q && !folder && view !== 'archived' && view !== 'nofolder' && view !== 'locked' && (state.counts.archived ?? 0) > 0 && (
          <Link href={viewHref('archived')} prefetch={false} className="ib-archived-entry" data-testid="inbox-archived-entry">
            <ArchiveIcon size={20} />
            <span>{t('list.archivedEntry')}</span>
            <span className="ib-archived-n">{state.counts.archived}</span>
          </Link>
        )}
        {view === 'archived' && !q && !folder && (
          <Link href={viewHref('inbox')} prefetch={false} className="ib-archived-entry" data-testid="inbox-archived-back">
            <ArrowLeft size={20} />
            <span>{t('list.archivedBack')}</span>
          </Link>
        )}
        {/* Historial de archivado (lib/archive-events.ts): adentro de Archivados, siempre. */}
        {view === 'archived' && !q && !folder && (
          <button type="button" className="ib-archived-entry" onClick={() => setHistoryOpen(true)} data-testid="inbox-archive-history-entry">
            <ClockIcon size={20} />
            <span>{tc('archiveHistory.entry')}</span>
          </button>
        )}
        <ArchiveHistoryDialog open={historyOpen} endpoint="/api/inbox/archive-history" onClose={() => setHistoryOpen(false)} testIdPrefix="inbox-archive-history" />
        {/* Sacados de Inbox: adentro de Archivados, arriba y solo si hay alguno (abajo quedaría detrás de cientos de archivados). */}
        {view === 'archived' && !q && !folder && (state.counts.removed ?? 0) > 0 && (
          <Link href={viewHref('removed')} prefetch={false} className="ib-archived-entry ib-removed-entry" data-testid="inbox-removed-entry">
            <Trash size={20} />
            <span>{t('removed.entry')}</span>
            <span className="ib-archived-n">{state.counts.removed}</span>
          </Link>
        )}
        {view === 'removed' && !folder && (
          <Link href={viewHref('archived')} prefetch={false} className="ib-archived-entry" data-testid="inbox-removed-back">
            <ArrowLeft size={20} />
            <span>{t('removed.back')}</span>
          </Link>
        )}
        {searchKind && view !== 'removed' ? (
          <SearchKindResults
            kind={searchKind}
            q={q}
            load={loadKind}
            onOpen={(it) => openHit({ threadId: it.chatId, id: it.id })}
            onBack={() => {
              setSearchKind(null);
              searchRef.current?.focus();
            }}
          />
        ) : view === 'removed' && !folder ? (
          listErr && threads.length === 0 ? (
            <div className="ib-list-msg" role="alert" data-testid="inbox-list-error">
              <p>{t('errors.list')}</p>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void reloadList()}>
                {t('actions.retry')}
              </button>
            </div>
          ) : loading && threads.length === 0 ? (
            <div className="ib-list-msg" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <span key={i} className="ui-skeleton ui-skeleton-row" />
              ))}
            </div>
          ) : (
            <>
              <RemovedList
                threads={threads}
                errText={errText}
                onToast={toast}
                onChanged={(gone) => {
                  setThreads((xs) => xs.filter((x) => !gone.includes(x.id)));
                  void reloadState();
                  notifyInboxChanged();
                }}
              />
              {threads.length === 0 && (
                <div className="ib-list-empty">
                  <EmptyState product="inbox" compact title={t('empty.view.removed')} />
                </div>
              )}
            </>
          )
        ) : listErr && threads.length === 0 ? (
          <div className="ib-list-msg" role="alert" data-testid="inbox-list-error">
            <p>{t('errors.list')}</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void reloadList()}>
              {t('actions.retry')}
            </button>
          </div>
        ) : loading && threads.length === 0 ? (
          <div className="ib-list-msg" aria-busy="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className="ui-skeleton ui-skeleton-row" />
            ))}
          </div>
        ) : threads.length === 0 && !(q.trim() && msgHits.length) ? (
          <div className="ib-list-empty" data-tour={noAccounts && !q ? 'inbox-connect' : undefined}>
            {!noAccounts && briefCard('div')}
            {props.agentsRow && view === 'inbox' && !folder && !q.trim() && <AgentsRow {...props.agentsRow} />}
            {noAccounts && !q ? (
              <EmptyState
                product="inbox"
                title={t('empty.connectTitle')}
                body={t('empty.connectBody')}
                action={
                  state.available.whatsapp ? (
                    <button type="button" className="btn btn-primary" data-testid="inbox-empty-qr" onClick={() => setQrOpen(true)}>
                      {t('empty.qrAction')}
                    </button>
                  ) : (
                    { label: t('empty.connectAction'), href: '/app/inbox/settings' }
                  )
                }
                secondary={
                  <>
                    {state.available.whatsapp && (
                      <>
                        <Link href="/app/inbox/settings">{t('empty.otherAccounts')}</Link>{' '}
                      </>
                    )}
                    <Link href="/app/inbox/settings#import">{t('empty.importLink')}</Link>
                  </>
                }
              />
            ) : (
              <EmptyState
                product="inbox"
                compact
                title={q ? t('empty.searchTitle') : t(`empty.view.${folder ? 'folder' : view}`)}
                body={q ? t('empty.searchBody') : view === 'inbox' && !folder ? t('empty.zeroBody') : undefined}
              />
            )}
          </div>
        ) : (
          <ul className={`ib-list${switching ? ' is-stale' : ''}`} ref={listRef} aria-label={viewTitle} aria-busy={loading || undefined} data-list={shownKey} data-chat-list data-tour="inbox-chat-list">
            {/* Resumen del día (lib/daily-brief.ts): en la bandeja; se cierra por hoy. */}
            {briefCard('li')}
            {props.agentsRow && view === 'inbox' && !folder && !q.trim() && (
              <li>
                <AgentsRow {...props.agentsRow} />
              </li>
            )}
            {/* Buscando, la lista ya viene ordenada: primero lo que coincide por nombre, después lo que coincide por mensajes. */}
            {threads.flatMap((th, i) => {
              const head =
                q.trim() && th.nameHit !== undefined && th.nameHit !== threads[i - 1]?.nameHit ? (
                  <li key={`head-${th.id}`} className="ib-list-sep" role="presentation" data-testid={th.nameHit ? 'inbox-search-chats' : 'inbox-search-in-messages'}>
                    {th.nameHit ? t('list.chatsFound') : t('list.foundInMessages')}
                  </li>
                ) : null;
              return head ? [head, rowFor(th, i)] : [rowFor(th, i)];
            })}
            {next && !switching && (
              <li ref={moreRef} className="ib-list-more" role="presentation" aria-busy={loadingMore || undefined} data-testid="inbox-list-more">
                <span className="ui-skeleton ui-skeleton-row" />
              </li>
            )}
            {q.trim() !== '' && msgHits.length > 0 && (
              <li className="ib-hits" role="presentation">
                <h2 className="ib-hits-h" id="ib-hits-h">
                  {t('list.messagesFound')}
                </h2>
                <ul className="ib-hits-list" aria-labelledby="ib-hits-h">
                  {msgHits.map((h) => (
                    <li key={h.id}>
                      <button type="button" className="ib-hit" onClick={() => openHit(h)} data-testid="inbox-search-hit">
                        <span className="ib-hit-top">
                          <span className="ib-hit-chat">{h.threadTitle}</span>
                          <span className="ib-row-when">{shortWhen(h.sentAt, locale)}</span>
                        </span>
                        <span className="ib-hit-text">
                          <span className="ib-dim">{h.fromMe ? t('list.you') : h.kind === 'group' && h.senderName ? `${nameOrPhone(h.senderName)}: ` : ''} </span>
                          {h.mediaName && !h.snippet.includes(HIT_MARK_START) && <span className="ib-tag">{h.mediaName}</span>}
                          <Highlighted text={h.snippet} wa={h.channel === 'whatsapp'} />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {msgMore && (
                  <button type="button" className="btn btn-ghost btn-sm ib-hits-more" onClick={() => void searchMsgs(true)}>
                    {t('list.moreMessages')}
                  </button>
                )}
              </li>
            )}
          </ul>
        )}
        <p className="ib-keys-hint">
          <button type="button" className="ib-link-btn" onClick={() => setHelp(true)}>
            {t('help.hint')}
          </button>
        </p>
      </div>
      <div className="ib-convo-pane">
        {openId && detailErr === 'locked' ? (
          // Un chat que la persona bloqueó, con la carpeta cerrada: el candado en lugar del chat (lib/chat-lock.ts).
          <ChatLockGate app="inbox" className="ib-convo-msg" onUnlocked={() => void loadDetail(openId)} onBack={closeConvo} />
        ) : openId && detailErr ? (
          <div className="ib-convo-msg" role="alert" data-testid="inbox-convo-error">
            <p>{errText(detailErr)}</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadDetail(openId)}>
              {t('actions.retry')}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={closeConvo}>
              {t('actions.back')}
            </button>
          </div>
        ) : openId && !detail ? (
          <div className="ib-convo-msg" aria-busy="true">
            <span className="ui-skeleton ui-skeleton-title" />
            <span className="ui-skeleton ui-skeleton-row" />
            <span className="ui-skeleton ui-skeleton-row" />
          </div>
        ) : detail && openId && detail.thread.channel === 'whatsapp' ? (
          <WaConversation
            ref={composer}
            meImage={props.meImage}
            detail={detail}
            unreadMark={unreadAtOpen?.id === detail.thread.id ? (unreadAtOpen.mark ?? null) : null}
            onJumpToMessage={(id) => {
              // Un fijado más viejo que lo cargado: el chat se vuelve a abrir alrededor de ese mensaje.
              focusRef.current = { threadId: detail.thread.id, messageId: id };
              void loadDetail(detail.thread.id);
            }}
            folders={state.folders}
            snippets={state.snippets}
            connected={detailAccount?.status === 'connected'}
            paused={!!openId && detail.thread.id !== openId}
            threads={threads}
            infoOpen={infoOpen}
            onBack={closeConvo}
            onAction={act}
            onSent={sentTo(detail.thread.id)}
            onSendDone={sendDone}
            onSendLater={(text, mentions, withFile) =>
              setPlan({ threadId: detail.thread.id, channel: detail.thread.channel, text, ...(mentions?.length ? { mentions } : {}), ...(withFile ? { file: withFile.file, onScheduled: withFile.onScheduled } : {}) })
            }
            onScheduledChange={() => {
              void loadDetail(detail.thread.id, true);
              void reloadState();
              void reloadList();
            }}
            onError={(code) => toast(errText(code), { bad: true })}
            onToast={(text, opts) => toast(text, opts)}
            onToggleInfo={() => setInfoOpen((v) => !v)}
            onRename={async (title) => {
              const r = await api(`/api/inbox/threads/${detail.thread.id}`, { method: 'PATCH', json: { title } });
              if (!r.ok) toast(errText(r.data.error), { bad: true });
              void loadDetail(detail.thread.id, true);
              void reloadList();
            }}
            onRefresh={() => {
              void loadDetail(detail.thread.id, true);
              void reloadList();
            }}
            loadOlder={loadOlder}
            onOpenThread={(id) => {
              setInfoOpen(false);
              open(id);
            }}
            onStartChat={startChatWith}
            onMessagePerson={messagePerson}
            privateReply={privateReply}
            onPrivateReplyUsed={() => setPrivateReply(null)}
            onRemind={(at) => runAction([detail.thread.id], { action: 'followUp', at })}
          />
        ) : detail && openId ? (
          <Conversation
            ref={composer}
            detail={detail}
            onRemind={(at) => runAction([detail.thread.id], { action: 'followUp', at })}
            folders={state.folders}
            snippets={state.snippets}
            connected={detailAccount?.status === 'connected'}
            paused={!!openId && detail.thread.id !== openId}
            onBack={closeConvo}
            onAction={act}
            onSent={(messages, info) => {
              const id = detail.thread.id;
              sentTo(id)(messages);
              if (info?.done) {
                // Enviar y hecho (⌘⌥Enter): el hilo sale de la bandeja, con Deshacer.
                void runAction([id], { action: 'done' }, { silent: true }).then((ok) =>
                  toast(t('toast.sentDone'), ok ? { undo: () => void runAction([id], { action: 'undone' }, { silent: true }) } : {}),
                );
              } else if (info?.autoReminder) autoReminderToast(id, info.autoReminder);
            }}
            onSendLater={(text, opts) => setPlan({ threadId: detail.thread.id, channel: detail.thread.channel, text, ...(opts?.replyAll === false ? { replyAll: false } : {}), ...(opts?.bcc?.length ? { bcc: opts.bcc } : {}), ...(opts?.from ? { from: opts.from } : {}) })}
            onScheduledChange={() => {
              void loadDetail(detail.thread.id, true);
              void reloadState();
              void reloadList();
            }}
            onRename={async (title) => {
              const r = await api(`/api/inbox/threads/${detail.thread.id}`, { method: 'PATCH', json: { title } });
              if (!r.ok) toast(errText(r.data.error), { bad: true });
              void loadDetail(detail.thread.id, true);
              void reloadList();
            }}
            onError={(code) => toast(errText(code), { bad: true })}
            loadOlder={loadOlder}
            infoOpen={infoOpen}
            onToggleInfo={() => setInfoOpen((v) => !v)}
            mailProvider={detailAccount?.mail}
            readReceipts={!!detailAccount?.readReceipts}
            mailAddress={detailAccount?.address}
            mailSendAs={detailAccount?.sendAs}
            onUnsubscribed={(name) => {
              // Como Superhuman: la baja también saca el hilo de la bandeja (Hecho), con Deshacer.
              const id = detail.thread.id;
              void runAction([id], { action: 'done' }, { silent: true }).then((ok) =>
                toast(t('toast.unsubscribed', { name }), ok ? { undo: () => void runAction([id], { action: 'undone' }, { silent: true }) } : {}),
              );
            }}
            onBlocked={(name, handle, ids) => {
              // Como Superhuman: bloquear saca sus hilos de la bandeja (Hecho); Deshacer desbloquea y los devuelve.
              void reloadList();
              void reloadState();
              toast(t('toast.blocked', { name }), {
                undo: () =>
                  void api('/api/inbox/subscriptions', { method: 'POST', json: { op: 'unblock', handle } }).then(async () => {
                    if (ids.length) await runAction(ids, { action: 'undone' }, { silent: true });
                    void reloadList();
                    void reloadState();
                  }),
              });
            }}
            onForward={(m) => {
              setCompose(false);
              setForwardOf({ accountId: detail.thread.accountId, messageId: m.id, subject: m.subject || detail.thread.title, attachments: (m.meta?.attachments ?? []).map((a) => ({ name: String(a.name ?? '') })) });
            }}
          />
        ) : (
          <div className="ib-convo-blank" data-testid="inbox-blank" data-state={blankNoAccount ? 'no-account' : 'pick'}>
            <p className="ib-dim">{blankNoAccount ? t('convo.pickNoAccount') : t('convo.pick')}</p>
            <p className="ib-dim ib-keys-inline">
              <span className="kbd">J</span> <span className="kbd">K</span> {t('convo.keysMove')} · <span className="kbd">E</span> {t('convo.keysDone')} · <span className="kbd">H</span> {t('convo.keysSnooze')} · <span className="kbd">?</span>
            </p>
            {/* Lo primero (como el Home de Superhuman Mail): los tres que más te esperan, de Por responder. */}
            {!blankNoAccount && (
              <InboxFirstUp
                account={waNumber}
                onOpen={open}
                onDone={(id) => runAction([id], { action: 'done' }, { silent: true })}
                onUndo={(id) => runAction([id], { action: 'undone' }, { silent: true })}
              />
            )}
            {/* Sin nada abierto, el día de la persona al lado de la bandeja (como Superhuman). */}
            <InboxAgenda variant="pane" />
          </div>
        )}
      </div>
      {/* El panel de HubSpot fijado al costado sigue al chat 1:1 de WhatsApp abierto. */}
      {detail && detail.thread.channel === 'whatsapp' && detail.thread.kind !== 'group' && <HubspotDock source={{ app: 'inbox', threadId: detail.thread.id }} isAdmin={false} />}
      {showInfo && detail && detail.thread.channel === 'gmail' && (
        <EmailPersonPanel
          thread={detail.thread}
          me={props.me ?? ''}
          whatsapp={accounts.some((a) => a.kind === 'whatsapp' && a.status === 'connected')}
          onClose={() => setInfoOpen(false)}
          onOpenThread={(id) => {
            // Otro hilo con la misma persona: el panel sigue a la vista, como en Superhuman.
            infoFor.current = id;
            open(id);
          }}
          onStartChat={startChatWith}
          onSearch={(text) => setQ(text)}
          onError={(code) => toast(errText(code), { bad: true })}
          onToast={(text) => toast(text)}
        />
      )}
      {showInfo && detail && detail.thread.channel === 'whatsapp' && (
        <ContactPanel
          thread={detail.thread}
          wa={detail.wa ?? null}
          onClose={() => setInfoOpen(false)}
          onOpenThread={(id) => {
            setInfoOpen(false);
            open(id);
          }}
          onStartChat={startChatWith}
          onMute={(until) => void runAction([detail.thread.id], { action: 'mute', until })}
          onKeepArchived={detail.thread.channel === 'whatsapp' ? (on) => void keepArchived([detail.thread.id], on) : undefined}
          onError={(code) => toast(errText(code), { bad: true })}
          onToast={(text) => toast(text)}
          onChanged={() => void loadDetail(detail.thread.id, true)}
          onTitle={(title) => {
            // El nombre nuevo del grupo enseguida en el encabezado y la lista (y el de antes si no salió).
            const id = detail.thread.id;
            setDetail((d) => (d && d.thread.id === id ? { ...d, thread: { ...d.thread, title } } : d));
            setThreads((xs) => xs.map((x) => (x.id === id ? { ...x, title } : x)));
          }}
          me={props.me ?? ''}
          aiUnread={unreadAtOpen?.id === detail.thread.id ? unreadAtOpen.n : 0}
          aiUnreadFrom={unreadAtOpen?.id === detail.thread.id ? unreadAtOpen.from : undefined}
          starredKey={detail.messages.filter((m) => m.starred).map((m) => m.id).join(',')}
          onJumpToMessage={(id) => {
            // Un destacado: la conversación se abre alrededor de ese mensaje y lo marca. En el teléfono la info tapa el chat.
            if (window.matchMedia('(max-width: 1023px)').matches) setInfoOpen(false);
            focusRef.current = { threadId: detail.thread.id, messageId: id };
            void loadDetail(detail.thread.id);
          }}
        />
      )}

      <WhenDialog
        kind={when?.kind ?? null}
        onClose={() => setWhen(null)}
        onPick={async (iso) => {
          const w = when;
          setWhen(null);
          if (!w) return;
          if (w.kind === 'sendLater') {
            const r = await api(`/api/inbox/threads/${w.ids[0]}/messages`, { method: 'POST', json: { body: w.text, sendAt: iso } });
            if (!r.ok) {
              toast(errText(r.data.error), { bad: true });
              return;
            }
            composer.current?.clear();
            toast(t('toast.scheduled', { when: longWhen(iso, locale) }));
            void loadDetail(w.ids[0], true);
            void reloadState();
            void reloadList();
            return;
          }
          await runAction(w.ids, w.kind === 'snooze' ? { action: 'snooze', until: iso } : { action: 'followUp', at: iso });
        }}
      />
      <ScheduleDialog
        target={plan}
        onClose={() => setPlan(null)}
        onDone={(_scheduled, sendAt) => {
          const p = plan;
          setPlan(null);
          if (!p) return;
          // Desde la vista previa de un archivo: se cierra la vista previa (el texto del campo sigue ahí).
          if (p.onScheduled) p.onScheduled();
          else composer.current?.clear();
          toast(t('toast.scheduled', { when: longWhen(sendAt, locale) }));
          void loadDetail(p.threadId, true);
          void reloadState();
          void reloadList();
        }}
      />
      <ClearChatDialog
        open={!!clearing}
        name={clearing?.name ?? ''}
        shared={false}
        busy={clearBusy}
        onConfirm={({ keepStarred }) => {
          if (clearing) void clearChat(clearing.id, keepStarred);
        }}
        onCancel={() => setClearing(null)}
      />
      {/* El PIN de "Chats bloqueados" (ponerlo, abrir la carpeta, cambiarlo). */}
      {chatLock.dialogs}
      <MoveDialog
        open={!!moveIds}
        folders={state.folders}
        current={moveIds && moveIds.length === 1 ? (threads.find((x) => x.id === moveIds[0])?.folderIds ?? detail?.thread.folderIds ?? []) : []}
        onClose={() => setMoveIds(null)}
        onPick={async (folderId, add) => {
          const ids = moveIds ?? [];
          setMoveIds(null);
          await runAction(ids, add ? { action: 'addFolder', folderId } : { action: 'removeFolder', folderId });
        }}
        onClear={() => {
          const ids = moveIds ?? [];
          const inIt = ids.length === 1 ? (threads.find((x) => x.id === ids[0])?.folderIds ?? detail?.thread.folderIds ?? []) : [];
          setMoveIds(null);
          void (async () => {
            for (const folderId of inIt) await runAction(ids, { action: 'removeFolder', folderId });
          })();
        }}
        onCreate={async (name) => {
          const ids = moveIds ?? [];
          const color = FOLDER_COLORS[state.folders.length % FOLDER_COLORS.length];
          const r = await api<{ folder: FolderDto }>('/api/inbox/folders', { method: 'POST', json: { name, color, parentId: null } });
          if (!r.ok || !r.data.folder) return errText(r.data.error);
          setMoveIds(null);
          notifyInboxChanged();
          await runAction(ids, { action: 'addFolder', folderId: r.data.folder.id });
          void reloadState();
          toast(t('toast.folderCreated', { name: r.data.folder.name }));
        }}
      />
      <MoreDialog
        open={moreOpen}
        thread={(moreFor ? threads.find((x) => x.id === moreFor) : null) ?? detail?.thread ?? current}
        onClose={() => {
          setMoreOpen(false);
          setMoreConfirm(false);
        }}
        startConfirm={moreConfirm}
        onAction={(a) => void moreAction(a)}
        lockLabel={(() => {
          const th = (moreFor ? threads.find((x) => x.id === moreFor) : null) ?? detail?.thread ?? current;
          return th?.channel === 'whatsapp' ? (view === 'locked' ? tl('unlockChat') : tl('lockChat')) : undefined;
        })()}
      />
      <InboxNewChat
        open={newChat}
        accounts={accounts}
        preferAccountId={waNumber || undefined}
        startInGroup={newGroup}
        errText={errText}
        onClose={() => setNewChat(false)}
        onOpen={(id) => {
          setNewChat(false);
          open(id);
        }}
        onCreated={(th) => {
          setNewChat(false);
          setThreads((xs) => [th, ...xs.filter((x) => x.id !== th.id)]);
          setCursor(0);
          setOpenId(th.id);
          void reloadState();
        }}
        onNewEmail={() => {
          setNewChat(false);
          setCompose('gmail');
        }}
      />
      <ComposeDialog
        open={!!compose || !!forwardOf}
        channel={compose === 'gmail' || forwardOf ? 'gmail' : undefined}
        forward={forwardOf}
        accounts={accounts}
        onClose={() => {
          setCompose(false);
          setForwardOf(null);
        }}
        onCreated={(th) => {
          setCompose(false);
          setForwardOf(null);
          setThreads((xs) => [th, ...xs.filter((x) => x.id !== th.id)]);
          setCursor(0);
          setOpenId(th.id);
          void reloadState();
          // Un correo nuevo que pide respuesta llega con su recordatorio automático puesto (un reenvío, nunca).
          if (th.channel === 'gmail' && th.followUpAt && !forwardOf) autoReminderToast(th.id, th.followUpAt);
        }}
      />
      <SubscriptionsDialog
        open={subsOpen}
        connected={accounts.some((a) => a.kind === 'gmail' && a.status === 'connected')}
        onClose={() => setSubsOpen(false)}
        onChanged={() => {
          void reloadList();
          void reloadState();
        }}
        onOpenThread={(id) => {
          setSubsOpen(false);
          setOpenId(id);
        }}
      />
      <ZeroDialog
        open={zeroOpen && canZero}
        scope={{ view: folder ? 'inbox' : view, ...(folder ? { folder: folder.id } : {}), ...(waNumber ? { account: waNumber } : {}) }}
        where={viewTitle}
        onClose={() => setZeroOpen(false)}
        onDone={(ids, more) => {
          setZeroOpen(false);
          setSelected(new Set());
          const refresh = () => {
            void reloadList();
            void reloadState();
            notifyInboxChanged();
          };
          refresh();
          if (openId && ids.includes(openId)) void loadDetail(openId, true);
          const undo = ids.length
            ? () => void api('/api/inbox/threads', { method: 'POST', json: { ids, action: 'undone' } }).then(refresh)
            : undefined;
          toast(t(more ? 'zero.toastMore' : 'zero.toast', { n: ids.length }), { undo });
        }}
      />
      <HelpDialog open={help} onClose={() => setHelp(false)} />
      <WhatsappQrDialog open={qrOpen} onClose={() => setQrOpen(false)} onLinked={() => void reloadState()} />
      <FolderDialog
        folder={folderEdit === 'new' ? null : folderEdit}
        folders={state.folders}
        open={!!folderEdit}
        onClose={() => setFolderEdit(null)}
        onSaved={(f, deleted) => {
          setFolderEdit(null);
          notifyInboxChanged();
          void reloadState();
          if (deleted) go({ view: 'inbox', folderId: null });
          else if (f && folder && f.id === folder.id) void reloadList();
          else if (f && folderEdit === 'new' && moveIds === null) toast(t('toast.folderCreated', { name: f.name }));
        }}
      />
      {gestures.layer}
      <ContextMenu anchor={rowMenu.open?.anchor ?? null} items={rowMenu.open ? rowMenuItems(rowMenu.open.id) : []} onClose={rowMenu.close} />
      <div ref={toastLift} className="ui-toasts" role="status" aria-live="polite">
        {toasts.map((x) => (
          <div key={x.id} className={`ui-toast${x.bad ? ' ui-toast-bad' : ''} ib-toast`}>
            <span>{x.text}</span>
            {x.undo && (
              <button
                type="button"
                className="ib-link-btn"
                data-testid="toast-action"
                onClick={() => {
                  x.undo?.();
                  lastUndo.current = null;
                  setToasts((xs) => xs.filter((i) => i.id !== x.id));
                }}
              >
                {t('toast.undo')}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Las carpetas de un chat en su fila (hasta dos y "+n"), sin la que se está mirando; con onlyAi, solo las etiquetas por IA. */
function RowLabels({ ids, folders, skip, onlyAi = false }: { ids: string[]; folders: Map<string, FolderDto>; skip: string | null; onlyAi?: boolean }) {
  const list = ids
    .filter((id) => id !== skip)
    .map((id) => folders.get(id))
    .filter((f): f is FolderDto => !!f && (!onlyAi || !!f.ai));
  if (!list.length) return null;
  return (
    <>
      {list.slice(0, 2).map((f) => (
        <span key={f.id} className="ib-tag ib-label-tag" data-testid="inbox-row-label" style={{ ['--ib-label' as string]: f.color || undefined }}>
          <span className="ib-label-dot" aria-hidden />
          <span className="ib-label-name">{f.name}</span>
        </span>
      ))}
      {list.length > 2 && <span className="ib-tag">+{list.length - 2}</span>}
    </>
  );
}
