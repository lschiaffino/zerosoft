'use client';

import LocalText from '@/components/ui/LocalText';
import { useMounted } from '@/components/ui/useMounted';
import { CALL_CHANNELS, channelHasDuration, channelIcon, channelOutcomes, formatCallDuration, isDefaultOutcome } from '@/lib/crm-calls';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { COMPOSE_EVENT, type ComposeType } from './recordLayout';
import { useTranslations } from 'next-intl';
import { announceQueued, isQueuedResponse } from '@/lib/offline-queue';
import { Link, useRouter } from '@/i18n/navigation';
import type { EmailThreadView } from '@/lib/crm-email';
import { replyRecipients, resolveRecipients } from '@/lib/crm-email-recipients';
import { forwardBody, forwardSubject } from '@/lib/crm-email-forward';
import { EMAIL_ATTACHMENTS_MAX, EMAIL_ATTACHMENTS_MAX_BYTES, EMAIL_BODY_IMAGES_MAX } from '@/lib/crm-email-attachments-shared';
import type { UploadResult } from '@/components/track/RichEditor';
import { isImageRecordType, uploadRecordImage as uploadImage } from '@/lib/crm-record-image-upload';
import { FOLLOW_UP_DEFAULT, FOLLOW_UP_OPTIONS, followUpDueDate, isFollowUpOption, type FollowUpOption } from '@/lib/crm-followup';
import { SEND_LATER_OPTIONS, checkSendAt, isSendLaterOption, sendLaterAt, type SendLaterOption } from '@/lib/crm-email-schedule-shared';
import EmailThread from './EmailThread';
import ScheduledEmails, { formatSendAt } from './ScheduledEmails';
import CrmIcon, { type CrmIconName } from './CrmIcon';
import { useCrmOptions } from './CrmViewer';
import FilesPanel, { formatBytes, type FileItem } from './FilesPanel';
import type { EmailDraftView as SavedEmailDraft } from '@/lib/crm-email-drafts';
import CallDetails from './CallDetails';
import type { CallView } from '@/lib/crm-voice';
import MentionTextarea from './MentionTextarea';
import NoteEditor, { RichNoteBody } from './RichNote';
import ActivityComments from './ActivityComments';
import { NOTE_IMAGES_MAX, NOTE_MD_MAX, noteMarkdownToText, plainToMarkdown } from '@/lib/crm-note-format';
import type { Mentionable } from '@/lib/crm-mentions';
import CallSummaryBlock, { type CallSummaryState } from './CallSummaryBlock';
import CallFollowupBlock from './CallFollowupBlock';
import TimelineMenu from './TimelineMenu';
import EmailInsertLinks, { type InsertableLinks } from './EmailInsertLinks';
import RecordCombobox, { type ComboOption } from './RecordCombobox';
import { searchAssociable } from './assocSearch';
import {
  applyFilters,
  groupTimeline,
  relativeTime,
  tabCountsWithTotals,
  timelineAuthors,
  TIMELINE_TYPES,
  type AutoAssociation,
  ASSOC_KINDS,
  ASSOC_MAX,
  ASSOC_PATH,
  assocDraftOf,
  EMPTY_ASSOC,
  type AssocDraft,
  type AssocKind,
  type TimelineTab,
  type TimelineTotals,
  type TimelineType,
} from './timelineModel';
import { parseDbUtc } from '@/lib/utils';
import { formatMoney } from '@/lib/crm-money';
import { TASK_STATUSES, taskStatusOf, type TaskStatus } from '@/lib/tasks-shared';
import { MEETING_OUTCOMES } from '@/lib/crm-meetings-shared';

/** Lo que suma la respuesta al guardar una nota o tarea con @menciones (lib/crm-mention-notify.ts). */
interface MentionsReply {
  mentions_not_notified?: Array<{ id: string; name: string }>;
}

/** lead y objectRecord: leads y registros de objetos propios (sin emails). */
export type TimelineRecordType = 'contact' | 'company' | 'deal' | 'lead' | 'ticket' | 'objectRecord';

export interface TimelineItem {
  id: string;
  type: 'note' | 'task' | 'call' | 'meeting' | 'email' | 'whatsapp' | 'change' | 'app';
  /** Tarea de llamada o email (077). */
  task_kind?: '' | 'call' | 'email';
  subject: string;
  body: string;
  /** Notas: 'md' = con formato (C1); sin dato o 'text', texto plano. */
  body_format?: 'text' | 'md';
  /** Comentarios del hilo de la actividad (C1) y la actividad donde cuelga (un thread de emails: la suya). */
  comment_count?: number;
  comment_activity_id?: string;
  due_at: string | null;
  done: 0 | 1;
  /** Tareas: estado de la abierta (lib/tasks-shared.ts); '' = no empezada. */
  task_status?: string;
  pinned: 0 | 1;
  direction: string;
  outcome: string;
  /** Llamadas: 'whatsapp' si el toque fue por WhatsApp. */
  channel?: string;
  duration_min: number | null;
  contact_name?: string | null;
  company_name?: string | null;
  deal_name?: string | null;
  created_at: string;
  /** Thread de emails (Gmail o enviados desde el CRM) o chat de Lines: read-only. */
  external?: boolean;
  from_email?: string;
  thread?: EmailThreadView;
  /** Adjuntos de la actividad. */
  files?: FileItem[];
  /** Reunión con invitación de calendario (lib/crm-meeting-invite.ts): JSON { to, tz }; '' = sin invitación. */
  invite_to?: string;
  /** Registros de la actividad. */
  contact_id?: string | null;
  company_id?: string | null;
  deal_id?: string | null;
  /** Más contactos, empresas y deals que el principal de cada tipo (lib/crm-activity-links.ts). */
  links?: Array<{ kind: AssocKind; id: string; name: string }>;
  /** Llamadas y reuniones: resumen con IA guardado. */
  ai_summary?: CallSummaryState | null;
  /** Llamada desde el navegador: grabación, transcripción y resumen. */
  voice?: CallView;
  /** Tareas: de dónde vienen fuera del CRM (lib/tasks.ts), con link de vuelta. */
  source?: { href: string; app: 'groups' | 'chat' | 'docs' | 'track'; label: string };
  /** Tarea de un chat de Lines que quien mira no ve: el título es el marcador, sin notas y sin editar el texto. */
  chat_private?: 1;
  /** 1 = viene de un registro asociado (lib/crm-timeline.ts). */
  rollup?: 0 | 1;
  /** Quién la registró (owner; sin owner, el dueño del workspace). */
  author_id?: string;
  author_name?: string | null;
  /** Chat de Lines vinculado (lib/crm-timeline.ts listRecordChats). */
  wa?: { chatId: string; group: boolean; messages: Array<{ id: string; at: string; out: boolean; who: string; text: string }> };
  /** Evento que escribió una app por la API (lib/crm-app-events.ts): read-only, con la app, sus datos y su link. */
  app_event?: { app: string; eventType: string; url: string; details: Array<{ label: string; value: string }> };
  /** Cambio de una propiedad (lib/crm-timeline.ts listPropertyChanges): una línea, sin acciones. */
  change?: {
    field: string;
    label?: string;
    from: string;
    to: string;
    reason: string;
    actor?: string;
    fromPrivate?: boolean;
    toPrivate?: boolean;
    valueType?: string;
    currency?: string;
  };
}

/** Nombres de las propiedades de fábrica y de sus valores, los mismos del panel Historial de la ficha. */
export interface ChangeLabels {
  fields: Record<string, string>;
  values?: Record<string, Record<string, string>>;
}

/** Herramientas del composer de email: templates/snippets, IA y tracking. */
export interface EmailTools {
  templates: Array<{ id: string; kind: 'template' | 'snippet'; name: string; subject: string; body: string; bodyFormat?: 'text' | 'md' }>;
  aiEnabled: boolean;
  trackingDefault: boolean;
  /** Para el render de variables (preview) y el contexto de la IA. */
  contactId?: string;
  dealId?: string;
}

interface TimelineProps {
  recordType: TimelineRecordType;
  recordId: string;
  items: TimelineItem[];
  emptyLabel: string;
  locale: string;
  /** Email precargado en el composer cuando type === email. */
  defaultEmail?: string;
  emailTools?: EmailTools;
  /** Personas del workspace que se pueden @mencionar en notas y tareas (y asignar). */
  mentionables?: Mentionable[];
  /** Acción rápida de la ficha (`?compose=`): abre el composer en ese tipo y le da el foco. */
  compose?: ComposeType | null;
  /** Persona que mira: queda como dueña de lo que registra. */
  currentPersonId?: string;
  /** Hay más actividad que la primera página (GET /api/crm/timeline). */
  hasMore?: boolean;
  /**
   * Dónde sigue cada lista y los totales del historial (buildRecordTimeline): las actividades de a 100 y los
   * threads de email de a 50; null = no quedan. Sin el dato, "Cargar más" pide solo actividades.
   */
  paging?: { nextOffset: number | null; nextEmailOffset: number | null; totals: TimelineTotals | null };
  /**
   * Registros a los que se asocia sola la actividad nueva (en un contacto: su empresa principal y su deal abierto
   * más reciente), tildados en el composer; destildar uno lo deja afuera.
   */
  autoAssociations?: AutoAssociation[];
  /** Nombres para los cambios de propiedades; sin ellos, solo se ven los de campos propios y el lifecycle automático. */
  changeLabels?: ChangeLabels;
}

/** Lo que falta cargar con "Cargar más": la siguiente página de actividades y la de threads (null: no quedan). */
interface MoreState {
  hasMore: boolean;
  offset: number | null;
  emailOffset: number | null;
  /** Ya se cargó algo aparte de la primera página. */
  loaded: boolean;
}

/** Tipos donde el texto acepta @menciones (y avisan). */
const MENTION_TYPES = new Set(['note', 'task']);
/** El cuerpo de un email no menciona a nadie del workspace. */
const NO_PEOPLE: Mentionable[] = [];
/** Tope del cuerpo de un email (el markdown del editor), el mismo que revisa la API. */
const EMAIL_BODY_MAX = 20_000;

type ComposerKind = 'note' | 'email' | 'logEmail' | 'call' | 'task' | 'meeting';
const ACTIVITY_OF: Record<ComposerKind, 'note' | 'email' | 'call' | 'task' | 'meeting'> = {
  note: 'note',
  email: 'email',
  logEmail: 'email',
  call: 'call',
  task: 'task',
  meeting: 'meeting',
};
/** Botones de creación por pestaña, con los nombres de HubSpot. */
const CREATE_BY_TAB: Record<TimelineTab, ComposerKind[]> = {
  all: ['note', 'email', 'logEmail', 'call', 'task', 'meeting'],
  note: ['note'],
  email: ['email', 'logEmail'],
  call: ['call'],
  task: ['task'],
  meeting: ['meeting'],
  whatsapp: [],
};

const TYPE_ICON: Record<string, CrmIconName> = {
  note: 'note',
  email: 'mail',
  call: 'phone',
  task: 'task',
  meeting: 'calendar',
  whatsapp: 'message',
  app: 'plug',
};

const STORE_TYPES = 'zs:crm:timeline:types';
const STORE_ASSOC = 'zs:crm:timeline:associated';
const STORE_CHANGES = 'zs:crm:timeline:changes';
const STORE_APPS = 'zs:crm:timeline:apps';

function readStore(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStore(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* sin storage: el filtro vale hasta recargar */
  }
}

/** Cmd+Enter (Mac) o Ctrl+Enter, sin una sugerencia de @mención abierta que ya lo usó. */
/** "Crear una tarea de seguimiento": lo último elegido, en este navegador (una comodidad, no un dato). */
const FOLLOW_UP_PREF = 'zs:crm:follow-up';
function readFollowUpPref(): { on: boolean; when: FollowUpOption } | null {
  try {
    const raw = window.localStorage.getItem(FOLLOW_UP_PREF);
    if (!raw) return null;
    const v = JSON.parse(raw) as { on?: unknown; when?: unknown };
    return { on: v.on === true, when: isFollowUpOption(v.when) ? v.when : FOLLOW_UP_DEFAULT };
  } catch {
    return null;
  }
}
function writeFollowUpPref(v: { on: boolean; when: FollowUpOption }): void {
  try {
    window.localStorage.setItem(FOLLOW_UP_PREF, JSON.stringify(v));
  } catch {
    /* sin almacenamiento (ventana privada): se elige de nuevo la próxima vez */
  }
}

function isModEnter(e: { key: string; metaKey: boolean; ctrlKey: boolean; defaultPrevented: boolean; nativeEvent: { isComposing?: boolean } }): boolean {
  return e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.defaultPrevented && !e.nativeEvent.isComposing;
}

function formatWhen(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(parseDbUtc(iso));
}

function formatDay(iso: string, locale: string): string {
  // Una fecha sola (vencimiento de tarea) es un día de calendario, no un instante: sin correrla de zona.
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(iso);
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: 'numeric', ...(dateOnly ? { timeZone: 'UTC' } : {}) }).format(parseDbUtc(iso));
}

/** Casilla de los ítems de tilde de los menús. */
function Check({ on }: { on: boolean }) {
  return <span className="atl-box" aria-hidden>{on && <CrmIcon name="check" size={12} />}</span>;
}

/** Ahora, como valor de un input datetime-local en la hora de quien mira. */
function nowLocalInput(): string {
  const d = new Date();
  d.setSeconds(0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** Valor de un datetime-local (hora local) → instante UTC ISO. */
function localInputToIso(v: string): string | undefined {
  if (!v) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/**
 * Timeline de la ficha, como el de HubSpot: pestañas por tipo con contador (Actividad, Notas, Emails,
 * Llamadas, Tareas, Reuniones y WhatsApp de Lines), filtro de tipos y de personas, búsqueda, actividad de
 * los registros asociados (empresas y deals), agrupado (Fijada, Próximas, Este mes, por mes), expandir o
 * contraer todo, y los botones de HubSpot para crear o registrar cada tipo. Cada tarjeta lleva ícono,
 * autor, fecha relativa (la absoluta al pasar el mouse), registros asociados y un menú con fijar,
 * editar, asociaciones y eliminar. El padre (server) pasa la primera página; tras cada cambio,
 * router.refresh(). "Cargar más" pide las siguientes (GET /api/crm/timeline).
 */
export default function Timeline({
  recordType,
  recordId,
  items,
  emptyLabel,
  locale,
  defaultEmail = '',
  emailTools,
  mentionables = [],
  compose = null,
  currentPersonId,
  hasMore = false,
  paging,
  autoAssociations = [],
  changeLabels,
}: TimelineProps) {
  const t = useTranslations('crm');
  const tl = useTranslations('crm.timeline');
  const ti = useTranslations('crm.meetingInvite');
  const crmOpts = useCrmOptions();
  const router = useRouter();
  const mounted = useMounted();
  // Un ticket manda emails a sus contactos: hace falta que tenga uno con dirección (llega en `defaultEmail`).
  const canEmail = recordType !== 'lead' && recordType !== 'objectRecord' && (recordType !== 'ticket' || defaultEmail !== '');
  const recordKind = recordType === 'contact' || recordType === 'company' || recordType === 'deal' ? recordType : null;
  // Las fichas con el composer de email completo (adjuntos, enviar más tarde, borradores, insertar link): también el ticket.
  const emailKind = recordKind ?? (recordType === 'ticket' ? ('ticket' as const) : null);
  // Las que guardan imágenes propias en sus notas (y en el email, si lo mandan): todas, también leads y objetos propios.
  const imageKind = isImageRecordType(recordType) ? recordType : null;
  const hasAssociated = recordType === 'company' || recordType === 'deal';
  const tabs: TimelineTab[] = ['all', 'note', ...(canEmail ? (['email'] as const) : []), 'call', 'task', 'meeting'];

  // ---------- Lista y filtros ----------
  const [more, setMore] = useState<TimelineItem[]>([]);
  // Dónde sigue cada lista después de la primera página: actividades (offset) y threads de email (emailOffset).
  const firstPage = (): MoreState => ({
    hasMore,
    offset: paging ? paging.nextOffset : 100,
    emailOffset: paging ? paging.nextEmailOffset : null,
    loaded: false,
  });
  const [moreState, setMoreState] = useState<MoreState>(firstPage);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);
  useEffect(() => {
    // La primera página volvió del server (router.refresh): lo cargado aparte sigue, sin repetir.
    setMoreState((s) => (s.loaded ? s : firstPage()));
  }, [hasMore, paging?.nextOffset, paging?.nextEmailOffset]); // eslint-disable-line react-hooks/exhaustive-deps
  /**
   * Después de un cambio: la primera página vuelve del server y lo cargado con "Cargar más" se descarta
   * (se vuelve a pedir), así nada queda viejo, repetido o salteado por un offset corrido.
   */
  function refresh() {
    setMore([]);
    setMoreState(firstPage());
    router.refresh();
  }
  /** Nombre de la propiedad de un cambio; null si la ficha no la nombra (no se muestra). */
  const changeFieldName = (c: NonNullable<TimelineItem['change']>): string | null => {
    if (c.field.startsWith('custom.')) return c.label || null;
    return changeLabels?.fields[c.field] ?? (c.field === 'lifecycle_stage' && c.reason ? c.field : null);
  };
  // changeValue y changeText corren dentro del memo de abajo: van antes y solo leen lo que ya está definido.
  /** Valor de un cambio, con el nombre de la opción, del enum, la fecha o el monto; '' si quedó vacío. */
  function changeValue(c: NonNullable<TimelineItem['change']>, v: string): string {
    const field = c.field;
    // Primero el nombre de la ficha: también nombra el vacío ("Automática" en forecast).
    const mapped = changeLabels?.values?.[field]?.[v];
    if (mapped) return mapped;
    if (!v) return '';
    if (field === 'lifecycle_stage') return crmOpts.label('lifecycle', v);
    if (field === 'lead_status') return crmOpts.label('leadStatus', v);
    const kind = c.valueType ?? (field === 'close_date' ? 'date' : field === 'amount' || field === 'employees' || field === 'annual_revenue' ? 'number' : '');
    if (kind === 'datetime' && !Number.isNaN(Date.parse(v))) return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(v));
    if (kind === 'date' && /^\d{4}-\d{2}-\d{2}/.test(v)) return formatDay(v.slice(0, 10), locale);
    if (kind === 'boolean') return v === 'true' ? t('common.yes') : v === 'false' ? t('common.no') : v;
    if ((kind === 'number' || kind === 'currency') && v.trim() !== '' && Number.isFinite(Number(v))) {
      return kind === 'currency' ? formatMoney(Number(v), c.currency || 'USD', locale, true) : new Intl.NumberFormat(locale).format(Number(v));
    }
    return v.length > 80 ? `${v.slice(0, 79)}…` : v;
  }

  /** La frase de un cambio y quién lo hizo (o por qué, si fue automático): la línea y la búsqueda usan lo mismo. */
  function changeText(c: NonNullable<TimelineItem['change']>): { text: string; by: string } {
    const reason = c.reason && t.has(`propertyOptions.reasons.${c.reason}`) ? t(`propertyOptions.reasons.${c.reason}`) : '';
    const from = c.fromPrivate ? '—' : changeValue(c, c.from);
    const to = c.toPrivate ? '—' : changeValue(c, c.to);
    const field = changeFieldName(c) ?? c.field;
    const text =
      c.field === 'lifecycle_stage' && c.reason
        ? t('propertyOptions.changedTo', { from: from || '—', to: to || '—' })
        : !from
          ? tl('change.set', { field, to })
          : !to
            ? tl('change.cleared', { field, from })
            : tl('change.changed', { field, from, to });
    return { text, by: reason || c.actor || '' };
  }

  const all = useMemo(() => {
    const ids = new Set(items.map((i) => i.id));
    return (
      [...items, ...more.filter((i) => !ids.has(i.id))]
        .filter((i) => i.type !== 'change' || (i.change && changeFieldName(i.change) !== null))
        // La búsqueda encuentra un cambio por su frase y por quién lo hizo (lo mismo que se lee en la línea).
        .map((i) => {
          if (i.type !== 'change' || !i.change) return i;
          const { text, by } = changeText(i.change);
          return { ...i, subject: by ? `${text} · ${by}` : text };
        })
    );
  }, [items, more, changeLabels, crmOpts, locale, t, tl]); // eslint-disable-line react-hooks/exhaustive-deps

  const [tab, setTab] = useState<TimelineTab>('all');
  const [types, setTypes] = useState<TimelineType[]>([...TIMELINE_TYPES]);
  const [users, setUsers] = useState<string[] | null>(null);
  const [query, setQuery] = useState('');
  const [associated, setAssociated] = useState(true);
  const [showChanges, setShowChanges] = useState(true);
  const [showApps, setShowApps] = useState(true);
  useEffect(() => {
    const ty = readStore(STORE_TYPES);
    if (ty) {
      const list = ty.split(',').filter((x): x is TimelineType => (TIMELINE_TYPES as readonly string[]).includes(x));
      if (list.length) setTypes(list);
    }
    if (readStore(STORE_ASSOC) === '0') setAssociated(false);
    if (readStore(STORE_CHANGES) === '0') setShowChanges(false);
    if (readStore(STORE_APPS) === '0') setShowApps(false);
  }, []);
  function chooseTypes(next: TimelineType[]) {
    setTypes(next);
    writeStore(STORE_TYPES, next.join(','));
  }
  function chooseAssociated(v: boolean) {
    setAssociated(v);
    writeStore(STORE_ASSOC, v ? '1' : '0');
  }
  function chooseChanges(v: boolean) {
    setShowChanges(v);
    writeStore(STORE_CHANGES, v ? '1' : '0');
  }
  function chooseApps(v: boolean) {
    setShowApps(v);
    writeStore(STORE_APPS, v ? '1' : '0');
  }

  const showAssociated = hasAssociated ? associated : true;
  const counts = tabCountsWithTotals(all, showAssociated, paging?.totals);
  const hasWhatsapp = all.some((i) => i.type === 'whatsapp');
  const visibleTabs = hasWhatsapp ? [...tabs, 'whatsapp' as const] : tabs;
  const filtered = applyFilters(all, { tab, types, users, query, associated: showAssociated, changes: showChanges, apps: showApps });
  const hasChanges = all.some((i) => i.type === 'change');
  const hasApps = all.some((i) => i.type === 'app');
  const authors = timelineAuthors(all.filter((i) => showAssociated || !i.rollup));
  const typeOptions = TIMELINE_TYPES.filter((v) => (v !== 'email' || canEmail) && (v !== 'whatsapp' || hasWhatsapp));
  // "Seleccionar todo" también prende los cambios de propiedades y los eventos de apps (si hay).
  const allTypesOn = typeOptions.every((v) => types.includes(v)) && (!hasChanges || showChanges) && (!hasApps || showApps);
  const typesFiltered = tab === 'all' && !allTypesOn;
  const typesOnCount =
    typeOptions.filter((v) => types.includes(v)).length + (hasChanges && showChanges ? 1 : 0) + (hasApps && showApps ? 1 : 0);
  const anyFilter = query.trim() !== '' || users !== null || typesFiltered;
  const now = useMemo(() => new Date(), [all]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = mounted ? groupTimeline(filtered, now) : [{ key: 'all', kind: 'month' as const, items: filtered }];

  // Expandir y contraer: por defecto abiertas; "Contraer todo" invierte el default y cada una alterna.
  const [collapsedAll, setCollapsedAll] = useState(false);
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  const isOpen = (id: string) => !collapsedAll !== toggled.has(id);
  function toggleOne(id: string) {
    setToggled((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }
  function setAllOpen(open: boolean) {
    setCollapsedAll(!open);
    setToggled(new Set());
  }

  function clearFilters() {
    setQuery('');
    setUsers(null);
    chooseTypes([...TIMELINE_TYPES]);
    if (!showChanges) chooseChanges(true);
    if (!showApps) chooseApps(true);
  }

  /**
   * "Cargar más": la página siguiente de actividades y de threads. Con `all`, sigue hasta el final del historial
   * (la búsqueda y el filtro de personas lo piden para encontrar también lo que todavía no se cargó).
   */
  async function loadMore(all = false) {
    if (!recordKind || loadingMore) return;
    setLoadingMore(true);
    setMoreError(false);
    let state = moreState;
    const fetched: TimelineItem[] = [];
    let failed = false;
    for (let pages = 0; state.hasMore && pages < (all ? 100 : 1); pages++) {
      const q = new URLSearchParams({ kind: recordKind, id: recordId, offset: state.offset === null ? 'none' : String(state.offset) });
      if (paging) q.set('emailOffset', state.emailOffset === null ? 'none' : String(state.emailOffset));
      const res = await fetch(`/api/crm/timeline?${q}`).catch(() => null);
      const data = (await res?.json().catch(() => null)) as {
        items?: TimelineItem[];
        hasMore?: boolean;
        nextOffset?: number | null;
        nextEmailOffset?: number | null;
      } | null;
      if (!res?.ok || !data?.items) {
        failed = true;
        break;
      }
      fetched.push(...data.items);
      state = {
        hasMore: !!data.hasMore,
        offset: data.nextOffset === undefined ? (state.offset ?? 0) + 100 : data.nextOffset,
        emailOffset: data.nextEmailOffset ?? null,
        loaded: true,
      };
    }
    setLoadingMore(false);
    if (failed) setMoreError(true);
    if (!fetched.length && !state.loaded) return;
    setMore((m) => {
      const seen = new Set(m.map((x) => x.id));
      return [...m, ...fetched.filter((x) => !seen.has(x.id) && !!seen.add(x.id))];
    });
    setMoreState(state);
  }
  // Buscar o filtrar por persona mira todo el historial: trae lo que falta (una vez; si falla, queda el botón).
  const searching = query.trim() !== '' || users !== null;
  useEffect(() => {
    if (searching && moreState.hasMore && !loadingMore && !moreError) void loadMore(true);
  }, [searching, moreState.hasMore, loadingMore, moreError]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Composer ----------
  const [composing, setComposing] = useState<ComposerKind | null>(null);
  /** Asociaciones automáticas que la persona destildó en el composer (por id). */
  const [assocSkipped, setAssocSkipped] = useState<string[]>([]);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  /** El cuerpo de ahora, para lo que el editor llama más tarde (subir una imagen). */
  const bodyRef = useRef(body);
  bodyRef.current = body;
  const [emailTo, setEmailTo] = useState(defaultEmail);
  /** Email: con copia y con copia oculta. Los campos aparecen al pedirlos (o si ya tienen algo). */
  const [emailCc, setEmailCc] = useState('');
  const [emailBcc, setEmailBcc] = useState('');
  const [showCc, setShowCc] = useState(false);
  const [showBcc, setShowBcc] = useState(false);
  /** Firma de quien escribe: se pide la primera vez que abre el composer de email (null = todavía no llegó). */
  const [signature, setSignature] = useState<string | null>(null);
  const [signatureFormat, setSignatureFormat] = useState<'text' | 'md'>('text');
  const [useSignature, setUseSignature] = useState(true);
  /** Email: archivos adjuntos. Se suben a los Archivos del registro (como en HubSpot) y el email lleva sus ids. */
  const [emailFiles, setEmailFiles] = useState<Array<{ id: string; filename: string; size: number }>>([]);
  const [attaching, setAttaching] = useState(false);
  /** Se está subiendo una imagen para el cuerpo del email (botón Insertar imagen). */
  const [imaging, setImaging] = useState(false);
  const imageRef = useRef<HTMLInputElement>(null);
  const attachRef = useRef<HTMLInputElement>(null);
  /** Los archivos que el registro ya tiene, para adjuntar uno sin subirlo de nuevo (null = todavía no se pidieron). */
  const [recordFiles, setRecordFiles] = useState<FileItem[] | null>(null);
  /**
   * Borrador guardado de quien escribe en este registro: 'restored' = ya está en el composer, 'offer' = hay uno pero
   * el composer ya tenía algo (respuesta, reenvío) y se ofrece traerlo. `savedDraft` es lo último que se guardó,
   * para no escribir de nuevo si no cambió nada.
   */
  const [draftOffer, setDraftOffer] = useState<SavedEmailDraft | null>(null);
  const [draftStatus, setDraftStatus] = useState<'none' | 'restored' | 'saved' | 'failed'>('none');
  const [savingDraft, setSavingDraft] = useState(false);
  const savedDraft = useRef<string | null>(null);
  /** Links de agenda y documentos para "Insertar link": se piden la primera vez que se abre ese menú. */
  const [insertable, setInsertable] = useState<InsertableLinks | null>(null);
  /** Tarea de seguimiento al guardar (como el tilde de HubSpot): lo último elegido queda para la próxima. */
  const [followUp, setFollowUp] = useState(false);
  const [followUpWhen, setFollowUpWhen] = useState<FollowUpOption>(FOLLOW_UP_DEFAULT);
  const [dueAt, setDueAt] = useState('');
  const [occurredAt, setOccurredAt] = useState('');
  const [direction, setDirection] = useState('');
  const [outcome, setOutcome] = useState('');
  const [durationMin, setDurationMin] = useState('');
  /** Llamadas: por dónde fue el toque ('' = teléfono, WhatsApp, SMS, LinkedIn o correo postal). */
  const [channel, setChannel] = useState<string>('');
  const [taskKind, setTaskKind] = useState<'' | 'call' | 'email'>('');
  const [priority, setPriority] = useState<'' | 'low' | 'medium' | 'high'>('');
  const [assignee, setAssignee] = useState(currentPersonId ?? '');
  const [posting, setPosting] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  /** Reunión: mandar la invitación de calendario y a quiénes (emails separados por coma). */
  const [invite, setInvite] = useState(false);
  const [invitees, setInvitees] = useState(defaultEmail);
  const [replyTo, setReplyTo] = useState<EmailThreadView | null>(null);
  const [tracking, setTracking] = useState(emailTools?.trackingDefault ?? true);
  /** Enviar más tarde: ahora, una opción rápida o una fecha y hora elegida (datetime-local, hora de quien escribe). */
  const [sendWhen, setSendWhen] = useState<SendLaterOption>('now');
  const [sendAtCustom, setSendAtCustom] = useState('');
  /** Sube cada vez que se programa un email: la lista de programados se vuelve a pedir. */
  const [scheduledVersion, setScheduledVersion] = useState(0);
  const [missing, setMissing] = useState<string[]>([]);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const type = composing ? ACTIVITY_OF[composing] : 'note';

  useEffect(() => {
    const saved = readFollowUpPref();
    if (!saved) return;
    setFollowUp(saved.on);
    setFollowUpWhen(saved.when);
  }, []);
  function changeFollowUp(on: boolean, when: FollowUpOption) {
    setFollowUp(on);
    setFollowUpWhen(when);
    writeFollowUpPref({ on, when });
  }

  // La firma se trae recién cuando hace falta (la primera vez que se abre el composer de email): las fichas no la
  // leen en cada carga. Si el efecto se corta antes de que llegue (se cerró el composer), la próxima vez se pide de nuevo.
  useEffect(() => {
    if (composing !== 'email' || signature !== null) return;
    let alive = true;
    fetch('/api/crm/email-settings/personal')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { signature?: string; signatureFormat?: string } | null) => {
        if (!alive) return;
        setSignatureFormat(d?.signatureFormat === 'md' ? 'md' : 'text');
        setSignature(typeof d?.signature === 'string' ? d.signature : '');
      })
      .catch(() => {
        if (alive) setSignature('');
      });
    return () => {
      alive = false;
    };
  }, [composing, signature]);

  const filesEndpoint = `/api/crm/${recordType === 'contact' ? 'contacts' : recordType === 'company' ? 'companies' : recordType === 'ticket' ? 'tickets' : 'deals'}/${recordId}/files`;
  /** Los archivos del registro, pedidos recién cuando se abre el composer de email (y de nuevo después de subir uno). */
  const loadRecordFiles = useCallback(async (): Promise<FileItem[]> => {
    const res = await fetch(filesEndpoint, { cache: 'no-store' }).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as { rows?: FileItem[] } | null) : null;
    const rows = data?.rows ?? [];
    setRecordFiles(rows);
    return rows;
  }, [filesEndpoint]);
  const emailOpen = composing === 'email';
  useEffect(() => {
    if (emailOpen && emailKind) void loadRecordFiles();
  }, [emailOpen, emailKind, loadRecordFiles]);

  // ---------- Borrador guardado ----------
  const draftQuery = `recordType=${recordType}&recordId=${encodeURIComponent(recordId)}`;
  /** Lo que hay ahora en el composer de email, como se guarda. */
  function currentDraft() {
    return {
      to: emailTo.trim(),
      cc: emailCc.trim(),
      bcc: emailBcc.trim(),
      subject: subject.trim(),
      body: body.trim(),
      threadId: replyTo?.threadId ?? null,
      attachments: emailFiles.map((f) => f.id),
    };
  }
  const draftWorthSaving = subject.trim() !== '' || body.trim() !== '' || emailCc.trim() !== '' || emailBcc.trim() !== '' || emailFiles.length > 0;

  /** Pone un borrador guardado en el composer: campos, hilo que respondía y los adjuntos que el registro todavía tiene. */
  function applyDraft(d: SavedEmailDraft) {
    setEmailTo(d.to || defaultEmail);
    setEmailCc(d.cc);
    setEmailBcc(d.bcc);
    setShowCc(d.cc !== '');
    setShowBcc(d.bcc !== '');
    setSubject(d.subject);
    setBody(d.body);
    const thread = d.threadId ? items.find((i) => i.thread?.threadId === d.threadId)?.thread ?? null : null;
    setReplyTo(thread);
    setEmailFiles([]);
    if (d.attachments.length) {
      void loadRecordFiles().then((rows) => {
        const byId = new Map(rows.map((r) => [r.id, r]));
        setEmailFiles(
          d.attachments.flatMap((id) => {
            const f = byId.get(id);
            return f ? [{ id: f.id, filename: f.filename, size: Number(f.size) }] : [];
          }),
        );
      });
    }
    // Con la misma forma que currentDraft(): si no se toca nada, cerrar no vuelve a escribir.
    savedDraft.current = JSON.stringify({
      to: (d.to || defaultEmail).trim(),
      cc: d.cc.trim(),
      bcc: d.bcc.trim(),
      subject: d.subject.trim(),
      body: d.body.trim(),
      threadId: thread ? d.threadId : null,
      attachments: d.attachments,
    });
    setDraftOffer(null);
    setDraftStatus('restored');
    setEmailError(null);
  }
  const applyDraftRef = useRef(applyDraft);
  applyDraftRef.current = applyDraft;
  const composerBlank = useRef(true);
  composerBlank.current = !draftWorthSaving && !replyTo;

  // Al abrir el composer de email se pide el borrador (una lectura por apertura). Si el composer está en blanco se
  // restaura; si ya tiene algo (una respuesta, un reenvío), se ofrece traerlo sin pisar lo escrito.
  useEffect(() => {
    if (!emailOpen || !emailKind) return;
    // Ya se guardó o se restauró en esta visita: lo que está en el composer es el borrador.
    if (savedDraft.current !== null) {
      if (!composerBlank.current) setDraftStatus('saved');
      return;
    }
    let alive = true;
    fetch(`/api/crm/email-drafts?${draftQuery}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { draft?: SavedEmailDraft | null } | null) => {
        if (!alive || !d?.draft) return;
        if (composerBlank.current) applyDraftRef.current(d.draft);
        else setDraftOffer(d.draft);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [emailOpen, emailKind, draftQuery]);

  /** Guarda el borrador (una escritura, solo si cambió algo). `quiet`: al cerrar el composer, sin avisos. */
  async function saveDraft(quiet = false): Promise<void> {
    if (!emailKind || !draftWorthSaving || body.length > EMAIL_BODY_MAX) return;
    const draft = currentDraft();
    const snapshot = JSON.stringify(draft);
    if (snapshot === savedDraft.current) {
      if (!quiet) setDraftStatus('saved');
      return;
    }
    if (quiet) savedDraft.current = snapshot;
    else setSavingDraft(true);
    const res = await fetch('/api/crm/email-drafts', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ recordType, recordId, ...draft }),
      keepalive: quiet,
    }).catch(() => null);
    if (res?.ok) {
      savedDraft.current = snapshot;
      setDraftOffer(null);
    }
    if (!quiet) {
      setSavingDraft(false);
      setDraftStatus(res?.ok ? 'saved' : 'failed');
    }
  }

  /** Borra el borrador guardado (al descartarlo o al mandar el email). */
  function dropSavedDraft() {
    setDraftOffer(null);
    setDraftStatus('none');
    if (savedDraft.current === null && !draftOffer) return;
    savedDraft.current = null;
    void fetch(`/api/crm/email-drafts?${draftQuery}`, { method: 'DELETE', keepalive: true }).catch(() => null);
  }

  /** Descartar: borra el guardado y deja el composer en blanco. */
  function discardDraft() {
    dropSavedDraft();
    resetComposer();
    setEmailTo(defaultEmail);
    setReplyTo(null);
    setEmailError(null);
  }

  /** Adjunta un archivo que el registro ya tiene (como "Existing files" en HubSpot): no se sube de nuevo. */
  function attachRecordFile(id: string) {
    const file = recordFiles?.find((f) => f.id === id);
    if (!file || emailFiles.some((f) => f.id === id)) return;
    setEmailError(null);
    if (emailFiles.length + 1 > EMAIL_ATTACHMENTS_MAX) {
      setEmailError(errorText('too_many_attachments'));
      return;
    }
    if (emailFiles.reduce((n, f) => n + f.size, 0) + Number(file.size) > EMAIL_ATTACHMENTS_MAX_BYTES) {
      setEmailError(errorText('attachments_too_large'));
      return;
    }
    setEmailFiles((prev) => [...prev, { id: file.id, filename: file.filename, size: Number(file.size) }]);
  }
  /** Sube los archivos elegidos a los Archivos del registro y los deja adjuntos al email que se está escribiendo. */
  async function attachFiles(list: FileList | null) {
    const picked = [...(list ?? [])];
    if (attachRef.current) attachRef.current.value = '';
    if (!picked.length || attaching) return;
    setEmailError(null);
    if (emailFiles.length + picked.length > EMAIL_ATTACHMENTS_MAX) {
      setEmailError(errorText('too_many_attachments'));
      return;
    }
    if (emailFiles.reduce((n, f) => n + f.size, 0) + picked.reduce((n, f) => n + f.size, 0) > EMAIL_ATTACHMENTS_MAX_BYTES) {
      setEmailError(errorText('attachments_too_large'));
      return;
    }
    setAttaching(true);
    for (const file of picked) {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(filesEndpoint, { method: 'POST', body: form }).catch(() => null);
      const data = (await res?.json().catch(() => null)) as { id?: string; filename?: string; size?: number; error?: string } | null;
      if (!res?.ok || !data?.id) {
        setEmailError(errorText(data?.error));
        break;
      }
      setEmailFiles((prev) => [...prev, { id: data.id!, filename: data.filename ?? file.name, size: Number(data.size ?? file.size) }]);
    }
    setAttaching(false);
    void loadRecordFiles();
    // La tarjeta Archivos de la ficha muestra lo recién subido.
    refresh();
  }

  /**
   * Sube una imagen para el cuerpo del email (pegada, soltada o elegida): queda guardada para este registro y viaja
   * dentro del email. Mismas reglas que la imagen de la firma: PNG, JPG, GIF o WebP de hasta 1 MB.
   */
  async function uploadBodyImage(file: File): Promise<UploadResult | null> {
    return uploadRecordImage(file, bodyRef.current, EMAIL_BODY_IMAGES_MAX, 'email_images_max', setEmailError);
  }
  /**
   * Una imagen pegada, soltada o elegida en una nota (como en HubSpot): queda guardada para este registro, con las
   * mismas reglas que las del email, y se ve en la nota solo para quien ve el registro.
   */
  async function uploadNoteImage(file: File): Promise<UploadResult | null> {
    return uploadRecordImage(file, bodyRef.current, NOTE_IMAGES_MAX, 'note_images_max', setEmailError);
  }
  async function uploadRecordImage(
    file: File,
    current: string,
    max: number,
    maxCode: string,
    setError: (message: string | null) => void,
  ): Promise<UploadResult | null> {
    setError(null);
    if (!imageKind) return null;
    const done = await uploadImage(file, { type: imageKind, id: recordId }, current, max, maxCode);
    if (done.ok) return done.result;
    setError(errorText(done.error));
    return null;
  }
  /** El botón Insertar imagen: la deja al final del cuerpo. */
  async function insertBodyImage(file: File | undefined) {
    if (imageRef.current) imageRef.current.value = '';
    if (!file || imaging) return;
    setImaging(true);
    const done = await uploadBodyImage(file);
    setImaging(false);
    if (!done) return;
    setBody((prev) => `${prev.replace(/\s+$/, '')}${prev.trim() ? '\n\n' : ''}![${done.filename.replace(/[[\]\n]/g, ' ')}](${done.url})`);
  }

  function focusComposer() {
    window.setTimeout(() => {
      const form = wrapRef.current?.querySelector<HTMLFormElement>('.tl-composer');
      if (!form || form.offsetParent === null) return;
      form.scrollIntoView({ block: 'nearest' });
      form.querySelector<HTMLElement>('input:not([type="checkbox"]), textarea, [contenteditable="true"]')?.focus({ preventScroll: true });
    }, 0);
  }

  function openComposer(kind: ComposerKind) {
    if ((kind === 'email' || kind === 'logEmail') && !canEmail) return;
    if (composing !== kind) {
      setOutcome('');
      setChannel('');
      setDirection(kind === 'email' ? '' : direction);
      if (kind === 'call' || kind === 'meeting' || kind === 'logEmail') setOccurredAt(nowLocalInput());
    }
    setComposing(kind);
    setNotice(null);
    setEmailError(null);
    focusComposer();
  }

  function closeComposer() {
    // Un email a medias no se pierde al cerrar: queda guardado como borrador (si cambió desde la última vez).
    if (composing === 'email') {
      void saveDraft(true);
      setDraftStatus('none');
    }
    setComposing(null);
    setReplyTo(null);
    setEmailError(null);
  }

  // Acciones rápidas de la ficha (Nota, Email, Llamada, Tarea, Reunión): abren el composer de ese tipo
  // con el foco adentro. Llegan por `?compose=` o por evento si el timeline ya está a la vista.
  const openRef = useRef(openComposer);
  openRef.current = openComposer;
  useEffect(() => {
    function open(kind: string | null | undefined) {
      if (!kind || !['note', 'email', 'call', 'task', 'meeting'].includes(kind)) return;
      if (kind === 'email' && !canEmail) return;
      // La lista queda como está: la acción elige qué se va a escribir, no esconde el resto.
      openRef.current(kind as ComposerKind);
    }
    open(compose);
    const onCompose = (e: Event) => open((e as CustomEvent<{ type?: string }>).detail?.type);
    window.addEventListener(COMPOSE_EVENT, onCompose);
    return () => window.removeEventListener(COMPOSE_EVENT, onCompose);
  }, [compose, canEmail]);

  // Zoom (CRM › Ajustes › Integraciones): botón "Link de Zoom" en las reuniones.
  const hasMeetings = all.some((i) => i.type === 'meeting' && !i.external);
  const [zoomOn, setZoomOn] = useState(false);
  const [zoomBusy, setZoomBusy] = useState<string | null>(null);
  useEffect(() => {
    if (!hasMeetings) return;
    let alive = true;
    fetch('/api/crm/apps')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { apps?: Array<{ key: string; connected: boolean }> } | null) => {
        if (alive) setZoomOn(!!d?.apps?.some((a) => a.key === 'zoom' && a.connected));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [hasMeetings]);

  async function createZoom(id: string) {
    setZoomBusy(id);
    setNotice(null);
    const res = await fetch(`/api/crm/activities/${id}/zoom`, { method: 'POST' }).catch(() => null);
    setZoomBusy(null);
    if (res?.ok) refresh();
    else setNotice(t('apps.zoom.error'));
  }

  const templates = emailTools?.templates.filter((x) => x.kind === 'template') ?? [];
  const snippets = emailTools?.templates.filter((x) => x.kind === 'snippet') ?? [];

  function errorText(code: string | undefined): string {
    if (!code) return t('errors.generic');
    return t.has(`errors.${code}`) ? t(`errors.${code}` as 'errors.generic') : t('errors.generic');
  }

  /**
   * Render de variables con el contacto/deal del registro (y aviso de faltantes). El cuerpo vuelve como markdown
   * para el editor: el de una plantilla con formato tal cual, el de una en texto plano con sus signos escapados.
   */
  async function render(subjectTpl: string, bodyTpl: string, format: 'text' | 'md' = 'text'): Promise<{ subject: string; body: string } | null> {
    const res = await fetch('/api/crm/email-templates/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ subject: subjectTpl, body: bodyTpl, bodyFormat: format, contactId: emailTools?.contactId, dealId: emailTools?.dealId }),
    }).catch(() => null);
    if (!res?.ok) return null;
    const data = (await res.json()) as { subject: string; body: string; missing: string[] };
    setMissing(data.missing);
    return { subject: data.subject, body: format === 'md' ? data.body : plainToMarkdown(data.body) };
  }

  async function insertTemplate(id: string) {
    const tpl = templates.find((x) => x.id === id);
    if (!tpl) return;
    const out = await render(tpl.subject, tpl.body, tpl.bodyFormat);
    if (!out) return;
    if (!replyTo) setSubject(out.subject);
    // El cuerpo del email es markdown (editor con formato): la plantilla entra con su formato, o tal cual se lee.
    setBody(out.body);
  }

  async function insertSnippet(id: string) {
    const sn = snippets.find((x) => x.id === id);
    if (!sn) return;
    const out = await render('', sn.body, sn.bodyFormat);
    if (!out) return;
    const text = out.body;
    setBody((b) => (b.trim() ? `${b.replace(/\s+$/, '')}\n\n${text}` : text));
  }

  /** Suma un link (de agenda o de un documento) al final del cuerpo, en su propio párrafo. */
  function insertLink(markdown: string) {
    setEmailError(null);
    setBody((b) => (b.trim() ? `${b.replace(/\s+$/, '')}\n\n${markdown}` : markdown));
  }

  async function aiDraft() {
    if (!emailTools?.contactId || aiBusy) return;
    setAiBusy(true);
    setEmailError(null);
    const res = await fetch('/api/crm/emails/draft', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contactId: emailTools.contactId, instructions: aiPrompt.trim() || undefined, subject: subject.trim() || undefined }),
    }).catch(() => null);
    setAiBusy(false);
    const data = (await res?.json().catch(() => null)) as { body?: string; error?: string } | null;
    if (!res?.ok || !data?.body) {
      setEmailError(errorText(data?.error));
      return;
    }
    setBody(plainToMarkdown(data.body));
    setAiOpen(false);
    setAiPrompt('');
  }

  function startReply(thread: EmailThreadView) {
    setReplyTo(thread);
    setTab('email');
    setComposing('email');
    const base = thread.subject || thread.messages[thread.messages.length - 1]?.subject || '';
    setSubject(/^re:/i.test(base) ? base : `Re: ${base}`);
    // Como "Responder a todos": a quien escribió último, con las copias de ese email a la vista para sacarlas.
    const who = replyRecipients(thread.messages);
    if (who) {
      setEmailTo(who.to);
      setEmailCc(who.cc);
      setShowCc(who.cc !== '');
    } else {
      setEmailCc('');
      setShowCc(false);
    }
    setEmailBcc('');
    setShowBcc(false);
    focusComposer();
  }

  /**
   * Reenviar: un email nuevo (otro hilo) con el último mensaje citado debajo, como en un programa de correo. El
   * destinatario queda vacío para elegirlo, y los adjuntos de ese mensaje que son archivos de este registro van de nuevo.
   */
  function startForward(thread: EmailThreadView) {
    const last = thread.messages[thread.messages.length - 1];
    if (!last) return;
    setReplyTo(null);
    setTab('email');
    setComposing('email');
    setNotice(null);
    setEmailError(null);
    const base = thread.subject || last.subject || '';
    setSubject(forwardSubject(base));
    setEmailTo('');
    setEmailCc('');
    setEmailBcc('');
    setShowCc(false);
    setShowBcc(false);
    setBody(
      forwardBody(
        { from: last.from, to: last.to, cc: last.cc, subject: last.subject || base, sentAt: formatWhen(last.sentAt, locale), body: last.body, bodyMd: last.bodyMd },
        {
          header: t('email.forward.header'),
          from: t('email.forward.from'),
          date: t('email.forward.date'),
          subject: t('email.forward.subject'),
          to: t('email.forward.to'),
          cc: t('email.cc'),
        },
        EMAIL_BODY_MAX,
      ),
    );
    // Los adjuntos del mensaje que siguen entre los archivos del registro.
    const wanted = last.files ?? [];
    setEmailFiles([]);
    if (wanted.length) {
      void loadRecordFiles().then((rows) => {
        const ids = new Set(rows.map((r) => r.id));
        setEmailFiles(wanted.filter((f) => ids.has(f.id)).slice(0, EMAIL_ATTACHMENTS_MAX).map((f) => ({ id: f.id, filename: f.filename, size: Number(f.size) })));
      });
    }
    focusComposer();
  }

  const canSubmit =
    !posting &&
    (composing === 'note'
      ? body.trim() !== '' && body.length <= NOTE_MD_MAX
      : composing === 'email'
        ? // La firma tiene que haber llegado: si no, un envío rápido saldría sin ella.
          !attaching && !imaging && signature !== null && emailTo.trim() !== '' && (subject.trim() !== '' || body.trim() !== '') && body.length <= EMAIL_BODY_MAX
        : subject.trim() !== '' || body.trim() !== '' || (composing === 'call' && outcome !== ''));

  function resetComposer() {
    setAssocSkipped([]);
    setEmailFiles([]);
    setEmailCc('');
    setEmailBcc('');
    setShowCc(false);
    setShowBcc(false);
    setSubject('');
    setBody('');
    setDueAt('');
    setDirection('');
    setOutcome('');
    setDurationMin('');
    setChannel('');
    setTaskKind('');
    setPriority('');
    setAssignee(currentPersonId ?? '');
    setMissing([]);
    setInvite(false);
    setInvitees(defaultEmail);
    setSendWhen('now');
    setSendAtCustom('');
  }

  /**
   * La hora elegida para "Enviar más tarde": null sale ya; un código de error si la fecha elegida no sirve (vacía,
   * en el pasado o a más de un año), avisado antes de mandar nada.
   */
  function chosenSendAt(): Date | null | 'send_at_invalid' | 'send_at_past' | 'send_at_too_far' {
    if (sendWhen === 'now') return null;
    if (sendWhen !== 'custom') return sendLaterAt(sendWhen);
    const check = checkSendAt(sendAtCustom ? new Date(sendAtCustom) : null);
    return check.ok ? check.at : check.error;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!composing || !canSubmit) return;
    setEmailError(null);
    if (composing === 'email') {
      // Lo que no es una dirección se avisa antes de mandar nada.
      const who = resolveRecipients({ to: emailTo, cc: emailCc, bcc: emailBcc });
      if (!who.ok) {
        setEmailError(errorText(who.error));
        return;
      }
      const sendAt = chosenSendAt();
      if (typeof sendAt === 'string') {
        setEmailError(errorText(sendAt));
        return;
      }
      setPosting(true);
      const sentSubject = subject.trim();
      const res = await fetch('/api/crm/emails', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          recordType,
          recordId,
          to: who.to.join(', '),
          ...(who.cc.length ? { cc: who.cc.join(', ') } : {}),
          ...(who.bcc.length ? { bcc: who.bcc.join(', ') } : {}),
          subject: sentSubject,
          body: body.trim(),
          tracking,
          threadId: replyTo?.threadId,
          bodyFormat: 'md',
          signature: useSignature && !!signature,
          ...(sendAt ? { sendAt: sendAt.toISOString() } : {}),
          ...(emailFiles.length ? { attachments: emailFiles.map((f) => f.id) } : {}),
        }),
      }).catch(() => null);
      const data = (await res?.json().catch(() => ({}))) as
        | { error?: string; via?: 'gmail' | 'outlook' | 'system'; scheduled?: { sendAt: string } }
        | undefined;
      // La tarea de seguimiento se crea con el email ya enviado (o programado: vence contando desde la hora de envío);
      // si falla, el email salió igual y se avisa.
      const taskFailed = res && res.ok && followUp ? !(await createFollowUpTask('email', sentSubject, {}, sendAt ?? undefined)) : false;
      setPosting(false);
      if (res && res.ok) {
        // El email salió (o quedó programado): su borrador ya no hace falta.
        dropSavedDraft();
        resetComposer();
        setEmailTo(defaultEmail);
        setReplyTo(null);
        setComposing(null);
        const sentNote = data?.scheduled
          ? t('email.scheduledNotice', { when: formatSendAt(data.scheduled.sendAt, locale) })
          : data?.via === 'system'
            ? t('email.sentSystem')
            : data?.via === 'outlook'
              ? t('email.sentOutlook')
              : t('email.sentGmail');
        setNotice(taskFailed ? `${sentNote} ${tl('followUp.failed')}` : sentNote);
        if (data?.scheduled) setScheduledVersion((v) => v + 1);
        refresh();
      } else {
        setEmailError(errorText(data?.error));
      }
      return;
    }

    setPosting(true);
    const payload: Record<string, unknown> = {
      type,
      subject: composing === 'note' ? undefined : subject.trim() || undefined,
      body: body.trim() || undefined,
      [`${recordType}Id`]: recordId,
    };
    // La empresa y los deals tildados: el primer deal queda como principal y los demás como extra.
    const autoDeals: string[] = [];
    for (const a of autoAssociations) {
      if (assocSkipped.includes(a.id)) continue;
      if (a.kind === 'company') payload.companyId = a.id;
      else autoDeals.push(a.id);
    }
    if (autoDeals.length) payload.dealId = autoDeals[0];
    if (autoDeals.length > 1) payload.extraDealIds = autoDeals.slice(1);
    // Las notas llevan formato en todas las fichas (contactos, empresas, deals, leads, tickets y objetos propios).
    if (composing === 'note') payload.bodyFormat = 'md';
    const owner = composing === 'task' ? assignee : currentPersonId;
    if (owner) payload.ownerId = owner;
    if (composing === 'task') {
      if (dueAt) payload.dueAt = dueAt;
      if (taskKind) payload.taskKind = taskKind;
      if (priority) payload.priority = priority;
    }
    if (composing === 'call' || composing === 'meeting' || composing === 'logEmail') {
      const at = localInputToIso(occurredAt);
      if (at) payload.dueAt = at;
    }
    if ((composing === 'call' || composing === 'logEmail') && direction) payload.direction = direction;
    if ((composing === 'call' || composing === 'meeting') && outcome) payload.outcome = outcome;
    if ((composing === 'meeting' || (composing === 'call' && channelHasDuration(channel))) && durationMin) payload.durationMin = Number(durationMin);
    if (composing === 'call' && channel) payload.channel = channel;
    if (composing === 'meeting' && invite) {
      const to = invitees.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
      if (!to.length || !payload.dueAt) {
        setPosting(false);
        setEmailError(ti(!to.length ? 'needsGuests' : 'needsDate'));
        return;
      }
      payload.inviteTo = to;
      payload.inviteTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    }
    const res = await fetch('/api/crm/activities', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => null);
    setPosting(false);
    // Sin red: quedó en la cola del service worker; aparece al sincronizar.
    if (isQueuedResponse(res)) {
      resetComposer();
      setNotice(t('offline.savedOffline'));
      announceQueued('/api/crm/activities');
      return;
    }
    // Si no se guardó, lo escrito queda en el composer.
    if (!res || !res.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: string } | null;
      setEmailError(errorText(data?.error));
      return;
    }
    const saved = (await res.json().catch(() => null)) as (MentionsReply & { invites_sent?: number }) | null;
    // Seguimiento: una tarea sobre los mismos registros que la actividad recién guardada. Mientras se crea, el
    // composer sigue ocupado (un segundo Cmd+Enter no guarda la actividad dos veces).
    let taskFailed = false;
    if (followUp && composing !== 'task') {
      setPosting(true);
      taskFailed = !(await createFollowUpTask(composing, composing === 'note' ? '' : subject.trim(), {
        companyId: payload.companyId as string | undefined,
        dealId: payload.dealId as string | undefined,
        extraDealIds: payload.extraDealIds as string[] | undefined,
      }));
      setPosting(false);
    }
    resetComposer();
    setComposing(null);
    refresh();
    if (saved?.invites_sent !== undefined) setNotice(saved.invites_sent > 0 ? ti('sent') : ti('notSent'));
    if (taskFailed) setNotice(tl('followUp.failed'));
    noticeNotNotified(saved);
  }

  /**
   * La tarea de seguimiento de lo que se acaba de guardar: de quien escribe, con el vencimiento elegido y sobre el
   * mismo registro (y la empresa y los deals que se asociaron). Devuelve si se creó.
   */
  async function createFollowUpTask(
    kind: ComposerKind,
    about: string,
    assoc: { companyId?: string; dealId?: string; extraDealIds?: string[] },
    from?: Date,
  ): Promise<boolean> {
    const task: Record<string, unknown> = {
      type: 'task',
      subject: (about ? tl('followUp.subjectWith', { subject: about }) : tl('followUp.subjectPlain')).slice(0, 500),
      dueAt: followUpDueDate(followUpWhen, from),
      [`${recordType}Id`]: recordId,
      ...assoc,
    };
    if (currentPersonId) task.ownerId = currentPersonId;
    if (kind === 'email' || kind === 'logEmail') task.taskKind = 'email';
    else if (kind === 'call') task.taskKind = 'call';
    const res = await fetch('/api/crm/activities', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(task),
    }).catch(() => null);
    return !!res && (res.ok || isQueuedResponse(res));
  }

  /** Mencionados que no ven el registro: no recibieron nada, y se le dice a quien escribe. */
  function noticeNotNotified(reply: MentionsReply | null) {
    const names = (reply?.mentions_not_notified ?? []).map((m) => m.name).filter(Boolean);
    if (names.length) setNotice(t('mentions.notNotified', { names: names.join(', '), count: names.length }));
  }

  // Cmd/Ctrl+Enter guarda desde cualquier campo del composer (como HubSpot); Esc lo cierra.
  function composerKeys(e: React.KeyboardEvent<HTMLFormElement>) {
    if (e.key === 'Escape' && !e.defaultPrevented) {
      e.preventDefault();
      closeComposer();
      return;
    }
    if (!isModEnter(e)) return;
    e.preventDefault();
    if (posting) return;
    e.currentTarget.requestSubmit();
  }

  // ---------- Acciones de cada tarjeta ----------
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSubject, setEditSubject] = useState('');
  const [editBody, setEditBody] = useState('');
  const editBodyRef = useRef(editBody);
  editBodyRef.current = editBody;
  const [editError, setEditError] = useState<string | null>(null);
  const [assocId, setAssocId] = useState<string | null>(null);
  const [assoc, setAssoc] = useState<AssocDraft>(EMPTY_ASSOC);
  const [assocError, setAssocError] = useState<string | null>(null);

  async function patch(id: string, data: Record<string, unknown>): Promise<Response | null> {
    setBusyId(id);
    const res = await fetch(`/api/crm/activities/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    }).catch(() => null);
    setBusyId(null);
    return res;
  }

  async function toggleDone(item: TimelineItem) {
    await patch(item.id, { done: !item.done });
    refresh();
  }

  /** Estado de la tarea como en HubSpot: Hecha la completa, otro la deja abierta. */
  async function setTaskStatus(item: TimelineItem, status: TaskStatus) {
    await patch(item.id, { status });
    refresh();
  }

  async function togglePin(item: TimelineItem) {
    if (recordKind) {
      setBusyId(item.id);
      await fetch('/api/crm/timeline', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ activityId: item.id, kind: recordKind, id: recordId, pinned: !item.pinned }),
      }).catch(() => null);
      setBusyId(null);
    } else {
      await patch(item.id, { pinned: !item.pinned });
    }
    refresh();
  }

  function startEdit(item: TimelineItem) {
    setAssocId(null);
    setEditingId(item.id);
    setEditError(null);
    setEditSubject(item.subject);
    // Una nota de antes (texto plano) se abre en el editor con formato tal como se leía.
    setEditBody(item.type === 'note' && item.body_format !== 'md' ? plainToMarkdown(item.body) : item.body);
  }

  /** Una imagen en la nota que se edita: las mismas reglas que en una nota nueva, con el aviso debajo del editor. */
  async function uploadEditImage(file: File): Promise<UploadResult | null> {
    return uploadRecordImage(file, editBodyRef.current, NOTE_IMAGES_MAX, 'note_images_max', setEditError);
  }

  async function saveEdit(item: TimelineItem) {
    const rich = item.type === 'note';
    if (rich && editBody.length > NOTE_MD_MAX) return;
    const res = await patch(item.id, { subject: editSubject.trim(), body: editBody.trim(), ...(rich ? { bodyFormat: 'md' } : {}) });
    if (res && res.ok) {
      const saved = (await res.json().catch(() => null)) as MentionsReply | null;
      setEditingId(null);
      refresh();
      noticeNotNotified(saved);
    }
  }

  function startAssoc(item: TimelineItem) {
    setEditingId(null);
    setAssocError(null);
    setAssocId(item.id);
    setAssoc(assocDraftOf(item));
  }

  function addAssoc(kind: AssocKind, id: string) {
    const name = assocNames.current.get(id);
    if (!id || !name) return;
    setAssoc((a) => (a[kind].some((r) => r.id === id) || a[kind].length > ASSOC_MAX ? a : { ...a, [kind]: [...a[kind], { id, name }] }));
  }

  function removeAssoc(kind: AssocKind, id: string) {
    setAssoc((a) => ({ ...a, [kind]: a[kind].filter((r) => r.id !== id) }));
  }

  async function saveAssoc(item: TimelineItem) {
    // El primero de cada tipo queda como principal; los demás, como extra.
    const res = await patch(item.id, {
      contactId: assoc.contact[0]?.id ?? null,
      companyId: assoc.company[0]?.id ?? null,
      dealId: assoc.deal[0]?.id ?? null,
      extraContactIds: assoc.contact.slice(1).map((r) => r.id),
      extraCompanyIds: assoc.company.slice(1).map((r) => r.id),
      extraDealIds: assoc.deal.slice(1).map((r) => r.id),
    });
    if (res && res.ok) {
      setAssocId(null);
      refresh();
    } else {
      const data = (await res?.json().catch(() => null)) as { error?: string } | null;
      setAssocError(errorText(data?.error));
    }
  }

  async function remove(id: string) {
    setBusyId(id);
    await fetch(`/api/crm/activities/${id}`, { method: 'DELETE' }).catch(() => null);
    setBusyId(null);
    setConfirmId(null);
    refresh();
  }

  /** Nombres de lo que devolvió la búsqueda, para sumar el elegido a la lista del editor de asociaciones. */
  const assocNames = useRef(new Map<string, string>());

  async function searchRecords(kind: 'contacts' | 'companies' | 'deals', q: string): Promise<ComboOption[]> {
    const out = (await searchAssociable(kind, q)).map((h) => ({ value: h.id, label: h.name || h.id }));
    for (const o of out) assocNames.current.set(o.value, o.label);
    return out;
  }

  // ---------- Textos ----------
  function typeLabel(item: TimelineItem): string {
    if (item.type === 'whatsapp') return item.wa?.group ? tl('waGroup') : tl('waChat');
    if (item.type === 'app') return item.app_event?.app ?? tl('appEvents');
    if (item.type === 'call' && item.channel && item.channel !== 'browser' && (CALL_CHANNELS as readonly string[]).includes(item.channel)) {
      return tl(`channels.${item.channel as 'whatsapp'}`);
    }
    if (item.type === 'call' && item.channel === 'browser') return t('voice.timelineType');
    if (item.type === 'task' && item.task_kind) return `${t('enums.activityType.task')} · ${t(`enums.activityType.${item.task_kind}`)}`;
    return t(`enums.activityType.${item.type as 'note'}`);
  }

  function outcomeLabel(item: TimelineItem): string {
    if (!item.outcome) return '';
    if (item.type === 'meeting' && (MEETING_OUTCOMES as readonly string[]).includes(item.outcome)) {
      return tl(`meetingOutcomes.${item.outcome as (typeof MEETING_OUTCOMES)[number]}`);
    }
    return isDefaultOutcome(item.outcome) ? t(`calls.outcomes.${item.outcome}`) : item.outcome;
  }

  function rollupFrom(item: TimelineItem): string {
    const name = item.contact_name || item.deal_name || item.company_name;
    return name ? tl('fromRecord', { name }) : tl('fromAssociated');
  }

  function groupLabel(g: { kind: string; month?: Date }): string {
    if (g.kind === 'pinned') return tl('groups.pinned');
    if (g.kind === 'upcoming') return tl('groups.upcoming');
    if (g.kind === 'thisMonth') return tl('groups.thisMonth');
    return g.month ? new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(g.month) : '';
  }

  /** Registros de la actividad (sin el de la ficha): links como en las tarjetas de HubSpot. */
  function assocLinks(item: TimelineItem) {
    const out: Array<{ key: string; href: string; label: string }> = [];
    if (item.contact_id && item.contact_name && !(recordType === 'contact' && item.contact_id === recordId)) {
      out.push({ key: 'c', href: `/app/crm/contacts/${item.contact_id}`, label: item.contact_name });
    }
    if (item.company_id && item.company_name && !(recordType === 'company' && item.company_id === recordId)) {
      out.push({ key: 'co', href: `/app/crm/companies/${item.company_id}`, label: item.company_name });
    }
    if (item.deal_id && item.deal_name && !(recordType === 'deal' && item.deal_id === recordId)) {
      out.push({ key: 'd', href: `/app/crm/deals/${item.deal_id}`, label: item.deal_name });
    }
    for (const l of item.links ?? []) {
      if (!l.name || (recordType === l.kind && l.id === recordId)) continue;
      out.push({ key: `${l.kind}:${l.id}`, href: `/app/crm/${ASSOC_PATH[l.kind]}/${l.id}`, label: l.name });
    }
    return out;
  }

  /** Emails invitados a una reunión (vacío si no tiene invitación). */
  function invitedTo(item: TimelineItem): string[] {
    if (!item.invite_to) return [];
    try {
      const v = JSON.parse(item.invite_to) as { to?: unknown };
      return Array.isArray(v.to) ? v.to.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  }

  // ---------- Render ----------
  const createKinds = CREATE_BY_TAB[tab].filter((k) => canEmail || (k !== 'email' && k !== 'logEmail'));

  function renderComposer() {
    if (!composing) return null;
    const people = mentionables.length ? mentionables : [];
    // Insertar un link de agenda o un documento en el cuerpo, como Meetings y Documents del composer de HubSpot.
    const insertLinkMenu = (
      <TimelineMenu label={t('email.insert.button')} buttonClassName="filter-select em-insert-link" testId="timeline-email-insert">
        {(close) => (
          <EmailInsertLinks
            locale={locale}
            contactId={emailTools?.contactId ?? (recordType === 'contact' ? recordId : undefined)}
            cached={insertable}
            onLoaded={setInsertable}
            onInsert={insertLink}
            onError={() => setEmailError(t('email.insert.failed'))}
            close={close}
          />
        )}
      </TimelineMenu>
    );
    return (
      <form
        className="tl-composer atl-composer"
        data-kind={composing}
        data-testid="timeline-composer"
        onSubmit={submit}
        onKeyDown={composerKeys}
        aria-label={tl(`create.${composing}`)}
      >
        <div className="atl-composer-head">
          <strong>{tl(`create.${composing}`)}</strong>
          <button type="button" className="icon-btn" onClick={closeComposer} aria-label={tl('closeComposer')} title={tl('closeComposer')}>
            <CrmIcon name="x" />
          </button>
        </div>
        {composing === 'email' && draftOffer && (
          <div className="em-replying" data-testid="timeline-email-draft-offer">
            <span className="muted">{t('email.draft.offer', { when: formatWhen(draftOffer.updatedAt, locale) })}</span>
            <span className="em-draft-actions">
              <button type="button" className="link-btn" onClick={() => applyDraft(draftOffer)} data-testid="timeline-email-draft-restore">
                {t('email.draft.restore')}
              </button>
              <button type="button" className="link-btn" onClick={dropSavedDraft} data-testid="timeline-email-draft-drop">
                {t('email.draft.discard')}
              </button>
            </span>
          </div>
        )}
        {composing === 'email' && !draftOffer && draftStatus !== 'none' && (
          <div className="em-replying" role="status" data-testid="timeline-email-draft-status" data-status={draftStatus}>
            <span className={draftStatus === 'failed' ? 'form-error' : 'muted'}>
              {draftStatus === 'restored' ? t('email.draft.restored') : draftStatus === 'saved' ? t('email.draft.saved') : t('email.draft.failed')}
            </span>
            {draftStatus !== 'failed' && (
              <button type="button" className="link-btn" onClick={discardDraft} data-testid="timeline-email-draft-discard">
                {t('email.draft.discard')}
              </button>
            )}
          </div>
        )}
        {composing === 'email' && replyTo && (
          <div className="em-replying">
            <span className="muted">{t('email.replyingTo', { subject: replyTo.subject || '—' })}</span>
            <button type="button" className="link-btn" onClick={() => { setReplyTo(null); setSubject(''); }}>
              {t('email.cancelReply')}
            </button>
          </div>
        )}
        {composing === 'email' && (
          <div className="em-recipients" data-testid="timeline-email-recipients">
            <div className="em-to-row">
              <span className="em-rcpt-label" aria-hidden>{t('common.to')}</span>
              <input
                className="input"
                type="text"
                inputMode="email"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                value={emailTo}
                onChange={(e) => setEmailTo(e.target.value)}
                placeholder={t('email.severalHint')}
                aria-label={t('common.to')}
                title={t('email.severalHint')}
                required
                data-testid="timeline-email-to"
              />
              {!showCc && (
                <button type="button" className="link-btn em-copy-toggle" onClick={() => setShowCc(true)} aria-label={t('email.addCc')} data-testid="timeline-email-add-cc">
                  {t('email.cc')}
                </button>
              )}
              {!showBcc && (
                <button type="button" className="link-btn em-copy-toggle" onClick={() => setShowBcc(true)} aria-label={t('email.addBcc')} data-testid="timeline-email-add-bcc">
                  {t('email.bcc')}
                </button>
              )}
            </div>
            {showCc && (
              <div className="em-to-row">
                <span className="em-rcpt-label" aria-hidden>{t('email.cc')}</span>
                <input
                  className="input"
                  type="text"
                  inputMode="email"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  value={emailCc}
                  onChange={(e) => setEmailCc(e.target.value)}
                  placeholder={t('email.ccPlaceholder')}
                  aria-label={t('email.cc')}
                  autoFocus
                  data-testid="timeline-email-cc"
                />
              </div>
            )}
            {showBcc && (
              <div className="em-to-row">
                <span className="em-rcpt-label" aria-hidden>{t('email.bcc')}</span>
                <input
                  className="input"
                  type="text"
                  inputMode="email"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  value={emailBcc}
                  onChange={(e) => setEmailBcc(e.target.value)}
                  placeholder={t('email.bccPlaceholder')}
                  aria-label={t('email.bcc')}
                  autoFocus
                  data-testid="timeline-email-bcc"
                />
              </div>
            )}
          </div>
        )}
        {composing !== 'note' && (
          <input
            className="input"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder={composing === 'email' || composing === 'logEmail' ? t('common.subject') : tl('title')}
            aria-label={composing === 'email' || composing === 'logEmail' ? t('common.subject') : tl('title')}
            maxLength={500}
            data-testid="timeline-subject"
          />
        )}
        {composing === 'note' ? (
          <NoteEditor
            value={body}
            onChange={setBody}
            people={people}
            placeholder={people.length > 1 ? tl('notePlaceholder') : tl('notePlaceholderSolo')}
            ariaLabel={t('enums.activityType.note')}
            testId="timeline-note-editor"
            onSubmit={() => wrapRef.current?.querySelector<HTMLFormElement>('.tl-composer')?.requestSubmit()}
            onEscape={closeComposer}
            autoFocus
            onUpload={imageKind ? uploadNoteImage : undefined}
          />
        ) : composing === 'email' ? (
          // El cuerpo del email, con formato como en HubSpot: negrita, cursiva, listas y links con texto.
          <div className="em-body-editor">
            <NoteEditor
              value={body}
              onChange={setBody}
              people={NO_PEOPLE}
              placeholder={t('common.body')}
              ariaLabel={t('common.body')}
              testId="timeline-email-editor"
              onSubmit={() => wrapRef.current?.querySelector<HTMLFormElement>('.tl-composer')?.requestSubmit()}
              onUpload={emailKind ? uploadBodyImage : undefined}
            />
          </div>
        ) : MENTION_TYPES.has(type) && people.length > 1 ? (
          <MentionTextarea
            className="textarea"
            rows={3}
            value={body}
            onChange={setBody}
            people={people}
            placeholder={t('mentions.placeholder')}
            maxLength={5000}
            aria-label={t('tasks.form.body')}
          />
        ) : (
          <textarea
            className="textarea"
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={tl('description')}
            aria-label={tl('description')}
            maxLength={5000}
          />
        )}
        {composing === 'email' && signature !== null && (
          <div className="em-signature" data-testid="timeline-email-signature">
            {signature ? (
              <>
                <label className="em-check">
                  <input type="checkbox" checked={useSignature} onChange={(e) => setUseSignature(e.target.checked)} data-testid="timeline-email-signature-toggle" />
                  {t('email.signatureInclude')}
                </label>
                {useSignature &&
                  (signatureFormat === 'md' ? (
                    <RichNoteBody body={signature} format="md" people={NO_PEOPLE} className="em-signature-text em-signature-rich" testId="timeline-email-signature-text" />
                  ) : (
                    <p className="em-signature-text" data-testid="timeline-email-signature-text">{signature}</p>
                  ))}
              </>
            ) : (
              <Link href="/app/crm/settings?tab=integrations#crm-email-signature" className="link-btn em-signature-add">
                {t('email.signatureAdd')}
              </Link>
            )}
          </div>
        )}
        {composing === 'email' && emailKind && (
          <div className="em-attach" data-testid="timeline-email-attachments">
            {emailFiles.length > 0 && (
              <ul className="em-attach-list" aria-label={t('email.attachments')}>
                {emailFiles.map((f) => (
                  <li key={f.id} className="em-attach-item" data-testid="timeline-email-attachment">
                    <span className="em-attach-name" title={f.filename}>{f.filename}</span>
                    <span className="em-attach-size muted">{formatBytes(f.size)}</span>
                    <button
                      type="button"
                      className="icon-btn em-attach-remove"
                      onClick={() => setEmailFiles((prev) => prev.filter((x) => x.id !== f.id))}
                      aria-label={t('email.removeAttachment', { name: f.filename })}
                      title={t('email.removeAttachment', { name: f.filename })}
                    >
                      <CrmIcon name="x" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <label className={`btn btn-ghost btn-small file-upload-label em-attach-btn${attaching ? ' is-busy' : ''}`}>
              {attaching ? t('tasks.detail.uploading') : t('email.attach')}
              <input
                ref={attachRef}
                type="file"
                multiple
                className="file-upload-input"
                disabled={attaching || posting}
                onChange={(e) => void attachFiles(e.currentTarget.files)}
                data-testid="timeline-email-attach-input"
              />
            </label>
            <label className={`btn btn-ghost btn-small file-upload-label em-image-btn${imaging ? ' is-busy' : ''}`}>
              {imaging ? t('tasks.detail.uploading') : t('email.insertImage')}
              <input
                ref={imageRef}
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                className="file-upload-input"
                disabled={imaging || posting}
                onChange={(e) => void insertBodyImage(e.currentTarget.files?.[0])}
                data-testid="timeline-email-image-input"
              />
            </label>
            {(() => {
              // Los archivos que el registro ya tiene y todavía no están en este email.
              const available = (recordFiles ?? []).filter((f) => !emailFiles.some((x) => x.id === f.id));
              if (!available.length) return null;
              return (
                <select
                  className="filter-select em-attach-existing"
                  value=""
                  disabled={attaching || posting}
                  onChange={(e) => attachRecordFile(e.target.value)}
                  aria-label={t('email.attachExisting')}
                  data-testid="timeline-email-attach-existing"
                >
                  <option value="">{t('email.attachExisting')}</option>
                  {available.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.filename} ({formatBytes(Number(f.size))})
                    </option>
                  ))}
                </select>
              );
            })()}
            <span className="em-attach-hint muted">{t('email.attachHint')}</span>
          </div>
        )}
        {composing === 'email' && emailKind && !emailTools && <div className="em-tools">{insertLinkMenu}</div>}
        {composing === 'email' && emailTools && (
          <div className="em-tools">
            {templates.length > 0 && (
              <select className="filter-select" value="" onChange={(e) => insertTemplate(e.target.value)} aria-label={t('email.insertTemplate')}>
                <option value="">{t('email.insertTemplate')}</option>
                {templates.map((x) => (
                  <option key={x.id} value={x.id}>{x.name}</option>
                ))}
              </select>
            )}
            {snippets.length > 0 && (
              <select className="filter-select" value="" onChange={(e) => insertSnippet(e.target.value)} aria-label={t('email.insertSnippet')}>
                <option value="">{t('email.insertSnippet')}</option>
                {snippets.map((x) => (
                  <option key={x.id} value={x.id}>{x.name}</option>
                ))}
              </select>
            )}
            {emailKind && insertLinkMenu}
            {emailTools.aiEnabled && emailTools.contactId && (
              <button type="button" className="btn btn-ghost btn-small" onClick={() => setAiOpen((v) => !v)} aria-expanded={aiOpen}>
                {t('email.aiDraft')}
              </button>
            )}
            <label className="em-check">
              <input type="checkbox" checked={tracking} onChange={(e) => setTracking(e.target.checked)} />
              {t('email.tracking')}
            </label>
          </div>
        )}
        {composing === 'email' && aiOpen && (
          <div className="em-ai">
            <input
              className="input"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder={t('email.aiPrompt')}
              maxLength={2000}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  aiDraft();
                }
              }}
            />
            <button type="button" className="btn btn-small" disabled={aiBusy} onClick={aiDraft}>
              {aiBusy ? t('email.aiDrafting') : t('email.aiDraft')}
            </button>
          </div>
        )}
        {composing === 'email' && missing.length > 0 && <p className="em-warn mono">{t('email.missingVars', { vars: missing.join(', ') })}</p>}
        {composing !== 'email' && autoAssociations.length > 0 && (
          <div className="atl-autoassoc" role="group" aria-label={tl('alsoAssociate')} data-testid="timeline-auto-assoc">
            <span className="atl-autoassoc-title" aria-hidden>{tl('alsoAssociate')}</span>
            {autoAssociations.map((a) => (
              <label key={a.id} className="em-check atl-autoassoc-item" title={a.name}>
                <input
                  type="checkbox"
                  checked={!assocSkipped.includes(a.id)}
                  onChange={(e) => setAssocSkipped((s) => (e.target.checked ? s.filter((x) => x !== a.id) : [...s, a.id]))}
                  data-testid={`timeline-auto-assoc-${a.kind}`}
                />
                <span className="atl-autoassoc-kind">{t(a.kind === 'company' ? 'tasks.form.company' : 'tasks.form.deal')}</span>
                <span className="atl-autoassoc-name">{a.name}</span>
              </label>
            ))}
          </div>
        )}
        {composing === 'meeting' && (
          <div className="atl-invite" data-testid="timeline-meeting-invite-box">
            <label className="em-check atl-invite-toggle">
              <input type="checkbox" checked={invite} onChange={(e) => setInvite(e.target.checked)} data-testid="timeline-meeting-invite" />
              <span>{ti('toggle')}</span>
            </label>
            {invite && (
              <label className="atl-field atl-invite-guests">
                <span>{ti('guests')}</span>
                <input
                  className="input"
                  type="text"
                  inputMode="email"
                  value={invitees}
                  onChange={(e) => setInvitees(e.target.value)}
                  placeholder={ti('guestsHint')}
                  data-testid="timeline-meeting-invitees"
                />
              </label>
            )}
            {invite && <p className="atl-invite-hint">{ti('hint')}</p>}
          </div>
        )}
        {composing !== 'task' && (
          <div className="atl-followup" data-testid="timeline-follow-up">
            <label className="em-check">
              <input type="checkbox" checked={followUp} onChange={(e) => changeFollowUp(e.target.checked, followUpWhen)} data-testid="timeline-follow-up-toggle" />
              {tl('followUp.toggle')}
            </label>
            {followUp && (
              <select
                className="filter-select"
                value={followUpWhen}
                onChange={(e) => changeFollowUp(true, isFollowUpOption(e.target.value) ? e.target.value : FOLLOW_UP_DEFAULT)}
                aria-label={tl('followUp.when')}
                data-testid="timeline-follow-up-when"
              >
                {FOLLOW_UP_OPTIONS.map((o) => (
                  <option key={o} value={o}>{tl(`followUp.options.${o}`)}</option>
                ))}
              </select>
            )}
          </div>
        )}
        <div className="tl-composer-actions">
          <div className="tl-composer-extras atl-fields">
            {composing === 'email' && emailKind && (
              <>
                <label className="atl-field">
                  <span>{t('email.sendWhen')}</span>
                  <select
                    className="filter-select"
                    value={sendWhen}
                    onChange={(e) => setSendWhen(isSendLaterOption(e.target.value) ? e.target.value : 'now')}
                    data-testid="timeline-email-when"
                  >
                    {SEND_LATER_OPTIONS.map((o) => (
                      <option key={o} value={o}>{t(`email.sendLater.${o}`)}</option>
                    ))}
                  </select>
                </label>
                {sendWhen === 'custom' && (
                  <label className="atl-field">
                    <span>{t('email.sendAt')}</span>
                    <input
                      className="input"
                      type="datetime-local"
                      value={sendAtCustom}
                      onChange={(e) => setSendAtCustom(e.target.value)}
                      data-testid="timeline-email-send-at"
                    />
                  </label>
                )}
                {mounted && sendWhen !== 'now' && sendWhen !== 'custom' && (
                  <span className="em-send-hint" data-testid="timeline-email-send-hint">
                    {t('email.sendsAt', { when: formatSendAt(sendLaterAt(sendWhen) ?? new Date(), locale) })}
                  </span>
                )}
              </>
            )}
            {(composing === 'call' || composing === 'meeting' || composing === 'logEmail') && (
              <label className="atl-field">
                <span>{tl('occurredAt')}</span>
                <input className="input" type="datetime-local" value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} data-testid="timeline-occurred-at" />
              </label>
            )}
            {composing === 'call' && (
              <label className="atl-field">
                <span>{tl('channel')}</span>
                <select
                  className="filter-select"
                  value={channel}
                  onChange={(e) => {
                    const next = e.target.value;
                    setChannel(next);
                    // Lo elegido que no existe en el canal nuevo (un "No contestó" en un correo postal) se va.
                    if (outcome && !channelOutcomes(next).includes(outcome)) setOutcome('');
                    if (!channelHasDuration(next)) setDurationMin('');
                  }}
                  data-testid="timeline-call-channel"
                >
                  {CALL_CHANNELS.map((c) => (
                    <option key={c || 'phone'} value={c}>{tl(`channels.${c || 'phone'}`)}</option>
                  ))}
                </select>
              </label>
            )}
            {composing === 'call' && channelOutcomes(channel).length > 0 && (
              <label className="atl-field">
                <span>{tl('outcome')}</span>
                <select className="filter-select" value={outcome} onChange={(e) => setOutcome(e.target.value)} data-testid="timeline-outcome">
                  <option value="">{tl('noOutcome')}</option>
                  {channelOutcomes(channel).map((o) => (
                    <option key={o} value={o}>{t(`calls.outcomes.${o as 'connected'}`)}</option>
                  ))}
                </select>
              </label>
            )}
            {composing === 'meeting' && (
              <label className="atl-field">
                <span>{tl('outcome')}</span>
                <select className="filter-select" value={outcome} onChange={(e) => setOutcome(e.target.value)} data-testid="timeline-outcome">
                  <option value="">{tl('noOutcome')}</option>
                  {MEETING_OUTCOMES.map((o) => (
                    <option key={o} value={o}>{tl(`meetingOutcomes.${o}`)}</option>
                  ))}
                </select>
              </label>
            )}
            {(composing === 'call' || composing === 'logEmail') && (
              <label className="atl-field">
                <span>{tl('direction')}</span>
                <select className="filter-select" value={direction} onChange={(e) => setDirection(e.target.value)}>
                  <option value="">{tl('noDirection')}</option>
                  <option value="inbound">{t('enums.direction.inbound')}</option>
                  <option value="outbound">{t('enums.direction.outbound')}</option>
                </select>
              </label>
            )}
            {(composing === 'meeting' || (composing === 'call' && channelHasDuration(channel))) && (
              <label className="atl-field">
                <span>{t('common.durationMin')}</span>
                <input className="input tl-duration" type="number" min={0} value={durationMin} onChange={(e) => setDurationMin(e.target.value)} />
              </label>
            )}
            {composing === 'task' && (
              <>
                <label className="atl-field">
                  <span>{t('tasks.form.dueAt')}</span>
                  <input className="input" type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
                </label>
                <label className="atl-field">
                  <span>{tl('taskType')}</span>
                  <select className="filter-select" value={taskKind} onChange={(e) => setTaskKind(e.target.value as '' | 'call' | 'email')}>
                    <option value="">{tl('todo')}</option>
                    <option value="call">{t('enums.activityType.call')}</option>
                    <option value="email">{t('enums.activityType.email')}</option>
                  </select>
                </label>
                <label className="atl-field">
                  <span>{t('tasks.form.priority')}</span>
                  <select className="filter-select" value={priority} onChange={(e) => setPriority(e.target.value as '' | 'low' | 'medium' | 'high')}>
                    <option value="">{t('tasks.priority.none')}</option>
                    <option value="low">{t('tasks.priority.low')}</option>
                    <option value="medium">{t('tasks.priority.medium')}</option>
                    <option value="high">{t('tasks.priority.high')}</option>
                  </select>
                </label>
                {people.length > 0 && (
                  <label className="atl-field">
                    <span>{tl('assignedTo')}</span>
                    <select className="filter-select" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                      {!people.some((p) => p.id === assignee) && <option value={assignee}>{t('common.none')}</option>}
                      {people.map((p) => (
                        <option key={p.id} value={p.id}>{p.name || p.email}</option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
          </div>
          <div className="tl-composer-buttons">
          {composing === 'email' && emailKind && (
            <button
              type="button"
              className="btn btn-small em-save-draft"
              disabled={posting || savingDraft || !draftWorthSaving || body.length > EMAIL_BODY_MAX}
              onClick={() => void saveDraft()}
              data-testid="timeline-email-save-draft"
            >
              {savingDraft ? t('email.draft.saving') : t('email.draft.save')}
            </button>
          )}
          <button type="submit" aria-keyshortcuts="Meta+Enter Control+Enter" className="btn btn-solid btn-small" disabled={!canSubmit} data-testid="timeline-composer-submit">
            {posting
              ? composing === 'email' && sendWhen !== 'now'
                ? t('email.scheduling')
                : t('common.creating')
              : composing === 'email' && sendWhen !== 'now'
                ? t('email.schedule')
              : composing === 'note'
                ? tl('saveNote')
                : composing === 'task'
                  ? tl('createTask')
                  : composing === 'email'
                    ? t('common.sendEmail')
                    : tl('logActivity')}
          </button>
          </div>
        </div>
        {composing === 'note' && body.length > NOTE_MD_MAX && <p className="form-error">{tl('noteTooLong')}</p>}
        {composing === 'email' && body.length > EMAIL_BODY_MAX && <p className="form-error">{t('email.bodyTooLong')}</p>}
        {emailError && <p className="form-error">{emailError}</p>}
      </form>
    );
  }

  function renderBody(item: TimelineItem) {
    if (item.wa) {
      return (
        <div className="atl-wa">
          <ol className="atl-wa-messages">
            {item.wa.messages.map((m) => (
              <li key={m.id} data-out={m.out ? 'true' : undefined}>
                <strong>{m.out ? tl('team') : m.who}</strong> <span>{m.text}</span>
              </li>
            ))}
          </ol>
          <Link className="atl-link" href={`/app/lines/inbox/${item.wa.chatId}`}>
            {tl('openInLines')}
          </Link>
        </div>
      );
    }
    if (item.app_event) {
      const ev = item.app_event;
      return (
        <div className="atl-app" data-testid="timeline-app-event-body">
          <p className="atl-subject">
            <strong>{item.subject}</strong>
          </p>
          {item.body ? <p className="tl-body atl-app-text">{item.body}</p> : null}
          {ev.details.length > 0 && (
            <dl className="atl-app-details" data-testid="timeline-app-event-details">
              {ev.details.map((d, i) => (
                <div key={`${i}-${d.label}`} className="atl-app-detail">
                  <dt>{d.label}</dt>
                  <dd>{d.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {ev.url ? (
            <a className="atl-link" href={ev.url} target="_blank" rel="noopener noreferrer" data-testid="timeline-app-event-link">
              {tl('openInApp', { app: ev.app })}
            </a>
          ) : null}
        </div>
      );
    }
    if (item.thread) return <EmailThread thread={item.thread} locale={locale} onReply={emailTools ? startReply : undefined} onForward={emailTools ? startForward : undefined} />;
    if (editingId === item.id) {
      return (
        <div
          className="tl-edit"
          onKeyDown={(e) => {
            if (isModEnter(e)) {
              e.preventDefault();
              void saveEdit(item);
            } else if (e.key === 'Escape' && !e.defaultPrevented) {
              e.preventDefault();
              setEditingId(null);
            }
          }}
        >
          {(item.type !== 'note' || item.subject) && (
            <input className="input" value={editSubject} onChange={(e) => setEditSubject(e.target.value)} placeholder={tl('title')} aria-label={tl('title')} maxLength={500} />
          )}
          {item.type === 'note' ? (
            <NoteEditor
              value={editBody}
              onChange={setEditBody}
              people={mentionables}
              ariaLabel={t('enums.activityType.note')}
              testId="timeline-note-edit"
              onSubmit={() => void saveEdit(item)}
              onEscape={() => setEditingId(null)}
              autoFocus
              onUpload={imageKind ? uploadEditImage : undefined}
            />
          ) : MENTION_TYPES.has(item.type) && mentionables.length > 1 ? (
            <MentionTextarea className="textarea" rows={3} value={editBody} onChange={setEditBody} people={mentionables} placeholder={t('tasks.form.body')} maxLength={5000} aria-label={t('tasks.form.body')} />
          ) : (
            <textarea className="textarea" rows={3} value={editBody} onChange={(e) => setEditBody(e.target.value)} placeholder={t('tasks.form.body')} aria-label={t('tasks.form.body')} maxLength={5000} />
          )}
          {editError && <p className="form-error" role="alert">{editError}</p>}
          <div className="form-actions">
            <button type="button" className="btn btn-solid btn-small" disabled={busyId === item.id} onClick={() => saveEdit(item)}>
              {t('common.save')}
            </button>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingId(null)}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      );
    }
    const links = assocLinks(item);
    return (
      <>
        {item.chat_private ? (
          <p className="tl-subject crm-private-task" title={t('tasks.privateChatHint')} data-testid="crm-private-chat-task">
            {item.subject}
          </p>
        ) : (
          item.subject && <p className="tl-subject atl-subject">{item.subject}</p>
        )}
        {item.body && <RichNoteBody body={item.body} format={item.body_format} people={mentionables} testId="timeline-item-body" />}
        {item.voice && <CallDetails voice={item.voice} />}
        <div className="tl-meta">
          {item.type === 'task' && !item.external && (
            <select
              className="select tl-task-status"
              value={taskStatusOf(item)}
              data-status={taskStatusOf(item)}
              onChange={(e) => void setTaskStatus(item, e.target.value as TaskStatus)}
              // Hasta hidratar no se puede elegir: React vuelve a poner el valor del servidor y lo elegido no se guardaba.
              disabled={!mounted || busyId === item.id}
              aria-label={t('tasks.form.status')}
              data-testid="timeline-task-status"
            >
              {TASK_STATUSES.map((v) => (
                <option key={v} value={v}>
                  {t(`tasks.status.${v}`)}
                </option>
              ))}
            </select>
          )}
          {item.type === 'task' && item.due_at && (
            <span>
              {t('tasks.dueLabel')} <LocalText>{formatDay(item.due_at, locale)}</LocalText>
            </span>
          )}
          {item.type === 'task' && item.source && (
            <Link href={item.source.href} className="tl-source">
              {t(`tasks.links.app.${item.source.app}`)}
              {item.source.label ? ` · ${item.source.label}` : ''}
            </Link>
          )}
          {item.direction && item.type !== 'whatsapp' && <span>{t(`enums.direction.${item.direction as 'inbound'}`)}</span>}
          {item.voice?.durationSec != null ? (
            <span>{formatCallDuration(item.voice.durationSec)}</span>
          ) : (
            item.duration_min != null && <span>{item.duration_min} min</span>
          )}
          {item.outcome && <span data-testid="timeline-item-outcome">{outcomeLabel(item)}</span>}
          {item.type === 'meeting' && invitedTo(item).length > 0 && (
            <span className="atl-invited" data-testid="timeline-meeting-invited" title={invitedTo(item).join(', ')}>
              {ti('invited', { to: invitedTo(item).join(', ') })}
            </span>
          )}
          {item.external && item.from_email && <span className="tl-from">{item.from_email}</span>}
          {!item.external && item.type === 'meeting' && zoomOn && !/zoom\.us\//.test(item.body) && (
            <button type="button" className="icon-btn" onClick={() => createZoom(item.id)} disabled={zoomBusy !== null} aria-busy={zoomBusy === item.id || undefined}>
              {t('apps.zoom.createLink')}
            </button>
          )}
        </div>
        {links.length > 0 && (
          <p className="atl-assoc" data-testid="timeline-item-assoc">
            {links.map((l) => (
              <Link key={l.key} href={l.href} className="atl-link">
                {l.label}
              </Link>
            ))}
          </p>
        )}
        {assocId === item.id && (
          <div className="atl-assoc-edit" data-testid="timeline-assoc-edit">
            {ASSOC_KINDS.map((kind) => {
              const list = assoc[kind];
              return (
                <div key={kind} className="atl-assoc-group" role="group" aria-label={tl(`assocKinds.${kind}`)} data-testid={`timeline-assoc-${kind}`}>
                  <span className="atl-assoc-group-title" aria-hidden>
                    {tl(`assocKinds.${kind}`)}
                  </span>
                  {list.length > 0 && (
                    <ul className="atl-assoc-list">
                      {list.map((r, i) => (
                        <li key={r.id} className="atl-assoc-row" data-testid="timeline-assoc-record" data-id={r.id}>
                          <span className="atl-assoc-name" title={r.name}>
                            {r.name}
                          </span>
                          {i === 0 && list.length > 1 && <span className="atl-assoc-primary">{tl('assocPrimary')}</span>}
                          <button
                            type="button"
                            className="icon-btn atl-assoc-remove"
                            aria-label={tl('assocRemove', { name: r.name })}
                            data-testid="timeline-assoc-remove"
                            onClick={() => removeAssoc(kind, r.id)}
                          >
                            <CrmIcon name="x" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {list.length <= ASSOC_MAX && (
                    <RecordCombobox
                      inputClassName="input"
                      options={[]}
                      value=""
                      onChange={(v) => addAssoc(kind, v)}
                      noneLabel={tl('noRecord')}
                      placeholder={tl('searchRecords')}
                      ariaLabel={tl(`assocAdd.${kind}`)}
                      search={(q) => searchRecords(ASSOC_PATH[kind], q)}
                    />
                  )}
                </div>
              );
            })}
            <div className="form-actions">
              <button type="button" className="btn btn-solid btn-small" disabled={busyId === item.id} onClick={() => saveAssoc(item)}>
                {tl('saveAssociations')}
              </button>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => setAssocId(null)}>
                {t('common.cancel')}
              </button>
            </div>
            {assocError && <p className="form-error">{assocError}</p>}
          </div>
        )}
        {!item.external && (item.type === 'call' || item.type === 'meeting') && (!item.voice?.transcript.length || item.ai_summary) && (
          <CallSummaryBlock
            activityId={item.id}
            locale={locale}
            initial={item.ai_summary ?? null}
            links={{ contactId: item.contact_id, companyId: item.company_id, dealId: item.deal_id }}
          />
        )}
        {!item.external && (item.type === 'call' || item.type === 'meeting') && <CallFollowupBlock activityId={item.id} locale={locale} />}
        {!item.external && <FilesPanel compact endpoint={`/api/crm/activities/${item.id}/files`} files={item.files ?? []} />}
      </>
    );
  }

  /**
   * Cambio de una propiedad: una línea ("Lead status changed from New to Connected · Ana"), como en
   * HubSpot. El automático de lifecycle dice por qué (deal creado o ganado). Un valor que la persona no
   * puede ver nombrado (una empresa que no ve) sale como "—", sin decir que quedó vacío.
   */
  function renderChange(item: TimelineItem & { change: NonNullable<TimelineItem['change']> }) {
    const { text, by } = changeText(item.change);
    const c = item.change;
    return (
      <article key={item.id} className="tl-item atl-change" data-testid="crm-timeline-change" data-type="change" data-field={c.field}>
        {/* Un punto, no una flecha: la línea no se despliega ni se toca. */}
        <span className="atl-icon" data-type="change" aria-hidden />
        <p className="atl-change-text">
          {text}
          {by ? <span className="muted"> · {by}</span> : null}
        </p>
        <time className="tl-date atl-when" dateTime={item.created_at} title={mounted ? formatWhen(item.created_at, locale) : undefined}>
          <LocalText>{mounted ? relativeTime(parseDbUtc(item.created_at), now, locale) : formatWhen(item.created_at, locale)}</LocalText>
        </time>
      </article>
    );
  }

  /** Hilo de comentarios (C1): notas, emails, llamadas, reuniones y tareas; no en chats de Lines ni en tareas de un chat que no se ve. */
  function renderComments(item: TimelineItem) {
    if (item.chat_private || item.type === 'whatsapp' || editingId === item.id) return null;
    const target = item.comment_activity_id ?? (item.external ? null : item.id);
    if (!target) return null;
    return <ActivityComments key={target} activityId={target} initialCount={item.comment_count} people={mentionables} locale={locale} />;
  }

  function renderItem(item: TimelineItem) {
    if (item.type === 'change' && item.change) return renderChange(item as TimelineItem & { change: NonNullable<TimelineItem['change']> });
    const open = isOpen(item.id);
    const date = item.due_at ?? item.created_at;
    const plainBody = item.body_format === 'md' ? noteMarkdownToText(item.body) : item.body;
    const preview = item.chat_private ? item.subject : item.subject || plainBody.split('\n')[0] || item.wa?.messages[item.wa.messages.length - 1]?.text || '';
    const canPin = !item.external && !item.rollup;
    return (
      <article
        key={item.id}
        className={`tl-item atl-card${item.done ? ' tl-done' : ''}${item.pinned ? ' tl-pinned' : ''}${busyId === item.id ? ' row-busy' : ''}`}
        data-testid="crm-timeline-item"
        data-type={item.type}
        data-channel={item.type === 'call' && item.channel ? item.channel : undefined}
        data-rollup={item.rollup ? 'true' : undefined}
        data-chat-private={item.chat_private ? 'true' : undefined}
      >
        <div className="atl-card-head">
          <span className="atl-icon" data-type={item.type} aria-hidden>
            <CrmIcon name={item.type === 'call' ? channelIcon(item.channel ?? '') : (TYPE_ICON[item.type] ?? 'note')} />
          </span>
          <button
            type="button"
            className="atl-title"
            aria-expanded={open}
            onClick={() => toggleOne(item.id)}
            title={open ? tl('collapse') : tl('expand')}
            data-testid="timeline-item-toggle"
          >
            <span className="tl-type">
              {item.author_name && !item.external ? tl('by', { type: typeLabel(item), name: item.author_name }) : typeLabel(item)}
            </span>
            {!open && preview && <span className="atl-preview">{preview}</span>}
          </button>
          {/* De dónde salió el hilo. Lo mandado por el remitente de zerosoft (sin Gmail ni Outlook) no lleva etiqueta: no es de Gmail. */}
          {item.external && item.thread && item.thread.messages[0]?.source !== 'zerosoft' ? (
            <span className="badge" data-testid="timeline-email-source" data-source={item.thread.messages[0]?.source ?? ''}>
              {item.thread.messages[0]?.source === 'outlook' ? 'Outlook' : item.thread.messages[0]?.source === 'bcc' ? tl('viaBcc') : 'Gmail'}
            </span>
          ) : null}
          {!item.external && item.type === 'email' && item.direction === 'outbound' ? <span className="badge">{t('common.sent')}</span> : null}
          {item.pinned ? <span className="badge" data-testid="timeline-item-pinned">{t('common.pinned')}</span> : null}
          {item.rollup ? <span className="atl-from" data-testid="timeline-item-from">{rollupFrom(item)}</span> : null}
          <time className="tl-date atl-when" dateTime={date} title={mounted ? formatWhen(date, locale) : undefined}>
            <LocalText>{mounted ? relativeTime(parseDbUtc(date), now, locale) : formatWhen(date, locale)}</LocalText>
          </time>
          {!item.external && item.type === 'task' && (
            <button
              type="button"
              className={`icon-btn atl-done${item.done ? ' is-done' : ''}`}
              onClick={() => toggleDone(item)}
              aria-pressed={!!item.done}
              aria-label={item.done ? t('tasks.reopen') : t('tasks.complete')}
              title={item.done ? t('tasks.reopen') : t('tasks.complete')}
            >
              <CrmIcon name="check" />
            </button>
          )}
          {!item.external && (
            <TimelineMenu label={tl('actions')} button={<CrmIcon name="more" />} buttonClassName="icon-btn atl-more" align="end" testId="timeline-item-menu">
              {(close) => (
                <>
                  {(canPin || (!recordKind && !item.external)) && (
                    <button type="button" role="menuitem" className="atl-menu-item" onClick={() => { close(); void togglePin(item); }}>
                      {item.pinned ? t('common.unpin') : t('common.pin')}
                    </button>
                  )}
                  {!item.chat_private && (
                    <button type="button" role="menuitem" className="atl-menu-item" onClick={() => { close(); if (!open) toggleOne(item.id); startEdit(item); }}>
                      {t('common.edit')}
                    </button>
                  )}
                  {canEmail && (
                    <button type="button" role="menuitem" className="atl-menu-item" onClick={() => { close(); if (!open) toggleOne(item.id); startAssoc(item); }} data-testid="timeline-item-associations">
                      {tl('associations')}
                    </button>
                  )}
                  <button type="button" role="menuitem" className="atl-menu-item danger" onClick={() => { close(); setConfirmId(item.id); }}>
                    {t('common.delete')}
                  </button>
                </>
              )}
            </TimelineMenu>
          )}
        </div>
        {confirmId === item.id && (
          <div className="atl-confirm" role="alertdialog" aria-label={tl('deleteConfirm')}>
            <span>{tl('deleteConfirm')}</span>
            <button type="button" className="btn btn-danger btn-small" onClick={() => remove(item.id)} autoFocus>
              {t('common.delete')}
            </button>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirmId(null)}>
              {t('common.cancel')}
            </button>
          </div>
        )}
        {open && (
          <div className="atl-card-body">
            {renderBody(item)}
            {renderComments(item)}
          </div>
        )}
      </article>
    );
  }

  return (
    <div className="timeline-wrap atl" ref={wrapRef}>
      {/* Pestañas y barra: en la ficha de tres columnas quedan fijas arriba al bajar por el timeline (styles/crm-timeline.css). */}
      <div className="atl-head" data-testid="timeline-head">
        <div className="atl-tabs" role="tablist" aria-label={tl('tabsLabel')}>
          {visibleTabs.map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={tab === v}
              className="atl-tab"
              data-testid={`timeline-tab-${v}`}
              onClick={() => setTab(v)}
            >
              {tl(`tabs.${v}`)}
              {counts[v] > 0 && <span className="tl-count">{counts[v]}</span>}
            </button>
          ))}
        </div>

        <div className="atl-toolbar">
          <label className="atl-search">
            <CrmIcon name="search" />
            <input type="search" className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tl('search')} aria-label={tl('search')} data-testid="timeline-search" />
          </label>
          {tab === 'all' || hasAssociated ? (
            <TimelineMenu
              label={tl('filterActivity')}
              button={
                <>
                  <CrmIcon name="filter" />
                  <span>{typesFiltered ? tl('filterActive', { count: typesOnCount }) : tl('filterActivity')}</span>
                </>
              }
              buttonClassName={`btn btn-secondary btn-sm atl-tool${typesFiltered || (hasAssociated && !associated) ? ' is-active' : ''}`}
              testId="timeline-filter"
            >
              {() => (
                <>
                  {tab === 'all' && (
                    <>
                      <p className="atl-menu-label">{tl('types')}</p>
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={allTypesOn}
                        className="atl-menu-item atl-check"
                        onClick={() => {
                          chooseTypes(allTypesOn ? [] : [...TIMELINE_TYPES]);
                          if (hasChanges) chooseChanges(!allTypesOn);
                          if (hasApps) chooseApps(!allTypesOn);
                        }}
                      >
                        <Check on={allTypesOn} />
                        {tl('selectAll')}
                      </button>
                      {typeOptions.map((v) => (
                        <button
                          key={v}
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={types.includes(v)}
                          className="atl-menu-item atl-check"
                          data-testid={`timeline-filter-${v}`}
                          onClick={() => chooseTypes(types.includes(v) ? types.filter((x) => x !== v) : [...types, v])}
                        >
                          <Check on={types.includes(v)} />
                          {tl(`tabs.${v}`)}
                        </button>
                      ))}
                      {hasChanges && (
                        <button
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={showChanges}
                          className="atl-menu-item atl-check"
                          data-testid="timeline-filter-changes"
                          onClick={() => chooseChanges(!showChanges)}
                        >
                          <Check on={showChanges} />
                          {tl('changes')}
                        </button>
                      )}
                      {hasApps && (
                        <button
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={showApps}
                          className="atl-menu-item atl-check"
                          data-testid="timeline-filter-apps"
                          onClick={() => chooseApps(!showApps)}
                        >
                          <Check on={showApps} />
                          {tl('appEvents')}
                        </button>
                      )}
                    </>
                  )}
                  {hasAssociated && (
                    <>
                      {tab === 'all' && <hr className="atl-menu-rule" />}
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={associated}
                        className="atl-menu-item atl-check"
                        data-testid="timeline-associated"
                        onClick={() => chooseAssociated(!associated)}
                      >
                        <Check on={associated} />
                        <span>
                          {tl('associated')}
                          <small className="atl-menu-hint">{recordType === 'deal' ? tl('associatedHintDeal') : tl('associatedHint')}</small>
                        </span>
                      </button>
                    </>
                  )}
                </>
              )}
            </TimelineMenu>
          ) : null}
          {authors.length > 0 && (
            <TimelineMenu
              label={tl('users')}
              button={
                <>
                  <CrmIcon name="user" />
                  <span>{users ? tl('usersCount', { count: users.length }) : tl('allUsers')}</span>
                </>
              }
              buttonClassName={`btn btn-secondary btn-sm atl-tool${users ? ' is-active' : ''}`}
              testId="timeline-users"
            >
              {() => (
                <>
                  <button type="button" role="menuitemcheckbox" aria-checked={users === null} className="atl-menu-item atl-check" onClick={() => setUsers(null)}>
                    <Check on={users === null} />
                    {tl('allUsers')}
                  </button>
                  {authors.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={!!users?.includes(a.id)}
                      className="atl-menu-item atl-check"
                      data-testid={`timeline-user-${a.id}`}
                      onClick={() => {
                        const cur = users ?? [];
                        const next = cur.includes(a.id) ? cur.filter((x) => x !== a.id) : [...cur, a.id];
                        setUsers(next.length ? next : null);
                      }}
                    >
                      <Check on={!!users?.includes(a.id)} />
                      {a.name || '—'}
                    </button>
                  ))}
                </>
              )}
            </TimelineMenu>
          )}
          <button type="button" className="btn btn-ghost btn-sm atl-tool" onClick={() => setAllOpen(collapsedAll)} data-testid="timeline-collapse-all">
            {collapsedAll ? tl('expandAll') : tl('collapseAll')}
          </button>
          <div className="atl-create">
            {tab === 'all' ? (
              <TimelineMenu
                label={tl('createMenu')}
                button={
                  <>
                    <CrmIcon name="plus" />
                    <span>{tl('createMenu')}</span>
                  </>
                }
                buttonClassName="btn btn-solid btn-sm atl-tool"
                align="end"
                testId="timeline-create"
              >
                {(close) =>
                  createKinds.map((k) => (
                    <button key={k} type="button" role="menuitem" className="atl-menu-item" data-testid={`timeline-create-${k}`} onClick={() => { close(); openComposer(k); }}>
                      {tl(`create.${k}`)}
                    </button>
                  ))
                }
              </TimelineMenu>
            ) : (
              createKinds.map((k, i) => (
                <button
                  key={k}
                  type="button"
                  className={`btn ${i === 0 ? 'btn-solid' : 'btn-secondary'} btn-sm`}
                  data-testid={`timeline-create-${k}`}
                  onClick={() => openComposer(k)}
                >
                  {tl(`create.${k}`)}
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {renderComposer()}
      {notice && !emailError && (
        <p className="muted em-notice" role="status" data-testid="timeline-notice">
          {notice}
        </p>
      )}
      {emailKind && canEmail && (
        <ScheduledEmails recordType={emailKind} recordId={recordId} locale={locale} version={scheduledVersion} onSent={refresh} />
      )}

      {all.length === 0 ? (
        <p className="muted">{emptyLabel}</p>
      ) : filtered.length === 0 ? (
        <div className="atl-empty" data-testid="timeline-no-match">
          <p className="muted">{tl('noMatch')}</p>
          {anyFilter && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={clearFilters}>
              {tl('clearFilters')}
            </button>
          )}
        </div>
      ) : (
        // Una sola lista: títulos de grupo y tarjetas son hermanos, cada tarjeta con la key de su actividad. Del
        // servidor llega sin agrupar (los grupos dependen de la hora y la zona del navegador); al montar se suman
        // los títulos y React conserva las tarjetas. Con una sección por grupo las rehacía todas al hidratar, y se
        // perdía lo que la persona ya había tocado (el estado de una tarea elegido en ese momento no se guardaba).
        <div className="timeline atl-list">
          {groups.flatMap((g) => [
            mounted && g.key !== 'all' ? (
              <h3 key={`group:${g.key}`} className="atl-group-title" data-group={g.kind} data-testid="timeline-group-title">
                {groupLabel(g)}
              </h3>
            ) : null,
            ...g.items.map((item) => renderItem(item)),
          ])}
        </div>
      )}

      {recordKind && moreState.hasMore && (
        <div className="atl-more-row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadMore()} disabled={loadingMore} data-testid="timeline-load-more">
            {loadingMore ? tl('loading') : tl('loadMore')}
          </button>
          {moreError && <p className="form-error">{tl('loadError')}</p>}
        </div>
      )}
    </div>
  );
}

